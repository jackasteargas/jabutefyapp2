import { GoogleGenAI } from '@google/genai';

const MODEL_ID = 'gemini-helium';

function getApiKey(): string {
  return (process.env.GEMINI_API_KEY || '').trim();
}

export function isClassificationEngineReady(): boolean {
  return getApiKey().length > 0;
}

export type MultimodalInputBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string };

export async function runStructuredClassification<T>(params: {
  systemInstruction: string;
  input: string | MultimodalInputBlock[];
  schema: Record<string, unknown>;
  thinkingLevel?: 'minimal' | 'low' | 'medium';
}): Promise<T> {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error('Automated analysis service is not configured on this server.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 16_000);

  try {
    const interaction = await ai.interactions.create(
      {
        model: MODEL_ID,
        input: params.input as any,
        system_instruction: params.systemInstruction,
        generation_config: {
          thinking_level: params.thinkingLevel ?? 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: params.schema,
        },
        store: false,
      },
      { signal: controller.signal }
    );

    const raw = (interaction.output_text || '').trim();
    if (!raw) {
      throw new Error('Empty response from automated analysis service.');
    }
    const cleaned = raw.replace(/^```json\s*|\s*```$/g, '');
    return JSON.parse(cleaned) as T;
  } catch (err: any) {
    // Sanitize upstream error messages so internal vendor/model details never surface to UI
    const status = err?.status || err?.statusCode;
    if (status === 429) {
      throw new Error('Automated analysis rate limit reached. Please retry in a moment.');
    }
    if (status === 401 || status === 403) {
      throw new Error('Automated analysis credentials could not be verified.');
    }
    if (err?.name === 'AbortError') {
      throw new Error('Automated analysis request timed out.');
    }
    throw new Error('Automated analysis service could not complete the request.');
  } finally {
    clearTimeout(timer);
  }
}

export const EMBEDDING_DIMENSION = 768;

export async function generateMultimodalEmbedding(params: {
  text?: string;
  media?: Array<{ mime_type: string; data: string }>;
}): Promise<number[]> {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error('Automated analysis service is not configured on this server.');
  }

  const contents: Array<string | { inlineData: { data: string; mimeType: string } }> = [];
  const cleanText = (params.text || '').trim().slice(0, 4000);
  if (cleanText) {
    contents.push(cleanText);
  }
  for (const m of (params.media || []).slice(0, 2)) {
    contents.push({
      inlineData: {
        data: m.data,
        mimeType: m.mime_type,
      },
    });
  }
  if (contents.length === 0) {
    return [];
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  try {
    const result = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents,
      config: {
        outputDimensionality: EMBEDDING_DIMENSION,
      },
    });

    const values = result.embeddings?.[0]?.values;
    if (!Array.isArray(values) || values.length === 0) {
      throw new Error('Empty vector embedding returned.');
    }

    // L2 normalize so dot product equals cosine similarity
    let normSq = 0;
    const sliced = values.slice(0, EMBEDDING_DIMENSION);
    for (const v of sliced) {
      normSq += v * v;
    }
    const norm = Math.sqrt(normSq) || 1;
    return sliced.map((v) => Math.round((v / norm) * 1_000_000) / 1_000_000);
  } catch (err: any) {
    const status = err?.status || err?.statusCode;
    if (status === 429) {
      throw new Error('Automated analysis rate limit reached. Please retry in a moment.');
    }
    throw new Error('Automated semantic indexing could not complete right now.');
  }
}

