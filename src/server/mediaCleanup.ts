import { and, eq, inArray, notInArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { mediaAssets, postMedia, posts } from '../db/schema.ts';
import { deleteStoredObject } from './storage.ts';

export async function cleanupStorageForPostIds(postIds: number[]): Promise<void> {
  if (postIds.length === 0) return;
  try {
    const attached = await db
      .select()
      .from(postMedia)
      .where(inArray(postMedia.postId, postIds));

    const mediaIds = Array.from(
      new Set(attached.map((m) => m.mediaId).filter((id): id is number => Boolean(id)))
    );
    if (mediaIds.length === 0) return;

    // Only delete media assets not referenced by any other active post
    const stillReferenced = await db
      .select({ mediaId: postMedia.mediaId })
      .from(postMedia)
      .innerJoin(posts, eq(postMedia.postId, posts.id))
      .where(
        and(
          inArray(postMedia.mediaId, mediaIds),
          notInArray(postMedia.postId, postIds),
          eq(posts.isDeleted, false)
        )
      );

    const keepSet = new Set(stillReferenced.map((r) => r.mediaId).filter((id): id is number => Boolean(id)));
    const deletableIds = mediaIds.filter((id) => !keepSet.has(id));
    if (deletableIds.length === 0) return;

    const assets = await db.select().from(mediaAssets).where(inArray(mediaAssets.id, deletableIds));
    await db.delete(mediaAssets).where(inArray(mediaAssets.id, deletableIds));

    for (const asset of assets) {
      await deleteStoredObject(asset.storageProvider, asset.storageKey);
    }
  } catch (err) {
    console.warn('Media cleanup for posts warning:', (err as Error)?.message || err);
  }
}

export async function cleanupStorageForUser(userId: number): Promise<void> {
  try {
    const assets = await db.select().from(mediaAssets).where(eq(mediaAssets.ownerId, userId));
    for (const asset of assets) {
      await deleteStoredObject(asset.storageProvider, asset.storageKey);
    }
  } catch (err) {
    console.warn('Media cleanup for user warning:', (err as Error)?.message || err);
  }
}

export async function deleteMediaAssetWithStorage(mediaId: number): Promise<{
  deleted: boolean;
  asset?: typeof mediaAssets.$inferSelect;
}> {
  const rows = await db.select().from(mediaAssets).where(eq(mediaAssets.id, mediaId)).limit(1);
  const asset = rows[0];
  if (!asset) return { deleted: false };

  await db.delete(postMedia).where(eq(postMedia.mediaId, mediaId));
  await db.delete(mediaAssets).where(eq(mediaAssets.id, mediaId));
  await deleteStoredObject(asset.storageProvider, asset.storageKey);
  return { deleted: true, asset };
}

