import os from 'node:os';

/** Host/origin validation for the local bridge (blocks CSRF and DNS-rebinding reads). */

export interface HostGuardOptions {
  extraHosts?: string[];
  hostname?: string;
}

export function parseExtraHosts(value: string | undefined = process.env.AGENT_GARDEN_ALLOWED_HOSTS): string[] {
  return String(value ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase().replace(/\.$/, ''))
    .filter(Boolean);
}

/** Extracts the lowercased hostname (without port) from a Host header; null if malformed. */
export function hostnameFromHostHeader(hostHeader: string | undefined): string | null {
  if (typeof hostHeader !== 'string') return null;
  let h = hostHeader.trim().toLowerCase();
  if (!h || /\s/.test(h)) return null;
  if (h.startsWith('[')) {
    const end = h.indexOf(']');
    if (end === -1) return null;
    const rest = h.slice(end + 1);
    if (rest && !/^:\d{1,5}$/.test(rest)) return null;
    const inner = h.slice(1, end);
    return inner || null;
  }
  const colon = h.indexOf(':');
  if (colon !== -1) {
    if (colon !== h.lastIndexOf(':')) return null;
    if (!/^\d{1,5}$/.test(h.slice(colon + 1))) return null;
    h = h.slice(0, colon);
  }
  h = h.replace(/\.$/, '');
  return h || null;
}

function isIPv4(h: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  return !!m && m.slice(1).every((p) => Number(p) <= 255);
}

function isIPv6(h: string): boolean {
  return h.includes(':') && /^[0-9a-f:.]+$/.test(h);
}

export function isAllowedHostname(h: string, opts: HostGuardOptions = {}): boolean {
  if (!h || h.length > 253) return false;
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (isIPv4(h) || isIPv6(h)) return true;
  const host = (opts.hostname ?? os.hostname()).toLowerCase().replace(/\.$/, '');
  const short = host.split('.')[0];
  if (h === host || h === short) return true;
  if (h.endsWith('.local')) return true;
  if (h.endsWith('.ts.net') || h.endsWith('.trycloudflare.com')) return true;
  for (const raw of opts.extraHosts ?? parseExtraHosts()) {
    const extra = raw.trim().toLowerCase().replace(/\.$/, '');
    if (!extra) continue;
    if (extra.startsWith('.')) {
      const suffix = extra.slice(1);
      if (h === suffix || h.endsWith('.' + suffix)) return true;
    } else if (h === extra) return true;
  }
  return false;
}

export function isAllowedHostHeader(hostHeader: string | undefined, opts: HostGuardOptions = {}): boolean {
  const h = hostnameFromHostHeader(hostHeader);
  return !!h && isAllowedHostname(h, opts);
}

/** Origin absent (curl/native fetch from Node) is allowed; browser origins must be a permitted host. */
export function isAllowedOriginHeader(origin: string | undefined, opts: HostGuardOptions = {}): boolean {
  if (origin === undefined || origin === '') return true;
  if (origin === 'null') return false;
  try {
    const u = new URL(origin);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    return isAllowedHostHeader(u.host, opts);
  } catch {
    return false;
  }
}
