import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured, pool } from '../../db/index.ts';
import { postMedia, posts } from '../../db/schema.ts';
import { writeAuditLog } from '../helpers.ts';
import { getSmartStudioSettings } from './config.ts';
import {
  EMBEDDING_DIMENSION,
  generateMultimodalEmbedding,
  isClassificationEngineReady,
} from './geminiClient.ts';
import { loadInspectableImageBlocks } from './mediaLoader.ts';

let schemaInitPromise: Promise<void> | null = null;
let hasNativePgVector = false;

async function initVectorSchema(): Promise<void> {
  if (!isDatabaseConfigured) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS smart_studio_post_vectors (
      post_id integer PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
      embedding_json text NOT NULL DEFAULT '[]',
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  try {
    await pool.query(`CREATE EXTENSION IF NOT EXISTS vector;`);
    await pool.query(`
      ALTER TABLE smart_studio_post_vectors
        ADD COLUMN IF NOT EXISTS embedding_vec vector(${EMBEDDING_DIMENSION});
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS smart_studio_post_vectors_hnsw_idx
        ON smart_studio_post_vectors
        USING hnsw (embedding_vec vector_cosine_ops);
    `);
    hasNativePgVector = true;
  } catch {
    // Graceful fallback when database host restricts extension creation
    hasNativePgVector = false;
  }
}

export async function ensureVectorSchema(): Promise<void> {
  if (!isDatabaseConfigured) return;
  if (!schemaInitPromise) {
    schemaInitPromise = initVectorSchema().catch((err) => {
      schemaInitPromise = null;
      console.warn('Vector storage setup deferred:', (err as Error)?.message || err);
    });
  }
  await schemaInitPromise;
}

function formatPgVectorLiteral(vec: number[]): string {
  const safe = vec.map((v) => (Number.isFinite(v) ? v : 0));
  return `[${safe.join(',')}]`;
}

function l2Normalize(vec: number[]): number[] {
  let sumSq = 0;
  for (const v of vec) sumSq += v * v;
  const norm = Math.sqrt(sumSq);
  if (norm <= 1e-9) return vec;
  return vec.map((v) => v / norm);
}

function dotProduct(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += a[i] * b[i];
  }
  return sum;
}

