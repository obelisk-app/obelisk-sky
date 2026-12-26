// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RelayHub } from '@nostr-wot/relay/hub';
import { SESSION_KEY, SessionManager } from './session';

const pk = 'a'.repeat(64);
const record = JSON.stringify({ v: 1, method: 'nip07', pubkey: pk });

function fixture() {
  const hub = { setIdentity: vi.fn(), acquireAuthLease: vi.fn(() => ({ release: vi.fn() })) };
  const manager = new SessionManager(hub as unknown as RelayHub);
  const ext = { getPublicKey: vi.fn(async () => pk), signEvent: vi.fn() };
  return { manager, hub, ext };
}

describe('restoring a saved NIP-07 account', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.setItem(SESSION_KEY, record);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('waits for a late extension, including a partially injected provider, and checks the account once', async () => {
    const { manager, ext, hub } = fixture();
    const restoring = manager.restore();
    await vi.advanceTimersByTimeAsync(900);
    vi.stubGlobal('nostr', {});
    await vi.advanceTimersByTimeAsync(900);
    expect(hub.setIdentity).not.toHaveBeenCalled();
    vi.stubGlobal('nostr', ext);
    await vi.advanceTimersByTimeAsync(100);
    expect(await restoring).toBe(true);
    expect(manager.current?.pubkey).toBe(pk);
    expect(ext.getPublicKey).toHaveBeenCalledTimes(1);
    expect(ext.signEvent).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not delay a first visit or an already available extension', async () => {
    const { manager, ext } = fixture();
    localStorage.clear();
    expect(await manager.restore()).toBe(false);
    localStorage.setItem(SESSION_KEY, record);
    vi.stubGlobal('nostr', ext);
    expect(await manager.restore()).toBe(true);
    await vi.advanceTimersByTimeAsync(0); // Flush jsdom's storage events.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops waiting after five seconds and keeps the record for the next visit', async () => {
    const { manager, ext, hub } = fixture();
    const restoring = manager.restore();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await restoring).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(hub.setIdentity).not.toHaveBeenCalled();
    expect(localStorage.getItem(SESSION_KEY)).toBe(record);
    vi.stubGlobal('nostr', ext);
    expect(await manager.restore()).toBe(true);
  });

  it('does not repeat a rejected permission request or forget the account', async () => {
    const { manager, ext } = fixture();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    ext.getPublicKey.mockRejectedValue(new Error('locked'));
    vi.stubGlobal('nostr', ext);
    expect(await manager.restore()).toBe(false);
    expect(ext.getPublicKey).toHaveBeenCalledTimes(1);
    expect(manager.current).toBeNull();
    expect(localStorage.getItem(SESSION_KEY)).toBe(record);
  });

  it('refuses to restore a different extension account', async () => {
    const { manager, ext } = fixture();
    ext.getPublicKey.mockResolvedValue('b'.repeat(64));
    vi.stubGlobal('nostr', ext);
    expect(await manager.restore()).toBe(false);
    expect(manager.current).toBeNull();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it('does not contact the extension after logout during the wait', async () => {
    const { manager, ext } = fixture();
    const restoring = manager.restore();
    manager.logout();
    vi.stubGlobal('nostr', ext);
    await vi.advanceTimersByTimeAsync(100);
    expect(await restoring).toBe(false);
    expect(ext.getPublicKey).not.toHaveBeenCalled();
    expect(manager.current).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('respects a replacement session from another tab during the wait', async () => {
    const { manager, ext } = fixture();
    const restoring = manager.restore();
    const replacement = record.replace(pk, 'b'.repeat(64));
    localStorage.setItem(SESSION_KEY, replacement);
    vi.stubGlobal('nostr', ext);
    await vi.advanceTimersByTimeAsync(100);
    expect(await restoring).toBe(false);
    expect(manager.current).toBeNull();
    expect(ext.getPublicKey).not.toHaveBeenCalled();
    expect(localStorage.getItem(SESSION_KEY)).toBe(replacement);
  });
});
