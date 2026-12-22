// Sky hosts the fork's login dialog in a React island. The app owns the vault.

import { createRoot, type Root } from 'react-dom/client';
import { SkyLogin } from './SkyLogin';
import '@nostr-wot/ui/styles.css';
import '../obelisk.generated.css';
import './login.css';

let root: Root | null = null;

/** A field focused in the modal stays in view while a phone's keyboard opens (it takes about a third of a second). */
export function keepFieldInView(e: FocusEvent): void {
  const t = e.target as HTMLElement | null;
  if (!t || !t.closest('.nui-modal') || !t.matches('input, textarea, select')) return;
  const show = () => t.scrollIntoView({ block: 'center', behavior: 'smooth' });
  show();
  setTimeout(show, 350);
}
let watchingFocus = false;
let active: AbortController | null = null;
export function loginSignal(): AbortSignal | undefined { return active?.signal; }

/** Told when the modal goes away: logged in, closed, or reset by a logout. */
let onClosed: (() => void) | null = null;
function closed(): void {
  active?.abort(); active = null;
  root?.render(null);
  document.body.classList.remove('sky-login');
  const f = onClosed; onClosed = null; f?.();
}

export function openLogin(onDone?: () => void, onGone?: () => void): void {
  if (active) return;
  const controller = active = new AbortController();
  onClosed = onGone ?? null;
  // The SDK modal portals to <body>, which carries the theme like the app's.
  document.body.setAttribute('data-nui-root', '');
  document.body.setAttribute('data-nui-theme', 'la-crypta');
  // Sky's colours over the La Crypta theme (styles.css `body.sky-login`).
  document.body.classList.add('sky-login');
  if (!watchingFocus) { watchingFocus = true; document.addEventListener('focusin', keepFieldInView); }
  if (!root) {
    const host = document.createElement('div');
    host.className = 'login-host';
    document.body.appendChild(host);
    root = createRoot(host);
  }
  const close = () => { if (active === controller) closed(); };
  root.render(<SkyLogin signal={controller.signal} onClose={close} onSuccess={() => {
    if (active === controller) { closed(); onDone?.(); }
  }} />);
}

/** The dialog's pairing storage lasts only until dismissal or logout. */
export function resetLogin(): void {
  closed();
}
