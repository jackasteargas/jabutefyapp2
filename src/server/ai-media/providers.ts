import {
  isClassificationEngineReady,
  runStructuredClassification,
  type MultimodalInputBlock,
} from '../smart-studio/geminiClient.ts';
import type {
  AiDetectionSignal,
  ExternalDetectorProvider,
  KeyframeInput,
  VisualModelResult,
} from './types.ts';

const FORENSIC_SCHEMA = {
  type: 'object',
  properties: {
    verdict: {
      type: 'string',
      enum: ['authentic', 'suspicious', 'ai_generated'],
      description: 'Best judgment on whether the media is real or AI-generated.',
    },
    confidence: {
      type: 'number',
      description: 'Likelihood score from 0 (definitely real camera/human) to 100 (definitely AI-generated).',
    },
    generatorGuess: {
      type: 'string',
      description: 'Suspected generator family if AI-generated, otherwise empty string.',
    },
    signals: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          detail: { type: 'string' },
          weight: { type: 'number' },
        },
        required: ['label', 'detail', 'weight'],
      },
      description: 'Up to 5 concise visual clues supporting the score.',
    },
    summary: {
      type: 'string',
      description: 'One-sentence neutral explanation without naming internal providers.',
    },
  },
  required: ['verdict', 'confidence', 'generatorGuess', 'signals', 'summary'],
};

function sanitizeSummary(raw: string): string {
  return (raw || '')
    .replace(/\b(gemini|google|llm|openai|claude|anthropic)\b/gi, 'visual detector')
    .trim()
    .slice(0, 240);
}

