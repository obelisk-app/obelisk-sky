import type { FeedAccess } from './nostr/feed';
import type { GuestReason } from './nostr/guest';
import type { Slot, Vec2 } from './world/layout';

// These are deployment settings, never parameters from the incoming URL.
export function cryptaDestination(here: URL, home?: string, sky?: string): string | null {
  if (here.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(here.hostname)) {
    const port = here.port === '35175' ? '35187' : here.port === '5174' ? '5187' : null;
    if (port) return `http://${here.hostname}:${port}/`;
  }
  const source = sky?.trim() || 'https://sky.obelisk.ar/app';
  if (here.protocol !== 'https:' || !URL.canParse(source) || new URL(source).origin !== here.origin) return null;
  const target = home?.trim() || 'https://lacrypta.vercel.app/';
  if (!URL.canParse(target)) return null;
  const url = new URL(target);
  return url.protocol === 'https:' && url.origin + url.pathname === target && url.origin !== here.origin ? target : null;
}

export function readArrival(url: URL, history: Pick<History, 'replaceState' | 'state'>): boolean {
  const route = new URLSearchParams(url.hash.slice(1));
  if (!route.has('portal')) return false;
  history.replaceState(history.state, '', url.pathname + url.search);
  return !url.searchParams.has('invite') && !url.searchParams.has('relay') &&
    route.size === 3 && route.get('portal') === '1' && route.get('from') === 'lacrypta' && route.get('spawn') === 'lacrypta';
}

export function landing(slot: Slot | null, walkable: (p: Vec2) => boolean, plaza: Vec2) {
  if (slot) {
    const { yard, door } = slot;
    const heading = Math.atan2(door.x - yard.x, door.z - yard.z);
    // On a quiet island the plaza benches stand near the foot of the steps.
    for (const offset of [0, 0.3, 0.55]) {
      const pos = { x: yard.x + offset * Math.sin(heading), z: yard.z + offset * Math.cos(heading) };
      if (walkable(pos)) return { pos, heading };
    }
  }
  return { pos: plaza, heading: null };
}

export type PortalStep = 'choice' | 'waiting' | 'retry' | 'arrive' | 'normal';

// Each feed owns one island. In particular, a stored invitation can replace
// an already rendered guest island with a new feed for the same session.
export class PortalArrival {
  private access: FeedAccess | GuestReason = 'connecting';
  private guest = false;
  private expired = false;
  private confirmation?: ReturnType<typeof setTimeout>;
  claiming = false;
  constructor(private pending: boolean) {}

  // Closing a group subscription can finish its snapshot immediately before
  // reporting a refusal. Give that notification priority over the provisional
  // open, and never apply a queued confirmation to a replacement feed.
  relayAccess(access: FeedAccess, confirm: () => void): void {
    if (!this.pending) return;
    if (access !== 'open') {
      this.setAccess(access === 'refused' ? 'connecting' : access);
      return;
    }
    this.setAccess('connecting');
    this.confirmation = setTimeout(() => {
      this.access = 'open';
      confirm();
    }, 0);
  }

  setAccess(access: FeedAccess | GuestReason): void {
    clearTimeout(this.confirmation);
    this.access = access;
    if (access === 'offline') this.expire();
  }
  chooseGuest(): void { if (this.access === 'logged-out') this.guest = true; }
  cancel(): void { clearTimeout(this.confirmation); this.pending = false; }
  expire(): void { this.expired = true; }
  retry(): void { this.expired = false; }

  step(sceneReady: boolean, signedIn: boolean, loginOpen: boolean): PortalStep {
    if (!this.pending) return 'normal';
    if (loginOpen || this.claiming) return this.expired ? 'retry' : 'waiting';
    if (!signedIn && this.access === 'logged-out' && !this.guest) return 'choice';
    if (this.expired || this.access === 'offline') return 'retry';
    const admitted = signedIn ? this.access === 'open' || this.access === 'refused' :
      this.guest && this.access === 'logged-out';
    if (!admitted || !sceneReady) return 'waiting';
    this.pending = false;
    return 'arrive';
  }
}

type Panel = 'choice' | 'waiting' | 'retry';
type Words = Record<Panel | 'login' | 'guest' | 'again' | 'back' | 'stay' | 'leaving', string>;

export function portalPanel(words: Words, actions: Record<'login' | 'guest' | 'again' | 'back' | 'stay', () => void>) {
  const dialog = document.createElement('dialog');
  dialog.className = 'crypta-portal';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-labelledby', 'portal-title');
  dialog.addEventListener('keydown', e => e.stopPropagation());
  dialog.addEventListener('cancel', e => { e.preventDefault(); actions.stay(); });
  const title = document.createElement('h2');
  title.id = 'portal-title';
  title.textContent = 'La Crypta → Obelisk Sky';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const buttons = document.createElement('div');
  dialog.append(title, status, buttons);
  let current: Panel | null = null;
  let timer: number | undefined;
  function add(key: keyof typeof actions, primary = false) {
    const button = document.createElement('button');
    button.className = primary ? 'pill primary' : 'pill';
    button.textContent = words[key];
    button.onclick = actions[key];
    buttons.append(button);
  }
  return (panel: Panel | null, timeout?: () => void) => {
    if (panel === current) return;
    current = panel;
    clearTimeout(timer);
    if (!panel) { dialog.close(); dialog.remove(); return; }
    status.textContent = words[panel];
    buttons.replaceChildren();
    if (panel === 'choice') { add('login', true); add('guest'); }
    else {
      if (panel === 'retry') add('again', true);
      else if (timeout) timer = window.setTimeout(timeout, 30_000);
      add('stay');
    }
    add('back');
    if (!dialog.open) { document.body.append(dialog); dialog.showModal(); }
  };
}

export function travelToCrypta(home: string, label: string): void {
  if (document.querySelector('.portal-crossing')) return;
  const curtain = document.createElement('div');
  curtain.className = 'portal-crossing';
  curtain.setAttribute('role', 'status');
  curtain.textContent = label;
  document.body.append(curtain);
  const link = document.createElement('a');
  link.href = home + '#portal=1&from=obelisk-sky&spawn=obelisco';
  link.rel = 'noreferrer';
  const clear = () => {
    window.removeEventListener('pagehide', clear);
    curtain.remove();
  };
  window.addEventListener('pagehide', clear);
  window.setTimeout(() => {
    if (!curtain.isConnected) return;
    link.click();
    window.setTimeout(clear, 5000);
  }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 240);
}
