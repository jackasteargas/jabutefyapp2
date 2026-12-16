export const PERSON_NAME_RULE_MESSAGE =
  "Names can only contain letters, spaces, hyphens (-), apostrophes ('), and periods (.). Numbers, emojis, and badge symbols are not allowed.";

// Allows Unicode letters/marks with single spaces, hyphens, apostrophes, or periods between letter groups, plus optional trailing period (e.g. "Jr.").
const PERSON_NAME_REGEX = /^[\p{L}\p{M}]+(?:[ '\-.][\p{L}\p{M}]+)*\.?$/u;

export function normalizePersonName(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ');
}

export function validatePersonName(
  raw: string,
  options: { required?: boolean; label?: string; maxLength?: number } = {}
): { valid: boolean; value: string; error?: string } {
  const { required = false, label = 'Name', maxLength = 60 } = options;
  const normalized = normalizePersonName(raw);

  if (!normalized) {
    if (required) {
      return { valid: false, value: '', error: `${label} is required` };
    }
    return { valid: true, value: '' };
  }

  if (normalized.length > maxLength) {
    return {
      valid: false,
      value: normalized,
      error: `${label} must be ${maxLength} characters or fewer`,
    };
  }

  if (!PERSON_NAME_REGEX.test(normalized)) {
    return {
      valid: false,
      value: normalized,
      error: `${label} can only contain letters, spaces, hyphens (-), apostrophes ('), and periods (.) — no symbols or emojis.`,
    };
  }

  return { valid: true, value: normalized };
}

export function sanitizeOAuthPersonNames(
  rawName: string | undefined,
  fallbackEmail: string
): { firstName: string; lastName: string } {
  const stripUnsupported = (s: string) =>
    s
      .replace(/[^\p{L}\p{M} '\-.]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const cleanedFull = stripUnsupported(rawName || '');
  const parts = cleanedFull
    .split(' ')
    .map((p) => p.replace(/^[^(\p{L}\p{M})]+|[^(\p{L}\p{M}.)]+$/gu, '').trim())
    .filter((p) => p.length > 0 && PERSON_NAME_REGEX.test(p));

  if (parts.length > 0) {
    const firstName = parts[0].slice(0, 60);
    const rest = parts.slice(1).join(' ').slice(0, 60);
    const lastCheck = validatePersonName(rest, { required: false });
    return {
      firstName,
      lastName: lastCheck.valid ? lastCheck.value : '',
    };
  }

  const emailPrefix = (fallbackEmail.split('@')[0] || '')
    .replace(/[^\p{L}\p{M}]/gu, '')
    .slice(0, 24);

  if (emailPrefix && PERSON_NAME_REGEX.test(emailPrefix)) {
    return {
      firstName: emailPrefix.charAt(0).toUpperCase() + emailPrefix.slice(1),
      lastName: '',
    };
  }

  return { firstName: 'Member', lastName: '' };
}
