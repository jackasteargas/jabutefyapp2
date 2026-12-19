import React, { useEffect, useRef } from 'react';
import {
  Database,
  ExternalLink,
  FileText,
  HardDrive,
  Lock,
  Scale,
  Shield,
  SlidersHorizontal,
  UserCheck,
  X,
} from 'lucide-react';
import { useAppStore, type PrivacySectionId } from '../store/useAppStore';

interface PrivacyTabMeta {
  id: PrivacySectionId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const PRIVACY_TABS: PrivacyTabMeta[] = [
  { id: 'summary', label: 'At a Glance', shortLabel: 'Summary', icon: Shield },
  { id: 'privacy', label: 'Privacy Policy', shortLabel: 'Privacy Policy', icon: Lock },
  { id: 'controls', label: 'Your Data & Controls', shortLabel: 'Your Data', icon: SlidersHorizontal },
  { id: 'storage', label: 'Storage & Sessions', shortLabel: 'Storage', icon: HardDrive },
  { id: 'terms', label: 'Terms & Safety', shortLabel: 'Terms & Safety', icon: Scale },
];

export function PrivacyCenterModal() {
  const open = useAppStore((s) => s.privacyModalOpen);
  const activeTab = useAppStore((s) => s.privacyTab);
  const setPrivacyTab = useAppStore((s) => s.setPrivacyTab);
  const closePrivacyCenter = useAppStore((s) => s.closePrivacyCenter);
  const user = useAppStore((s) => s.user);
  const navigate = useAppStore((s) => s.navigate);
  const openAuthModal = useAppStore((s) => s.openAuthModal);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePrivacyCenter();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, closePrivacyCenter]);

  useEffect(() => {
    if (open && scrollBodyRef.current) {
      scrollBodyRef.current.scrollTo({ top: 0 });
    }
  }, [open, activeTab]);

  if (!open) return null;

  const goToPrivacyControls = () => {
    closePrivacyCenter();
    if (user) {
      navigate('settings');
    } else {
      openAuthModal('Sign in to manage your privacy settings');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="jabutefy Privacy Center and Legal Notes"
      data-no-swipe="true"
      data-no-pull-refresh="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closePrivacyCenter();
      }}
      className="fixed inset-0 z-[120] flex items-end justify-center bg-black/65 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div className="flex h-[92dvh] w-full max-w-[880px] flex-col overflow-hidden rounded-t-2xl border border-[var(--fb-border)] bg-[var(--fb-surface)] text-[var(--fb-ink)] shadow-2xl sm:h-[84dvh] sm:max-h-[760px] sm:rounded-2xl">
        {/* Top Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--fb-border)] px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--fb-blue-soft)] text-[var(--fb-blue)]">
              <Shield className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-[1.0625rem] font-bold tracking-[-0.015em] text-[var(--fb-ink)]">
                Privacy Center &amp; Legal Notes
              </h2>
              <p className="truncate text-[0.75rem] text-[var(--fb-ink-muted)] font-mono-tabular">
                jabutefy · Updated December 2026
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closePrivacyCenter}
            aria-label="Close Privacy Center"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--fb-ink-muted)] transition-colors hover:bg-[var(--fb-surface-alt)] hover:text-[var(--fb-ink)] active:scale-95"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mobile Chapter Bar */}
        <div
          role="tablist"
          aria-label="Privacy sections"
          className="flex shrink-0 gap-1 overflow-x-auto border-b border-[var(--fb-border)] px-3 py-2 no-scrollbar md:hidden"
        >
          {PRIVACY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setPrivacyTab(tab.id)}
                className={`flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[0.8125rem] font-semibold transition-colors ${
                  active
                    ? 'bg-[var(--fb-blue-soft)] text-[var(--fb-blue)]'
                    : 'text-[var(--fb-ink-muted)] hover:bg-[var(--fb-surface-alt)] hover:text-[var(--fb-ink)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Body Layout: Desktop Left Rail + Scrollable Reading Pane */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <aside className="hidden w-[232px] shrink-0 flex-col justify-between border-r border-[var(--fb-border)] bg-[var(--fb-surface-alt)]/45 p-3 md:flex">
            <nav className="space-y-1" aria-label="Privacy chapters">
              {PRIVACY_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPrivacyTab(tab.id)}
                    className={`flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[0.875rem] font-semibold transition-colors ${
                      active
                        ? 'bg-[var(--fb-surface)] text-[var(--fb-blue)] fb-card-shadow'
                        : 'text-[var(--fb-ink-muted)] hover:bg-[var(--fb-surface)]/70 hover:text-[var(--fb-ink)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-3 text-[0.75rem] leading-relaxed text-[var(--fb-ink-muted)]">
              <p className="font-semibold text-[var(--fb-ink)]">About jabutefy</p>
              <p className="mt-1">
                Founded by{' '}
                <span className="font-semibold text-[var(--fb-ink)]">Jackson Nyaga</span> (Jack
                Pottato).
              </p>
              <p className="mt-1.5">
                Privacy inquiries:{' '}
                <span className="font-medium text-[var(--fb-ink)]">privacy@jabutefy.com</span>
              </p>
            </div>
          </aside>

          <div
            ref={scrollBodyRef}
            className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-4 py-5 sm:px-7 sm:py-6"
          >
            {activeTab === 'summary' && (
              <div className="space-y-6">
                <header className="border-b border-[var(--fb-border)] pb-4">
                  <h3 className="text-[1.25rem] font-bold tracking-[-0.015em] text-[var(--fb-ink)]">
                    Your privacy on jabutefy, explained clearly
                  </h3>
                  <p className="mt-1.5 text-[0.9375rem] leading-[1.6] text-[var(--fb-ink-muted)]">
                    You stay in control of who sees your posts, who can reach you, and how your
                    account information is used. Here is how jabutefy handles your data every day.
                  </p>
                </header>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface-alt)]/45 p-4">
                    <div className="flex items-center gap-2 text-[var(--fb-ink)]">
                      <UserCheck className="h-4.5 w-4.5 text-[var(--fb-blue)]" />
                      <h4 className="text-[0.9375rem] font-bold">What you share</h4>
                    </div>
                    <p className="mt-1.5 text-[0.875rem] leading-[1.55] text-[var(--fb-ink-muted)]">
                      Account details you enter (name, handle, email, optional bio or birthday),
                      posts, photos, videos, comments, reactions, and messages you send.
                    </p>
                  </div>

                  <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface-alt)]/45 p-4">
                    <div className="flex items-center gap-2 text-[var(--fb-ink)]">
                      <Lock className="h-4.5 w-4.5 text-[var(--fb-blue)]" />
                      <h4 className="text-[0.9375rem] font-bold">What we never do</h4>
                    </div>
                    <p className="mt-1.5 text-[0.875rem] leading-[1.55] text-[var(--fb-ink-muted)]">
                      jabutefy never sells your personal information, private messages, or contact
                      details to third-party data brokers or advertisers.
                    </p>
                  </div>

                  <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface-alt)]/45 p-4">
                    <div className="flex items-center gap-2 text-[var(--fb-ink)]">
                      <Database className="h-4.5 w-4.5 text-[var(--fb-blue)]" />
                      <h4 className="text-[0.9375rem] font-bold">Audience boundaries</h4>
                    </div>
                    <p className="mt-1.5 text-[0.875rem] leading-[1.55] text-[var(--fb-ink-muted)]">
                      Every post honors your chosen audience (Public, Friends, or Only me). Blocked
                      accounts cannot view your content or send messages.
                    </p>
                  </div>

                  <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface-alt)]/45 p-4">
                    <div className="flex items-center gap-2 text-[var(--fb-ink)]">
                      <HardDrive className="h-4.5 w-4.5 text-[var(--fb-blue)]" />
                      <h4 className="text-[0.9375rem] font-bold">On-device storage</h4>
                    </div>
                    <p className="mt-1.5 text-[0.875rem] leading-[1.55] text-[var(--fb-ink-muted)]">
                      Your device stores essential sign-in sessions, theme/text-size preferences, and
                      videos you choose to save for offline viewing.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--fb-border)] p-4">
                  <div>
                    <p className="text-[0.9375rem] font-bold text-[var(--fb-ink)]">
                      Review or change your privacy preferences
                    </p>
                    <p className="mt-0.5 text-[0.8125rem] text-[var(--fb-ink-muted)]">
                      Adjust post visibility, comment permissions, search indexing, and active status.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={goToPrivacyControls}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[var(--fb-blue)] px-4 py-2 text-[0.875rem] font-semibold text-white transition-colors hover:bg-[var(--fb-blue-hover)]"
                  >
                    <span>{user ? 'Open Privacy Controls' : 'Sign in for Controls'}</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface-alt)]/45 p-4">
                  <h4 className="text-[0.9375rem] font-bold text-[var(--fb-ink)]">
                    About &amp; Founder
                  </h4>
                  <p className="mt-1 text-[0.875rem] leading-[1.55] text-[var(--fb-ink-muted)]">
                    jabutefy was founded by{' '}
                    <span className="font-semibold text-[var(--fb-ink)]">Jackson Nyaga</span> (known
                    on social media as{' '}
                    <span className="font-semibold text-[var(--fb-ink)]">Jack Pottato</span>) to
                    give friends and creators a fast, respectful home for posts, videos, reels,
                    messaging, and community events.
                  </p>
                </div>

                <div className="flex flex-wrap gap-4 border-t border-[var(--fb-border)] pt-4 text-[0.875rem]">
                  <button
                    type="button"
                    onClick={() => setPrivacyTab('privacy')}
                    className="font-semibold text-[var(--fb-blue)] hover:underline"
                  >
                    Read full Privacy Policy
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrivacyTab('storage')}
                    className="font-semibold text-[var(--fb-blue)] hover:underline"
                  >
                    How local storage &amp; sessions work
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrivacyTab('terms')}
                    className="font-semibold text-[var(--fb-blue)] hover:underline"
                  >
                    Terms &amp; Community Safety
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'privacy' && (
              <article className="space-y-6 text-[0.9375rem] leading-[1.62] text-[var(--fb-ink-muted)]">
                <header className="border-b border-[var(--fb-border)] pb-4">
                  <h3 className="text-[1.25rem] font-bold tracking-[-0.015em] text-[var(--fb-ink)]">
                    jabutefy Privacy Policy
                  </h3>
                  <p className="mt-1 text-[0.8125rem] text-[var(--fb-ink-muted)] font-mono-tabular">
                    Effective Date: December 19, 2026
                  </p>
                </header>

                <section className="space-y-2">
                  <h4 className="text-[1rem] font-bold text-[var(--fb-ink)]">
                    1. Information You Provide
                  </h4>
                  <p>
                    When you create or update a jabutefy account, we collect the information you
                    choose to provide, including your display name, username, email address,
                    encrypted account credentials, profile photo, cover photo, bio, optional
                    birthday, location, workplace, education, and website link.
                  </p>
                  <p>
                    We also store the posts, reels, videos, photos, comments, event RSVPs, saved
                    bookmarks, and direct messages you create or share through jabutefy.
                  </p>
                </section>

                <section className="space-y-2">
                  <h4 className="text-[1rem] font-bold text-[var(--fb-ink)]">
                    2. Activity &amp; Usage Information
                  </h4>
                  <p>
                    To keep feeds relevant, deliver notifications, and protect accounts from abuse,
                    jabutefy processes signals about how you interact with the app—such as accounts
                    you follow or friend, reactions, bookmarks, searches, watch progress, and basic
                    technical diagnostics like connection state, approximate device type, and security
                    logs.
                  </p>
                </section>

                <section className="space-y-2">
                  <h4 className="text-[1rem] font-bold text-[var(--fb-ink)]">
                    3. How We Use Information
                  </h4>
                  <ul className="list-disc space-y-1.5 pl-5">
                    <li>Provide core features including your Home feed, Videos, Reels, Events, and Direct Messages.</li>
                    <li>Honor the audience, search visibility, online presence, and notification settings you select.</li>
                    <li>Personalize recommendations using your chosen feed mode (For You, Trending, or Following).</li>
                    <li>Detect spam, automated abuse, impersonation, and policy violations to keep communities safe.</li>
                    <li>Deliver real-time alerts and maintain account authentication across sessions.</li>
                  </ul>
                </section>

                <section className="space-y-2">
                  <h4 className="text-[1rem] font-bold text-[var(--fb-ink)]">
                    4. How Information Is Shared
                  </h4>
                  <p>
                    Content you publish is visible strictly according to the audience you pick:
                    <strong className="text-[var(--fb-ink)]"> Public</strong> posts can be seen by
                    anyone using jabutefy, <strong className="text-[var(--fb-ink)]">Friends</strong>{' '}
                    posts are restricted to your accepted connections, and{' '}
                    <strong className="text-[var(--fb-ink)]">Only me</strong> posts remain private to
                    your account.
                  </p>
                  <p>
                    Direct messages are shared only with the participants of that conversation. We
                    do not sell your personal data to advertisers or unrelated third parties. Where
                    trusted service partners assist with media delivery, security, or sign-in
                    verification, they are bound to handle information solely to operate jabutefy.
                  </p>
                </section>

                <section className="space-y-2">
                  <h4 className="text-[1rem] font-bold text-[var(--fb-ink)]">
                    5. Retention, Deactivation &amp; Permanent Deletion
                  </h4>
                  <p>
                    You can edit or delete individual posts, comments, and media anytime. In{' '}
                    <strong className="text-[var(--fb-ink)]">Settings &amp; Privacy</strong>, you may
                    also temporarily <strong className="text-[var(--fb-ink)]">Deactivate</strong>{' '}
                    your account (which hides your profile and content until you sign back in) or{' '}
                    <strong className="text-[var(--fb-ink)]">Delete</strong> your account permanently,
                    which closes your account and removes your profile details. Limited security or
                    legal compliance records may be retained briefly where required by law.
                  </p>
                </section>

                <section className="space-y-2">
                  <h4 className="text-[1rem] font-bold text-[var(--fb-ink)]">
                    6. Your Rights &amp; Contact
                  </h4>
                  <p>
                    Depending on where you live, you have the right to access, correct, or delete
                    your personal data, restrict certain processing, and manage communication
                    preferences. Most controls are available directly in Settings. For additional
                    privacy requests, contact{' '}
                    <span className="font-semibold text-[var(--fb-ink)]">privacy@jabutefy.com</span>.
                  </p>
                </section>
              </article>
            )}

            {activeTab === 'controls' && (
              <div className="space-y-5 text-[0.9375rem] leading-[1.6] text-[var(--fb-ink-muted)]">
                <header className="border-b border-[var(--fb-border)] pb-4">
                  <h3 className="text-[1.25rem] font-bold tracking-[-0.015em] text-[var(--fb-ink)]">
                    Your Data &amp; Controls
                  </h3>
                  <p className="mt-1 text-[0.875rem]">
                    How each control in Settings &amp; Privacy protects your account and content.
                  </p>
                </header>

                <div className="divide-y divide-[var(--fb-border)] rounded-xl border border-[var(--fb-border)]">
                  <div className="p-4">
                    <h4 className="text-[0.9375rem] font-bold text-[var(--fb-ink)]">
                      Default Post &amp; Friends List Visibility
                    </h4>
                    <p className="mt-1 text-[0.875rem]">
                      Choose <strong className="text-[var(--fb-ink)]">Public</strong>,{' '}
                      <strong className="text-[var(--fb-ink)]">Friends</strong>, or{' '}
                      <strong className="text-[var(--fb-ink)]">Only me</strong>. You can also
                      override visibility on individual posts while creating them.
                    </p>
                  </div>

                  <div className="p-4">
                    <h4 className="text-[0.9375rem] font-bold text-[var(--fb-ink)]">
                      Search Discovery &amp; Active Status
                    </h4>
                    <p className="mt-1 text-[0.875rem]">
                      Turn off profile searchability to prevent your account from appearing in people
                      search results. Disable active online status if you prefer not to broadcast
                      when you are currently online to friends.
                    </p>
                  </div>

                  <div className="p-4">
                    <h4 className="text-[0.9375rem] font-bold text-[var(--fb-ink)]">
                      Interactions, Comments &amp; Blocking
                    </h4>
                    <p className="mt-1 text-[0.875rem]">
                      Restrict who can send friend requests or comment on your posts. Blocking an
                      account immediately stops them from seeing your profile, commenting on your
                      posts, or messaging you.
                    </p>
                  </div>

                  <div className="p-4">
                    <h4 className="text-[0.9375rem] font-bold text-[var(--fb-ink)]">
                      Creator Insights &amp; Aggregated Reach
                    </h4>
                    <p className="mt-1 text-[0.875rem]">
                      Your Dashboard displays view, watch-time, and reaction metrics in aggregated
                      form so creators understand content performance without exposing individual
                      viewers&apos; private browsing history.
                    </p>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={goToPrivacyControls}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[var(--fb-blue)] px-4 py-2 text-[0.875rem] font-semibold text-white transition-colors hover:bg-[var(--fb-blue-hover)]"
                  >
                    <SlidersHorizontal className="h-4 w-4" />
                    <span>{user ? 'Manage in Settings' : 'Sign in to Manage'}</span>
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'storage' && (
              <div className="space-y-5 text-[0.9375rem] leading-[1.6] text-[var(--fb-ink-muted)]">
                <header className="border-b border-[var(--fb-border)] pb-4">
                  <h3 className="text-[1.25rem] font-bold tracking-[-0.015em] text-[var(--fb-ink)]">
                    Cookies, Local Storage &amp; Offline Media
                  </h3>
                  <p className="mt-1 text-[0.875rem]">
                    jabutefy uses strictly necessary storage on your device to keep the app fast,
                    reliable, and signed in.
                  </p>
                </header>

                <div className="space-y-3.5">
                  <div className="rounded-xl border border-[var(--fb-border)] p-4">
                    <h4 className="text-[0.9375rem] font-bold text-[var(--fb-ink)]">
                      1. Authentication &amp; Security Sessions
                    </h4>
                    <p className="mt-1 text-[0.875rem]">
                      Essential session cookies and secure tokens keep you signed in as you move
                      between tabs and protect forms from unauthorized requests.
                    </p>
                  </div>

                  <div className="rounded-xl border border-[var(--fb-border)] p-4">
                    <h4 className="text-[0.9375rem] font-bold text-[var(--fb-ink)]">
                      2. Interface &amp; Accessibility Preferences
                    </h4>
                    <p className="mt-1 text-[0.875rem]">
                      Your theme choice (Dark or Light mode) and Text Size preset are saved locally
                      so jabutefy opens cleanly in your preferred layout without flashing.
                    </p>
                  </div>

                  <div className="rounded-xl border border-[var(--fb-border)] p-4">
                    <h4 className="text-[0.9375rem] font-bold text-[var(--fb-ink)]">
                      3. Offline Video Downloads &amp; Media Cache
                    </h4>
                    <p className="mt-1 text-[0.875rem]">
                      When you tap Download on a video, that media is stored inside your browser or
                      device&apos;s private offline storage so you can watch without an internet
                      connection. You can remove individual downloads anytime in Offline Downloads.
                    </p>
                  </div>

                  <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface-alt)]/45 p-4">
                    <h4 className="text-[0.9375rem] font-bold text-[var(--fb-ink)]">
                      No Cross-Site Ad Tracking
                    </h4>
                    <p className="mt-1 text-[0.875rem]">
                      jabutefy does not place third-party advertising trackers to follow your
                      browsing activity across unrelated websites.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'terms' && (
              <article className="space-y-5 text-[0.9375rem] leading-[1.62] text-[var(--fb-ink-muted)]">
                <header className="border-b border-[var(--fb-border)] pb-4">
                  <h3 className="text-[1.25rem] font-bold tracking-[-0.015em] text-[var(--fb-ink)]">
                    Terms of Use &amp; Community Safety
                  </h3>
                  <p className="mt-1 text-[0.8125rem] text-[var(--fb-ink-muted)] font-mono-tabular">
                    Effective Date: December 19, 2026
                  </p>
                </header>

                <section className="space-y-2">
                  <h4 className="text-[1rem] font-bold text-[var(--fb-ink)]">
                    1. Your Content Remains Yours
                  </h4>
                  <p>
                    You retain full ownership and intellectual property rights to the original posts,
                    photos, videos, and text you share on jabutefy. When you publish content, you
                    grant jabutefy a limited license to host, format, and display it solely to operate
                    the service in line with your audience settings.
                  </p>
                </section>

                <section className="space-y-2">
                  <h4 className="text-[1rem] font-bold text-[var(--fb-ink)]">
                    2. Community Standards &amp; Safety
                  </h4>
                  <p>
                    To keep jabutefy welcoming for everyone, harassment, hate speech, non-consensual
                    private media, impersonation, scams, spam, and unlawful content are prohibited.
                    You can report concerning posts, comments, or profiles directly from any
                    three-dot menu for review by our moderation team.
                  </p>
                </section>

                <section className="space-y-2">
                  <h4 className="text-[1rem] font-bold text-[var(--fb-ink)]">
                    3. Account Security &amp; Eligibility
                  </h4>
                  <p>
                    You are responsible for safeguarding your password and any activity under your
                    account. You must meet the minimum age required in your region to create an
                    account and participate on jabutefy.
                  </p>
                </section>

                <section className="space-y-2">
                  <h4 className="text-[1rem] font-bold text-[var(--fb-ink)]">
                    4. Enforcement &amp; Appeals
                  </h4>
                  <p>
                    Accounts or content that violate Community Standards may be restricted, removed,
                    or suspended. If you believe an action was taken in error, reach out to{' '}
                    <span className="font-semibold text-[var(--fb-ink)]">support@jabutefy.com</span>.
                  </p>
                </section>
              </article>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--fb-border)] bg-[var(--fb-surface)] px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 text-[0.75rem] text-[var(--fb-ink-muted)]">
            <FileText className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              jabutefy Privacy &amp; Safety Center · Founded by Jackson Nyaga (Jack Pottato)
            </span>
          </div>
          <button
            type="button"
            onClick={closePrivacyCenter}
            className="min-h-[40px] rounded-lg bg-[var(--fb-button)] px-4 py-2 text-[0.875rem] font-semibold text-[var(--fb-ink)] transition-colors hover:bg-[var(--fb-button-hover)]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
