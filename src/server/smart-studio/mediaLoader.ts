import dns from 'dns/promises';
import fs from 'fs';
import net from 'net';
import path from 'path';
import type { Readable } from 'stream';
import { getR2StorageAdapter } from '../storage.ts';
import type { MultimodalInputBlock } from './geminiClient.ts';

const MAX_IMAGE_BYTES = 4.5 * 1024 * 1024;
const ALLOWED_IMAGE_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function normalizeImageMime(mime: string | undefined): string {
  const clean = (mime || '').split(';')[0].trim().toLowerCase();
  if (clean === 'image/jpg') return 'image/jpeg';
  return ALLOWED_IMAGE_MIME.has(clean) ? clean : '';
}

function isPrivateOrDisallowedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true;
    }
    if (lower.startsWith('::ffff:')) {
      return isPrivateOrDisallowedIp(lower.slice(7));
    }
    return false;
  }
  return true;
}

async function readStreamLimited(stream: Readable, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error('Asset exceeds scan size limit');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

async function loadLocalMediaRouteImage(urlPath: string): Promise<MultimodalInputBlock | null> {
  const rawKey = urlPath.slice('/api/media/file/'.length).split('?')[0];
  if (!rawKey) return null;
  let decodedKey: string;
  try {
    decodedKey = rawKey
      .split('/')
      .map((seg) => decodeURIComponent(seg))
      .join('/')
      .replace(/^\/+/, '');
  } catch {
    return null;
  }
  if (
    !decodedKey ||
    decodedKey.length > 400 ||
    decodedKey.includes('..') ||
    decodedKey.includes('\\') ||
    !/^[a-zA-Z0-9/_.-]+$/.test(decodedKey)
  ) {
    return null;
  }
  const adapter = getR2StorageAdapter();
  if (!adapter) return null;
  const obj = await adapter.getObjectStream(decodedKey);
  if (!obj) return null;
  const mime = normalizeImageMime(obj.contentType);
  if (!mime || obj.contentLength > MAX_IMAGE_BYTES) {
    obj.stream.destroy();
    return null;
  }
  const buf = await readStreamLimited(obj.stream, MAX_IMAGE_BYTES);
  if (buf.length === 0) return null;
  return {
    type: 'image',
    mime_type: mime,
    data: buf.toString('base64'),
  };
}

async function loadPublicAssetImage(assetPath: string): Promise<MultimodalInputBlock | null> {
  const clean = assetPath.split('?')[0];
  if (clean.includes('..')) return null;
  const rel = clean.replace(/^\/+/, '');
  const resolved = path.resolve(process.cwd(), 'public', rel);
  const publicRoot = path.resolve(process.cwd(), 'public');
  if (!resolved.startsWith(publicRoot + path.sep)) return null;
  const stat = await fs.promises.stat(resolved).catch(() => null);
  if (!stat || !stat.isFile() || stat.size > MAX_IMAGE_BYTES) return null;
  const ext = path.extname(resolved).toLowerCase();
  const mime =
    ext === '.png'
      ? 'image/png'
      : ext === '.webp'
        ? 'image/webp'
        : ext === '.gif'
          ? 'image/gif'
          : ext === '.jpg' || ext === '.jpeg'
            ? 'image/jpeg'
            : '';
  if (!mime) return null;
  const buf = await fs.promises.readFile(resolved);
  return {
    type: 'image',
    mime_type: mime,
    data: buf.toString('base64'),
  };
}

async function loadExternalHttpsImage(rawUrl: string): Promise<MultimodalInputBlock | null> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    return null;
  }
  if (net.isIP(hostname) && isPrivateOrDisallowedIp(hostname)) {
    return null;
  }
  const resolved = await dns.lookup(hostname, { all: true }).catch(() => []);
  if (resolved.length === 0 || resolved.some((r) => isPrivateOrDisallowedIp(r.address))) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
    });
    if (!resp.ok || (resp.status >= 300 && resp.status < 400)) return null;
    const mime = normalizeImageMime(resp.headers.get('content-type') || '');
    if (!mime) return null;
    const contentLen = Number(resp.headers.get('content-length') || 0);
    if (contentLen > MAX_IMAGE_BYTES) return null;
    const arrayBuf = await resp.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_IMAGE_BYTES) return null;
    return {
      type: 'image',
      mime_type: mime,
      data: Buffer.from(arrayBuf).toString('base64'),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function loadInspectableImageBlocks(
  media: Array<{ url?: string; thumbnailUrl?: string; mediaType?: string }> | undefined,
  maxImages = 3
): Promise<MultimodalInputBlock[]> {
  if (!media || media.length === 0) return [];
  const candidates: string[] = [];
  for (const item of media) {
    const targetUrl =
      item.mediaType === 'video'
        ? (item.thumbnailUrl || '').trim()
        : (item.url || item.thumbnailUrl || '').trim();
    if (targetUrl && !candidates.includes(targetUrl)) {
      candidates.push(targetUrl);
    }
    if (candidates.length >= maxImages) break;
  }

  const blocks: MultimodalInputBlock[] = [];
  for (const candidate of candidates) {
    try {
      let block: MultimodalInputBlock | null = null;
      if (candidate.startsWith('/api/media/file/')) {
        block = await loadLocalMediaRouteImage(candidate);
      } else if (candidate.startsWith('/assets/')) {
        block = await loadPublicAssetImage(candidate);
      } else if (candidate.startsWith('https://')) {
        block = await loadExternalHttpsImage(candidate);
      }
      if (block) blocks.push(block);
    } catch {
      // Skip unreadable visual asset cleanly
    }
  }
  return blocks;
}
