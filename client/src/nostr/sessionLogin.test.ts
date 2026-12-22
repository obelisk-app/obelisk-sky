import { afterEach, describe, it, expect, vi } from 'vitest';
import { generateSecretKey, nip19 } from 'nostr-tools';
import { SESSION_KEY, SessionManager, type LoginArgs } from './session';
import { RemoteSigner } from './remoteSigner';

const seal = vi.hoisted(() => vi.fn(async () => ({ v: 1, iv: 'test', ct: 'sealed' })));
const open = vi.hoisted(() => vi.fn(async () => new TextEncoder().encode(JSON.stringify({
  clientSecretHex: '2'.repeat(64), bunkerUri: `bunker://${'b'.repeat(64)}?relay=wss%3A%2F%2Frelay.example`,
}))));
vi.mock('@/lib/crypto', () => ({ isSealedBox: (box: { ct: string }) => box?.ct === 'sealed', openSessionVault: async () => ({ seal, open }) }));
const pubkey = 'a'.repeat(64);

function setup() {
  const data = new Map<string, string>();
  const storage: Storage = {
    clear: () => data.clear(),
    get length() { return data.size; },
    key: index => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  };
  const hub = { setIdentity: vi.fn(), acquireAuthLease: vi.fn(() => ({ release: vi.fn() })) };
  const session = new SessionManager(hub as never, storage);
  const args: LoginArgs = {
    method: 'nip46', pubkey, signer: { close: vi.fn() } as never,
    bunkerUri: `bunker://${'b'.repeat(64)}?relay=wss%3A%2F%2Frelay.example`,
    clientNsec: nip19.nsecEncode(generateSecretKey()),
  };
  return { session, args, data, hub };
}

afterEach(() => { vi.restoreAllMocks(); seal.mockClear(); });

describe('the Sky login handoff', () => {
  it('closes the transferred transport first and keeps only the sealed pairing', async () => {
    const { session, args, data, hub } = setup();
    const replacement = { close: vi.fn() } as unknown as RemoteSigner;
    vi.spyOn(RemoteSigner, 'fromPairing').mockImplementation(async () => {
      expect(args.signer.close).toHaveBeenCalledTimes(1);
      return replacement;
    });
    await session.login(args);
    expect(session.current?.signer).toBe(replacement);
    expect(hub.acquireAuthLease).toHaveBeenCalledOnce();
    expect(JSON.parse(data.get(SESSION_KEY)!)).toEqual({ pubkey, method: 'nip46', v: 1, sealed: { v: 1, iv: 'test', ct: 'sealed' } });
    session.logout();
    expect(replacement.close).toHaveBeenCalledOnce();
    expect(data.size).toBe(0);
  });

  it.each(['close', 'logout', 'replace'])('rejects stale pairing on %s', async action => {
    const { session, args, data } = setup();
    const dialog = new AbortController(), replacement = { close: vi.fn() } as unknown as RemoteSigner;
    let ready!: (signer: RemoteSigner) => void;
    vi.spyOn(RemoteSigner, 'fromPairing').mockReturnValue(new Promise(resolve => { ready = resolve; }));
    const pending = session.login(args, dialog.signal);
    await Promise.resolve();
    expect(RemoteSigner.fromPairing).toHaveBeenCalledOnce();
    if (action === 'close') dialog.abort();
    else if (action === 'logout') session.logout();
    else await session.login({ method: 'nip07', pubkey: 'c'.repeat(64), signer: {} as never });
    ready(replacement);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(replacement.close).toHaveBeenCalledOnce();
    expect(session.current?.method).toBe(action === 'replace' ? 'nip07' : undefined);
    expect(data.size).toBe(action === 'replace' ? 1 : 0);
    expect(seal).not.toHaveBeenCalled();
  });

  it('refuses a pairing without its paired client key', async () => {
    const { args, session, data } = setup();
    await expect(session.login({ ...args, clientNsec: undefined })).rejects.toThrow(/Incomplete/);
    expect(args.signer.close).toHaveBeenCalledOnce();
    expect(session.current).toBeNull();
    expect(data.size).toBe(0);
  });

  it.each(['logout', 'replace', 'mismatch'])('closes a restored signer after %s', async action => {
    const { session, data } = setup();
    data.set(SESSION_KEY, JSON.stringify({ v: 1, pubkey, method: 'nip46', sealed: { ct: 'sealed' } }));
    let ready!: (value: RemoteSigner) => void;
    const signer = { getPublicKey: vi.fn(async () => action === 'mismatch' ? 'c'.repeat(64) : pubkey), close: vi.fn() };
    const restore = vi.spyOn(RemoteSigner, 'restore').mockReturnValue(new Promise(resolve => { ready = resolve; }));
    const pending = session.restore();
    await vi.waitFor(() => expect(restore).toHaveBeenCalledOnce());
    if (action === 'logout') session.logout();
    if (action === 'replace') await session.login({ method: 'nip07', pubkey: 'd'.repeat(64), signer: {} as never });
    ready(signer as unknown as RemoteSigner);
    expect(await pending).toBe(false);
    expect(signer.close).toHaveBeenCalledOnce();
    if (action === 'replace') {
      expect(session.current?.pubkey).toBe('d'.repeat(64));
      expect(JSON.parse(data.get(SESSION_KEY)!)).toEqual({ v: 1, pubkey: 'd'.repeat(64), method: 'nip07' });
    } else {
      expect(session.current).toBeNull();
      expect(data.has(SESSION_KEY)).toBe(false);
    }
  });

  it('discards an unfinished vault write when the dialog closes', async () => {
    const { session, args, data } = setup();
    let done!: (box: { v: number; iv: string; ct: string }) => void;
    seal.mockReturnValueOnce(new Promise(resolve => { done = resolve; }));
    const controller = new AbortController();
    const pending = session.login({ ...args, method: 'import', nsec: args.clientNsec }, controller.signal);
    await vi.waitFor(() => expect(seal).toHaveBeenCalledOnce());
    controller.abort(); done({ v: 1, iv: 'test', ct: 'sealed' });
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(args.signer.close).toHaveBeenCalledOnce();
    expect(session.current).toBeNull();
    expect(data.size).toBe(0);
  });
});
