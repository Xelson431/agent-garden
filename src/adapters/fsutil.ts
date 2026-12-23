import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

/** Resolve symlinks for `p` (or its nearest existing ancestor when `p` does not exist yet). */
function canonicalPath(p: string): string {
  const abs = path.resolve(p);
  let cur = abs;
  const missing: string[] = [];
  for (;;) {
    try {
      const real = fsSync.realpathSync.native(cur);
      return missing.length ? path.join(real, ...missing.reverse()) : real;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return abs;
      missing.push(path.basename(cur));
      cur = parent;
    }
  }
}

/** True when `dir` is `root` itself or nested under it (symlink-normalized). */
export function isWithinRoot(dir: string | null | undefined, root: string): boolean {
  if (!dir || !root) return false;
  const d = canonicalPath(dir);
  const r = canonicalPath(root);
  return d === r || d.startsWith(r.endsWith(path.sep) ? r : r + path.sep);
}

/** Read the first `maxBytes` of a file as UTF-8. */
export async function readHead(file: string, maxBytes = 64 * 1024): Promise<string> {
  let fh: fs.FileHandle | null = null;
  try {
    fh = await fs.open(file, 'r');
    const stat = await fh.stat();
    const size = Math.min(stat.size, maxBytes);
    const buf = Buffer.alloc(size);
    const { bytesRead } = await fh.read(buf, 0, size, 0);
    return buf.subarray(0, bytesRead).toString('utf8');
  } catch {
    return '';
  } finally {
    await fh?.close().catch(() => undefined);
  }
}

/** Read the last `maxBytes` of a file as UTF-8 (drops a partial first line). */
export async function readTail(file: string, maxBytes = 128 * 1024): Promise<string> {
  let fh: fs.FileHandle | null = null;
  try {
    fh = await fs.open(file, 'r');
    const stat = await fh.stat();
    const size = Math.min(stat.size, maxBytes);
    const start = Math.max(0, stat.size - size);
    const buf = Buffer.alloc(size);
    const { bytesRead } = await fh.read(buf, 0, size, start);
    let text = buf.subarray(0, bytesRead).toString('utf8');
    if (start > 0) {
      const nl = text.indexOf('\n');
      if (nl !== -1) text = text.slice(nl + 1);
    }
    return text;
  } catch {
    return '';
  } finally {
    await fh?.close().catch(() => undefined);
  }
}

export function parseJsonLines(text: string): unknown[] {
  const out: unknown[] = [];
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t || t[0] !== '{') continue;
    try {
      out.push(JSON.parse(t));
    } catch {
      // skip malformed / truncated line
    }
  }
  return out;
}

export async function mtimeMs(file: string): Promise<number | null> {
  try {
    return (await fs.stat(file)).mtimeMs;
  } catch {
    return null;
  }
}

export async function isDir(p: string): Promise<boolean> {
  try {
    return (await fs.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

export function clampHint(input: unknown, keys: string[], max = 52): string | null {
  if (!input || typeof input !== 'object') return null;
  const obj = input as Record<string, unknown>;
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === 'string' && v.trim()) {
      return v.replace(/\s+/g, ' ').trim().slice(0, max);
    }
  }
  return null;
}
