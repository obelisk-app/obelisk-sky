// The signed-in user: their signer, sealed persistence and the hub identity.
//
// Mirrors obelisk-dex's session (src/services/nostr-bridge/session/): the
// SDK login widget hands over `{signer, pubkey, method, nsec?, bunkerUri?,
// clientNsec?}`, secrets are sealed with the app's session vault (one
// non-extractable AES-GCM key in IndexedDB, src/lib/crypto) before anything
// is written, and the hub identity is installed before any relay can send an
// AUTH challenge. Sky is its own origin, so its vault and record are its own.

import { SESSION_IDENTITY_ID, type RelayHub } from '@nostr-wot/relay/hub';
import { Nip07Signer, Nip46Signer, PrivateKeySigner, type NostrSigner } from '@nostr-wot/signers';
import { nsecToHex } from '@nostr-wot/data';
import type { EventTemplate, VerifiedEvent } from 'nostr-tools';
import { isSealedBox, openSessionVault, type SealedBox } from '@/lib/crypto';
import { ANONYMOUS_IDENTITY, activeRelay } from './hub';
import { RemoteSigner } from './remoteSigner';
import { isGuest, isOwnWrite, ownWritesAllowed } from './guest';

export const SESSION_KEY = 'obelisk-sky/session';
const AAD = 'obelisk-sky/session/v1';

export type LoginMethod = 'nip07' | 'nip46' | 'nsec';

export interface LoginArgs {
  signer: NostrSigner;
  pubkey: string;
  method: string;
  nsec?: string;
  bunkerUri?: string;
  clientNsec?: string;
}

interface Secrets {
  skHex?: string;
  bunkerUri?: string;
  clientSecretHex?: string;
}

interface StoredSession {
  v: 1;
  pubkey: string;
  method: LoginMethod;
  sealed?: SealedBox;
}

export interface Session {
  pubkey: string;
  method: LoginMethod;
  signer: NostrSigner;
}

type Listener = (s: Session | null) => void;

export function methodOf(sdkMethod: string): LoginMethod {
  if (sdkMethod === 'nip07') return 'nip07';
  if (sdkMethod === 'nip46') return 'nip46';
  return 'nsec'; // 'generate' | 'import'
}

export function parseStored(raw: string | null): StoredSession | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as Partial<StoredSession>;
    if (j.v !== 1 || typeof j.pubkey !== 'string' || !/^[0-9a-f]{64}$/.test(j.pubkey)) return null;
    if (j.method !== 'nip07' && j.method !== 'nip46' && j.method !== 'nsec') return null;
    if (j.method !== 'nip07' && !isSealedBox(j.sealed)) return null;
    return j as StoredSession;
  } catch {
    return null;
  }
}

// Extensions may inject window.nostr after the app starts, sometimes in stages.
// Poll only for the API. Asking for the account may show a permission prompt.
function extensionReady(): boolean {
  if (typeof window === 'undefined') return false;
  const ext = (window as Window & { nostr?: Partial<NostrSigner> }).nostr;
  return typeof ext?.getPublicKey === 'function' && typeof ext.signEvent === 'function';
}

export class SessionManager {
  current: Session | null = null;
  private attempt = 0;
  private listeners = new Set<Listener>();
  private lease: { release(): void } | null = null;

  constructor(private hub: RelayHub, private storage: Storage = localStorage) {}

