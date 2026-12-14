import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getOrCreateSupabaseClient, isSupabaseConfigured, supabase } from '../lib/supabase';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Check, Eye, EyeOff, Loader2, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAppStore, type SelfUser } from '../store/useAppStore';

const HERO_IMAGE = '/src/assets/images/kith_welcome_hero_1796236543581.jpg';

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your email or username'),
  password: z.string().min(1, 'Enter your password'),
});

const registerSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required'),
  lastName: z.string().trim().optional(),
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
  const queryClient = useQueryClient();
  const [registerOpen, setRegisterOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [regErrorMsg, setRegErrorMsg] = useState<string | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [iframeGoogleUrl, setIframeGoogleUrl] = useState<string | null>(null);
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');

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
    if (cleaned.length < 3 || !/^[a-z0-9_]+$/.test(cleaned)) {
      setUsernameStatus('idle');
      return;
    }
    setUsernameStatus('checking');
    const t = setTimeout(async () => {
      try {
        const res = await apiFetch<{ available: boolean }>(
          `/api/auth/check-username?username=${encodeURIComponent(cleaned)}`
        );
        setUsernameStatus(res.available ? 'available' : 'taken');
      } catch {
        setUsernameStatus('idle');
      }
    }, 350);
    return () => clearTimeout(t);
  }, [watchedUsername, registerOpen]);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setIframeGoogleUrl(null);
    if (!activeSupabase) {
      setErrorMsg('Google sign-in is unavailable because Supabase auth keys are not configured.');
      return;
    }
    if (providersQuery.data?.googleProviderReady === false) {
      setErrorMsg(
        'Google sign-in is not turned on in Supabase yet. Enable Google under Authentication → Sign In / Providers in your Supabase Dashboard.'
      );
      return;
    }
    const isEmbeddedIframe = typeof window !== 'undefined' && window.self !== window.top;
    setGoogleBusy(true);
    try {
      const { data, error } = await activeSupabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
          skipBrowserRedirect: isEmbeddedIframe,
        },
      });
      if (error) throw error;
      if (isEmbeddedIframe) {
        if (data?.url) {
          setIframeGoogleUrl(data.url);
        } else {
          setErrorMsg('Open this app in a full browser tab to sign in with Google.');
        }
        setGoogleBusy(false);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Google sign-in could not be completed.');
      setGoogleBusy(false);
    }
  };

  const onLogin = async (values: LoginForm) => {
    setErrorMsg(null);
    try {
      const data = await apiFetch<{ token: string; user: SelfUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      setSession(data.token, data.user);
      await queryClient.invalidateQueries();
    } catch (err: any) {
      setErrorMsg(err?.message || 'The email or password you entered is incorrect.');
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
              className="mt-3 text-[22px] font-normal leading-[1.3] text-[#1C1E21] dark:text-[#E4E6EB] sm:text-[26px]"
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
                  className="mb-3 rounded-md border border-[#E41E3F]/30 bg-[#FFF0F2] px-3 py-2 text-[13px] text-[#C41230] dark:bg-red-950/40 dark:text-red-300"
                >
                  {errorMsg}
                </div>
              )}

              <form onSubmit={loginForm.handleSubmit(onLogin)} className="space-y-3">
                <div>
                  <input
                    type="text"
                    autoComplete="username"
                    placeholder="Email address or username"
                    {...loginForm.register('identifier')}
                    className="w-full rounded-md border border-[#DDDFE2] bg-white px-4 py-3.5 text-[16px] text-[#1D2129] placeholder:text-[#8A8D91] focus:border-[#0866FF] focus:outline-none focus:ring-2 focus:ring-[#E7F3FF] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:placeholder:text-[#B0B3B8] dark:focus:ring-[#263951]"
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
                      className="w-full rounded-md border border-[#DDDFE2] bg-white px-4 py-3.5 pr-11 text-[16px] text-[#1D2129] placeholder:text-[#8A8D91] focus:border-[#0866FF] focus:outline-none focus:ring-2 focus:ring-[#E7F3FF] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:placeholder:text-[#B0B3B8] dark:focus:ring-[#263951]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((prev) => !prev)}
                      aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#4E4F50]"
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
                  className="w-full rounded-md bg-[#0866FF] py-3 text-[19px] font-bold text-white transition-colors hover:bg-[#075CE6] active:scale-[0.99] disabled:opacity-60"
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
                    className="mt-3 flex w-full items-center justify-center gap-2.5 rounded-md border border-[#DDDFE2] bg-white px-4 py-2.5 text-[14px] font-semibold text-[#1C1E21] transition-colors hover:bg-[#F5F6F7] disabled:opacity-60 dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:hover:bg-[#4E4F50]"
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
                    <div className="mt-2 rounded-md border border-[#0866FF]/25 bg-[#EBF5FF] px-3 py-2 text-center text-[12px] text-[#0866FF] dark:border-[#5AA7FF]/30 dark:bg-[#263951] dark:text-[#5AA7FF]">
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

              <div className="my-5 border-b border-[#DADDE1] dark:border-[#3E4042]" />

              <div className="flex justify-center pb-1">
                <button
                  type="button"
                  onClick={() => {
                    setRegErrorMsg(null);
                    setRegisterOpen(true);
                  }}
                  className="rounded-md bg-[#42B72A] px-5 py-3 text-[16px] font-bold text-white transition-colors hover:bg-[#36A420] active:scale-[0.99]"
                >
                  Create new account
                </button>
              </div>
            </div>

            <p className="mt-6 text-center text-[13px] text-[#65676B] dark:text-[#B0B3B8]">
              Share moments, message friends in real time, and join local communities.
            </p>
          </div>
        </div>
      </div>

      {/* Classic Sign Up Modal */}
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
                <h2 className="text-[28px] font-bold leading-tight text-[#1C1E21] dark:text-[#E4E6EB]">
                  Sign Up
                </h2>
                <p className="text-[14px] text-[#606770] dark:text-[#B0B3B8]">
                  It&apos;s quick and easy.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRegisterOpen(false)}
                aria-label="Close sign up"
                className="rounded-full p-1 text-[#606770] hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <form onSubmit={regForm.handleSubmit(onRegister)} className="space-y-3 p-4">
              {regErrorMsg && (
                <div
                  role="alert"
                  className="rounded-md border border-[#E41E3F]/30 bg-[#FFF0F2] px-3 py-2 text-[13px] text-[#C41230] dark:bg-red-950/40 dark:text-red-300"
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
                    className="w-full rounded-[5px] border border-[#CCD0D5] bg-[#F5F6F7] px-3 py-2.5 text-[14px] text-[#1C1E21] focus:border-[#0866FF] focus:bg-white focus:outline-none dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                  />
                  {regForm.formState.errors.firstName && (
                    <p className="mt-1 text-xs text-[#E41E3F]">
                      {regForm.formState.errors.firstName.message}
                    </p>
                  )}
                </div>
                <input
                  type="text"
                  autoComplete="family-name"
                  placeholder="Surname"
                  {...regForm.register('lastName')}
                  className="w-full rounded-[5px] border border-[#CCD0D5] bg-[#F5F6F7] px-3 py-2.5 text-[14px] text-[#1C1E21] focus:border-[#0866FF] focus:bg-white focus:outline-none dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                />
              </div>

              <div className="relative">
                <input
                  type="text"
                  autoComplete="username"
                  placeholder="Username (e.g. alex_morgan)"
                  {...regForm.register('username')}
                  className="w-full rounded-[5px] border border-[#CCD0D5] bg-[#F5F6F7] px-3 py-2.5 pr-9 text-[14px] text-[#1C1E21] focus:border-[#0866FF] focus:bg-white focus:outline-none dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                />
                {usernameStatus === 'available' && (
                  <Check className="absolute right-3 top-3 h-4 w-4 text-[#31A24C]" />
                )}
                {usernameStatus === 'taken' && (
                  <p className="mt-1 text-xs text-[#E41E3F]">That username is already taken</p>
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
                  className="w-full rounded-[5px] border border-[#CCD0D5] bg-[#F5F6F7] px-3 py-2.5 text-[14px] text-[#1C1E21] focus:border-[#0866FF] focus:bg-white focus:outline-none dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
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
                    className="w-full rounded-[5px] border border-[#CCD0D5] bg-[#F5F6F7] px-3 py-2.5 pr-10 text-[14px] text-[#1C1E21] focus:border-[#0866FF] focus:bg-white focus:outline-none dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPassword((prev) => !prev)}
                    aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#606770] hover:bg-[#E4E6EB] dark:text-[#B0B3B8] dark:hover:bg-[#4E4F50]"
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
                <label className="block text-[12px] font-medium text-[#606770] dark:text-[#B0B3B8]">
                  Birthday (optional)
                </label>
                <input
                  type="date"
                  {...regForm.register('dateOfBirth')}
                  className="mt-1 w-full rounded-[5px] border border-[#CCD0D5] bg-white px-3 py-2 text-[14px] text-[#1C1E21] focus:border-[#0866FF] focus:outline-none dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                />
              </div>

              <div className="flex justify-center pt-2">
                <button
                  type="submit"
                  disabled={regForm.formState.isSubmitting}
                  className="min-w-[194px] rounded-md bg-[#00A400] px-8 py-2.5 text-[17px] font-bold text-white transition-colors hover:bg-[#008F00] disabled:opacity-60"
                >
                  {regForm.formState.isSubmitting ? 'Signing up...' : 'Sign Up'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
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
