import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AI_MEDIA_SETTINGS,
  aggregateDetectionScores,
  decideReviewStatus,
  isRoleExemptFromAiGate,
  normalizeAiMediaSettings,
  sanitizeKeyframes,
  sanitizePreviewDataUrl,
  scanBufferMetadata,
} from '../src/server/ai-media/index.ts';

describe('AI media metadata scanner', () => {
  it('detects C2PA trainedAlgorithmicMedia claims', () => {
    const buf = Buffer.from('...jumb...c2pa...urn:c2pa...trainedAlgorithmicMedia...');
    const res = scanBufferMetadata(buf, 'image/jpeg');
    expect(res.hasC2pa).toBe(true);
    expect(res.c2paAiClaim).toBe(true);
    expect(res.signals.some((s) => s.source === 'c2pa' && s.weight >= 80)).toBe(true);
  });

  it('detects PNG generation parameter chunks', () => {
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const payload = Buffer.from('tEXtparameters\0masterpiece, steps: 30, sampler: Euler a');
    const res = scanBufferMetadata(Buffer.concat([pngMagic, payload]), 'image/png');
    expect(res.signals.some((s) => s.label.includes('PNG AI Workflow'))).toBe(true);
  });

  it('detects generator signatures like Midjourney', () => {
    const buf = Buffer.from('Exif...Software: Midjourney v6...');
    const res = scanBufferMetadata(buf, 'image/jpeg');
    expect(res.detectedGenerator).toBe('Midjourney');
    expect(res.signals.some((s) => s.label.includes('Midjourney'))).toBe(true);
  });

  it('recognizes camera metadata as a negative weight adjustment without false-positive AI claim', () => {
    const buf = Buffer.from('Exif...Canon EOS R5...captured photo');
    const res = scanBufferMetadata(buf, 'image/jpeg');
    expect(res.c2paAiClaim).toBe(false);
    expect(res.detectedGenerator).toBe('');
    expect(res.signals.some((s) => s.weight < 0)).toBe(true);
  });
});

describe('AI media policy & scoring', () => {
  it('applies tiered thresholds accurately', () => {
    const settings = { ...DEFAULT_AI_MEDIA_SETTINGS, borderlineThreshold: 50, autoRejectThreshold: 80 };
    expect(decideReviewStatus(25, 'authentic', settings)).toBe('auto_approved');
    expect(decideReviewStatus(49, 'suspicious', settings)).toBe('auto_approved');
    expect(decideReviewStatus(50, 'suspicious', settings)).toBe('pending_review');
    expect(decideReviewStatus(79, 'ai_generated', settings)).toBe('pending_review');
    expect(decideReviewStatus(80, 'ai_generated', settings)).toBe('auto_rejected');
    expect(decideReviewStatus(99, 'ai_generated', settings)).toBe('auto_rejected');
  });

  it('fails closed to pending_review on error', () => {
    expect(decideReviewStatus(0, 'error', DEFAULT_AI_MEDIA_SETTINGS)).toBe('pending_review');
  });

  it('aggregates C2PA AI claims at high confidence', () => {
    const res = aggregateDetectionScores({
      metadataSignals: [{ source: 'c2pa', label: 'C2PA AI', detail: '', weight: 88 }],
      c2paAiClaim: true,
      visualConfidence: 40,
      externalConfidence: null,
    });
    expect(res.confidence).toBeGreaterThanOrEqual(88);
    expect(res.verdict).toBe('ai_generated');
  });

  it('blends visual and external scores when both are present', () => {
    const res = aggregateDetectionScores({
      metadataSignals: [],
      c2paAiClaim: false,
      visualConfidence: 80,
      externalConfidence: 60,
    });
    expect(res.confidence).toBe(71);
    expect(res.verdict).toBe('suspicious');
  });

  it('exempts only admin and super_admin roles', () => {
    expect(isRoleExemptFromAiGate('admin')).toBe(true);
    expect(isRoleExemptFromAiGate('super_admin')).toBe(true);
    expect(isRoleExemptFromAiGate('moderator')).toBe(false);
    expect(isRoleExemptFromAiGate('user')).toBe(false);
    expect(isRoleExemptFromAiGate(undefined)).toBe(false);
  });

  it('normalizes settings enforcing autoRejectThreshold >= borderlineThreshold + 5', () => {
    const norm = normalizeAiMediaSettings({
      borderlineThreshold: 70,
      autoRejectThreshold: 50,
    });
    expect(norm.borderlineThreshold).toBe(70);
    expect(norm.autoRejectThreshold).toBe(75);
    expect(norm.enabled).toBe(true);
  });
});

describe('AI media input sanitizers', () => {
  it('accepts valid image data URLs and drops invalid ones', () => {
    const frames = sanitizeKeyframes([
      'data:image/jpeg;base64,AAAA',
      'data:text/html;base64,AAAA',
      'https://evil.example/x.jpg',
    ]);
    expect(frames).toHaveLength(1);
    expect(frames[0].mimeType).toBe('image/jpeg');
  });

  it('sanitizes preview data URLs', () => {
    expect(sanitizePreviewDataUrl('data:image/jpeg;base64,BBBB')).toBe('data:image/jpeg;base64,BBBB');
    expect(sanitizePreviewDataUrl('javascript:alert(1)')).toBe('');
  });
});