export async function indexPostVector(params: {
  postId: number;
  content: string;
  linkTitle?: string;
  linkUrl?: string;
  media?: Array<{ url?: string; thumbnailUrl?: string; mediaType?: string }>;
}): Promise<boolean> {
  if (!isDatabaseConfigured || !isClassificationEngineReady()) return false;

  const textParts = [
    params.content.trim(),
    params.linkTitle?.trim() ? `Link title: ${params.linkTitle.trim()}` : '',
    params.linkUrl?.trim() ? `Reference: ${params.linkUrl.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 3500);

  const imageBlocks = await loadInspectableImageBlocks(params.media, 2);
  const mediaInputs = imageBlocks
    .filter((b): b is { type: 'image'; mime_type: string; data: string } => b.type === 'image')
    .map((b) => ({ mime_type: b.mime_type, data: b.data }));

  if (!textParts && mediaInputs.length === 0) {
    return false;
  }

  const embedding = await generateMultimodalEmbedding({
    text: textParts,
    media: mediaInputs,
  });
  if (embedding.length !== EMBEDDING_DIMENSION) {
    return false;
  }

  await ensureVectorSchema();
  const jsonStr = JSON.stringify(embedding);

  if (hasNativePgVector) {
    const vecLiteral = formatPgVectorLiteral(embedding);
    await pool.query(
      `
        INSERT INTO smart_studio_post_vectors (post_id, embedding_json, embedding_vec, updated_at)
        VALUES ($1, $2, $3::vector, now())
        ON CONFLICT (post_id) DO UPDATE
          SET embedding_json = EXCLUDED.embedding_json,
              embedding_vec = EXCLUDED.embedding_vec,
              updated_at = now();
      `,
      [params.postId, jsonStr, vecLiteral]
    );
  } else {
    await pool.query(
      `
        INSERT INTO smart_studio_post_vectors (post_id, embedding_json, updated_at)
        VALUES ($1, $2, now())
        ON CONFLICT (post_id) DO UPDATE
          SET embedding_json = EXCLUDED.embedding_json,
              updated_at = now();
      `,
      [params.postId, jsonStr]
    );
  }

  return true;
}

/**
 * Publish hook: indexes post text & visuals only when Master Switch + Semantic Matching are ON.
 */
export async function maybeIndexNewPostVector(params: {
  postId: number;
  content: string;
  linkTitle?: string;
  linkUrl?: string;
  media?: Array<{ url?: string; thumbnailUrl?: string; mediaType?: string }>;
}): Promise<void> {
  try {
    const settings = await getSmartStudioSettings();
    if (!settings.masterEnabled || !settings.vectorSearchEnabled) return;
    await indexPostVector(params);
  } catch {
    // Non-fatal background enrichment
  }
}

/**
 * Computes semantic cosine similarity [0..1] between a viewer's recent interacted posts
 * and candidate feed/video posts. Short-circuits immediately if disabled.
 */
export async function loadViewerSemanticScores(
  viewerId: number | null | undefined,
  candidatePostIds: number[]
): Promise<Map<number, number>> {
  const result = new Map<number, number>();
  if (!viewerId || candidatePostIds.length === 0 || !isDatabaseConfigured) {
    return result;
  }

  try {
    await ensureVectorSchema();

    const interactedRes = await pool.query<{ post_id: number }>(
      `
        SELECT post_id FROM (
          SELECT post_id, created_at AS ts FROM post_reactions WHERE user_id = $1
          UNION ALL
          SELECT post_id, created_at AS ts FROM comments WHERE author_id = $1 AND is_deleted = false
          UNION ALL
          SELECT post_id, created_at AS ts FROM saved_posts WHERE user_id = $1
          UNION ALL
          SELECT post_id, watched_at AS ts FROM video_watch_history WHERE user_id = $1
        ) activity
        ORDER BY ts DESC
        LIMIT 30;
      `,
      [viewerId]
    );

    const interactedIds = Array.from(
      new Set(interactedRes.rows.map((r) => Number(r.post_id)).filter((id) => id > 0))
    ).slice(0, 15);

    if (interactedIds.length === 0) {
      return result;
    }

    const tasteRows = await pool.query<{ embedding_json: string }>(
      `
        SELECT embedding_json
        FROM smart_studio_post_vectors
        WHERE post_id = ANY($1::int[])
      `,
      [interactedIds]
    );

    const tasteVectors: number[][] = [];
    for (const row of tasteRows.rows) {
      try {
        const parsed = JSON.parse(row.embedding_json || '[]');
        if (Array.isArray(parsed) && parsed.length === EMBEDDING_DIMENSION) {
          tasteVectors.push(parsed);
        }
      } catch {
        // Ignore malformed row
      }
    }

    if (tasteVectors.length === 0) {
      return result;
    }

    const centroid = new Array<number>(EMBEDDING_DIMENSION).fill(0);
    for (const vec of tasteVectors) {
      for (let i = 0; i < EMBEDDING_DIMENSION; i++) {
        centroid[i] += vec[i] || 0;
      }
    }
    const normalizedViewerVec = l2Normalize(centroid);

    if (hasNativePgVector) {
      const vecLiteral = formatPgVectorLiteral(normalizedViewerVec);
      const simRes = await pool.query<{ post_id: number; similarity: number }>(
        `
          SELECT post_id,
                 GREATEST(0.0, 1.0 - (embedding_vec <=> $1::vector)) AS similarity
          FROM smart_studio_post_vectors
          WHERE post_id = ANY($2::int[])
            AND embedding_vec IS NOT NULL
        `,
        [vecLiteral, candidatePostIds]
      );
      for (const row of simRes.rows) {
        const sim = Number(row.similarity);
        if (Number.isFinite(sim)) {
          result.set(Number(row.post_id), Math.min(1, Math.max(0, sim)));
        }
      }
    } else {
      const candRes = await pool.query<{ post_id: number; embedding_json: string }>(
        `
          SELECT post_id, embedding_json
          FROM smart_studio_post_vectors
          WHERE post_id = ANY($1::int[])
        `,
        [candidatePostIds]
      );
      for (const row of candRes.rows) {
        try {
          const vec = JSON.parse(row.embedding_json || '[]');
          if (Array.isArray(vec) && vec.length === EMBEDDING_DIMENSION) {
            const sim = Math.max(0, Math.min(1, dotProduct(normalizedViewerVec, vec)));
            result.set(Number(row.post_id), sim);
          }
        } catch {
          // Skip invalid entry
        }
      }
    }
  } catch {
    // Non-fatal semantic fallback
  }

  return result;
}

export async function getVectorIndexStats(): Promise<{
  indexedPosts: number;
  totalPosts: number;
  nativeVectorReady: boolean;
}> {
  if (!isDatabaseConfigured) {
    return { indexedPosts: 0, totalPosts: 0, nativeVectorReady: false };
  }
  try {
    await ensureVectorSchema();
    const [totalRow, indexedRes] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(posts)
        .where(eq(posts.isDeleted, false)),
      pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM smart_studio_post_vectors`
      ),
    ]);
    return {
      indexedPosts: indexedRes.rows[0]?.count ?? 0,
      totalPosts: totalRow[0]?.count ?? 0,
      nativeVectorReady: hasNativePgVector,
    };
  } catch {
    return { indexedPosts: 0, totalPosts: 0, nativeVectorReady: false };
  }
}

