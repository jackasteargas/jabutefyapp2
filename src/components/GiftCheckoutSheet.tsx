import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Coins,
  CreditCard,
  Gift,
  Globe,
  Loader2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wallet,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  SUPPORTED_CURRENCIES,
  detectUserCurrency,
  formatConvertedFromKes,
  saveUserCurrency,
} from '../lib/currency';
import { useAppStore } from '../store/useAppStore';
import { Avatar } from './ui/Primitives';

export type GiftPaymentMethod = 'google_pay' | 'paypal' | 'card_momo';

export interface GiftBundleItem {
  id: number;
  slug: string;
  name: string;
  icon: string;
  gifUrl: string;
  coins: number;
  amountMinor: number;
  currency: string;
  displayPrice: string;
  badgeColor: string;
}

interface GiftBundlesResponse {
  mode: 'mock_test' | 'test' | 'live';
  isTestMode: boolean;
  currency: string;
  bundles: GiftBundleItem[];
}

interface WalletMeResponse {
  approved?: boolean;
  mode?: string;
  isTestMode?: boolean;
  currency?: string;
  wallet?: {
    availableMinor: number;
    availableDisplay: string;
    totalEarnedMinor: number;
    totalEarnedDisplay: string;
    totalGiftsReceived: number;
    totalCoinsReceived: number;
  };
}

interface CheckoutResponse {
  mode: 'in_app_test' | 'inline_checkout';
  paymentMethod: GiftPaymentMethod;
  reference: string;
  accessCode?: string;
  publicKey?: string;
  displayPrice: string;
  coins: number;
  giftName: string;
  giftIcon: string;
}

interface GiftCheckoutSheetProps {
  open: boolean;
  onClose: () => void;
  postId: number;
  recipient: {
    id: number;
    fullName: string;
    username: string;
    avatarUrl?: string;
  };
  onGiftSent?: (gift: { giftIcon: string; giftName: string; coins: number }) => void;
}

const CONFETTI_PIECES = Array.from({ length: 20 }, (_, i) => {
  const angle = (i / 20) * Math.PI * 2;
  const dist = 64 + (i % 3) * 28;
  return {
    id: i,
    x: Math.cos(angle) * dist,
    y: Math.sin(angle) * dist - 14,
    rotate: (i % 2 === 0 ? 1 : -1) * (120 + i * 16),
    color: ['#EC4899', '#A855F7', '#F59E0B', '#06B6D4', '#22C55E', '#F472B6'][i % 6],
  };
});

const PAYMENT_METHODS: Array<{
  id: GiftPaymentMethod;
  label: string;
  subtitle: string;
}> = [
  { id: 'google_pay', label: 'Google Pay', subtitle: 'One-tap express checkout' },
  { id: 'paypal', label: 'PayPal', subtitle: 'Pay with your wallet' },
  { id: 'card_momo', label: 'Card / Mobile Money', subtitle: 'Visa, Mastercard & M-Pesa' },
];

const INLINE_SCRIPT_URL = 'https://js.paystack.co/v2/inline.js';

function loadInlineCheckoutScript(): Promise<any> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  const w = window as any;
  if (w.PaystackPop) return Promise.resolve(w.PaystackPop);

  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${INLINE_SCRIPT_URL}"]`) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve((window as any).PaystackPop));
      existing.addEventListener('error', () => reject(new Error('Failed to load checkout popup')));
      return;
    }
    const script = document.createElement('script');
    script.src = INLINE_SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      if ((window as any).PaystackPop) resolve((window as any).PaystackPop);
      else reject(new Error('Checkout popup unavailable'));
    };
    script.onerror = () => reject(new Error('Unable to load secure checkout popup'));
    document.head.appendChild(script);
  });
}

function AnimatedCoinCounter({ value }: { value: number }) {
  const [displayValue, setDisplayValue] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    const from = prevRef.current;
    const to = value;
    prevRef.current = value;
    if (from === to) {
      setDisplayValue(to);
      return;
    }
    const durationMs = 450;
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(from + (to - from) * eased));
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value]);

  return <span className="font-mono-tabular">{displayValue.toLocaleString()}</span>;
}

