import { describe, expect, it } from 'vitest';
import {
  extractHashtags,
  rankRecommendedVideos,
  scoreRecommendedVideo,
} from '../src/server/routes/videoRoutes.ts';
import type { HydratedPost } from '../src/server/helpers.ts';
import {
  getSupportedQualityOptions,
  resolveAutoQualityLabel,
} from '../src/lib/videoPrefs.ts';
import { classifyVideoDimensions } from '../src/lib/videoFormat.ts';
import { formatBytes, validateCompletedDownload } from '../src/lib/offlineDownloads.ts';

function makeVideoPost(
  id: number,
  authorId: number,
  content: string,
  overrides: Partial<HydratedPost> = {}
): HydratedPost {
  return {
    id,
    authorId,
    content,
    audience: 'public',
    postType: 'video',
    location: '',
    linkUrl: '',
    linkTitle: '',
    eventId: null,
    sharedPostId: null,
    sharedPost: null,
    viewCount: 0,
    createdAt: new Date('2026-12-09T12:00:00Z').toISOString(),
    updatedAt: new Date('2026-12-09T12:00:00Z').toISOString(),
    author: {
      id: authorId,
      username: `creator${authorId}`,
      firstName: 'Creator',
      lastName: String(authorId),
      fullName: `Creator ${authorId}`,
      avatarUrl: '',
      coverUrl: '',
      bio: '',
      role: 'user',
      isVerified: false,
      isOnline: false,
      lastSeenAt: '',
      followerCount: 10,
    },
    media: [
      {
        id: id * 10,
        url: `/api/media/file/vid_${id}.mp4`,
        thumbnailUrl: '',
        mediaType: 'video',
        caption: 'video',
        durationSec: 120,
        width: 1920,
        height: 1080,
        allowDownloads: true,
        subtitles: [],
      },
    ],
    reactionCounts: {},
    totalReactions: 0,
    myReaction: null,
    ratingCount: 0,
    averageRating: 0,
    myRating: null,
    repostCount: 0,
    isReposted: false,
    commentCount: 0,
    isSaved: false,
    ...overrides,
  };
}

describe('Video Recommendation Ranking', () => {
  it('extracts normalized hashtags and excludes current and non-video posts', () => {
    expect(extractHashtags('Sunset #Travel #travel #Nature_4k')).toEqual(['#travel', '#nature_4k']);

    const current = makeVideoPost(1, 10, 'Current video #music');
    const photoOnly = makeVideoPost(2, 11, 'Photo post #music', {
      postType: 'post',
      media: [
        {
          id: 99,
          url: '/api/media/file/pic.jpg',
          thumbnailUrl: '',
          mediaType: 'image',
          caption: '',
          durationSec: 0,
          width: 800,
          height: 600,
          allowDownloads: true,
          subtitles: [],
        },
      ],
    });
    const matched = makeVideoPost(3, 12, 'Acoustic session #music', { viewCount: 250 });

    const ranked = rankRecommendedVideos(
      [current, photoOnly, matched],
      {
        viewerId: 99,
        friendIds: new Set(),
        watchedPostIds: new Set(),
        watchedAuthorIds: new Set(),
        preferredTags: new Set(),
        seedTags: new Set(['#music']),
        seedAuthorId: 10,
        nowMs: new Date('2026-12-10T12:00:00Z').getTime(),
      },
      1
    );

    expect(ranked.map((p) => p.id)).toEqual([3]);
  });

  it('boosts followed creators, shared tags, and popular videos over already-watched unrelated clips', () => {
    const nowMs = new Date('2026-12-10T12:00:00Z').getTime();
    const followedMatch = makeVideoPost(10, 2, 'Live guitar #music #acoustic', {
      viewCount: 500,
      totalReactions: 20,
    });
    const watchedUnrelated = makeVideoPost(11, 9, 'Random clip #gaming', {
      viewCount: 5,
    });

    const ctx = {
      viewerId: 1,
      friendIds: new Set([2]),
      watchedPostIds: new Set([11]),
      watchedAuthorIds: new Set<number>(),
      preferredTags: new Set(['#acoustic']),
      seedTags: new Set(['#music']),
      seedAuthorId: 3,
      nowMs,
    };

    expect(scoreRecommendedVideo(followedMatch, ctx)).toBeGreaterThan(
      scoreRecommendedVideo(watchedUnrelated, ctx)
    );
  });
});

describe('Quality Selection, Format Detection, and Offline Integrity', () => {
  it('filters quality options to resolutions supported by the video height', () => {
    const hd = getSupportedQualityOptions(720).map((o) => o.id);
    expect(hd).toEqual(['auto', '144p', '240p', '360p', '480p', '720p']);

    const sd = getSupportedQualityOptions(360).map((o) => o.id);
    expect(sd).toEqual(['auto', '144p', '240p', '360p']);

    const unknown = getSupportedQualityOptions(0).map((o) => o.id);
    expect(unknown).toEqual(['auto']);
  });

  it('resolves Auto quality conservatively on slower connections', () => {
    expect(resolveAutoQualityLabel(1080, '2g')).toBe('240p');
    expect(resolveAutoQualityLabel(1080, '3g')).toBe('360p');
    expect(resolveAutoQualityLabel(1080, '4g')).toBe('720p');
    expect(resolveAutoQualityLabel(1080, '4g', 12)).toBe('1080p');
    expect(resolveAutoQualityLabel(720, '4g', 12)).toBe('720p');
  });

  it('classifies 16:9 landscape videos vs 9:16 vertical reels with duration', () => {
    const landscape = classifyVideoDimensions(1920, 1080, 94.6);
    expect(landscape.format).toBe('video');
    expect(landscape.ratioLabel).toBe('16:9');
    expect(landscape.durationSec).toBe(95);

    const vertical = classifyVideoDimensions(1080, 1920, 18.2);
    expect(vertical.format).toBe('reel');
    expect(vertical.ratioLabel).toBe('9:16');
    expect(vertical.durationSec).toBe(18);
  });

  it('rejects zero-byte or truncated offline downloads and formats byte sizes', () => {
    expect(validateCompletedDownload(0, 1000)).toBe(false);
    expect(validateCompletedDownload(512, 1024)).toBe(false);
    expect(validateCompletedDownload(1024, 1024)).toBe(true);
    expect(validateCompletedDownload(2048, 0)).toBe(true);

    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
