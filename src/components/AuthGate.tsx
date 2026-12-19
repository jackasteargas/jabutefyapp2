import React, { useEffect, useState } from 'react';
import { Browser } from '@capacitor/browser';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getOrCreateSupabaseClient, isSupabaseConfigured, supabase } from '../lib/supabase';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Check, Eye, EyeOff, Loader2, Sparkles, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { getOAuthRedirectUrl, isNativeMobileApp } from '../lib/mobileRuntime';
import { validatePersonName } from '../lib/nameValidation';
import { useAppStore, type SelfUser } from '../store/useAppStore';

const HERO_IMAGE = '/src/assets/images/kith_welcome_hero_1796236543581.jpg';

const INPUT_CLASS =
  'w-full rounded-md border border-[#CBD5E1] bg-white px-4 py-3 text-[0.9375rem] text-[#071330] placeholder:text-[#64748B] focus:border-[#0866FF] focus:outline-none focus:ring-2 focus:ring-[#0866FF]/20 dark:border-[#333639] dark:bg-[#16181C] dark:text-[#F1F5F9] dark:placeholder:text-[#8E96A0] dark:focus:border-[#1D9BF0] dark:focus:ring-[#1D9BF0]/25';

const COMPACT_INPUT_CLASS =
  'w-full rounded-[6px] border border-[#CBD5E1] bg-white px-3 py-2.5 text-[0.875rem] text-[#071330] placeholder:text-[#64748B] focus:border-[#0866FF] focus:outline-none focus:ring-2 focus:ring-[#0866FF]/20 dark:border-[#333639] dark:bg-[#16181C] dark:text-[#F1F5F9] dark:placeholder:text-[#8E96A0] dark:focus:border-[#1D9BF0] dark:focus:ring-[#1D9BF0]/25';

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your email or username'),
  password: z.string().min(1, 'Enter your password'),
});

const registerSchema = z.object({
  firstName: z.string().superRefine((val, ctx) => {
    const res = validatePersonName(val, { required: true, label: 'First name', maxLength: 60 });
    if (!res.valid) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: res.error || 'Invalid first name' });
    }
  }),
  lastName: z
    .string()
    .optional()
    .superRefine((val, ctx) => {
      const res = validatePersonName(val || '', {
        required: false,
        label: 'Last name',
        maxLength: 60,
      });
      if (!res.valid) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: res.error || 'Invalid last name' });
      }
    }),
  username: z
    .string()
    .trim()
    .min(3, 'Minimum 3 characters')
    .max(30)
    .regex(/^[a-zA-Z0-9_]+$/, 'Letters, numbers, and underscores only'),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  dateOfBirth: z.string().optional(),
});

type LoginForm = z.infer<typeof loginSchema>;
type RegisterForm = z.infer<typeof registerSchema>;

function deriveNameFromEmail(email: string): string {
  const prefix = email.split('@')[0] || '';
  const word = prefix.split(/[._-]+/)[0] || '';
  const cleaned = word.replace(/[^a-zA-Z]/g, '');
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
}

function sanitizeHandleCandidate(seed: string): string {
  const cleaned = seed
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 22);
  if (cleaned.length >= 3) return cleaned;
  return `${cleaned || 'member'}_${Math.floor(100 + Math.random() * 899)}`;
}

export const JABUTEFY_WORDMARK_SRC = '/assets/aistudio/Glossy_Cyan_Jabutefy_Wordmark_a753788c.png';

export function KithLogo({ size = 38, className = '' }: { size?: number; className?: string }) {
  return (
    <img
      src={JABUTEFY_WORDMARK_SRC}
      alt="Jabutefy"
      draggable={false}
      style={{ height: size }}
      className={`block w-auto shrink-0 select-none object-contain ${className}`}
    />
  );
}

export function KithWordmark({ className = '' }: { className?: string }) {
  return (
    <img
      src={JABUTEFY_WORDMARK_SRC}
      alt="Jabutefy"
      draggable={false}
      className={`block w-auto shrink-0 select-none object-contain ${className}`}
    />
  );
}

