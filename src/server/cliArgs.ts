import type os from 'node:os';

export interface CliArgs {
  port?: number;
  host?: string;
  lan?: boolean;
  map?: string;
  demo?: boolean;
  open?: boolean;
  noOpen?: boolean;
  configPath?: string;
  root?: string;
  help?: boolean;
  version?: boolean;
  verbose?: boolean;
}

export function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {};
  const takesValue = new Set(['--port', '--host', '--map', '--root', '--config']);
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    if (!raw.startsWith('-')) continue;
    let key = raw;
    let val: string | undefined;
    const eq = raw.indexOf('=');
    if (eq !== -1) {
      key = raw.slice(0, eq);
      val = raw.slice(eq + 1);
    }
    if (!takesValue.has(key)) {
      if (key === '--demo') args.demo = true;
      else if (key === '--lan') args.lan = true;
      else if (key === '--open') args.open = true;
      else if (key === '--no-open') args.noOpen = true;
      else if (key === '--verbose') args.verbose = true;
      else if (key === '--help' || key === '-h') args.help = true;
      else if (key === '--version' || key === '-v') args.version = true;
      continue;
    }
    if (val === undefined) {
      // A following flag is not a value: `--host --lan` keeps `--lan` a flag and leaves host unset.
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('-')) continue;
      val = next;
      i++;
    }
    if (key === '--port') {
      const n = Number(val);
      if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error(`Invalid --port "${val}"`);
      args.port = n;
    } else if (key === '--host') args.host = val;
    else if (key === '--map') args.map = val;
    else if (key === '--root') args.root = val;
    else if (key === '--config') args.configPath = val;
  }
  return args;
}

export function isWildcardHost(host: string): boolean {
  return host === '0.0.0.0' || host === '::';
}

function isIpv4Loopback(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4 || parts[0] !== '127') return false;
  return parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

/** True for bind hosts that only accept connections from this machine: `localhost`, `127.0.0.0/8`, `::1`. */
export function isLoopbackHost(host: string | undefined): boolean {
  if (!host) return false;
  let h = host.trim().toLowerCase();
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
  if (h === 'localhost' || h === '::1' || h === '0:0:0:0:0:0:0:1') return true;
  if (h.startsWith('::ffff:')) {
    const mapped = h.slice('::ffff:'.length);
    return mapped === '7f00:1' || isIpv4Loopback(mapped);
  }
  return isIpv4Loopback(h);
}

/** Explicit --host wins over --lan; --lan is shorthand for 0.0.0.0; otherwise config then loopback. */
export function effectiveHost(args: CliArgs, configHost?: string): string {
  if (args.host) return args.host;
  if (args.lan) return '0.0.0.0';
  return configHost ?? '127.0.0.1';
}

export function lanUrls(interfaces: ReturnType<typeof os.networkInterfaces>, port: number): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.internal) continue;
      if (entry.family !== 'IPv4' && (entry.family as unknown) !== 4) continue;
      if (!entry.address || seen.has(entry.address)) continue;
      seen.add(entry.address);
      urls.push(`http://${entry.address}:${port}`);
    }
  }
  return urls;
}
