import type { AiDetectionSignal, MetadataScanResult } from './types.ts';

const C2PA_MARKERS = ['c2pa', 'jumb', 'cabx', 'urn:c2pa', 'contentcredentials'];
const C2PA_AI_ASSERTIONS = [
  'trainedalgorithmicmedia',
  'compositewithtrainedalgorithmicmedia',
  'digital_source_type/trainedalgorithmicmedia',
  'algorithmicmedia',
];

const GENERATOR_SIGNATURES: Array<{ pattern: RegExp; name: string; weight: number }> = [
  { pattern: /\bmidjourney\b/i, name: 'Midjourney', weight: 78 },
  { pattern: /\bdall[- ]?e(?:\s*[23])?\b/i, name: 'DALL-E', weight: 78 },
  { pattern: /\bstable\s*diffusion\b|\bsdxl\b|\bautomatic1111\b/i, name: 'Stable Diffusion', weight: 78 },
  { pattern: /\bcomfyui\b/i, name: 'ComfyUI', weight: 76 },
  { pattern: /\badobe\s*firefly\b|\bfirefly\s*image\b/i, name: 'Adobe Firefly', weight: 78 },
  { pattern: /\bflux(?:\.1|\s*pro|\s*dev|\s*schnell)\b/i, name: 'Flux', weight: 72 },
  { pattern: /\bimagen\s*[234]?\b/i, name: 'Google Imagen', weight: 78 },
  { pattern: /\bsora\b(?=.*(?:openai|generated|video))/i, name: 'Sora', weight: 78 },
  { pattern: /\brunway\s*(?:gen[- ]?[234]|ml)\b/i, name: 'Runway', weight: 75 },
  { pattern: /\bkling\s*ai\b/i, name: 'Kling AI', weight: 75 },
  { pattern: /\bluma\s*dream\s*machine\b/i, name: 'Luma Dream Machine', weight: 74 },
  { pattern: /\bveo\s*[23]?\b(?=.*(?:google|deepmind|generated))/i, name: 'Google Veo', weight: 76 },
  { pattern: /\bpika\s*labs\b/i, name: 'Pika Labs', weight: 74 },
  { pattern: /\bideogram\b/i, name: 'Ideogram', weight: 74 },
  { pattern: /\bleonardo\.ai\b/i, name: 'Leonardo AI', weight: 74 },
  { pattern: /\bnovelai\b/i, name: 'NovelAI', weight: 76 },
  { pattern: /negative\s+prompt:\s*\S+/i, name: 'Stable Diffusion Prompt Metadata', weight: 72 },
  { pattern: /steps:\s*\d+,\s*sampler:\s*/i, name: 'Diffusion Generation Parameters', weight: 75 },
];

const CAMERA_MARKERS = [
  /\bcanon\s+eos\b/i,
  /\bnikon\s+(?:z|d)\d/i,
  /\bsony\s+(?:ilce|a7|alpha)\b/i,
  /\bfujifilm\s+x-/i,
  /\biphone\s+(?:1[0-9]|x|se|pro)\b/i,
  /\bpixel\s+[6-9]\b/i,
  /\bsamsung\s+sm-/i,
  /\bleica\b/i,
];

function extractPrintableAscii(buffer: Buffer, maxChars = 65_536): string {
  const limit = Math.min(buffer.length, maxChars);
  const chars: string[] = [];
  let run = '';
  for (let i = 0; i < limit; i++) {
    const b = buffer[i];
    if (b >= 32 && b <= 126) {
      run += String.fromCharCode(b);
    } else {
      if (run.length >= 4) {
        chars.push(run);
      }
      run = '';
    }
  }
  if (run.length >= 4) chars.push(run);
  return chars.join(' ');
}

function detectPngTextChunkPrompt(buffer: Buffer): boolean {
  // Check PNG magic bytes
  if (buffer.length < 8) return false;
  const isPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  if (!isPng) return false;
  const slice = buffer.subarray(0, Math.min(buffer.length, 262_144)).toString('latin1');
  return (
    slice.includes('tEXtparameters') ||
    slice.includes('iTXtparameters') ||
    slice.includes('tEXtprompt') ||
    slice.includes('tEXtworkflow') ||
    slice.includes('tEXtSoftware\u0000')
  );
}

/**
 * Pure TypeScript metadata / C2PA / EXIF / XMP / PNG chunk scanner.
 * Safe for Vercel Serverless Functions (zero native binaries).
 */
export function scanBufferMetadata(buffer: Buffer, mimeType = ''): MetadataScanResult {
  const signals: AiDetectionSignal[] = [];
  if (!buffer || buffer.length === 0) {
    return {
      hasC2pa: false,
      c2paAiClaim: false,
      detectedGenerator: '',
      signals,
      metadataSummary: { inspectedBytes: 0, mimeType },
    };
  }

  const head = buffer.subarray(0, Math.min(buffer.length, 262_144));
  const ascii = extractPrintableAscii(head, 131_072);
  const asciiLower = ascii.toLowerCase();

  let hasC2pa = false;
  let c2paAiClaim = false;
  let detectedGenerator = '';

  if (C2PA_MARKERS.some((marker) => asciiLower.includes(marker))) {
    hasC2pa = true;
    const matchedAiClaim = C2PA_AI_ASSERTIONS.find((claim) => asciiLower.includes(claim));
    if (matchedAiClaim) {
      c2paAiClaim = true;
      signals.push({
        source: 'c2pa',
        label: 'C2PA AI Content Credential',
        detail: `Embedded Content Credentials declare algorithmic/AI origin (${matchedAiClaim}).`,
        weight: 88,
      });
    } else {
      signals.push({
        source: 'c2pa',
        label: 'C2PA Content Credential Present',
        detail: 'File carries Content Credentials manifest (origin metadata detected).',
        weight: 10,
      });
    }
  }

  if (detectPngTextChunkPrompt(head)) {
    signals.push({
      source: 'metadata',
      label: 'PNG AI Workflow / Prompt Chunk',
      detail: 'PNG header contains generation parameter or prompt metadata chunks.',
      weight: 70,
    });
    if (!detectedGenerator) detectedGenerator = 'Diffusion / PNG Workflow';
  }

  for (const sig of GENERATOR_SIGNATURES) {
    if (sig.pattern.test(ascii)) {
      if (!detectedGenerator) detectedGenerator = sig.name;
      signals.push({
        source: 'metadata',
        label: `Generator Tag: ${sig.name}`,
        detail: `Embedded metadata references "${sig.name}".`,
        weight: sig.weight,
      });
      break;
    }
  }

  const hasCameraMake = CAMERA_MARKERS.some((re) => re.test(ascii));
  if (hasCameraMake) {
    signals.push({
      source: 'metadata',
      label: 'Camera / Device Metadata Found',
      detail: 'Header contains common physical camera or smartphone EXIF markers.',
      weight: -15,
    });
  }

  return {
    hasC2pa,
    c2paAiClaim,
    detectedGenerator,
    signals,
    metadataSummary: {
      inspectedBytes: head.length,
      mimeType,
      hasC2pa,
      c2paAiClaim,
      hasCameraMake,
      detectedGenerator: detectedGenerator || 'none',
    },
  };
}

