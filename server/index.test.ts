import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOTEM_ORIGIN } from '../client/src/world/totemMonitor';
process.env.NODE_ENV = 'test';
const { resolveStatic, redirectFor, SECURITY_HEADERS, parseRange, cacheControl, pickEncoding, countryCookie } = await import('./index');

const client = fileURLToPath(new URL('../dist/client/', import.meta.url));

describe('static host', () => {
  it('never resolves outside the client build', () => {
    for (const p of ['/../../.env', '/..%2f..%2f.env', '/%2e%2e/%2e%2e/etc/passwd']) {
      const r = resolveStatic(p);
      expect(r === null || r.file.startsWith(client)).toBe(true);
    }
  });
  it('serves the landing page at / and the village under /app', () => {
    for (const p of ['/', '/nowhere', '/application']) expect(resolveStatic(p)!.file, p).toBe(join(client, 'index.html'));
    for (const p of ['/app', '/app/', '/app/some/deep/link']) expect(resolveStatic(p)!.file, p).toBe(join(client, 'app/index.html'));
    expect(resolveStatic('/assets/x.js')!.rel).toBe('/assets/x.js');
    // A missing file is a fallback page, never kept a year under an asset's URL.
    expect(resolveStatic('/landing/nope.mp4')!.fallback).toBe(true);
  });
  it('keeps hashed bundles, hashed models and the landing media a year, and checks pages every time', () => {
    expect(cacheControl(resolveStatic('/models/town/a.1a2b3c4d.glb')!.rel)).toContain('immutable');
    for (const p of ['/assets/app-x.js', '/models/town/a.1a2b3c4d.glb', '/models/people/skin-m-light.0f9e8d7c.webp', '/landing/island-orbit.mp4', '/media/guides/plaza.1a2b3c4d.mp4']) expect(cacheControl(p), p).toMatch(/max-age=31536000, immutable/);
    // A model under its plain name may change under the same URL.
    for (const p of ['/models/town/a.glb', '/models/town/Textures/colormap.png', '/index.html', '/app/index.html', '/og.jpg', '/sounds/manifest.json', '/guides/index.html', '/sitemap.xml']) expect(cacheControl(p), p).toBe('no-cache');
  });
  it('sends the precompressed copy the browser accepts', () => {
    const has = (...files: string[]) => (f: string) => files.includes(f);
    expect(pickEncoding('gzip, deflate, br', '/x.glb', has('/x.glb.br', '/x.glb.gz'))).toEqual({ encoding: 'br', file: '/x.glb.br' });
    expect(pickEncoding('gzip, deflate', '/x.glb', has('/x.glb.br', '/x.glb.gz'))).toEqual({ encoding: 'gzip', file: '/x.glb.gz' });
    expect(pickEncoding('br;q=0, gzip', '/x.glb', has('/x.glb.br', '/x.glb.gz'))).toEqual({ encoding: 'gzip', file: '/x.glb.gz' });
    expect(pickEncoding('br', '/x.glb', has('/x.glb.gz'))).toBeNull();
    expect(pickEncoding(undefined, '/x.glb', has('/x.glb.br'))).toBeNull();
  });
  it('answers byte ranges, as Safari needs to play the landing video', () => {
    expect(parseRange('bytes=0-1', 100)).toEqual({ start: 0, end: 1 });
    expect(parseRange('bytes=0-', 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange('bytes=90-500', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-500', 100)).toEqual({ start: 0, end: 99 });
    for (const h of ['bytes=100-', 'bytes=5-2', 'bytes=-0']) expect(parseRange(h, 100), h).toBe('unsatisfiable');
    for (const h of [undefined, '', 'bytes=-', 'bytes=0-1,5-9', 'items=0-1']) expect(parseRange(h, 100), String(h)).toBeNull();
  });
  it('sends old village links (/?relay=, /?time=) to /app', () => {
    expect(redirectFor('/', '?relay=public.obelisk.ar')).toBe('/app?relay=public.obelisk.ar');
    expect(redirectFor('/', '?time=night')).toBe('/app?time=night');
    expect(redirectFor('/', '?lang=es')).toBeNull();
    expect(redirectFor('/', '')).toBeNull();
    // Relay invite links go to the village, carrying only the code and the relay.
    expect(redirectFor('/invite/Xk3abc_-9', '?relay=public.obelisk.ar')).toBe('/app?invite=Xk3abc_-9&relay=public.obelisk.ar');
    expect(redirectFor('/invite/Xk3abc', '')).toBe('/app?invite=Xk3abc');
    expect(redirectFor('/invite/Xk3abc', '?relay=a.example&evil=1')).toBe('/app?invite=Xk3abc&relay=a.example');
    expect(redirectFor('/invite/bad%20code', '')).toBeNull();
    expect(redirectFor('/invite/', '')).toBeNull();
    expect(redirectFor('/app', '?relay=x')).toBeNull();
  });
  it('hands the page the visitor\'s country from Cloudflare, and nothing it cannot use', () => {
    expect(countryCookie('AR')).toBe('sky-country=AR; Path=/; Max-Age=86400; SameSite=Lax');
    expect(countryCookie(' es ')).toMatch(/^sky-country=ES;/);
    for (const h of [undefined, '', 'XX', 'T1', 'ARG', 'A1;x=1']) expect(countryCookie(h), String(h)).toBeNull();
  });
  it('gives each guide one address, without a trailing slash', () => {
    expect(redirectFor('/guides/', '')).toBe('/guides');
    expect(redirectFor('/guides/getting-started/', '?x=1')).toBe('/guides/getting-started?x=1');
    expect(redirectFor('/es/guides/', '')).toBe('/es/guides');
    expect(redirectFor('/es/', '')).toBe('/?lang=es');
    expect(redirectFor('/guides', '')).toBeNull();
    expect(redirectFor('/guides/getting-started', '')).toBeNull();
  });
  it('answers a missing guide with a 404 page, not the landing page', () => {
    for (const p of ['/guides/nope', '/es/guides/nope', '/es/whatever', '/guides/a/b.png']) {
      const r = resolveStatic(p)!;
      expect(r.status, p).toBe(404);
      expect(r.file, p).toBe(join(client, 'guides/404.html'));
    }
    expect(resolveStatic('/nowhere')!.status).toBe(200);
    expect(resolveStatic('/app/x')!.status).toBe(200);
  });
  it('serves no keys and allows only first-party scripts', () => {
    expect(SECURITY_HEADERS['content-security-policy']).toContain("script-src 'self'");
    expect(SECURITY_HEADERS['content-security-policy']).toContain('connect-src');
    // GLB textures load through blob: URLs; meshopt decodes with WebAssembly.
    expect(SECURITY_HEADERS['content-security-policy']).toMatch(/connect-src[^;]*blob:/);
    expect(SECURITY_HEADERS['content-security-policy']).toMatch(/script-src[^;]*'wasm-unsafe-eval'/);
    expect(SECURITY_HEADERS['content-security-policy']).not.toMatch(/'unsafe-eval'/);
    // The one third-party script: the beacon Cloudflare Web Analytics injects.
    expect(SECURITY_HEADERS['content-security-policy']).toMatch(/script-src 'self' 'wasm-unsafe-eval' https:\/\/static\.cloudflareinsights\.com;/);
    // LABITCONF's stage: a YouTube embed, and no other frames.
    expect(SECURITY_HEADERS['content-security-policy']).toMatch(/frame-src https:\/\/www.youtube-nocookie.com/);
  });
  it('frames totemcillo for the monitor on LABITCONF\'s lawn, and nothing else new', () => {
    const frames = SECURITY_HEADERS['content-security-policy'].match(/frame-src ([^;]*)/)![1].split(' ');
    expect(frames.sort()).toEqual([TOTEM_ORIGIN, 'https://www.youtube-nocookie.com', 'https://www.youtube.com'].sort());
  });
  it('lets the page use the mic, the camera and screen sharing (calls), nothing else of the kind', () => {
    const p = SECURITY_HEADERS['permissions-policy'];
    expect(p).toContain('microphone=(self)');
    expect(p).toContain('camera=(self)');
    expect(p).toContain('display-capture=(self)');
  });
});
