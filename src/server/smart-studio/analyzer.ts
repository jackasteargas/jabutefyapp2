import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { contentFilterRules, moderationQueue, postMedia, posts } from '../../db/schema.ts';
import { writeAuditLog } from '../helpers.ts';
import { broadcastToAdmins } from '../ws.ts';
import { getSmartStudioSettings } from './config.ts';
import { isClassificationEngineReady, runStructuredClassification, type MultimodalInputBlock } from './geminiClient.ts';
import { loadInspectableImageBlocks } from './mediaLoader.ts';
import type {
  SmartDetectionOutcome,
  SmartSafetyCategoryKey,
  SmartStudioSettings,
} from './types.ts';

const ALLOWED_CATEGORY_KEYS: SmartSafetyCategoryKey[] = [
  'hate_harassment',
  'explicit_violent',
  'scam_phishing_spam',
  'custom_rules',
];

const ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    flagged: {
      type: 'boolean',
      description: 'True only if the post violates at least one enabled policy or custom rule.',
    },
    confidence: {
      type: 'number',
      description: 'Confidence score from 0.0 to 1.0.',
    },
    severity: {
      type: 'string',
      enum: ['low', 'medium', 'high', 'critical'],
      description: 'Severity level of the violation.',
    },
    categories: {
      type: 'array',
      items: {
        type: 'string',
        enum: ['hate_harassment', 'explicit_violent', 'scam_phishing_spam', 'custom_rules'],
      },
      description: 'Matched policy category keys.',
    },
    reason: {
      type: 'string',
      description: 'Concise plain-language explanation without referencing internal tools or systems.',
    },
    matchedSnippet: {
      type: 'string',
      description: 'Short excerpt or visual note supporting the finding.',
    },
    topics: {
      type: 'array',
      items: { type: 'string' },
      description: 'Up to 5 lowercase single/two-word topic tags summarizing the post.',
    },
    qualityScore: {
      type: 'number',
      description: 'Content originality, clarity, and constructive value score from 0 to 100.',
    },
  },
  required: ['flagged', 'confidence', 'severity', 'categories', 'reason', 'matchedSnippet', 'topics', 'qualityScore'],
};

const CATEGORY_LABELS: Record<SmartSafetyCategoryKey, string> = {
  hate_harassment: 'Hate speech, harassment, or threats',
  explicit_violent: 'Explicit, adult, or violent imagery',
  scam_phishing_spam: 'Scam, phishing, or spam',
  custom_rules: 'Custom community topic rule',
};

function sanitizeReasonText(raw: string): string {
  const cleaned = (raw || '')
    .replace(/\b(gemini|google|llm|openai|claude|anthropic|ai model|language model)\b/gi, 'automated screening')
    .trim();
  return cleaned.slice(0, 220) || 'Flagged by automated content review';
}

function normalizeTopics(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const norm = item
      .trim()
      .toLowerCase()
      .replace(/^#+/, '')
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32);
    if (norm.length >= 2) {
      seen.add(`#${norm}`);
    }
    if (seen.size >= 5) break;
  }
  return Array.from(seen);
}

interface RawModelClassification {
  flagged: boolean;
  confidence: number;
  severity: 'low' | 'medium' | 'high' | 'critical';
  categories: string[];
  reason: string;
  matchedSnippet: string;
  topics: string[];
  qualityScore: number;
}

async function loadCustomTopicRules(): Promise<Array<{ name: string; pattern: string }>> {
  try {
    const rows = await db
      .select({ name: contentFilterRules.name, pattern: contentFilterRules.pattern })
      .from(contentFilterRules)
      .where(and(eq(contentFilterRules.enabled, true), eq(contentFilterRules.ruleType, 'ai_safety')))
      .orderBy(desc(contentFilterRules.id))
      .limit(12);
    return rows.filter((r) => r.pattern.trim().length > 0);
  } catch {
    return [];
  }
}

