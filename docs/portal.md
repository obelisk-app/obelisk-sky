# La Crypta portal

The La Crypta landmark card can open the virtual house in the same tab. Its existing link to lacrypta.ar still opens the institutional site separately. The house offers the trip back at its tabletop obelisk.

## Local preview

Serve the built clients from two different loopback ports on the same host. Use 127.0.0.1 on both sites, or localhost on both. Keep the development servers bound to loopback.

| Site | Static preview | Vite development |
| --- | --- | --- |
| La Crypta | `http://127.0.0.1:35187/` | `http://127.0.0.1:5187/` |
| Obelisk Sky | `http://127.0.0.1:35175/app/` | `http://127.0.0.1:5174/app/` |

For Sky, run `npm run build` and serve `dist/client` with `node node_modules/vite/bin/vite.js preview client --outDir ../dist/client --host 127.0.0.1 --port 35175 --strictPort`. The normal Node host can also serve the village at `/app/`. No new server endpoints are required.

## Protocol v1

| Client | Accepted fragment |
| --- | --- |
| Sky | `#portal=1&from=lacrypta&spawn=lacrypta` |
| La Crypta | `#portal=1&from=obelisk-sky&spawn=obelisco` |

Each receiver clears a portal fragment with `history.replaceState`. The pending arrival lives only in that page. Other fragments retain their normal meaning. A native invite or relay selection takes precedence. The sender name is untrusted, all three fields are required exactly once, and there are no redirect, coordinate, relay or account parameters.

Sky retains the existing session manager and NIP-07 or NIP-46 login. A first visit offers login or the local guest island. Each origin needs its own authorization. Users can choose the same Nostr account and read its kind 0 profile independently. The portal cannot tell which account was in use on the other site.

On return, Sky gives a saved NIP-07 extension up to five seconds to load. It checks the public key once when ready. If the extension is absent or refuses access, Sky offers login or guest access and keeps the saved record for a later visit. A different public key requires a fresh login. First visits skip the wait.

The active feed must build the scene and confirm access. A timeout snapshot alone cannot consume the arrival. For a final refusal, keep the account and use the guest island. A stored invitation stays with Sky. When it opens a different feed, ignore the old scene. On arrival, prefer the yard or an unobstructed place toward the steps, then the normal plaza spawn. Canceling or leaving the page discards the request.

## Deployment and tests

The portal works without environment variables once both compatible clients are deployed at their default addresses.

| Site | Default URL | Optional build setting |
| --- | --- | --- |
| La Crypta | `https://lacrypta.vercel.app/` | `VITE_CRYPTA_PORTAL_URL` |
| Obelisk Sky | `https://sky.obelisk.ar/app` | `VITE_OBELISK_PORTAL_URL` |

Sky uses the house URL for its outbound link and the Sky origin to recognize its own deployment. The house uses the Sky URL for the return trip and checks its own location. When moving a site, set its URL on both clients and rebuild. Missing or blank values use the defaults. Use complete HTTPS URLs without credentials, query or fragment. An invalid or same-origin destination disables the link. Local port pairs take precedence.

Run `node node_modules/typescript/bin/tsc -p tsconfig.json` and `npm test`. The focused tests live in `client/src/portal.test.ts`. The browser tests in CryptaWeb's `tools/portal-local.mjs` exercise both local clients with disposable identities and simulated relays.
