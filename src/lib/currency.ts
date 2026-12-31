export interface SupportedCurrency {
  code: string;
  symbol: string;
  label: string;
  /** Approximate units of this currency per 1 KES */
  rateFromKes: number;
  decimals: number;
}

export const SUPPORTED_CURRENCIES: SupportedCurrency[] = [
  { code: 'KES', symbol: 'KSh ', label: 'KES — Kenyan Shilling', rateFromKes: 1, decimals: 0 },
  { code: 'USD', symbol: '$', label: 'USD — US Dollar', rateFromKes: 0.0077, decimals: 2 },
  { code: 'EUR', symbol: '€', label: 'EUR — Euro', rateFromKes: 0.0071, decimals: 2 },
  { code: 'GBP', symbol: '£', label: 'GBP — British Pound', rateFromKes: 0.0061, decimals: 2 },
  { code: 'NGN', symbol: '₦', label: 'NGN — Nigerian Naira', rateFromKes: 12.1, decimals: 0 },
  { code: 'GHS', symbol: 'GH₵', label: 'GHS — Ghanaian Cedi', rateFromKes: 0.12, decimals: 2 },
  { code: 'ZAR', symbol: 'R', label: 'ZAR — South African Rand', rateFromKes: 0.14, decimals: 2 },
  { code: 'UGX', symbol: 'USh ', label: 'UGX — Ugandan Shilling', rateFromKes: 28.5, decimals: 0 },
  { code: 'TZS', symbol: 'TSh ', label: 'TZS — Tanzanian Shilling', rateFromKes: 20.0, decimals: 0 },
  { code: 'INR', symbol: '₹', label: 'INR — Indian Rupee', rateFromKes: 0.65, decimals: 0 },
  { code: 'CAD', symbol: 'CA$', label: 'CAD — Canadian Dollar', rateFromKes: 0.0108, decimals: 2 },
  { code: 'AUD', symbol: 'A$', label: 'AUD — Australian Dollar', rateFromKes: 0.012, decimals: 2 },
];

const CURRENCY_MAP = new Map(SUPPORTED_CURRENCIES.map((c) => [c.code, c]));

const REGION_TO_CURRENCY: Record<string, string> = {
  KE: 'KES',
  NG: 'NGN',
  GH: 'GHS',
  ZA: 'ZAR',
  UG: 'UGX',
  TZ: 'TZS',
  US: 'USD',
  GB: 'GBP',
  UK: 'GBP',
  CA: 'CAD',
  AU: 'AUD',
  IN: 'INR',
  DE: 'EUR',
  FR: 'EUR',
  ES: 'EUR',
  IT: 'EUR',
  NL: 'EUR',
  PT: 'EUR',
  IE: 'EUR',
  BE: 'EUR',
  AT: 'EUR',
  FI: 'EUR',
  GR: 'EUR',
};

const TIMEZONE_TO_CURRENCY: Array<[RegExp, string]> = [
  [/Nairobi/i, 'KES'],
  [/Lagos/i, 'NGN'],
  [/Accra/i, 'GHS'],
  [/Johannesburg/i, 'ZAR'],
  [/Kampala/i, 'UGX'],
  [/Dar_es_Salaam/i, 'TZS'],
  [/London/i, 'GBP'],
  [/Kolkata|Calcutta/i, 'INR'],
  [/Toronto|Vancouver|Montreal/i, 'CAD'],
  [/Sydney|Melbourne|Perth|Brisbane/i, 'AUD'],
  [/^Europe\//i, 'EUR'],
  [/^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit)/i, 'USD'],
];

const STORAGE_KEY = 'jabutefy_gift_currency';

export function detectUserCurrency(): string {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY)?.trim().toUpperCase();
      if (saved && CURRENCY_MAP.has(saved)) return saved;
    } catch {
      // Ignore storage access issues
    }
  }

  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    for (const [re, code] of TIMEZONE_TO_CURRENCY) {
      if (re.test(tz) && CURRENCY_MAP.has(code)) {
        return code;
      }
    }
  } catch {
    // Ignore Intl errors
  }

  if (typeof navigator !== 'undefined') {
    const locales = [navigator.language, ...(navigator.languages || [])].filter(Boolean);
    for (const loc of locales) {
      const parts = loc.split('-');
      const region = (parts[1] || '').toUpperCase();
      if (region && REGION_TO_CURRENCY[region]) {
        return REGION_TO_CURRENCY[region];
      }
    }
  }

  return 'KES';
}

export function saveUserCurrency(code: string): void {
  const upper = code.trim().toUpperCase();
  if (!CURRENCY_MAP.has(upper) || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, upper);
  } catch {
    // Ignore storage write errors
  }
}

export function getCurrencyMeta(code: string): SupportedCurrency {
  return CURRENCY_MAP.get(code.toUpperCase()) || SUPPORTED_CURRENCIES[0];
}

export function formatConvertedFromKes(
  amountMinor: number,
  baseCurrency: string,
  targetCurrency: string
): { formatted: string; isApproximate: boolean } {
  const baseUpper = baseCurrency.toUpperCase();
  const targetMeta = getCurrencyMeta(targetCurrency);
  const baseMeta = getCurrencyMeta(baseUpper);
  const baseMajor = amountMinor / 100;

  if (targetMeta.code === baseUpper) {
    const formatted = `${baseMeta.symbol}${baseMajor.toLocaleString(undefined, {
      minimumFractionDigits: baseMeta.decimals,
      maximumFractionDigits: baseMeta.decimals,
    })}`;
    return { formatted, isApproximate: false };
  }

  // Convert base -> KES -> target
  const inKes = baseUpper === 'KES' ? baseMajor : baseMajor / baseMeta.rateFromKes;
  const converted = inKes * targetMeta.rateFromKes;
  const formatted = `${targetMeta.symbol}${converted.toLocaleString(undefined, {
    minimumFractionDigits: targetMeta.decimals,
    maximumFractionDigits: targetMeta.decimals,
  })}`;
  return { formatted, isApproximate: true };
}