function PaymentMethodBadge({ id }: { id: GiftPaymentMethod }) {
  if (id === 'google_pay') {
    return (
      <span className="inline-flex h-8 w-11 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white text-[11px] font-extrabold text-slate-900 shadow-sm">
        <span className="text-[#4285F4]">G</span>
        <span className="ml-0.5 text-slate-800">Pay</span>
      </span>
    );
  }
  if (id === 'paypal') {
    return (
      <span className="inline-flex h-8 w-11 shrink-0 items-center justify-center rounded-lg bg-[#003087] text-[10px] font-extrabold italic tracking-tight text-white shadow-sm ring-1 ring-white/10">
        <span className="text-white">Pay</span>
        <span className="text-[#009CDE]">P</span>
      </span>
    );
  }
  return (
    <span className="inline-flex h-8 w-11 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm ring-1 ring-white/15">
      <CreditCard className="h-4 w-4" />
    </span>
  );
}

function GiftArtwork({
  bundle,
  size = 'md',
}: {
  bundle: GiftBundleItem;
  size?: 'md' | 'lg';
}) {
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [bundle.gifUrl]);

  const cls = size === 'lg' ? 'h-24 w-24 sm:h-28 sm:w-28' : 'h-10 w-10 sm:h-11 sm:w-11';
  const emojiCls = size === 'lg' ? 'text-6xl sm:text-7xl' : 'text-3xl';

  if (bundle.gifUrl && !imgFailed) {
    return (
      <img
        src={bundle.gifUrl}
        alt={bundle.name}
        onError={() => setImgFailed(true)}
        className={`${cls} object-contain drop-shadow-[0_10px_22px_rgba(236,72,153,0.35)]`}
      />
    );
  }
  return (
    <span
      className={`${emojiCls} leading-none select-none drop-shadow-[0_10px_24px_rgba(236,72,153,0.4)]`}
    >
      {bundle.icon}
    </span>
  );
}

