import { describe, expect, it } from 'vitest';
import { effectiveHost, isLoopbackHost, isWildcardHost, lanUrls, parseArgs } from '../src/server/cliArgs';

describe('parseArgs', () => {
  it('parses --lan as a boolean flag', () => {
    expect(parseArgs(['--lan']).lan).toBe(true);
    expect(parseArgs([]).lan).toBeUndefined();
  });

  it('parses --host, --port, --map, --demo, --no-open and --lan together', () => {
    const args = parseArgs(['--demo', '--no-open', '--map', 'moonpetal-market', '--port', '4400', '--host=0.0.0.0', '--lan']);
    expect(args).toMatchObject({
      demo: true,
      noOpen: true,
      map: 'moonpetal-market',
      port: 4400,
      host: '0.0.0.0',
      lan: true,
    });
  });

  it('rejects invalid --port values', () => {
    expect(() => parseArgs(['--port', '0'])).toThrow(/Invalid --port/);
    expect(() => parseArgs(['--port', '70000'])).toThrow(/Invalid --port/);
    expect(() => parseArgs(['--port', 'abc'])).toThrow(/Invalid --port/);
    expect(() => parseArgs(['--port', '12.5'])).toThrow(/Invalid --port/);
    expect(parseArgs(['--port', '65535']).port).toBe(65535);
  });

  it('ignores unknown flags and missing values', () => {
    const args = parseArgs(['--nope', 'positional', '--host']);
    expect(args.host).toBeUndefined();
    expect(args.port).toBeUndefined();
  });

  it('parses single-dash -h and -v', () => {
    expect(parseArgs(['-h']).help).toBe(true);
    expect(parseArgs(['-v']).version).toBe(true);
    expect(parseArgs(['--demo', '-h'])).toMatchObject({ demo: true, help: true });
    expect(parseArgs(['-v', '--root', '/tmp'])).toMatchObject({ version: true, root: '/tmp' });
    expect(parseArgs(['-x', '-'])).toEqual({});
  });

  it('does not swallow a following flag as a value', () => {
    expect(parseArgs(['--host', '--lan'])).toEqual({ lan: true });
    expect(parseArgs(['--port', '--demo'])).toEqual({ demo: true });
    expect(parseArgs(['--root', '--help'])).toEqual({ help: true });
    expect(parseArgs(['--map', '-h'])).toEqual({ help: true });
    expect(parseArgs(['--config', '--host', '0.0.0.0'])).toEqual({ host: '0.0.0.0' });
    expect(parseArgs(['--host'])).toEqual({});
    // Explicit `=` still accepts dash-leading values, and non-dash values still bind normally.
    expect(parseArgs(['--host=--lan'])).toEqual({ host: '--lan' });
    expect(parseArgs(['--host', '127.0.0.1', '--port', '4400'])).toEqual({ host: '127.0.0.1', port: 4400 });
    expect(parseArgs(['--port', '4400', '--port', '--demo'])).toEqual({ port: 4400, demo: true });
  });
});

describe('effectiveHost', () => {
  it('defaults to loopback', () => {
    expect(effectiveHost({})).toBe('127.0.0.1');
    expect(effectiveHost({}, undefined)).toBe('127.0.0.1');
  });

  it('uses config host when no CLI flag is given', () => {
    expect(effectiveHost({}, '192.168.1.20')).toBe('192.168.1.20');
  });

  it('maps --lan to 0.0.0.0 and lets explicit --host win', () => {
    expect(effectiveHost({ lan: true }, '192.168.1.20')).toBe('0.0.0.0');
    expect(effectiveHost({ lan: true, host: '127.0.0.1' })).toBe('127.0.0.1');
    expect(effectiveHost({ host: '10.0.0.5', lan: true })).toBe('10.0.0.5');
  });

  it('detects wildcard hosts', () => {
    expect(isWildcardHost('0.0.0.0')).toBe(true);
    expect(isWildcardHost('::')).toBe(true);
    expect(isWildcardHost('127.0.0.1')).toBe(false);
    expect(isWildcardHost('localhost')).toBe(false);
  });
});

describe('isLoopbackHost', () => {
  it('accepts localhost and loopback IPv4/IPv6 forms', () => {
    for (const host of ['localhost', 'LOCALHOST', '127.0.0.1', '127.0.0.2', '127.255.255.254', '::1', '[::1]', '0:0:0:0:0:0:0:1', '::ffff:127.0.0.1', '::ffff:7f00:1', ' 127.0.0.1 ']) {
      expect(isLoopbackHost(host), host).toBe(true);
    }
  });

  it('rejects wildcard, LAN, hostname and malformed hosts', () => {
    for (const host of [
      '0.0.0.0',
      '::',
      '[::]',
      '192.168.1.20',
      '10.0.0.5',
      '100.64.0.7',
      '::ffff:192.168.1.2',
      '0:0:0:0:0:0:0:2',
      'my-laptop.local',
      'localhost.example.com',
      '127.evil.example',
      '127.0.0.256',
      '127.0.0',
      '',
      undefined,
    ]) {
      expect(isLoopbackHost(host), String(host)).toBe(false);
    }
  });

  it('agrees with effectiveHost: only loopback hosts are unexposed', () => {
    expect(isLoopbackHost(effectiveHost({}))).toBe(true);
    expect(isLoopbackHost(effectiveHost({ host: '127.0.0.1' }))).toBe(true);
    expect(isLoopbackHost(effectiveHost({ lan: true }))).toBe(false);
    expect(isLoopbackHost(effectiveHost({}, '192.168.1.20'))).toBe(false);
    expect(isLoopbackHost(effectiveHost({ host: '100.64.0.7' }, '127.0.0.1'))).toBe(false);
  });
});

describe('lanUrls', () => {
  const iface = (address: string, family: string, internal = false) => ({ address, netmask: '255.255.255.0', family, mac: '00:00:00:00:00:00', internal, cidr: `${address}/24` });

  it('lists non-internal IPv4 addresses as URLs', () => {
    const urls = lanUrls(
      {
        lo0: [iface('127.0.0.1', 'IPv4', true)],
        en0: [iface('192.168.1.42', 'IPv4'), iface('fe80::1', 'IPv6')],
        utun3: [iface('100.64.0.7', 'IPv4')],
      } as ReturnType<typeof import('node:os').networkInterfaces>,
      4408,
    );
    expect(urls).toEqual(['http://192.168.1.42:4408', 'http://100.64.0.7:4408']);
  });

  it('dedupes repeated addresses and skips empty entries', () => {
    const urls = lanUrls(
      {
        en0: [iface('10.0.0.2', 'IPv4'), iface('10.0.0.2', 'IPv4'), iface('', 'IPv4')],
        en1: [iface('10.0.0.2', 'IPv4')],
        en2: undefined,
      } as unknown as ReturnType<typeof import('node:os').networkInterfaces>,
      4317,
    );
    expect(urls).toEqual(['http://10.0.0.2:4317']);
  });

  it('returns an empty list when only loopback or IPv6 exists', () => {
    expect(lanUrls({} as ReturnType<typeof import('node:os').networkInterfaces>, 4317)).toEqual([]);
    expect(
      lanUrls(
        {
          lo0: [iface('127.0.0.1', 'IPv4', true)],
          en0: [iface('fe80::1', 'IPv6'), iface('2001:db8::5', 'IPv6')],
        } as unknown as ReturnType<typeof import('node:os').networkInterfaces>,
        4317,
      ),
    ).toEqual([]);
  });
});
