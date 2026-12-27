import { describe, expect, it, vi } from 'vitest';
import { cryptaDestination, landing, PortalArrival, readArrival } from './portal';
import type { Slot } from './world/layout';

describe('La Crypta portal v1', () => {
  const sky = new URL('http://127.0.0.1:35175/app/');
  const route = 'portal=1&from=lacrypta&spawn=lacrypta';
  it('accepts a single named landing, drops only the fragment and preserves history', () => {
    const history = { state: { id: 7 }, replaceState: vi.fn() };
    expect(readArrival(new URL('?lang=es#' + route, sky), history)).toBe(true);
    expect(history.replaceState).toHaveBeenCalledWith(history.state, '', '/app/?lang=es');
    for (const path of ['?invite=x#' + route, '?relay=x#' + route, '#' + route + '&spawn=x',
      '#' + route + '&url=https://example.com', '#' + route.replace('1', '2'), '#' + route.replace('from=lacrypta', 'from=other')]) {
      expect(readArrival(new URL(path, sky), history)).toBe(false);
    }
    history.replaceState.mockClear();
    expect(readArrival(new URL('#native', sky), history)).toBe(false);
    expect(history.replaceState).not.toHaveBeenCalled();
  });

  it('keeps local traffic on paired ports even with production overrides', () => {
    expect(cryptaDestination(sky)).toBe('http://127.0.0.1:35187/');
    expect(cryptaDestination(new URL('http://localhost:5174/app/'))).toBe('http://localhost:5187/');
    expect(cryptaDestination(sky, 'https://home.example/')).toBe('http://127.0.0.1:35187/');
  });

  it('opens La Crypta by default and accepts an optional HTTPS override', () => {
    const site = new URL('https://sky.obelisk.ar/app');
    for (const value of [undefined, '', '  ']) {
      expect(cryptaDestination(site, value)).toBe('https://lacrypta.vercel.app/');
    }
    expect(cryptaDestination(new URL('https://sky.obelisk.ar/app/'))).toBe('https://lacrypta.vercel.app/');
    expect(cryptaDestination(new URL('https://island.example/v/'), undefined, 'https://island.example/v/')).toBe('https://lacrypta.vercel.app/');
    for (const home of ['invalid', 'http://example.org/', 'javascript:foo', 'https://user@x.org/', 'https://x.org/?url=x', 'https://x.org/#here', 'https://sky.obelisk.ar/']) {
      expect(cryptaDestination(site, home)).toBeNull();
    }
    expect(cryptaDestination(site, 'https://home.example/v/')).toBe('https://home.example/v/');
    expect(cryptaDestination(new URL('https://other.example/'), 'https://home.example/')).toBeNull();
  });

  it('leaves the logged-out preview alone until the user chooses and consumes the arrival once', () => {
    const a = new PortalArrival(true);
    a.setAccess('logged-out');
    expect(a.step(true, false, false)).toBe('choice');
    expect(a.step(true, false, true)).toBe('waiting');
    expect(a.step(true, false, false)).toBe('choice');
    a.chooseGuest();
    expect(a.step(true, false, false)).toBe('arrive');
    expect(a.step(true, false, false)).toBe('normal');
  });

  it('accepts either order of access and scene, but neither a timer nor the provisional guest', () => {
    for (const sceneFirst of [false, true]) {
      const a = new PortalArrival(true);
      a.setAccess('logged-out');
      expect(a.step(true, true, false)).toBe('waiting');
      a.setAccess(sceneFirst ? 'connecting' : 'open');
      expect(a.step(sceneFirst, true, false)).toBe('waiting');
      a.setAccess('open');
      expect(a.step(true, true, true)).toBe('waiting');
      expect(a.step(true, true, false)).toBe('arrive');
      expect(a.step(true, true, false)).toBe('normal');
    }
  });

  it('does not consume a snapshot completed by a refused subscription', () => {
    vi.useFakeTimers();
    try {
      const a = new PortalArrival(true);
      const notify = vi.fn();
      a.relayAccess('open', notify);
      expect(a.step(true, true, false)).toBe('waiting');
      a.relayAccess('refused', notify);
      vi.runAllTimers();
      expect(notify).not.toHaveBeenCalled();
      expect(a.step(true, true, false)).toBe('waiting');
      a.setAccess('refused'); // only the guest feed may grant this fallback
      expect(a.step(true, true, false)).toBe('arrive');
      expect(a.step(true, true, false)).toBe('normal');

      const b = new PortalArrival(true);
      b.relayAccess('open', notify);
      vi.runAllTimers();
      expect(notify).toHaveBeenCalledOnce();
      expect(b.step(true, true, false)).toBe('arrive');
    } finally { vi.useRealTimers(); }
  });

  it('waits for native redemption or the definitive guest scene on refusal', () => {
    const a = new PortalArrival(true);
    a.claiming = true;
    a.setAccess('refused');
    expect(a.step(true, true, false)).toBe('waiting');
    a.claiming = false;
    expect(a.step(false, true, false)).toBe('waiting');
    expect(a.step(true, true, false)).toBe('arrive');
  });

  it('ignores late results after expiry until explicit retry and after cancellation', () => {
    const a = new PortalArrival(true);
    a.setAccess('offline');
    expect(a.step(true, true, false)).toBe('retry');
    a.expire();
    a.setAccess('open');
    expect(a.step(true, true, false)).toBe('retry');
    a.retry();
    expect(a.step(false, true, false)).toBe('waiting');
    a.cancel();
    expect(a.step(true, true, false)).toBe('normal');
  });

  it('falls back to the plaza if the landmark or its walkable yard is missing', () => {
    const plaza = { x: 0, z: 1 };
    const slot = { yard: { x: 4, z: 5 }, door: { x: 6, z: 5 } } as Slot;
    expect(landing(null, () => true, plaza).pos).toEqual(plaza);
    expect(landing(slot, () => false, plaza).pos).toEqual(plaza);
    expect(landing(slot, () => true, plaza)).toEqual({ pos: slot.yard, heading: Math.PI / 2 });
    expect(landing(slot, p => p.x > 4, plaza).pos.x).toBeCloseTo(4.3);
  });
});
