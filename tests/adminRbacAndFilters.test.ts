import { describe, expect, it } from 'vitest';
import {
  ADMIN_PERMISSIONS,
  isAdminPanelRole,
  isMainAdminRole,
  ROLE_PRESETS,
  sanitizePermissionList,
} from '../src/server/permissions.ts';
import {
  classifyPostTargetType,
  matchRuleSync,
  type FilterRuleRecord,
} from '../src/server/moderation.ts';

function makeRule(overrides: Partial<FilterRuleRecord>): FilterRuleRecord {
  return {
    id: 1,
    name: 'Test Rule',
    description: '',
    enabled: true,
    targetTypesJson: '["post","video","reel","comment"]',
    ruleType: 'keyword',
    pattern: '',
    action: 'flag_for_review',
    severity: 'medium',
    ...overrides,
  };
}

describe('Admin RBAC permissions', () => {
  it('distinguishes main admin and panel roles', () => {
    expect(isMainAdminRole('super_admin')).toBe(true);
    expect(isMainAdminRole('admin')).toBe(false);
    expect(isAdminPanelRole('super_admin')).toBe(true);
    expect(isAdminPanelRole('admin')).toBe(true);
    expect(isAdminPanelRole('moderator')).toBe(true);
    expect(isAdminPanelRole('user')).toBe(false);
  });

  it('sanitizes permission lists against canonical catalog', () => {
    const cleaned = sanitizePermissionList([
      'users.view',
      'users.view',
      'not.a.real.perm',
      'content.delete',
      123,
    ]);
    expect(cleaned).toEqual(['users.view', 'content.delete']);
  });

  it('keeps team.manage exclusive to main admin in role presets', () => {
    expect(ADMIN_PERMISSIONS).toContain('team.manage');
    for (const preset of Object.values(ROLE_PRESETS)) {
      expect(preset.permissions).not.toContain('team.manage');
    }
  });
});

describe('Automated content classification & filtering', () => {
  it('classifies posts, videos, and reels accurately', () => {
    expect(classifyPostTargetType('text', [])).toBe('post');
    expect(
      classifyPostTargetType('video', [
        { mediaType: 'video', caption: 'video', width: 1920, height: 1080, durationSec: 240 },
      ])
    ).toBe('video');
    expect(
      classifyPostTargetType('video', [
        { mediaType: 'video', caption: 'reel', width: 1080, height: 1920, durationSec: 30 },
      ])
    ).toBe('reel');
    expect(
      classifyPostTargetType('video', [
        { mediaType: 'video', caption: '', width: 720, height: 1280, durationSec: 45 },
      ])
    ).toBe('reel');
  });

  it('matches keyword, regex, domain_link, and media_policy rules', () => {
    const kwRule = makeRule({ ruleType: 'keyword', pattern: 'scamcoin, giveaway' });
    expect(
      matchRuleSync(kwRule, {
        targetType: 'reel',
        content: 'Check out this free ScamCoin drop!',
        authorId: 1,
      }).matched
    ).toBe(true);

    const regexRule = makeRule({ ruleType: 'regex', pattern: 'free\\s+money\\s+\\d+' });
    expect(
      matchRuleSync(regexRule, {
        targetType: 'comment',
        content: 'Click here for free money 1000',
        authorId: 1,
      }).matched
    ).toBe(true);

    const domainRule = makeRule({ ruleType: 'domain_link', pattern: 'evil-phish.example' });
    expect(
      matchRuleSync(domainRule, {
        targetType: 'post',
        content: 'Look at this',
        linkUrl: 'https://evil-phish.example/login',
        authorId: 1,
      }).matched
    ).toBe(true);

    const mediaRule = makeRule({ ruleType: 'media_policy', pattern: 'maxDurationSec:60' });
    expect(
      matchRuleSync(mediaRule, {
        targetType: 'reel',
        content: 'My reel',
        media: [{ mediaType: 'video', durationSec: 95 }],
        authorId: 1,
      }).matched
    ).toBe(true);
    expect(
      matchRuleSync(mediaRule, {
        targetType: 'reel',
        content: 'Short reel',
        media: [{ mediaType: 'video', durationSec: 30 }],
        authorId: 1,
      }).matched
    ).toBe(false);
  });
});

