import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGardenServer } from '../src/server/http';
import {
  hostnameFromHostHeader,
  isAllowedHostHeader,
  isAllowedHostname,
  isAllowedOriginHeader,
  parseExtraHosts,
} from '../src/server/httpGuard';
import { packageRoot } from '../src/server/config';
import { ProjectHub } from '../src/server/projects';

describe('host guard helpers', () => {
  it('parses host headers with ports and IPv6', () => {
    expect(hostnameFromHostHeader('localhost:4317')).toBe('localhost');
    expect(hostnameFromHostHeader('127.0.0.1:4317')).toBe('127.0.0.1');
    expect(hostnameFromHostHeader('[::1]:4317')).toBe('::1');
    expect(hostnameFromHostHeader('[::1]')).toBe('::1');
    expect(hostnameFromHostHeader('Example.COM.')).toBe('example.com');
    for (const bad of [undefined, '', '  ', 'evil.com:abc', '[::1', 'a b', 'a:b:c']) {
      expect(hostnameFromHostHeader(bad), String(bad)).toBeNull();
    }
  });

  it('allows loopback, IP literals, the local hostname, tunnels and explicit extras', () => {
    const opts = { hostname: 'My-Mac.local', extraHosts: ['garden.example.com', '.tailnet.example'] };
    for (const h of [
      'localhost:4317',
      'app.localhost:4317',
      '127.0.0.1:4317',
      '192.168.1.24:4317',
      '[::1]:4317',
      'my-mac.local:4317',
      'my-mac:4317',
      'box.ts.net:4317',
      'abc.trycloudflare.com',
      'garden.example.com',
      'sub.tailnet.example',
    ]) {
      expect(isAllowedHostHeader(h, opts), h).toBe(true);
    }
    for (const h of [
      undefined,
      '',
      'evil.com',
      'evil.com:4317',
      'localhost.evil.com',
      'evil-localhost',
      '__proto__',
      'garden.example.com.evil.com',
      'sub.garden.example.com',
    ]) {
      expect(isAllowedHostHeader(h, opts), String(h)).toBe(false);
    }
    expect(isAllowedHostname('localhost')).toBe(true);
  });

  it('parses extra host env values', () => {
    expect(parseExtraHosts(' A.example.com , .B.example ,, ')).toEqual(['a.example.com', '.b.example']);
    expect(parseExtraHosts('')).toEqual([]);
  });

  it('validates Origin headers', () => {
    const opts = { hostname: 'host', extraHosts: [] };
    expect(isAllowedOriginHeader(undefined, opts)).toBe(true);
    expect(isAllowedOriginHeader('http://localhost:5173', opts)).toBe(true);
    expect(isAllowedOriginHeader('http://127.0.0.1:4317', opts)).toBe(true);
    expect(isAllowedOriginHeader('https://evil.com', opts)).toBe(false);
    expect(isAllowedOriginHeader('null', opts)).toBe(false);
    expect(isAllowedOriginHeader('javascript:alert(1)', opts)).toBe(false);
    expect(isAllowedOriginHeader('not a url', opts)).toBe(false);
  });
});

function rawRequest(
  port: number,
  opts: { method: string; path: string; headers?: Record<string, string>; body?: string },
): Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method: opts.method, path: opts.path, headers: opts.headers },
      (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text }));
      },
    );
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

describe('server request guard', () => {
  let prevXdg: string | undefined;
  let tmp: string;
  beforeEach(() => {
    prevXdg = process.env.XDG_CONFIG_HOME;
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-garden-guard-'));
    process.env.XDG_CONFIG_HOME = tmp;
  });
  afterEach(() => {
    if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = prevXdg;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('rejects foreign Host/Origin and non-JSON POSTs, and sets framing headers', async () => {
    const watched = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-garden-watched-'));
    fs.writeFileSync(path.join(watched, 'package.json'), '{"name":"demo-watch"}');
    try {
      const hub = new ProjectHub({ initialRoot: watched, adapters: [] });
      const server = createGardenServer({
        hub,
        webDir: path.join(tmp, 'web'),
        pkgRoot: packageRoot(),
        name: 'agent-garden',
        version: 'test',
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('no port');
      const port = addr.port;
      try {
        const evilHost = await rawRequest(port, { method: 'GET', path: '/api/state', headers: { Host: 'evil.example' } });
        expect(evilHost.status).toBe(403);
        expect(evilHost.headers['x-frame-options']).toBe('DENY');
        expect(evilHost.headers['content-security-policy']).toContain("frame-ancestors 'none'");

        const evilOrigin = await rawRequest(port, {
          method: 'POST',
          path: '/api/demo',
          headers: {
            Host: `localhost:${port}`,
            Origin: 'https://evil.example',
            'Content-Type': 'application/json',
          },
          body: '{"enabled":false}',
        });
        expect(evilOrigin.status).toBe(403);

        const textPlain = await rawRequest(port, {
          method: 'POST',
          path: '/api/demo',
          headers: { Host: `localhost:${port}`, 'Content-Type': 'text/plain' },
          body: '{"enabled":false}',
        });
        expect(textPlain.status).toBe(415);

        const ok = await rawRequest(port, {
          method: 'POST',
          path: '/api/demo',
          headers: { Host: `localhost:${port}`, 'Content-Type': 'application/json' },
          body: '{"enabled":false}',
        });
        expect(ok.status).toBe(200);
        expect(JSON.parse(ok.text)).toEqual({ ok: true, demo: false });

        const getOriginEvil = await rawRequest(port, {
          method: 'GET',
          path: '/api/state',
          headers: { Host: `127.0.0.1:${port}`, Origin: 'https://evil.example' },
        });
        expect(getOriginEvil.status).toBe(403);
      } finally {
        await new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        });
      }
    } finally {
      fs.rmSync(watched, { recursive: true, force: true });
    }
  });
});