export function AuthGate({
  isModal = false,
  onClose,
  promptReason,
}: {
  isModal?: boolean;
  onClose?: () => void;
  promptReason?: string | null;
} = {}) {
  const setSession = useAppStore((s) => s.setSession);
  const darkMode = useAppStore((s) => s.darkMode);
  const openPrivacyCenter = useAppStore((s) => s.openPrivacyCenter);
  const queryClient = useQueryClient();
  const [registerOpen, setRegisterOpen] = useState(false);
  const [autoSignupBanner, setAutoSignupBanner] = useState<string | null>(null);
  const [deactivatedCreds, setDeactivatedCreds] = useState<LoginForm | null>(null);
  const [reactivating, setReactivating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [regErrorMsg, setRegErrorMsg] = useState<string | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [iframeGoogleUrl, setIframeGoogleUrl] = useState<string | null>(null);
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const [usernameHint, setUsernameHint] = useState<string>('');

  const providersQuery = useQuery({
    queryKey: ['auth-providers'],
    queryFn: () =>
      apiFetch<{
        googleEnabled: boolean;
        googleProviderReady?: boolean;
        emailEnabled?: boolean;
        supabaseUrl?: string;
        supabaseAnonKey?: string;
      }>('/api/auth/providers'),
    staleTime: 60_000,
    retry: false,
  });

  const activeSupabase =
    supabase ||
    getOrCreateSupabaseClient(
      providersQuery.data?.supabaseUrl,
      providersQuery.data?.supabaseAnonKey
    );

  const showGoogleSignIn =
    Boolean(activeSupabase) ||
    (isSupabaseConfigured && (providersQuery.data?.googleEnabled ?? true));

  const loginForm = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
  });

  const regForm = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
  });

  const watchedUsername = regForm.watch('username');

  useEffect(() => {
    if (!registerOpen) return;
    const cleaned = (watchedUsername || '').trim().toLowerCase();
    if (cleaned.length < 3) {
      setUsernameStatus('idle');
      setUsernameHint('');
      return;
    }
    if (!/^[a-z0-9_]{3,30}$/.test(cleaned)) {
      setUsernameStatus('idle');
      setUsernameHint('Use letters, numbers, and underscores only.');
      return;
    }
    setUsernameHint('');
    setUsernameStatus('checking');
    const t = setTimeout(async () => {
      try {
        const res = await apiFetch<{ available: boolean; reason?: string }>(
          `/api/auth/check-username?username=${encodeURIComponent(cleaned)}`
        );
        setUsernameStatus(res.available ? 'available' : 'taken');
        if (res.reason) setUsernameHint(res.reason);
      } catch {
        setUsernameStatus('idle');
      }
    }, 300);
    return () => clearTimeout(t);
  }, [watchedUsername, registerOpen]);

  const applySuggestedUsername = async () => {
    const base = sanitizeHandleCandidate(
      regForm.getValues('username') || regForm.getValues('firstName') || 'member'
    );
    const candidate = `${base.slice(0, 18)}${Math.floor(10 + Math.random() * 899)}`;
    regForm.setValue('username', candidate, { shouldValidate: true });
  };

  useEffect(() => {
    if (!isNativeMobileApp() || !googleBusy) return;
    let disposed = false;
    let finishHandle: { remove: () => Promise<void> } | null = null;
    Browser.addListener('browserFinished', () => {
      if (!disposed) {
        setGoogleBusy(false);
      }
    })
      .then((handle) => {
        if (disposed) {
          void handle.remove().catch(() => {});
        } else {
          finishHandle = handle;
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (finishHandle) {
        void finishHandle.remove().catch(() => {});
      }
    };
  }, [googleBusy]);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setDeactivatedCreds(null);
    setIframeGoogleUrl(null);
    if (!activeSupabase || providersQuery.data?.googleProviderReady === false) {
      setErrorMsg('Google sign-in is currently unavailable. Please sign in with email or create an account below.');
      return;
    }
    const nativeApp = isNativeMobileApp();
    const isEmbeddedIframe =
      !nativeApp && typeof window !== 'undefined' && window.self !== window.top;
    setGoogleBusy(true);
    try {
      const { data, error } = await activeSupabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: getOAuthRedirectUrl(),
          skipBrowserRedirect: nativeApp || isEmbeddedIframe,
        },
      });
      if (error) throw error;
      if (nativeApp) {
        if (!data?.url) {
          throw new Error('Google sign-in URL could not be started. Please try again.');
        }
        await Browser.open({
          url: data.url,
          toolbarColor: darkMode ? '#000000' : '#EFF4FA',
          presentationStyle: 'popover',
        });
        return;
      }
      if (isEmbeddedIframe) {
        if (data?.url) {
          setIframeGoogleUrl(data.url);
        } else {
          setErrorMsg('Open this app in a full browser tab to sign in with Google.');
        }
        setGoogleBusy(false);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Google sign-in could not be completed. Try again or use email.');
      setGoogleBusy(false);
    }
  };

  const triggerAutoCreateAccount = (values: LoginForm, payload?: { email?: string; username?: string; suggestedUsername?: string }) => {
    const rawId = values.identifier.trim().toLowerCase();
    const looksLikeEmail = rawId.includes('@');
    const prefillEmail = payload?.email || (looksLikeEmail ? rawId : '');
    const prefillUsername =
      payload?.suggestedUsername ||
      payload?.username ||
      (looksLikeEmail ? sanitizeHandleCandidate(rawId.split('@')[0]) : sanitizeHandleCandidate(rawId));
    const derivedFirst = looksLikeEmail ? deriveNameFromEmail(rawId) : '';

    regForm.reset({
      firstName: derivedFirst,
      lastName: '',
      username: prefillUsername,
      email: prefillEmail,
      password: values.password,
      dateOfBirth: '',
    });
    setRegErrorMsg(null);
    setAutoSignupBanner(
      looksLikeEmail
        ? `No account found for ${prefillEmail}. Confirm a few quick details below to create your account.`
        : `No account found for @${prefillUsername}. Complete the quick form below to create it.`
    );
    setRegisterOpen(true);
  };

  const onLogin = async (values: LoginForm) => {
    setErrorMsg(null);
    setDeactivatedCreds(null);
    try {
      const data = await apiFetch<{ token: string; user: SelfUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      setSession(data.token, data.user);
      await queryClient.invalidateQueries();
    } catch (err: any) {
      if (err?.code === 'ACCOUNT_NOT_FOUND') {
        triggerAutoCreateAccount(values, err?.data);
        return;
      }
      if (err?.code === 'ACCOUNT_DEACTIVATED') {
        setDeactivatedCreds(values);
      }
      setErrorMsg(err?.message || 'The email or password you entered is incorrect.');
    }
  };

  const handleReactivateAndSignIn = async () => {
    if (!deactivatedCreds) return;
    setReactivating(true);
    setErrorMsg(null);
    try {
      const data = await apiFetch<{ token: string; user: SelfUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ ...deactivatedCreds, reactivate: true }),
      });
      setDeactivatedCreds(null);
      setSession(data.token, data.user);
      await queryClient.invalidateQueries();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not reactivate account.');
    } finally {
      setReactivating(false);
    }
  };

  const onRegister = async (values: RegisterForm) => {
    setRegErrorMsg(null);
    if (usernameStatus === 'taken') {
      setRegErrorMsg('Please choose an available username');
      return;
    }
    try {
      const data = await apiFetch<{ token: string; user: SelfUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          ...values,
          lastName: values.lastName ?? '',
          dateOfBirth: values.dateOfBirth || null,
        }),
      });
      setRegisterOpen(false);
      setAutoSignupBanner(null);
      setSession(data.token, data.user);
      await queryClient.invalidateQueries();
    } catch (err: any) {
      setRegErrorMsg(err?.message || 'Unable to create account');
    }
  };

  useEffect(() => {
    if (!isModal && !registerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (registerOpen) {
        setRegisterOpen(false);
      } else if (isModal && onClose) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isModal, onClose, registerOpen]);

  return (
    <div
      onClick={
        isModal
          ? (e) => {
              if (e.target === e.currentTarget && onClose) onClose();
            }
          : undefined
      }
      className={
        isModal
          ? 'fixed inset-0 z-[100] flex min-h-screen items-center justify-center overflow-y-auto bg-black/55 px-4 py-8 backdrop-blur-[2px]'
          : 'min-h-screen bg-[var(--fb-canvas)] flex flex-col justify-center px-4 py-10'
      }
    >
      <div
        className={
          isModal
            ? 'relative mx-auto w-full max-w-[920px] rounded-2xl border border-[var(--fb-border)] bg-[var(--fb-canvas)] p-6 shadow-2xl sm:p-8'
            : 'mx-auto w-full max-w-[980px]'
        }
      >
        {isModal && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in"
            className="absolute right-3.5 top-3.5 flex h-9 w-9 items-center justify-center rounded-full bg-[#E4E6EB] text-[#050505] transition-colors hover:bg-[#D8DADF] dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:hover:bg-[#4E4F50]"
          >
            <X className="h-5 w-5" />
          </button>
        )}
        {isModal && promptReason && (
          <div className="mb-5 rounded-lg border border-[#0866FF]/25 bg-[#EBF5FF] px-4 py-2.5 pr-12 text-sm font-medium text-[#0866FF] dark:border-[#5AA7FF]/30 dark:bg-[#263951] dark:text-[#5AA7FF]">
            {promptReason}
          </div>
        )}
        <div className="flex flex-col items-center justify-between gap-10 lg:flex-row lg:items-center lg:gap-12">
          {/* Left Classic Brand Showcase */}
          <div className="w-full max-w-[500px] text-center lg:text-left">
            <div className="inline-flex items-center justify-center lg:justify-start">
              <KithWordmark className="h-[68px] sm:h-[82px]" />
            </div>
            <h1
              className="mt-3 text-[1.375rem] font-normal leading-[1.3] text-[#1C1E21] dark:text-[#E4E6EB] sm:text-[1.625rem]"
              style={{ textWrap: 'balance' }}
            >
              Connect with friends and the world around you on jabutefy.
            </h1>

            <div className="mt-6 hidden overflow-hidden rounded-xl shadow-[0_2px_8px_rgba(0,0,0,0.08)] aspect-[16/9] bg-[#E4E6EB] dark:bg-[#242526] lg:block">
              {!heroImgFailed ? (
                <img
                  src={HERO_IMAGE}
                  alt="Friends sharing stories around a sunlit table"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-[#EBF5FF] dark:bg-[#263951] p-6">
                  <KithWordmark className="h-14" />
                </div>
              )}
            </div>
          </div>

          {/* Login Card */}
          <div className="w-full max-w-[396px] shrink-0">
            <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-4 fb-card-shadow">
              {errorMsg && (
                <div
                  role="alert"
                  className="mb-3 rounded-md border border-[#E41E3F]/30 bg-[#FFF0F2] px-3 py-2 text-[0.8125rem] text-[#C41230] dark:bg-red-950/40 dark:text-red-300"
                >
                  <p>{errorMsg}</p>
                  {deactivatedCreds && (
                    <button
                      type="button"
                      disabled={reactivating}
                      onClick={handleReactivateAndSignIn}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-[#0866FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#075CE6] disabled:opacity-50"
                    >
                      {reactivating ? 'Reactivating...' : 'Reactivate & Sign In'}
                    </button>
                  )}
                </div>
              )}

              <form onSubmit={loginForm.handleSubmit(onLogin)} className="space-y-3">
                <div>
                  <input
                    type="text"
                    autoComplete="username"
                    placeholder="Email address or username"
                    {...loginForm.register('identifier')}
                    className={INPUT_CLASS}
                  />
                  {loginForm.formState.errors.identifier && (
                    <p className="mt-1 text-xs text-[#E41E3F]">
                      {loginForm.formState.errors.identifier.message}
                    </p>
                  )}
                </div>

                <div>
                  <div className="relative">
                    <input
                      type={showLoginPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Password"
                      {...loginForm.register('password')}
                      className={`${INPUT_CLASS} pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((prev) => !prev)}
                      aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#2F3336]"
                    >
                      {showLoginPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {loginForm.formState.errors.password && (
                    <p className="mt-1 text-xs text-[#E41E3F]">
                      {loginForm.formState.errors.password.message}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={loginForm.formState.isSubmitting}
                  className="w-full rounded-md bg-[#0866FF] py-3 text-[1.125rem] font-bold text-white transition-colors hover:bg-[#075CE6] active:scale-[0.99] disabled:opacity-60"
                >
                  {loginForm.formState.isSubmitting ? 'Logging in...' : 'Log in'}
                </button>
              </form>

              {showGoogleSignIn && (
                <>
                  <button
                    type="button"
                    disabled={googleBusy}
                    onClick={handleGoogleSignIn}
                    className="mt-3 flex w-full items-center justify-center gap-2.5 rounded-md border border-[#CBD5E1] bg-white px-4 py-2.5 text-[0.875rem] font-semibold text-[#071330] transition-colors hover:bg-[#F5F6F7] disabled:opacity-60 dark:border-[#333639] dark:bg-[#16181C] dark:text-[#F1F5F9] dark:hover:bg-[#1D1F23]"
                  >
                    {googleBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                        />
                      </svg>
                    )}
                    <span>Continue with Google</span>
                  </button>
                  {iframeGoogleUrl && (
                    <div className="mt-2 rounded-md border border-[#0866FF]/25 bg-[#EBF5FF] px-3 py-2 text-center text-[0.75rem] text-[#0866FF] dark:border-[#5AA7FF]/30 dark:bg-[#263951] dark:text-[#5AA7FF]">
                      Google sign-in cannot run inside an embedded preview.{' '}
                      <a
                        href={iframeGoogleUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold underline"
                      >
                        Continue in a new tab
                      </a>
                    </div>
                  )}
                </>
              )}

              <div className="my-5 border-b border-[var(--fb-border)]" />

              <div className="flex justify-center pb-1">
                <button
                  type="button"
                  onClick={() => {
                    setRegErrorMsg(null);
                    setAutoSignupBanner(null);
                    regForm.reset({
                      firstName: '',
                      lastName: '',
                      username: '',
                      email: '',
                      password: '',
                      dateOfBirth: '',
                    });
                    setRegisterOpen(true);
                  }}
                  className="rounded-md bg-[#42B72A] px-5 py-3 text-[1rem] font-bold text-white transition-colors hover:bg-[#36A420] active:scale-[0.99]"
                >
                  Create new account
                </button>
              </div>
            </div>

            <p className="mt-5 text-center text-[0.78125rem] leading-relaxed text-[var(--fb-ink-muted)]">
              By signing in, you agree to jabutefy&apos;s{' '}
              <button
                type="button"
                onClick={() => openPrivacyCenter('terms')}
                className="font-semibold text-[var(--fb-ink)] underline-offset-2 hover:underline"
              >
                Terms of Use
              </button>{' '}
              and acknowledge our{' '}
              <button
                type="button"
                onClick={() => openPrivacyCenter('privacy')}
                className="font-semibold text-[var(--fb-ink)] underline-offset-2 hover:underline"
              >
                Privacy Policy
              </button>{' '}
              and{' '}
              <button
                type="button"
                onClick={() => openPrivacyCenter('storage')}
                className="font-semibold text-[var(--fb-ink)] underline-offset-2 hover:underline"
              >
                Storage Notice
              </button>
              .
            </p>
          </div>
        </div>
      </div>

      {/* Streamlined Sign Up / Auto Create Account Modal */}
      {registerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--fb-canvas)]/80 p-4 backdrop-blur-[2px] dark:bg-black/75"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setRegisterOpen(false);
          }}
        >
          <div className="w-full max-w-[432px] overflow-hidden rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] shadow-2xl">
            <div className="flex items-start justify-between border-b border-[var(--fb-border)] px-4 py-3">
              <div>
                <h2 className="text-[1.625rem] font-bold leading-tight text-[var(--fb-ink)]">
                  Create Account
                </h2>
                <p className="text-[0.875rem] text-[var(--fb-ink-muted)]">
                  Quick &amp; simple setup to join jabutefy.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRegisterOpen(false)}
                aria-label="Close sign up"
                className="rounded-full p-1 text-[var(--fb-ink-muted)] hover:bg-[var(--fb-surface-alt)]"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <form onSubmit={regForm.handleSubmit(onRegister)} className="space-y-3 p-4">
              {autoSignupBanner && (
                <div className="flex items-start gap-2 rounded-lg border border-[#0866FF]/30 bg-[#EBF5FF] px-3 py-2 text-[0.8125rem] font-medium text-[#0866FF] dark:border-[#1D9BF0]/30 dark:bg-[#0A2538] dark:text-[#60A5FA]">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{autoSignupBanner}</span>
                </div>
              )}

              {regErrorMsg && (
                <div
                  role="alert"
                  className="rounded-md border border-[#E41E3F]/30 bg-[#FFF0F2] px-3 py-2 text-[0.8125rem] text-[#C41230] dark:bg-red-950/40 dark:text-red-300"
                >
                  {regErrorMsg}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <input
                    type="text"
                    autoComplete="given-name"
                    placeholder="First name"
                    {...regForm.register('firstName')}
                    className={COMPACT_INPUT_CLASS}
                  />
                  {regForm.formState.errors.firstName && (
                    <p className="mt-1 text-xs text-[#E41E3F]">
                      {regForm.formState.errors.firstName.message}
                    </p>
                  )}
                </div>
                <div>
                  <input
                    type="text"
                    autoComplete="family-name"
                    placeholder="Surname (optional)"
                    {...regForm.register('lastName')}
                    className={COMPACT_INPUT_CLASS}
                  />
                  {regForm.formState.errors.lastName && (
                    <p className="mt-1 text-xs text-[#E41E3F]">
                      {regForm.formState.errors.lastName.message}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <div className="relative">
                  <input
                    type="text"
                    autoComplete="username"
                    placeholder="Username (e.g. alex_morgan)"
                    {...regForm.register('username')}
                    className={`${COMPACT_INPUT_CLASS} pr-9`}
                  />
                  {usernameStatus === 'checking' && (
                    <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-[var(--fb-blue)]" />
                  )}
                  {usernameStatus === 'available' && (
                    <Check className="absolute right-3 top-3 h-4 w-4 text-[#2EAD4B]" />
                  )}
                </div>
                {usernameStatus === 'available' && (
                  <p className="mt-1 text-xs font-medium text-[#2EAD4B]">
                    Username is available
                  </p>
                )}
                {usernameStatus === 'taken' && (
                  <div className="mt-1 flex items-center justify-between text-xs">
                    <span className="text-[#E41E3F]">That username is already taken</span>
                    <button
                      type="button"
                      onClick={applySuggestedUsername}
                      className="font-semibold text-[var(--fb-blue)] hover:underline"
                    >
                      Try another
                    </button>
                  </div>
                )}
                {usernameHint && usernameStatus !== 'taken' && (
                  <p className="mt-1 text-xs text-[var(--fb-ink-muted)]">{usernameHint}</p>
                )}
                {regForm.formState.errors.username && (
                  <p className="mt-1 text-xs text-[#E41E3F]">
                    {regForm.formState.errors.username.message}
                  </p>
                )}
              </div>

              <div>
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="Email address"
                  {...regForm.register('email')}
                  className={COMPACT_INPUT_CLASS}
                />
                {regForm.formState.errors.email && (
                  <p className="mt-1 text-xs text-[#E41E3F]">
                    {regForm.formState.errors.email.message}
                  </p>
                )}
              </div>

              <div>
                <div className="relative">
                  <input
                    type={showRegPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="New password (min 8 characters)"
                    {...regForm.register('password')}
                    className={`${COMPACT_INPUT_CLASS} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPassword((prev) => !prev)}
                    aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#606770] hover:bg-[#E4E6EB] dark:text-[#B0B3B8] dark:hover:bg-[#2F3336]"
                  >
                    {showRegPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {regForm.formState.errors.password && (
                  <p className="mt-1 text-xs text-[#E41E3F]">
                    {regForm.formState.errors.password.message}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[0.75rem] font-medium text-[var(--fb-ink-muted)]">
                  Birthday (optional)
                </label>
                <input
                  type="date"
                  {...regForm.register('dateOfBirth')}
                  className={`mt-1 ${COMPACT_INPUT_CLASS}`}
                />
              </div>

              <p className="pt-1 text-[0.75rem] leading-relaxed text-[var(--fb-ink-muted)]">
                By tapping Create Account, you agree to our{' '}
                <button
                  type="button"
                  onClick={() => openPrivacyCenter('terms')}
                  className="font-semibold text-[var(--fb-blue)] hover:underline"
                >
                  Terms of Use
                </button>{' '}
                and acknowledge our{' '}
                <button
                  type="button"
                  onClick={() => openPrivacyCenter('privacy')}
                  className="font-semibold text-[var(--fb-blue)] hover:underline"
                >
                  Privacy Policy
                </button>{' '}
                and{' '}
                <button
                  type="button"
                  onClick={() => openPrivacyCenter('storage')}
                  className="font-semibold text-[var(--fb-blue)] hover:underline"
                >
                  Cookies &amp; Storage Notice
                </button>
                .
              </p>

              <div className="flex justify-center pt-1.5">
                <button
                  type="submit"
                  disabled={regForm.formState.isSubmitting || usernameStatus === 'taken'}
                  className="min-w-[200px] rounded-md bg-[#00A400] px-8 py-2.5 text-[1.0625rem] font-bold text-white transition-colors hover:bg-[#008F00] disabled:opacity-50"
                >
                  {regForm.formState.isSubmitting ? 'Creating account...' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export function CompleteNewAccountModal() {
  const user = useAppStore((s) => s.user);
  const onboardingNewUser = useAppStore((s) => s.onboardingNewUser);
  const setOnboardingNewUser = useAppStore((s) => s.setOnboardingNewUser);
  const setUser = useAppStore((s) => s.setUser);
  const queryClient = useQueryClient();

  const [username, setUsername] = useState(user?.username || '');
  const [firstName, setFirstName] = useState(user?.firstName || '');
  const [status, setStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (onboardingNewUser && user) {
      setUsername(user.username);
      setFirstName(user.firstName);
      setErrMsg(null);
      setStatus('available');
    }
  }, [onboardingNewUser, user]);

  useEffect(() => {
    if (!onboardingNewUser || !user) return;
    const cleaned = username.trim().toLowerCase();
    if (cleaned === user.username) {
      setStatus('available');
      return;
    }
    if (!/^[a-z0-9_]{3,30}$/.test(cleaned)) {
      setStatus('idle');
      return;
    }
    setStatus('checking');
    const t = setTimeout(async () => {
      try {
        const res = await apiFetch<{ available: boolean }>(
          `/api/auth/check-username?username=${encodeURIComponent(cleaned)}`
        );
        setStatus(res.available ? 'available' : 'taken');
      } catch {
        setStatus('idle');
      }
    }, 300);
    return () => clearTimeout(t);
  }, [username, onboardingNewUser, user]);

  if (!onboardingNewUser || !user) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(`jabutefy_onboarded_${user.id}`, '1');
    } catch {
      // Ignore storage error
    }
    setOnboardingNewUser(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    const cleaned = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(cleaned)) {
      setErrMsg('Username must be 3–30 letters, numbers, or underscores.');
      return;
    }
    if (status === 'taken') {
      setErrMsg('That username is already taken.');
      return;
    }
    const nameCheck = validatePersonName(firstName, {
      required: true,
      label: 'Display name',
      maxLength: 60,
    });
    if (!nameCheck.valid) {
      setErrMsg(nameCheck.error || 'Enter a valid name');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ user: SelfUser }>('/api/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({
          username: cleaned,
          firstName: nameCheck.value,
        }),
      });
      setUser(res.user);
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      dismiss();
    } catch (err: any) {
      setErrMsg(err?.message || 'Could not update username.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-[400px] overflow-hidden rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] shadow-2xl">
        <div className="border-b border-[var(--fb-border)] px-5 py-4">
          <h2 className="text-[1.25rem] font-bold text-[var(--fb-ink)]">Finish your account</h2>
          <p className="mt-0.5 text-[0.8125rem] text-[var(--fb-ink-muted)]">
            Welcome! Choose your unique handle so friends can find you.
          </p>
        </div>

        <form onSubmit={handleSave} className="space-y-3.5 p-5">
          {errMsg && (
            <div className="rounded-md border border-[#E41E3F]/30 bg-[#FFF0F2] px-3 py-2 text-xs text-[#C41230] dark:bg-red-950/40 dark:text-red-300">
              {errMsg}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--fb-ink-muted)]">
              Display name
            </label>
            <input
              type="text"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="First name"
              className={COMPACT_INPUT_CLASS}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--fb-ink-muted)]">
              Username
            </label>
            <div className="relative">
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Choose a username"
                className={`${COMPACT_INPUT_CLASS} pr-9`}
              />
              {status === 'checking' && (
                <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-[var(--fb-blue)]" />
              )}
              {status === 'available' && (
                <Check className="absolute right-3 top-3 h-4 w-4 text-[#2EAD4B]" />
              )}
            </div>
            {status === 'available' && (
              <p className="mt-1 text-xs font-medium text-[#2EAD4B]">Username is available</p>
            )}
            {status === 'taken' && (
              <p className="mt-1 text-xs text-[#E41E3F]">That username is already taken</p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={dismiss}
              className="rounded-lg bg-[var(--fb-button)] px-4 py-2 text-sm font-semibold text-[var(--fb-ink)] hover:bg-[var(--fb-button-hover)]"
            >
              Keep @{user.username}
            </button>
            <button
              type="submit"
              disabled={saving || status === 'taken'}
              className="rounded-lg bg-[var(--fb-blue)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--fb-blue-hover)] disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Continue'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AuthModal() {
  const authModalOpen = useAppStore((s) => s.authModalOpen);
  const authPromptReason = useAppStore((s) => s.authPromptReason);
  const closeAuthModal = useAppStore((s) => s.closeAuthModal);

  if (!authModalOpen) return null;

  return <AuthGate isModal onClose={closeAuthModal} promptReason={authPromptReason} />;
}