export async function indexRecentPostsVectorsBatch(params: {
  adminId: number;
  limit: number;
}): Promise<{ indexed: number; skipped: number; stats: Awaited<ReturnType<typeof getVectorIndexStats>> }> {
  const settings = await getSmartStudioSettings();
  if (!settings.masterEnabled) {
    throw new Error('Enable the Master Testing Switch before indexing posts.');
  }
  if (!isClassificationEngineReady()) {
    throw new Error('Automated indexing service is not configured on this server.');
  }

  await ensureVectorSchema();
  const maxItems = Math.min(Math.max(1, params.limit), 15);

  const unindexedRes = await pool.query<{
    id: number;
    content: string;
    link_title: string;
    link_url: string;
  }>(
    `
      SELECT p.id, p.content, p.link_title, p.link_url
      FROM posts p
      LEFT JOIN smart_studio_post_vectors v ON v.post_id = p.id
      WHERE p.is_deleted = false
        AND v.post_id IS NULL
      ORDER BY p.created_at DESC
      LIMIT $1
    `,
    [maxItems]
  );

  const rows = unindexedRes.rows;
  if (rows.length === 0) {
    return { indexed: 0, skipped: 0, stats: await getVectorIndexStats() };
  }

  const postIds = rows.map((r) => Number(r.id));
  const mediaRows = await db
    .select()
    .from(postMedia)
    .where(inArray(postMedia.postId, postIds));
  const mediaMap = new Map<number, typeof mediaRows>();
  for (const m of mediaRows) {
    if (!mediaMap.has(m.postId)) mediaMap.set(m.postId, []);
    mediaMap.get(m.postId)!.push(m);
  }

  let indexed = 0;
  let skipped = 0;
  for (const r of rows) {
    const pid = Number(r.id);
    try {
      const ok = await indexPostVector({
        postId: pid,
        content: r.content || '',
        linkTitle: r.link_title || '',
        linkUrl: r.link_url || '',
        media: (mediaMap.get(pid) || []).map((m) => ({
          url: m.url,
          thumbnailUrl: m.thumbnailUrl,
          mediaType: m.mediaType,
        })),
      });
      if (ok) indexed++;
      else skipped++;
    } catch {
      skipped++;
    }
  }

  await writeAuditLog({
    adminId: params.adminId,
    action: 'smart_studio_vector_index_batch',
    targetType: 'post',
    metadata: { indexed, skipped },
  });

  return {
    indexed,
    skipped,
    stats: await getVectorIndexStats(),
  };
}