export function GiftCheckoutSheet({
  open,
  onClose,
  postId,
  recipient,
  onGiftSent,
}: GiftCheckoutSheetProps) {
  const user = useAppStore((s) => s.user);
  const wsConnected = useAppStore((s) => s.wsConnected);
  const queryClient = useQueryClient();
  const [selectedBundleId, setSelectedBundleId] = useState<number | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<GiftPaymentMethod>('google_pay');
  const [displayCurrency, setDisplayCurrency] = useState<string>(() => detectUserCurrency());
  const [note, setNote] = useState('');
  const [step, setStep] = useState<'select' | 'test_checkout' | 'verifying' | 'inline_open' | 'success' | 'declined'>('select');
  const [checkoutData, setCheckoutData] = useState<CheckoutResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const bundlesQuery = useQuery({
    queryKey: ['gift-bundles'],
    queryFn: () => apiFetch<GiftBundlesResponse>('/api/gifts/bundles'),
    enabled: open,
    staleTime: 60_000,
  });

  // Reuse the existing real-time wallet endpoint (synced via WebSocket gift:received)
  const walletQuery = useQuery({
    queryKey: ['wallet', 'me'],
    queryFn: () => apiFetch<WalletMeResponse>('/api/wallet/me'),
    enabled: open && Boolean(user),
    staleTime: 30_000,
  });

  const bundles = bundlesQuery.data?.bundles || [];
  const baseCurrency = bundlesQuery.data?.currency || 'KES';
  const selectedBundle = bundles.find((b) => b.id === selectedBundleId) || bundles[1] || bundles[0] || null;
  const popularIndex = bundles.length >= 3 ? Math.floor(bundles.length / 2) : -1;

  const formatPrice = (amountMinor: number, bundleBase = baseCurrency) =>
    formatConvertedFromKes(amountMinor, bundleBase, displayCurrency);

  useEffect(() => {
    if (open) {
      setStep('select');
      setErrorMsg('');
      setCheckoutData(null);
      setNote('');
      setDisplayCurrency(detectUserCurrency());
    }
  }, [open, postId]);

  useEffect(() => {
    if (!open || step === 'inline_open') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, step, onClose]);

  const handleCurrencyChange = (nextCode: string) => {
    setDisplayCurrency(nextCode);
    saveUserCurrency(nextCode);
  };

  const verifyInlinePayment = async (reference: string) => {
    setStep('verifying');
    setErrorMsg('');
    try {
      const res = await apiFetch<{
        status: string;
        giftName: string;
        giftIcon: string;
        coins: number;
      }>(`/api/gifts/verify/${encodeURIComponent(reference)}`);
      if (res.status === 'paid') {
        setStep('success');
        queryClient.invalidateQueries({ queryKey: ['wallet', 'me'] });
        onGiftSent?.({
          giftIcon: res.giftIcon,
          giftName: res.giftName,
          coins: res.coins,
        });
      } else {
        setStep('declined');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to verify payment right now.');
      setStep('select');
    }
  };

  const openInlinePopup = async (res: CheckoutResponse) => {
    if (!res.accessCode) {
      setErrorMsg('Unable to open secure checkout popup.');
      return;
    }
    try {
      const PopCtor = await loadInlineCheckoutScript();
      const popup = new PopCtor();
      setStep('inline_open');
      popup.resumeTransaction(res.accessCode, {
        onSuccess: () => {
          void verifyInlinePayment(res.reference);
        },
        onCancel: () => {
          setStep('select');
        },
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to open secure checkout popup.');
      setStep('select');
    }
  };

  const checkoutMutation = useMutation({
    mutationFn: () => {
      if (!selectedBundle) throw new Error('Select a gift bundle first');
      return apiFetch<CheckoutResponse>('/api/gifts/checkout', {
        method: 'POST',
        body: JSON.stringify({
          postId,
          bundleId: selectedBundle.id,
          note: note.trim(),
          paymentMethod: selectedMethod,
        }),
      });
    },
    onSuccess: (res) => {
      setErrorMsg('');
      setCheckoutData(res);
      if (res.mode === 'in_app_test') {
        setStep('test_checkout');
        return;
      }
      if (res.mode === 'inline_checkout') {
        void openInlinePopup(res);
      }
    },
    onError: (err: any) => {
      setErrorMsg(err?.message || 'Unable to start checkout. Please try again.');
    },
  });

  const testCompleteMutation = useMutation({
    mutationFn: (outcome: 'success' | 'declined') => {
      if (!checkoutData) throw new Error('Missing test order');
      return apiFetch<{
        status: string;
        giftName: string;
        giftIcon: string;
        coins: number;
      }>('/api/gifts/test-complete', {
        method: 'POST',
        body: JSON.stringify({
          reference: checkoutData.reference,
          outcome,
        }),
      });
    },
    onSuccess: (res) => {
      if (res.status === 'paid') {
        setStep('success');
        queryClient.invalidateQueries({ queryKey: ['wallet', 'me'] });
        onGiftSent?.({
          giftIcon: res.giftIcon,
          giftName: res.giftName,
          coins: res.coins,
        });
      } else {
        setStep('declined');
      }
    },
    onError: (err: any) => {
      setErrorMsg(err?.message || 'Test payment could not be completed.');
    },
  });

  const selectedPriceInfo = selectedBundle
    ? formatPrice(selectedBundle.amountMinor, selectedBundle.currency)
    : null;
  const walletCoins = walletQuery.data?.wallet?.totalCoinsReceived ?? 0;
  const showMyWalletSummary = Boolean(user && walletQuery.data?.approved && walletQuery.data?.wallet);

  return (
    <AnimatePresence>
      {open && step !== 'inline_open' && (
        <motion.div
          key="gift-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          className="fixed inset-0 z-[110] flex items-end justify-center bg-[#06040E]/80 p-0 backdrop-blur-md sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Send a gift to ${recipient.fullName}`}
        >
          <motion.div
            key="gift-panel"
            initial={{ opacity: 0, y: 36, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="relative grid max-h-[93vh] w-full max-w-[820px] grid-cols-1 overflow-x-hidden overflow-y-auto rounded-t-3xl border border-purple-400/20 bg-[#0D0A18] text-white shadow-[0_24px_80px_rgba(0,0,0,0.75)] sm:rounded-3xl md:grid-cols-12 md:overflow-hidden"
          >
            {/* Subtle ambient neon lighting */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-24 -top-24 h-64 w-64 rounded-full bg-purple-600/20 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-24 -right-24 h-64 w-64 rounded-full bg-pink-600/18 blur-3xl"
            />

            {/* LEFT SPLIT PANE — Recipient, Live Wallet & Selected Gift Showcase */}
            <div className="relative flex flex-col justify-between border-b border-white/[0.07] bg-gradient-to-br from-[#1B1033] via-[#120C24] to-[#0D0A18] p-4 sm:p-5 md:col-span-5 md:border-b-0 md:border-r md:p-6">
              {/* Top Row: Recipient & Mobile Close */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="relative shrink-0">
                    <Avatar src={recipient.avatarUrl} name={recipient.fullName} size="md" />
                    <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-gradient-to-br from-[#EC4899] to-[#A855F7] text-white ring-2 ring-[#1B1033]">
                      <Gift className="h-2.5 w-2.5" />
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold tracking-tight text-white">
                      {recipient.fullName}
                    </p>
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-purple-200/70">
                      <span className="truncate">@{recipient.username}</span>
                      {bundlesQuery.data?.isTestMode && (
                        <span className="shrink-0 rounded-full border border-amber-400/30 bg-amber-400/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-300">
                          Test
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close gift sheet"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-white/75 transition-colors hover:bg-white/15 hover:text-white md:hidden"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Selected Gift 3D Preview Stage (desktop emphasized, compact on mobile) */}
              <div className="relative my-3 flex flex-row items-center gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5 backdrop-blur-sm md:my-6 md:flex-col md:justify-center md:p-6 md:text-center">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-2xl opacity-55"
                  style={{
                    background: selectedBundle
                      ? `radial-gradient(circle at 50% 42%, ${selectedBundle.badgeColor}30, transparent 70%)`
                      : undefined,
                  }}
                />
                {selectedBundle ? (
                  <>
                    <motion.div
                      key={selectedBundle.id}
                      initial={{ scale: 0.78, rotate: -6, opacity: 0 }}
                      animate={{ scale: 1, rotate: 0, opacity: 1 }}
                      transition={{ type: 'spring', stiffness: 380, damping: 20 }}
                      className="relative z-10 flex shrink-0 items-center justify-center"
                    >
                      <GiftArtwork bundle={selectedBundle} size="lg" />
                    </motion.div>
                    <div className="relative z-10 min-w-0 flex-1 md:flex-none">
                      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-pink-300/80">
                        Selected Gift
                      </p>
                      <h3 className="mt-0.5 truncate text-lg font-extrabold tracking-tight text-white md:text-xl">
                        {selectedBundle.name}
                      </h3>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 md:justify-center">
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-0.5 text-xs font-bold text-amber-300">
                          <Coins className="h-3.5 w-3.5" />
                          {selectedBundle.coins} coins
                        </span>
                        {selectedPriceInfo && (
                          <span className="text-sm font-extrabold text-white font-mono-tabular">
                            {selectedPriceInfo.isApproximate
                              ? `~${selectedPriceInfo.formatted}`
                              : selectedPriceInfo.formatted}
                          </span>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="py-4 text-xs text-purple-200/60">
                    Choose a gift to preview
                  </div>
                )}
              </div>

              {/* Existing Real-Time Wallet Summary Pill (only for approved creators) */}
              <div className="space-y-2.5">
                {showMyWalletSummary && (
                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-white/[0.09] bg-black/30 px-3.5 py-2.5 backdrop-blur-sm">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400/25 to-pink-500/25 text-amber-300 ring-1 ring-amber-300/25">
                        <Wallet className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-purple-200/60">
                            My Coins Received
                          </span>
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              wsConnected ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                            }`}
                            title={wsConnected ? 'Live sync active' : 'Reconnecting'}
                          />
                        </div>
                        <p className="text-sm font-extrabold text-white">
                          <AnimatedCoinCounter value={walletCoins} />{' '}
                          <span className="text-[11px] font-semibold text-amber-300/90">coins</span>
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] font-bold text-emerald-300 font-mono-tabular">
                      {walletQuery.data?.wallet?.availableDisplay || ''}
                    </span>
                  </div>
                )}

                <div className="hidden items-center justify-between gap-2 text-[11px] font-medium text-purple-200/55 md:flex">
                  <span className="inline-flex items-center gap-1">
                    <Zap className="h-3 w-3 text-pink-400" />
                    Instant delivery
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="h-3 w-3 text-emerald-400" />
                    In-app checkout
                  </span>
                </div>
              </div>
            </div>

            {/* RIGHT SPLIT PANE — Gift Grid, Payment Picker & Checkout States */}
            <div className="relative flex flex-col bg-[#0D0A18] p-4 sm:p-5 md:col-span-7 md:max-h-[86vh] md:overflow-y-auto md:p-6">
              {/* Desktop Header Bar */}
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold tracking-tight text-white sm:text-lg">
                    {step === 'select'
                      ? 'Send a Gift'
                      : step === 'test_checkout'
                        ? 'Express Checkout'
                        : step === 'verifying'
                          ? 'Confirming Payment'
                          : step === 'success'
                            ? 'Gift Delivered'
                            : 'Payment Incomplete'}
                  </h2>
                  <p className="text-[11px] font-medium text-purple-200/55">
                    {step === 'select'
                      ? 'Pick a gift & complete checkout right inside the app'
                      : step === 'test_checkout'
                        ? 'Test mode — no real charge will be made'
                        : step === 'success'
                          ? `Your support reached ${recipient.fullName}`
                          : ''}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <label
                    className="relative inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.05] px-2.5 py-1 text-[11px] font-bold text-white/90 transition-colors hover:border-purple-400/40"
                    title="Display currency"
                  >
                    <Globe className="h-3 w-3 text-purple-300" />
                    <select
                      aria-label="Display currency"
                      value={displayCurrency}
                      onChange={(e) => handleCurrencyChange(e.target.value)}
                      className="cursor-pointer bg-transparent pr-0.5 text-[11px] font-bold text-white focus:outline-none [&>option]:bg-[#140F24] [&>option]:text-white"
                    >
                      {SUPPORTED_CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code}
                        </option>
                      ))}
                    </select>
                  </label>

                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close gift sheet"
                    className="hidden h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-white/75 transition-colors hover:bg-white/15 hover:text-white md:flex"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <AnimatePresence mode="wait">
                {/* STEP 1: SELECT GIFT + PAYMENT METHOD */}
                {step === 'select' && (
                  <motion.div
                    key="step-select"
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 10 }}
                    transition={{ duration: 0.18 }}
                    className="flex flex-1 flex-col"
                  >
                    {bundlesQuery.isLoading ? (
                      <div className="flex flex-1 flex-col items-center justify-center py-12 text-purple-200/70">
                        <Loader2 className="h-6 w-6 animate-spin text-pink-400" />
                        <p className="mt-2 text-xs font-medium">Loading gift catalogue…</p>
                      </div>
                    ) : bundles.length === 0 ? (
                      <p className="py-10 text-center text-sm text-purple-200/60">
                        No gift bundles are available right now.
                      </p>
                    ) : (
                      <>
                        {/* Gift Selection Cards */}
                        <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
                          {bundles.map((b, idx) => {
                            const active = selectedBundle?.id === b.id;
                            const isPopular = idx === popularIndex;
                            const priceInfo = formatPrice(b.amountMinor, b.currency);
                            return (
                              <motion.button
                                key={b.id}
                                type="button"
                                whileTap={{ scale: 0.94 }}
                                whileHover={{ y: -2 }}
                                onClick={() => setSelectedBundleId(b.id)}
                                className={`group relative flex flex-col items-center rounded-2xl border p-2.5 text-center transition-all sm:p-3 ${
                                  active
                                    ? 'border-pink-400/80 bg-gradient-to-b from-pink-500/18 to-purple-600/15 shadow-[0_0_24px_rgba(236,72,153,0.2)]'
                                    : 'border-white/[0.08] bg-white/[0.03] hover:border-purple-400/35 hover:bg-white/[0.06]'
                                }`}
                              >
                                {isPopular && (
                                  <span className="absolute -top-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-gradient-to-r from-[#EC4899] to-[#A855F7] px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white shadow-sm">
                                    Popular
                                  </span>
                                )}
                                {active && (
                                  <motion.span
                                    layoutId="gift-active-ring"
                                    className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-pink-400/70"
                                  />
                                )}
                                <div className="flex h-11 w-11 items-center justify-center transition-transform duration-200 group-hover:scale-110">
                                  <GiftArtwork bundle={b} size="md" />
                                </div>
                                <p className="mt-1.5 truncate text-[11px] font-bold text-white sm:text-xs">
                                  {b.name}
                                </p>
                                <p className="mt-0.5 inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-300 sm:text-[11px]">
                                  <Coins className="h-3 w-3" />
                                  {b.coins}
                                </p>
                                <p className="mt-0.5 text-[11px] font-extrabold text-purple-100/90 font-mono-tabular sm:text-xs">
                                  {priceInfo.isApproximate ? `~${priceInfo.formatted}` : priceInfo.formatted}
                                </p>
                              </motion.button>
                            );
                          })}
                        </div>

                        {/* Payment Methods */}
                        <div className="mt-4">
                          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-purple-200/55">
                            Payment method
                          </p>
                          <div className="grid grid-cols-1 gap-1.5">
                            {PAYMENT_METHODS.map((pm) => {
                              const active = selectedMethod === pm.id;
                              return (
                                <button
                                  key={pm.id}
                                  type="button"
                                  onClick={() => setSelectedMethod(pm.id)}
                                  className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition-all ${
                                    active
                                      ? 'border-pink-400/60 bg-gradient-to-r from-pink-500/12 to-purple-500/10'
                                      : 'border-white/[0.08] bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.05]'
                                  }`}
                                >
                                  <PaymentMethodBadge id={pm.id} />
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-bold text-white">{pm.label}</p>
                                    <p className="text-[11px] text-purple-200/55">{pm.subtitle}</p>
                                  </div>
                                  <span
                                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors ${
                                      active ? 'border-pink-400 bg-pink-500' : 'border-white/25'
                                    }`}
                                  >
                                    {active && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Optional Note */}
                        <div className="mt-3">
                          <input
                            type="text"
                            maxLength={160}
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="Write a short message with your gift (optional)…"
                            className="w-full rounded-xl border border-white/[0.09] bg-white/[0.04] px-3.5 py-2 text-sm text-white placeholder:text-purple-200/35 focus:border-pink-400/60 focus:outline-none focus:ring-2 focus:ring-pink-500/20"
                          />
                        </div>

                        {selectedBundle && selectedPriceInfo?.isApproximate && (
                          <p className="mt-2 text-center text-[11px] font-medium text-purple-200/60">
                            Approx. <strong className="text-white">{selectedPriceInfo.formatted}</strong> · Charged in {selectedBundle.currency} ({selectedBundle.displayPrice})
                          </p>
                        )}

                        {errorMsg && (
                          <p className="mt-2.5 rounded-xl border border-red-400/25 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-300">
                            {errorMsg}
                          </p>
                        )}

                        {/* Primary Action CTA */}
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.98 }}
                          disabled={!selectedBundle || checkoutMutation.isPending}
                          onClick={() => checkoutMutation.mutate()}
                          className={`mt-3.5 flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-extrabold shadow-lg transition-all hover:brightness-110 disabled:opacity-50 ${
                            selectedMethod === 'google_pay'
                              ? 'bg-white text-slate-950 shadow-white/10'
                              : selectedMethod === 'paypal'
                                ? 'bg-[#0070BA] text-white shadow-[#0070BA]/30'
                                : 'bg-gradient-to-r from-[#EC4899] via-[#D946EF] to-[#8B5CF6] text-white shadow-pink-500/25'
                          }`}
                        >
                          {checkoutMutation.isPending ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : selectedMethod === 'google_pay' ? (
                            <Smartphone className="h-4 w-4" />
                          ) : (
                            <Sparkles className="h-4 w-4" />
                          )}
                          <span>
                            {selectedBundle
                              ? selectedMethod === 'google_pay'
                                ? `Pay with G Pay · ${selectedPriceInfo?.isApproximate ? `~${selectedPriceInfo.formatted}` : selectedPriceInfo?.formatted}`
                                : selectedMethod === 'paypal'
                                  ? `Pay with PayPal · ${selectedPriceInfo?.isApproximate ? `~${selectedPriceInfo.formatted}` : selectedPriceInfo?.formatted}`
                                  : `Send ${selectedBundle.icon} ${selectedBundle.name} · ${selectedPriceInfo?.isApproximate ? `~${selectedPriceInfo.formatted}` : selectedPriceInfo?.formatted}`
                              : 'Send Gift'}
                          </span>
                        </motion.button>
                      </>
                    )}
                  </motion.div>
                )}

                {/* STEP 2: IN-APP ONE-TAP TEST CHECKOUT */}
                {step === 'test_checkout' && checkoutData && (
                  <motion.div
                    key="step-test-checkout"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.2 }}
                    className="space-y-4 py-2"
                  >
                    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-sm">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-3">
                          <PaymentMethodBadge id={checkoutData.paymentMethod} />
                          <div>
                            <p className="text-sm font-extrabold text-white">
                              {checkoutData.paymentMethod === 'google_pay'
                                ? 'Google Pay'
                                : checkoutData.paymentMethod === 'paypal'
                                  ? 'PayPal'
                                  : 'Secure Checkout'}
                            </p>
                            <p className="text-[11px] text-purple-200/60">
                              One-tap confirmation · Test Mode
                            </p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-base font-extrabold text-white font-mono-tabular">
                            {checkoutData.displayPrice}
                          </p>
                          {selectedPriceInfo?.isApproximate && (
                            <p className="text-[10px] text-purple-200/55">
                              ~{selectedPriceInfo.formatted}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="mt-3 rounded-xl bg-black/30 px-3 py-2 text-xs text-purple-100/85">
                        Sending <strong>{checkoutData.giftIcon} {checkoutData.giftName}</strong> ({checkoutData.coins} coins) to <strong>{recipient.fullName}</strong>.
                      </div>
                    </div>

                    {errorMsg && (
                      <p className="rounded-xl border border-red-400/25 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-300">
                        {errorMsg}
                      </p>
                    )}

                    <div className="space-y-2.5">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        disabled={testCompleteMutation.isPending}
                        onClick={() => testCompleteMutation.mutate('success')}
                        className={`flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-extrabold shadow-lg transition-all hover:brightness-110 disabled:opacity-50 ${
                          checkoutData.paymentMethod === 'google_pay'
                            ? 'bg-white text-slate-950'
                            : checkoutData.paymentMethod === 'paypal'
                              ? 'bg-[#0070BA] text-white'
                              : 'bg-emerald-500 text-white'
                        }`}
                      >
                        {testCompleteMutation.isPending ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4" />
                        )}
                        {checkoutData.paymentMethod === 'google_pay'
                          ? `One-Tap Pay ${checkoutData.displayPrice}`
                          : checkoutData.paymentMethod === 'paypal'
                            ? 'Confirm PayPal Payment'
                            : 'Complete Test Payment'}
                      </motion.button>

                      <button
                        type="button"
                        disabled={testCompleteMutation.isPending}
                        onClick={() => testCompleteMutation.mutate('declined')}
                        className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/12 bg-white/[0.03] py-2.5 text-sm font-bold text-purple-100/75 transition-colors hover:bg-white/[0.08]"
                      >
                        <XCircle className="h-4 w-4 text-red-400" />
                        Simulate Declined Payment
                      </button>

                      <button
                        type="button"
                        onClick={() => setStep('select')}
                        className="w-full py-1.5 text-xs font-semibold text-purple-200/55 hover:text-white"
                      >
                        ← Choose a different gift or method
                      </button>
                    </div>
                  </motion.div>
                )}

                {/* VERIFYING STATE */}
                {step === 'verifying' && (
                  <motion.div
                    key="step-verifying"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="flex flex-1 flex-col items-center justify-center py-14 text-center"
                  >
                    <Loader2 className="h-9 w-9 animate-spin text-pink-400" />
                    <h3 className="mt-4 text-base font-extrabold text-white">
                      Confirming your gift…
                    </h3>
                    <p className="mt-1 text-xs text-purple-200/60">
                      Finalizing your payment securely inside the app.
                    </p>
                  </motion.div>
                )}

                {/* SUCCESS CELEBRATION */}
                {step === 'success' && checkoutData && (
                  <motion.div
                    key="step-success"
                    initial={{ opacity: 0, scale: 0.86 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 22 }}
                    className="relative flex flex-1 flex-col items-center justify-center py-8 text-center"
                  >
                    <div className="relative flex h-24 w-24 items-center justify-center">
                      {CONFETTI_PIECES.map((piece) => (
                        <motion.span
                          key={piece.id}
                          initial={{ x: 0, y: 0, opacity: 1, scale: 0.4, rotate: 0 }}
                          animate={{
                            x: piece.x,
                            y: piece.y,
                            opacity: [1, 1, 0],
                            scale: [0.6, 1.2, 0.8],
                            rotate: piece.rotate,
                          }}
                          transition={{ duration: 0.95, ease: 'easeOut' }}
                          className="pointer-events-none absolute h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: piece.color }}
                        />
                      ))}
                      <motion.div
                        initial={{ scale: 0, rotate: -25 }}
                        animate={{ scale: 1, rotate: 0 }}
                        transition={{ type: 'spring', stiffness: 360, damping: 18, delay: 0.06 }}
                        className="flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-[#EC4899] via-[#A855F7] to-[#F59E0B] text-4xl shadow-[0_0_40px_rgba(236,72,153,0.45)]"
                      >
                        {checkoutData.giftIcon}
                      </motion.div>
                    </div>

                    <h3 className="mt-5 text-xl font-extrabold text-white">Gift Sent!</h3>
                    <p className="mt-1.5 max-w-xs text-sm text-purple-100/80">
                      You sent <strong>{checkoutData.giftName}</strong> ({checkoutData.coins} coins) to{' '}
                      <strong>{recipient.fullName}</strong>.
                    </p>

                    <button
                      type="button"
                      onClick={onClose}
                      className="mt-7 w-full max-w-xs rounded-2xl bg-gradient-to-r from-[#EC4899] to-[#8B5CF6] py-3 text-sm font-extrabold text-white shadow-lg shadow-pink-500/20 hover:brightness-110"
                    >
                      Done
                    </button>
                  </motion.div>
                )}

                {/* DECLINED STATE */}
                {step === 'declined' && (
                  <motion.div
                    key="step-declined"
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="flex flex-1 flex-col items-center justify-center py-10 text-center"
                  >
                    <div className="flex h-16 w-16 items-center justify-center rounded-full border border-red-400/25 bg-red-500/15 text-red-400">
                      <XCircle className="h-9 w-9" />
                    </div>
                    <h3 className="mt-4 text-base font-extrabold text-white">
                      Payment Not Completed
                    </h3>
                    <p className="mt-1 text-xs text-purple-200/60">
                      No coins were sent and you were not charged.
                    </p>
                    <button
                      type="button"
                      onClick={() => setStep('select')}
                      className="mt-6 w-full max-w-xs rounded-2xl bg-gradient-to-r from-[#EC4899] to-[#8B5CF6] py-2.5 text-sm font-extrabold text-white"
                    >
                      Try Again
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