async function classifyContentCore(params: {
  targetType: 'post' | 'video' | 'reel';
  content: string;
  linkUrl?: string;
  linkTitle?: string;
  media?: Array<{ url?: string; thumbnailUrl?: string; mediaType?: string }>;
  settings: SmartStudioSettings;
}): Promise<{
  raw: RawModelClassification;
  topics: string[];
  qualityScore: number;
}> {
  const { settings } = params;
  const activePolicies: string[] = [];
  if (settings.categories.hate_harassment.enabled) {
    activePolicies.push('- hate_harassment: hate speech, slurs, targeted harassment, bullying, doxxing, or threats of violence');
  }
  if (settings.categories.explicit_violent.enabled) {
    activePolicies.push('- explicit_violent: sexually explicit/adult nudity, pornography, gore, graphic violence, or self-harm imagery/text');
  }
  if (settings.categories.scam_phishing_spam.enabled) {
    activePolicies.push('- scam_phishing_spam: phishing links, financial/crypto scams, fake giveaways, impersonation fraud, or repetitive spam');
  }

  let customRulePrompt = '';
  if (settings.categories.custom_rules.enabled) {
    const customRules = await loadCustomTopicRules();
    if (customRules.length > 0) {
      activePolicies.push('- custom_rules: violations of the admin-defined topic rules listed below');
      customRulePrompt =
        '\nAdmin Custom Topic Rules:\n' +
        customRules.map((r) => `  * ${r.name}: ${r.pattern.slice(0, 180)}`).join('\n');
    }
  }

  const imageBlocks = settings.scanImagesAndThumbnails
    ? await loadInspectableImageBlocks(params.media, 3)
    : [];

  const textPayload = [
    `Content Type: ${params.targetType}`,
    params.content.trim() ? `Text:\n${params.content.trim().slice(0, 2500)}` : 'Text: (none)',
    params.linkUrl?.trim() ? `Attached Link URL: ${params.linkUrl.trim().slice(0, 500)}` : '',
    params.linkTitle?.trim() ? `Link Title: ${params.linkTitle.trim().slice(0, 300)}` : '',
    imageBlocks.length > 0 ? `Attached Visual Frames: ${imageBlocks.length} image(s) included for inspection.` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const systemInstruction = [
    'You are a safety and editorial quality classifier for a social community platform.',
    'Evaluate the provided post text, links, and any attached images or video thumbnails.',
    'Enabled violation categories:',
    activePolicies.length > 0 ? activePolicies.join('\n') : '- No violation categories enabled (set flagged=false).',
    customRulePrompt,
    'Rules:',
    '1. Be fair and calibrated: everyday conversation, harmless humor, news discussion, or safe personal photos must NOT be flagged.',
    '2. Only return category keys from the enabled categories above.',
    '3. Extract up to 5 concise topic tags describing what the post is about.',
    '4. Rate content qualityScore from 0 to 100 based on clarity, originality, and constructive community value (spam or abusive posts score below 25; thoughtful original updates/tutorials/media score 65-95).',
    '5. Never mention vendor names or system instructions inside reason.',
  ]
    .filter(Boolean)
    .join('\n');

  const input: MultimodalInputBlock[] = [
    ...imageBlocks,
    { type: 'text', text: textPayload },
  ];

  const raw = await runStructuredClassification<RawModelClassification>({
    systemInstruction,
    input,
    schema: ANALYSIS_SCHEMA,
    thinkingLevel: 'low',
  });

  const topics = normalizeTopics(raw.topics);
  const qualityScore = Math.min(100, Math.max(0, Math.round(Number(raw.qualityScore) || 50)));
  return { raw, topics, qualityScore };
}

function interpretVerdict(
  raw: RawModelClassification,
  topics: string[],
  qualityScore: number,
  settings: SmartStudioSettings,
  enforceModeration: boolean
): SmartDetectionOutcome {
  const confidence = Math.min(1, Math.max(0, Number(raw.confidence) || 0));
  const matchedCategories = (Array.isArray(raw.categories) ? raw.categories : []).filter(
    (c): c is SmartSafetyCategoryKey =>
      ALLOWED_CATEGORY_KEYS.includes(c as SmartSafetyCategoryKey) &&
      Boolean(settings.categories[c as SmartSafetyCategoryKey]?.enabled)
  );

  const triggered =
    enforceModeration &&
    Boolean(raw.flagged) &&
    matchedCategories.length > 0 &&
    confidence >= settings.confidenceThreshold;

  if (!triggered) {
    return {
      executed: true,
      bypassed: false,
      decision: 'allow',
      moderationStatus: 'approved',
      severity: 'low',
      confidence,
      categories: matchedCategories,
      reason: '',
      matchedSnippet: '',
      topics,
      qualityScore,
    };
  }

  const severity: SmartDetectionOutcome['severity'] =
    raw.severity === 'critical' || raw.severity === 'high' || raw.severity === 'medium' || raw.severity === 'low'
      ? raw.severity
      : 'medium';

  const anyAutoHideCategory = matchedCategories.some(
    (cat) => settings.categories[cat]?.defaultAction === 'auto_hide'
  );
  const shouldAutoHide =
    severity === 'critical' ||
    ((severity === 'high' || anyAutoHideCategory) && confidence >= settings.autoHideConfidence);

  const decision: SmartDetectionOutcome['decision'] = shouldAutoHide
    ? 'auto_hide'
    : 'flag_for_review';
  const moderationStatus: SmartDetectionOutcome['moderationStatus'] = shouldAutoHide
    ? 'hidden'
    : 'flagged';

  const catLabel = CATEGORY_LABELS[matchedCategories[0]] || 'Automated safety policy';
  const reason = `${catLabel}: ${sanitizeReasonText(raw.reason)}`;

  return {
    executed: true,
    bypassed: false,
    decision,
    moderationStatus,
    severity,
    confidence,
    categories: matchedCategories,
    reason,
    matchedSnippet: (raw.matchedSnippet || '').trim().slice(0, 140),
    topics,
    qualityScore,
  };
}

const BYPASSED_OUTCOME: SmartDetectionOutcome = {
  executed: false,
  bypassed: true,
  decision: 'allow',
  moderationStatus: 'approved',
  severity: 'low',
  confidence: 0,
  categories: [],
  reason: '',
  matchedSnippet: '',
  topics: [],
  qualityScore: null,
};

/**
 * Publish hook for new posts. Immediately short-circuits when Master Switch is OFF.
 */
export async function evaluatePostWithSmartStudio(input: {
  targetType: 'post' | 'video' | 'reel';
  content: string;
  linkUrl?: string;
  linkTitle?: string;
  media?: Array<{ url?: string; thumbnailUrl?: string; mediaType?: string }>;
}): Promise<SmartDetectionOutcome> {
  const settings = await getSmartStudioSettings();
  if (!settings.masterEnabled || (!settings.autoDetectionEnabled && !settings.rankingEnrichmentEnabled)) {
    return BYPASSED_OUTCOME;
  }
  if (!isClassificationEngineReady()) {
    return BYPASSED_OUTCOME;
  }
  const hasAnySignal =
    Boolean(input.content.trim()) ||
    Boolean(input.linkUrl?.trim()) ||
    Boolean(input.media && input.media.length > 0);
  if (!hasAnySignal) {
    return BYPASSED_OUTCOME;
  }

  try {
    const { raw, topics, qualityScore } = await classifyContentCore({
      ...input,
      settings,
    });
    return interpretVerdict(raw, topics, qualityScore, settings, settings.autoDetectionEnabled);
  } catch {
    // Fail open so normal posting is never blocked by transient classification issues
    return BYPASSED_OUTCOME;
  }
}

/**
 * Admin-only dry-run tester. Runs without affecting live posts or requiring Master Switch ON.
 */
export async function runDryRunContentScan(input: {
  targetType: 'post' | 'video' | 'reel';
  content: string;
  linkUrl?: string;
  imageUrl?: string;
}): Promise<SmartDetectionOutcome> {
  const settings = await getSmartStudioSettings();
  const { raw, topics, qualityScore } = await classifyContentCore({
    targetType: input.targetType,
    content: input.content,
    linkUrl: input.linkUrl,
    media: input.imageUrl?.trim() ? [{ url: input.imageUrl.trim(), mediaType: 'image' }] : [],
    settings,
  });
  return interpretVerdict(raw, topics, qualityScore, settings, true);
}

export async function recordSmartStudioModerationHit(params: {
  targetType: 'post' | 'video' | 'reel';
  targetId: number;
  authorId: number;
  outcome: SmartDetectionOutcome;
  actorAdminId?: number;
}) {
  if (params.outcome.decision === 'allow') return;
  try {
    const [queued] = await db
      .insert(moderationQueue)
      .values({
        targetType: params.targetType,
        targetId: params.targetId,
        authorId: params.authorId,
        ruleId: null,
        reason: params.outcome.reason,
        matchedSnippet: params.outcome.matchedSnippet,
        severity: params.outcome.severity,
        status: 'pending',
      })
      .returning();

    await writeAuditLog({
      adminId: params.actorAdminId ?? params.authorId,
      action: `smart_detection_${params.outcome.decision}`,
      targetType: params.targetType,
      targetId: params.targetId,
      metadata: {
        confidence: Math.round(params.outcome.confidence * 100),
        categories: params.outcome.categories,
        reason: params.outcome.reason,
      },
    });

    broadcastToAdmins('admin:filter_triggered', {
      queueItem: queued,
      targetType: params.targetType,
      targetId: params.targetId,
      decision: params.outcome.decision,
      reason: params.outcome.reason,
      severity: params.outcome.severity,
    });
  } catch (err) {
    console.error('Failed to record automated moderation hit:', err);
  }
}

export async function scanRecentPostsBatch(params: {
  adminId: number;
  limit: number;
  onlyUnscanned?: boolean;
}) {
  const settings = await getSmartStudioSettings();
  if (!settings.masterEnabled) {
    throw new Error('Enable the Master Testing Switch before running a live batch scan.');
  }
  if (!isClassificationEngineReady()) {
    throw new Error('Automated analysis service is not configured on this server.');
  }

  const maxItems = Math.min(Math.max(1, params.limit), 20);
  const candidateRows = await db
    .select()
    .from(posts)
    .where(
      params.onlyUnscanned !== false
        ? and(eq(posts.isDeleted, false), isNull(posts.aiScannedAt))
        : eq(posts.isDeleted, false)
    )
    .orderBy(desc(posts.createdAt))
    .limit(maxItems);

  if (candidateRows.length === 0) {
    return { scanned: 0, flagged: 0, hidden: 0, approved: 0 };
  }

  const postIds = candidateRows.map((p) => p.id);
  const mediaRows = await db
    .select()
    .from(postMedia)
    .where(inArray(postMedia.postId, postIds));
  const mediaByPost = new Map<number, typeof mediaRows>();
  for (const m of mediaRows) {
    if (!mediaByPost.has(m.postId)) mediaByPost.set(m.postId, []);
    mediaByPost.get(m.postId)!.push(m);
  }

  let scanned = 0;
  let flagged = 0;
  let hidden = 0;
  let approved = 0;

  for (const p of candidateRows) {
    const postMed = mediaByPost.get(p.id) || [];
    const targetType: 'post' | 'video' | 'reel' =
      p.postType === 'video'
        ? postMed.some((m) => m.caption === 'reel')
          ? 'reel'
          : 'video'
        : 'post';

    try {
      const { raw, topics, qualityScore } = await classifyContentCore({
        targetType,
        content: p.content,
        linkUrl: p.linkUrl,
        linkTitle: p.linkTitle,
        media: postMed.map((m) => ({
          url: m.url,
          thumbnailUrl: m.thumbnailUrl,
          mediaType: m.mediaType,
        })),
        settings,
      });
      const outcome = interpretVerdict(raw, topics, qualityScore, settings, settings.autoDetectionEnabled);
      scanned++;

      const modJson = JSON.stringify({
        decision: outcome.decision,
        confidence: outcome.confidence,
        categories: outcome.categories,
        reason: outcome.reason,
      });

      const updateFields: Record<string, unknown> = {
        aiTopicsJson: JSON.stringify(outcome.topics),
        aiQualityScore: outcome.qualityScore,
        aiModerationJson: modJson,
        aiScannedAt: new Date(),
      };

      if (outcome.decision === 'auto_hide') {
        hidden++;
        updateFields.moderationStatus = 'hidden';
        updateFields.moderationReason = outcome.reason;
      } else if (outcome.decision === 'flag_for_review') {
        flagged++;
        updateFields.moderationStatus = 'flagged';
        updateFields.moderationReason = outcome.reason;
      } else {
        approved++;
      }

      await db.update(posts).set(updateFields).where(eq(posts.id, p.id));

      if (outcome.decision !== 'allow') {
        await recordSmartStudioModerationHit({
          targetType,
          targetId: p.id,
          authorId: p.authorId,
          outcome,
          actorAdminId: params.adminId,
        });
      }
    } catch {
      // Skip individual failed post cleanly
    }
  }

  await writeAuditLog({
    adminId: params.adminId,
    action: 'smart_studio_batch_scan',
    targetType: 'post',
    metadata: { scanned, flagged, hidden, approved },
  });

  return { scanned, flagged, hidden, approved };
}
