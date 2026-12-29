export type AiMediaVerdict = 'authentic' | 'suspicious' | 'ai_generated' | 'error';

export type AiMediaReviewStatus =
  | 'auto_approved'
  | 'pending_review'
  | 'auto_rejected'
  | 'appealed'
  | 'approved'
  | 'rejected';

export type AiMediaProviderType = 'hybrid' | 'metadata_only' | 'gemini' | 'external';
export type ExternalDetectorProvider = 'none' | 'sightengine' | 'hive';

export interface AiDetectionSignal {
  source: 'metadata' | 'c2pa' | 'visual' | 'external';
  label: string;
  detail: string;
  weight: number; // positive increases AI likelihood (0..100), negative supports authentic
}

export interface MetadataScanResult {
  hasC2pa: boolean;
  c2paAiClaim: boolean;
  detectedGenerator: string;
  signals: AiDetectionSignal[];
  metadataSummary: Record<string, string | boolean | number>;
}

export interface VisualModelResult {
  verdict: Exclude<AiMediaVerdict, 'error'>;
  confidence: number; // 0..100
  generatorGuess: string;
  signals: AiDetectionSignal[];
  summary: string;
}

export interface AiMediaPolicySettings {
  enabled: boolean;
  borderlineThreshold: number; // 0..99 (default 50)
  autoRejectThreshold: number; // 1..100 (default 80)
  inspectMetadataC2pa: boolean;
  inspectVisualModel: boolean;
  externalProvider: ExternalDetectorProvider;
  updatedAt: string;
}

export interface AiScanOutcome {
  scanId: number | null;
  verdict: AiMediaVerdict;
  confidence: number; // 0..100
  provider: AiMediaProviderType;
  signals: AiDetectionSignal[];
  metadataSummary: Record<string, string | boolean | number>;
  summary: string;
  framesAnalyzed: number;
  reviewStatus: AiMediaReviewStatus;
  r2Deleted: boolean;
}

export interface KeyframeInput {
  mimeType: string;
  data: string; // base64 without data: prefix
}

