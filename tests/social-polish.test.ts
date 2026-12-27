import { describe, expect, it } from 'vitest';
import {
  buildAppUrl,
  buildSharePostUrl,
  buildShareProfileUrl,
  buildShareReelUrl,
  parseAppUrl,
} from '../src/lib/appRoutes.ts';
import {
  applyMentionSelection,
  detectActiveMention,
} from '../src/components/ui/MentionPicker.tsx';
import { extractMentionHandles } from '../src/server/helpers.ts';
import { parseLinkPreviewHtml } from '../src/server/linkPreview.ts';
import {
  buildPushDeepLink,
  shouldSendPushForUser,
} from '../src/server/push.ts';
import {
  buildDigitalAssetLinksPayload,
  injectOgMetadataIntoHtml,
} from '../src/server/seoAndLinks.ts';

describe('Professional Social Routing, Mentions, Link Previews & Push', () => {
  it('parses and serializes social deep links across web, OG routes, and legacy query URLs', () => {
    expect(parseAppUrl('/post/42')).toEqual({
      nav: 'home',
      opts: { postId: 42, openComments: false },
    });
    expect(parseAppUrl('/post/42?comments=1')).toEqual({
      nav: 'home',
      opts: { postId: 42, openComments: true },
    });
    expect(parseAppUrl('/?post=99&comments=1')).toEqual({
      nav: 'home',
      opts: { postId: 99, openComments: true },
    });
    expect(parseAppUrl('/@alex_morgan')).toEqual({
      nav: 'profile',
      opts: { username: 'alex_morgan' },
    });
    expect(parseAppUrl('/reels/77')).toEqual({
      nav: 'reels',
      opts: { watchPostId: 77, watchFormat: 'reel', videoTab: 'reels' },
    });
    expect(parseAppUrl('/watch/88')).toEqual({
      nav: 'video',
      opts: { watchPostId: 88, watchFormat: 'video', videoTab: 'videos' },
    });
    expect(parseAppUrl('/messages/15')).toEqual({
      nav: 'messages',
      opts: { conversationId: 15 },
    });
    expect(parseAppUrl('/?nav=downloads&offline=1')).toEqual({
      nav: 'downloads',
    });

    expect(buildAppUrl({ activeNav: 'home' })).toBe('/');
    expect(
      buildAppUrl({ activeNav: 'home', pendingPostId: 42, pendingPostOpenComments: true })
    ).toBe('/post/42?comments=1');
    expect(buildAppUrl({ activeNav: 'profile', profileUsername: 'alex_morgan' })).toBe(
      '/@alex_morgan'
    );
    expect(
      buildAppUrl({ activeNav: 'reels', pendingWatchPostId: 77, pendingWatchFormat: 'reel' })
    ).toBe('/reels/77');
    expect(buildAppUrl({ activeNav: 'messages', selectedConversationId: 15 })).toBe(
      '/messages/15'
    );
    expect(buildSharePostUrl(42, 'https://jabutefy.vercel.app')).toBe(
      'https://jabutefy.vercel.app/post/42'
    );
    expect(buildShareReelUrl(77, 'https://jabutefy.vercel.app')).toBe(
      'https://jabutefy.vercel.app/reels/77'
    );
    expect(buildShareProfileUrl('alex_morgan', 'https://jabutefy.vercel.app')).toBe(
      'https://jabutefy.vercel.app/@alex_morgan'
    );
  });

  it('injects escaped Open Graph metadata and builds valid Android Digital Asset Links', () => {
    const baseHtml = `<!doctype html><html><head><title>jabutefy</title><meta name="description" content="old" /><meta property="og:title" content="jabutefy" /></head><body><div id="root"></div></body></html>`;
    const rendered = injectOgMetadataIntoHtml(baseHtml, {
      title: 'Alex <Admin> on jabutefy',
      description: 'Check "this" & that',
      url: 'https://jabutefy.vercel.app/post/12',
      type: 'article',
      image: 'https://cdn.example.com/pic.jpg',
    });

    expect(rendered).toContain('<title>Alex &lt;Admin&gt; on jabutefy</title>');
    expect(rendered).toContain('property="og:image" content="https://cdn.example.com/pic.jpg"');
    expect(rendered).toContain('content="Check &quot;this&quot; &amp; that"');
    expect(rendered).not.toContain('content="old"');

    const emptyLinks = buildDigitalAssetLinksPayload({});
    expect(emptyLinks).toEqual([]);

    const validFp =
      'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99';
    const links = buildDigitalAssetLinksPayload({
      ANDROID_APP_ID: 'com.jabutefy.app',
      ANDROID_SHA256_FINGERPRINTS: `${validFp}, invalid-fp`,
    });
    expect(links).toHaveLength(1);
    expect(links[0].target.package_name).toBe('com.jabutefy.app');
    expect(links[0].target.sha256_cert_fingerprints).toEqual([validFp]);
  });

  it('extracts @mentions accurately on server and completes @mentions at caret on client', () => {
    expect(
      extractMentionHandles('Hey @Alex_Morgan and @sam! Email test@example.com should not match, @alex_morgan')
    ).toEqual(['alex_morgan', 'sam']);

    const active = detectActiveMention('Shoutout to @al', 15);
    expect(active).toEqual({ query: 'al', startIndex: 12, endIndex: 15 });

    expect(detectActiveMention('email@example.com', 17)).toBeNull();

    const applied = applyMentionSelection('Shoutout to @al today', active!, 'alex_morgan');
    expect(applied.nextText).toBe('Shoutout to @alex_morgan today');
    expect(applied.nextCaretPos).toBe('Shoutout to @alex_morgan'.length);
  });

  it('parses Open Graph metadata safely from external HTML link previews', () => {
    const html = `
      <html>
        <head>
          <title>Fallback Title</title>
          <meta property="og:title" content="Launch &amp; Grow" />
          <meta property="og:description" content="Building social tools." />
          <meta property="og:image" content="/hero.png" />
          <meta property="og:site_name" content="ExampleNews" />
        </head>
      </html>
    `;
    const parsed = parseLinkPreviewHtml(html, 'https://example.com/articles/1');
    expect(parsed).toEqual({
      url: 'https://example.com/articles/1',
      title: 'Launch & Grow',
      description: 'Building social tools.',
      image: 'https://example.com/hero.png',
      siteName: 'ExampleNews',
    });
  });

  it('builds push notification deep links and enforces user notification preferences', () => {
    expect(
      buildPushDeepLink({ type: 'message', entityType: 'conversation', entityId: 8 })
    ).toBe('/messages/8');
    expect(
      buildPushDeepLink({ type: 'mention', entityType: 'post', entityId: 44 })
    ).toBe('/post/44?comments=1');
    expect(
      buildPushDeepLink({ type: 'friend_request', actorUsername: 'maya' })
    ).toBe('/@maya');

    expect(shouldSendPushForUser({ notifyMessages: false }, 'message')).toBe(false);
    expect(shouldSendPushForUser({ notifyMessages: true }, 'message')).toBe(true);
    expect(shouldSendPushForUser({ notifyComments: false }, 'mention')).toBe(false);
    expect(shouldSendPushForUser({ notifyLikes: false }, 'reaction')).toBe(false);
  });
});

