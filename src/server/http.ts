import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ProjectHub } from './projects';
import type { HealthInfo } from '../shared/types';
import { isAllowedHostHeader, isAllowedOriginHeader, parseExtraHosts } from './httpGuard';

export interface HttpOptions {
  hub: ProjectHub;
  webDir: string;
  pkgRoot: string;
  name: string;
  version: string;
  verbose?: boolean;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
} as const;

/** Only raster images and JSON may be served from a mod folder (never HTML/JS/SVG). */
const MOD_ASSET_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.json']);

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  if (res.writableEnded || res.destroyed) return;
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
  });
  res.end(data);
}

function safeJoin(root: string, rel: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rel);
  } catch {
    return null;
  }
  const target = path.resolve(root, '.' + path.sep + decoded.replace(/^\/+/, ''));
  if (target !== root && !target.startsWith(root + path.sep)) return null;
  return target;
}

function serveFile(res: http.ServerResponse, file: string, cache: string): boolean {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;
  const ext = path.extname(file).toLowerCase();
  const etag = `W/"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': cache,
    ETag: etag,
    ...SECURITY_HEADERS,
  });
  const stream = fs.createReadStream(file);
  stream.on('error', () => {
    if (!res.writableEnded) res.destroy();
  });
  res.on('close', () => {
    if (!stream.destroyed) stream.destroy();
  });
  stream.pipe(res);
  return true;
}

function readJsonBody(req: http.IncomingMessage, limit = 16 * 1024): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const chunks: Buffer[] = [];
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      chunks.length = 0;
      reject(new Error(message));
    };
    req.on('data', (chunk: Buffer) => {
      if (settled) return; // keep draining oversized bodies without buffering them
      size += chunk.length;
      if (size > limit) {
        fail('Body too large');
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', () => fail('Request error'));
  });
}

export function createGardenServer(opts: HttpOptions): http.Server {
  const { hub, webDir, pkgRoot } = opts;
  const assetsDir = path.join(pkgRoot, 'assets');
  const engine = hub.engine;
  const guardOpts = { extraHosts: parseExtraHosts(), hostname: os.hostname() };

  const server = http.createServer(async (req, res) => {
    const method = (req.method ?? 'GET').toUpperCase();
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://localhost');
    } catch {
      sendJson(res, 400, { error: 'Bad URL' });
      return;
    }
    const pathname = url.pathname;

    try {
      // Host / Origin / Content-Type guard: blocks cross-site POSTs and DNS-rebinding reads.
      if (!isAllowedHostHeader(req.headers.host, guardOpts)) {
        sendJson(res, 403, { error: 'Forbidden host' });
        return;
      }
      const isWrite = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
      if (pathname.startsWith('/api/') || isWrite) {
        const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
        if (!isAllowedOriginHeader(origin, guardOpts)) {
          sendJson(res, 403, { error: 'Forbidden origin' });
          return;
        }
      }
      if (isWrite) {
        const ctype = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
        if (ctype !== 'application/json') {
          sendJson(res, 415, { error: 'Content-Type must be application/json' });
          return;
        }
      }

      // ---------- API ----------
      if (pathname === '/api/health' && method === 'GET') {
        const snap = engine.getSnapshot();
        const health: HealthInfo = {
          ok: true,
          name: opts.name,
          version: opts.version,
          project: hub.state.project,
          defaultMap: hub.state.registry.defaultMapId,
          source: snap.source,
          maps: hub.state.registry.maps.map((m) => m.id),
        };
        sendJson(res, 200, health);
        return;
      }
      if (pathname === '/api/projects' && method === 'GET') {
        const projects = await hub.listProjects();
        sendJson(res, 200, { activeId: hub.state.project.id, activeRoot: hub.state.project.root, projects });
        return;
      }
      if (pathname === '/api/projects' && method === 'POST') {
        let body: unknown;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          sendJson(res, 400, { error: (err as Error).message });
          return;
        }
        const payload = body as { path?: unknown; activate?: unknown };
        try {
          const project = await hub.addProject(String(payload?.path ?? ''));
          if (payload?.activate) await hub.switchProject(project.id);
          const projects = await hub.listProjects();
          sendJson(res, 200, { ok: true, project: projects.find((p) => p.id === project.id) ?? project, projects, activeId: hub.state.project.id });
        } catch (err) {
          sendJson(res, 400, { error: (err as Error).message });
        }
        return;
      }
      if (pathname === '/api/active-project' && method === 'POST') {
        let body: unknown;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          sendJson(res, 400, { error: (err as Error).message });
          return;
        }
        const payload = body as { id?: unknown };
        try {
          const project = await hub.switchProject(String(payload?.id ?? ''));
          const projects = await hub.listProjects();
          sendJson(res, 200, { ok: true, project, projects, activeId: hub.state.project.id });
        } catch (err) {
          sendJson(res, 400, { error: (err as Error).message });
        }
        return;
      }
      if (pathname === '/api/settings' && method === 'GET') {
        sendJson(res, 200, hub.getSettings());
        return;
      }
      if (pathname === '/api/settings' && method === 'POST') {
        let body: unknown;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          sendJson(res, 400, { error: (err as Error).message });
          return;
        }
        try {
          const scopeRoots = hub.setScopeRoots((body as { scopeRoots?: unknown } | null)?.scopeRoots);
          sendJson(res, 200, { ok: true, scopeRoots });
        } catch (err) {
          sendJson(res, 400, { error: (err as Error).message });
        }
        return;
      }
      if (pathname === '/api/fs/dirs' && method === 'GET') {
        try {
          sendJson(res, 200, { ok: true, ...hub.listFolders(url.searchParams.get('path')) });
        } catch (err) {
          sendJson(res, 400, { error: (err as Error).message });
        }
        return;
      }
      if (pathname === '/api/maps' && method === 'GET') {
        const reg = hub.state.registry;
        sendJson(res, 200, {
          data: reg.maps,
          mods: reg.mods.map((m) => ({ id: m.id, name: m.name, version: m.version, description: m.description })),
        });
        return;
      }
      const mapMatch = /^\/api\/maps\/([a-z0-9][a-z0-9-_]*)$/i.exec(pathname);
      if (mapMatch && method === 'GET') {
        const found = hub.state.registry.byId.get(mapMatch[1]);
        if (!found) sendJson(res, 404, { error: `Unknown map "${mapMatch[1]}"` });
        else sendJson(res, 200, found.manifest);
        return;
      }
      if (pathname === '/api/state' && method === 'GET') {
        sendJson(res, 200, engine.getSnapshot());
        return;
      }
      if (pathname === '/api/stream' && method === 'GET') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
          ...SECURITY_HEADERS,
        });
        let closed = false;
        let unsubscribe: (() => void) | null = null;
        let ping: ReturnType<typeof setInterval> | null = null;
        const cleanup = () => {
          if (closed) return;
          closed = true;
          if (ping) clearInterval(ping);
          unsubscribe?.();
        };
        const send = (snap: unknown) => {
          if (closed || res.writableEnded || res.destroyed) {
            cleanup();
            return;
          }
          res.write(`event: snapshot\ndata: ${JSON.stringify(snap)}\n\n`);
        };
        send(engine.getSnapshot());
        unsubscribe = engine.subscribe(send);
        ping = setInterval(() => {
          if (closed || res.writableEnded || res.destroyed) cleanup();
          else res.write(`: ping ${Date.now()}\n\n`);
        }, 15000);
        req.on('close', cleanup);
        res.on('close', cleanup);
        res.on('error', cleanup);
        return;
      }
      if (pathname === '/api/demo' && method === 'POST') {
        let body: unknown;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          sendJson(res, 400, { error: (err as Error).message });
          return;
        }
        const enabled = Boolean((body as { enabled?: unknown })?.enabled);
        engine.setDemo(enabled);
        sendJson(res, 200, { ok: true, demo: engine.demoMode });
        return;
      }
      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'Not found' });
        return;
      }

      // ---------- static: builtin assets ----------
      if (pathname.startsWith('/assets/') && (method === 'GET' || method === 'HEAD')) {
        const file = safeJoin(assetsDir, pathname.slice('/assets/'.length));
        if (file && serveFile(res, file, 'public, max-age=3600')) return;
        sendJson(res, 404, { error: 'Asset not found' });
        return;
      }
      // ---------- static: mod assets (current project's mods) ----------
      if (pathname.startsWith('/mods/') && (method === 'GET' || method === 'HEAD')) {
        const rest = pathname.slice('/mods/'.length);
        const slash = rest.indexOf('/');
        const modId = slash === -1 ? rest : rest.slice(0, slash);
        const mod = hub.state.registry.mods.find((m) => m.id === modId);
        if (mod && slash !== -1) {
          const rel = rest.slice(slash + 1);
          const ext = path.extname(rel).toLowerCase();
          if (MOD_ASSET_EXT.has(ext)) {
            const file = safeJoin(mod.dir, rel);
            let realFile: string | null = null;
            let realDir: string | null = null;
            try {
              realFile = file ? fs.realpathSync.native(file) : null;
              realDir = fs.realpathSync.native(mod.dir);
            } catch {
              realFile = null;
            }
            if (realFile && realDir && realFile.startsWith(realDir + path.sep) && serveFile(res, realFile, 'public, max-age=60')) return;
          }
        }
        sendJson(res, 404, { error: 'Mod asset not found' });
        return;
      }

      // ---------- SPA ----------
      if (method === 'GET' || method === 'HEAD') {
        if (!fs.existsSync(path.join(webDir, 'index.html'))) {
          res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', ...SECURITY_HEADERS });
          res.end(
            '<body style="font-family:monospace;padding:2rem;background:#221a14;color:#f4e8cf"><h1>Agent Garden</h1><p>The web bundle is missing. Run <code>npm run build</code> and restart.</p></body>',
          );
          return;
        }
        const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
        const isHashed = rel.startsWith('app/');
        const file = safeJoin(webDir, rel);
        if (file && path.extname(file) && serveFile(res, file, isHashed ? 'public, max-age=31536000, immutable' : 'no-cache')) return;
        if (serveFile(res, path.join(webDir, 'index.html'), 'no-cache')) return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      if (!res.headersSent) sendJson(res, 500, { error: 'Internal error' });
      else res.end();
      if (opts.verbose) console.error('[agent-garden] request error:', err);
    }
  });
  server.headersTimeout = 20000;
  return server;
}