export async function runGeminiVisualDetection(params: {
  mediaKind: 'image' | 'video';
  frames: KeyframeInput[];
  metadataHint?: string;
}): Promise<VisualModelResult> {
  if (!isClassificationEngineReady()) {
    throw new Error('Visual analysis engine is not configured.');
  }
  if (!params.frames || params.frames.length === 0) {
    throw new Error('No inspectable image or video frames provided.');
  }

  const imageBlocks: MultimodalInputBlock[] = params.frames.slice(0, 4).map((frame) => ({
    type: 'image',
    mime_type: frame.mimeType || 'image/jpeg',
    data: frame.data,
  }));

  const contextNote =
    params.mediaKind === 'video'
      ? `Inspect these ${imageBlocks.length} keyframes extracted from a user-uploaded video for AI synthesis / deepfake artifacts (frame-to-frame morphing, flickering edges, inconsistent lighting or background geometry, waxy skin, unnatural hands/teeth/text).`
      : 'Inspect this user-uploaded image for AI generation / synthetic media artifacts (anatomy/hands/eyes/teeth anomalies, garbled text, overly smooth waxy textures, impossible lighting/shadows, repeating background patterns, diffusion sheen).';

  const systemInstruction = [
    'You are a forensic media authenticity detector for a social platform.',
    'Estimate the probability (0 to 100) that the visual media was generated or heavily synthesized by AI.',
    'Scoring calibration:',
    '- 0-35: Clearly real photograph, normal phone camera footage, screenshot, or hand-made graphic/meme.',
    '- 36-65: Uncertain / heavily filtered / heavily compressed / mixed evidence.',
    '- 66-85: Strong signs of AI generation or deepfake synthesis.',
    '- 86-100: Unmistakably AI-generated imagery or video.',
    'Do NOT falsely flag normal beauty filters, JPEG compression, or real memes as high-confidence AI unless unmistakable synthesis artifacts exist.',
    'Never mention vendor or model names in summary or signals.',
  ].join('\n');

  const raw = await runStructuredClassification<{
    verdict: 'authentic' | 'suspicious' | 'ai_generated';
    confidence: number;
    generatorGuess: string;
    signals: Array<{ label: string; detail: string; weight: number }>;
    summary: string;
  }>({
    systemInstruction,
    input: [
      ...imageBlocks,
      {
        type: 'text',
        text: [
          contextNote,
          params.metadataHint ? `Metadata hint: ${params.metadataHint}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      },
    ],
    schema: FORENSIC_SCHEMA,
    thinkingLevel: 'low',
  });

  const confidence = Math.min(100, Math.max(0, Math.round(Number(raw.confidence) || 0)));
  const verdict: Exclude<VisualModelResult['verdict'], 'error'> =
    confidence >= 75
      ? 'ai_generated'
      : confidence >= 45
        ? 'suspicious'
        : 'authentic';

  const signals: AiDetectionSignal[] = (Array.isArray(raw.signals) ? raw.signals : [])
    .slice(0, 5)
    .map((s) => ({
      source: 'visual' as const,
      label: sanitizeSummary(s.label || 'Visual Clue').slice(0, 80),
      detail: sanitizeSummary(s.detail || '').slice(0, 180),
      weight: Math.min(100, Math.max(-50, Math.round(Number(s.weight) || 0))),
    }));

  return {
    verdict,
    confidence,
    generatorGuess: sanitizeSummary(raw.generatorGuess || '').slice(0, 60),
    signals,
    summary: sanitizeSummary(raw.summary || 'Automated visual inspection completed.'),
  };
}

/**
 * Pluggable external AI-detection provider adapter (Sightengine / Hive).
 * Returns null if provider is 'none' or credentials are not set.
 */
export async function runExternalAiDetection(params: {
  provider: ExternalDetectorProvider;
  mediaKind: 'image' | 'video';
  mediaUrl?: string;
}): Promise<{ confidence: number; signals: AiDetectionSignal[]; summary: string } | null> {
  if (params.provider === 'none' || !params.mediaUrl) return null;

  if (params.provider === 'sightengine') {
    const apiUser = (process.env.SIGHTENGINE_API_USER || '').trim();
    const apiSecret = (process.env.SIGHTENGINE_API_SECRET || '').trim();
    if (!apiUser || !apiSecret) return null;

    const url = new URL('https://api.sightengine.com/1.0/check.json');
    url.searchParams.set('models', 'genai');
    url.searchParams.set('api_user', apiUser);
    url.searchParams.set('api_secret', apiSecret);
    url.searchParams.set('url', params.mediaUrl);

    const resp = await fetch(url.toString(), { signal: AbortSignal.timeout(12_000) });
    if (!resp.ok) return null;
    const data: any = await resp.json();
    const score = Math.round(Math.min(1, Math.max(0, Number(data?.type?.ai_generated) || 0)) * 100);
    return {
      confidence: score,
      signals: [
        {
          source: 'external',
          label: 'Sightengine GenAI Score',
          detail: `External classifier reported ${score}% likelihood of AI generation.`,
          weight: score,
        },
      ],
      summary: `External detector (Sightengine) scored ${score}%.`,
    };
  }

  if (params.provider === 'hive') {
    const apiKey = (process.env.HIVE_AI_API_KEY || '').trim();
    if (!apiKey) return null;

    const resp = await fetch('https://api.thehive.ai/api/v2/task/sync', {
      method: 'POST',
      headers: {
        Authorization: `Token ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ url: params.mediaUrl }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) return null;
    const data: any = await resp.json();
    const classes: Array<{ class: string; score: number }> =
      data?.status?.[0]?.response?.output?.[0]?.classes || [];
    const aiClass = classes.find((c) => c.class === 'ai_generated');
    const score = Math.round(Math.min(1, Math.max(0, Number(aiClass?.score) || 0)) * 100);
    return {
      confidence: score,
      signals: [
        {
          source: 'external',
          label: 'Hive AI-Generated Score',
          detail: `External classifier reported ${score}% likelihood of AI generation.`,
          weight: score,
        },
      ],
      summary: `External detector (Hive) scored ${score}%.`,
    };
  }

  return null;
}