  onChange(cb: Listener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Sign anything as the user (kind 9, 7, 30078, ...). */
  sign(template: EventTemplate): Promise<VerifiedEvent> {
    if (!this.current) return Promise.reject(new Error('not logged in'));
    // The guest island signs nothing (nostr/guest.ts).
    if (isGuest()) return Promise.reject(new Error('guest island: nothing is signed'));
    return this.current.signer.signEvent(template) as Promise<VerifiedEvent>;
  }

  /**
   * Sign your own profile, look or a profile picture's upload grant
   * (`isOwnWrite`): as `sign`, and on the island too when the relay refused
   * the account (it holds a real key, and these are its own).
   */
  signOwn(template: EventTemplate): Promise<VerifiedEvent> {
    if (!this.current) return Promise.reject(new Error('not logged in'));
    if (!isOwnWrite(template)) return Promise.reject(new Error('not your profile or look'));
    if (!ownWritesAllowed()) return Promise.reject(new Error('guest island: nothing is signed'));
    return this.current.signer.signEvent(template) as Promise<VerifiedEvent>;
  }

  /** From the SDK widget's onLogin. */
  async login(args: LoginArgs, signal?: AbortSignal): Promise<void> {
    const attempt = ++this.attempt;
    const stale = () => attempt !== this.attempt || signal?.aborted;
    const method = methodOf(args.method);
    const secrets: Secrets = {};
    if (method === 'nsec' && args.nsec) secrets.skHex = nsecToHex(args.nsec) ?? undefined;
    if (method === 'nip46') {
      secrets.bunkerUri = args.bunkerUri;
      if (args.clientNsec) secrets.clientSecretHex = nsecToHex(args.clientNsec) ?? undefined;
    }
    // The fork transfers ownership on success. Close the temporary transport
    // before opening Sky's queue on the same authorized client key.
    let signer = args.signer;
    if (method === 'nip46') {
      await signer.close?.();
      if (stale()) throw new DOMException('Login cancelled', 'AbortError');
      if (!args.bunkerUri || !secrets.clientSecretHex) throw new Error('Incomplete signer pairing');
      signer = await RemoteSigner.fromPairing(args.bunkerUri, secrets.clientSecretHex, args.pubkey);
    }
    const session = { pubkey: args.pubkey, method, signer };
    const record = !stale() && await this.prepare(session, secrets).catch(() => null);
    if (stale()) {
      await signer.close?.();
      throw new DOMException('Login cancelled', 'AbortError');
    }
    try {
      this.storage.removeItem(SESSION_KEY);
      if (record) this.storage.setItem(SESSION_KEY, JSON.stringify(record));
    } catch { console.warn('[sky] session kept in memory only'); }
    this.install(session);
  }

  /** Page reload: rebuild the signer from the sealed record. */
  async restore(): Promise<boolean> {
    const attempt = ++this.attempt;
    const record = this.storage.getItem(SESSION_KEY);
    const stored = parseStored(record);
    if (!stored) return false;
    let signer: NostrSigner | undefined;
    try {
      if (stored.method === 'nip07') {
        const deadline = performance.now() + 5000;
        while (!extensionReady()) {
          const remaining = deadline - performance.now();
          if (remaining <= 0) return false;
          await new Promise(resolve => setTimeout(resolve, Math.min(100, remaining)));
          if (attempt !== this.attempt) return false;
        }
        if (this.storage.getItem(SESSION_KEY) !== record) return false;
        signer = new Nip07Signer();
      } else {
        const vault = await openSessionVault();
        const bytes = await vault.open(stored.sealed!, AAD);
        if (attempt !== this.attempt) return false;
        const secrets = JSON.parse(new TextDecoder().decode(bytes)) as Secrets;
        if (stored.method === 'nsec' && secrets.skHex) signer = new PrivateKeySigner(secrets.skHex);
        else if (stored.method === 'nip46' && secrets.bunkerUri) {
          signer = secrets.clientSecretHex
            ? await RemoteSigner.restore(secrets.bunkerUri, secrets.clientSecretHex, stored.pubkey)
            : await Nip46Signer.fromBunkerUri(secrets.bunkerUri);
        } else return false;
      }
      if (attempt !== this.attempt) {
        await signer.close?.();
        return false;
      }
      // An extension can switch accounts between visits: trust only a match.
      const pk = await signer.getPublicKey();
      // Another tab can sign out or replace this record while the extension is opening.
      if (stored.method === 'nip07' && this.storage.getItem(SESSION_KEY) !== record) return false;
      if (attempt !== this.attempt || pk !== stored.pubkey) {
        if (attempt === this.attempt) this.storage.removeItem(SESSION_KEY);
        await signer.close?.();
        return false;
      }
      this.install({ pubkey: pk, method: stored.method, signer });
      return true;
    } catch {
      if (signer && signer !== this.current?.signer) await Promise.resolve(signer.close?.()).catch(() => {});
      console.warn('[sky] could not restore session');
      return false;
    }
  }

  /** Browsing another relay: answer AUTH there, and nowhere else. */
  setRelay(): void {
    if (!this.current) return;
    this.lease?.release();
    this.lease = this.hub.acquireAuthLease(activeRelay(), 'active');
  }

  logout(): void {
    this.attempt++;
    this.storage.removeItem(SESSION_KEY);
    void this.current?.signer.close?.();
    this.current = null;
    this.lease?.release();
    this.lease = null;
    this.hub.setIdentity(ANONYMOUS_IDENTITY);
    for (const l of this.listeners) l(null);
  }

  private install(s: Session): void {
    if (this.current && this.current.signer !== s.signer) void this.current.signer.close?.();
    this.current = s;
    // Identity before lease before any REQ: a challenge must never arrive
    // to a socket with no signer (obelisk-dex session/identity.ts).
    this.hub.setIdentity({
      id: SESSION_IDENTITY_ID,
      pubkey: s.pubkey,
      signer: (t) => s.signer.signEvent(t) as Promise<VerifiedEvent>,
      authPolicy: 'auth-when-challenged',
      localSigner: s.method === 'nsec',
    });
    this.lease ??= this.hub.acquireAuthLease(activeRelay(), 'active');
    for (const l of this.listeners) l(s);
  }

  private async prepare(session: Session, secrets: Secrets): Promise<StoredSession | null> {
    const { pubkey, method } = session;
    if (method === 'nsec' && !secrets.skHex) return null;
    const record: StoredSession = { v: 1, pubkey, method };
    if (method !== 'nip07') {
      const vault = await openSessionVault();
      record.sealed = await vault.seal(new TextEncoder().encode(JSON.stringify(secrets)), AAD);
    }
    return record;
  }
}
