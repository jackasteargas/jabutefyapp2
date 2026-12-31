import dns from 'dns/promises';
import net from 'net';

export interface LinkPreviewResult {
  url: string;
  title: string;
  description: string;
  image: string;
  siteName: string;
}

function isDisallowedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  if (version === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
      return true;
    }
    const v4Mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(normalized);
    if (v4Mapped) {
      return isDisallowedIp(v4Mapped[1]);
    }
    return false;
  }

  return true;
}

export async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are supported');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Private hostnames are not allowed');
  }

  if (net.isIP(hostname)) {
    if (isDisallowedIp(hostname)) {
      throw new Error('Private IP addresses are not allowed');
    }
    return parsed;
  }

  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error('Unable to resolve hostname');
  }
  for (const rec of records) {
    if (isDisallowedIp(rec.address)) {
      throw new Error('Resolved IP address is not public');
    }
  }
  return parsed;
}

function decodeBasicEntities(raw: string): string {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetaTag(html: string, keys: string[]): string {
  const metaMatches = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaMatches) {
    const attrMap: Record<string, string> = {};
    const attrRegex = /([a-zA-Z0-9:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
    let m: RegExpExecArray | null;
    while ((m = attrRegex.exec(tag)) !== null) {
      attrMap[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
    }
    const key = (attrMap.property || attrMap.name || '').toLowerCase();
    if (key && keys.includes(key) && attrMap.content) {
      return decodeBasicEntities(attrMap.content);
    }
  }
  return '';
}

function extractTitleTag(html: string): string {
  const m = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? decodeBasicEntities(m[1]) : '';
}

export function parseLinkPreviewHtml(html: string, finalUrl: string): LinkPreviewResult {
  const parsedUrl = new URL(finalUrl);
  const title =
    extractMetaTag(html, ['og:title', 'twitter:title']) ||
    extractTitleTag(html) ||
    parsedUrl.hostname;
  const description = extractMetaTag(html, ['og:description', 'twitter:description', 'description']);
  const siteName =
    extractMetaTag(html, ['og:site_name']) || parsedUrl.hostname.replace(/^www\./i, '');
  let image = extractMetaTag(html, ['og:image', 'og:image:secure_url', 'twitter:image']);
  if (image) {
    try {
      const resolvedImg = new URL(image, parsedUrl.origin);
      image =
        resolvedImg.protocol === 'https:' || resolvedImg.protocol === 'http:'
          ? resolvedImg.toString().slice(0, 500)
          : '';
    } catch {
      image = '';
    }
  }

  return {
    url: parsedUrl.toString().slice(0, 500),
    title: title.slice(0, 200),
    description: description.slice(0, 320),
    image,
    siteName: siteName.slice(0, 80),
  };
}

export async function fetchSafeLinkPreview(rawUrl: string): Promise<LinkPreviewResult> {
  let currentUrl = (await assertPublicHttpUrl(rawUrl)).toString();

  for (let hop = 0; hop < 3; hop += 1) {
    const res = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(4500),
      headers: {
        'User-Agent': 'JabutefyLinkPreviewBot/1.0 (+https://jabutefy.vercel.app)',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) break;
      const nextUrl = new URL(loc, currentUrl).toString();
      currentUrl = (await assertPublicHttpUrl(nextUrl)).toString();
      continue;
    }

    if (!res.ok) {
      throw new Error(`Target responded with status ${res.status}`);
    }

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct && !ct.includes('text/html') && !ct.includes('application/xhtml+xml')) {
      const u = new URL(currentUrl);
      return {
        url: currentUrl,
        title: u.hostname.replace(/^www\./i, ''),
        description: '',
        image: '',
        siteName: u.hostname.replace(/^www\./i, ''),
      };
    }

    const reader = res.body?.getReader();
    if (!reader) {
      const text = (await res.text()).slice(0, 250_000);
      return parseLinkPreviewHtml(text, currentUrl);
    }

    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    const maxBytes = 256 * 1024;
    while (totalBytes < maxBytes) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      totalBytes += value.byteLength;
      if (totalBytes >= maxBytes) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
    const html = Buffer.concat(chunks).toString('utf8');
    return parseLinkPreviewHtml(html, currentUrl);
  }

  const fallbackUrl = new URL(currentUrl);
  return {
    url: currentUrl,
    title: fallbackUrl.hostname.replace(/^www\./i, ''),
    description: '',
    image: '',
    siteName: fallbackUrl.hostname.replace(/^www\./i, ''),
  };
}

