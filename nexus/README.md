# RTRN Nexus369 — R00/R01 local pilot

**Roads to Recognition**, created by Larrina Salva. This is an additive experimental
fork lane, retaining the original root studio and its MIT license. One Mic, Many Voices.
The pilot is not a public livestreaming service, not a replacement for RTRN, and has no
connection to the original studio's guest room or recording pipeline.

## Try it

From the repository root, serve locally (do not open the page using file://):

```powershell
python -m http.server 8765 --bind 127.0.0.1
```

Open http://127.0.0.1:8765/nexus/ in Edge or Chrome. Optionally enable the host's
camera (video preview only; no microphone). Admit the simulated agent seat with the
checkbox, raise its hand, grant the floor, enter a message or sample, and speak.
The message appears inside the guest's stage seat, not in a sidebar. Leaving, removing,
or ending the session discards the latest message and the local count. Stop camera or
end the session to release capture. There is no recording or automatic export.

## ASP369 v0.1 (local contract, not authentication)

All roles here are selected by trusted UI event handlers in the same tab. No identity
is verified; there is no remote actor. Treat incoming strings as text, never executable
markup. Event fields are allowlisted, actor roles checked, and the floor is a single-use
grant. No messages or media are sent over the network by the application. The page loads
its own static files only, with a restrictive CSP. There is no storage, transcript log,
model call, or tool execution path.

| Event | Local actor | Preconditions |
| --- | --- | --- |
| seat.join(name) | host | Empty seat; explicit admission checkbox in UI |
| floor.request | simulated agent | Seated |
| floor.grant | host | Pending request |
| floor.revoke | host | Requested or granted |
| message.submit(text) | simulated agent | Granted; 1–1200 characters |
| consent.withdraw | simulated agent | Occupied |
| seat.remove | host | Occupied |
| session.end | host | Any |

Do not treat this reducer as a network security perimeter. Later remote adapters must
authenticate/derive actor, session and seat scope from the transport, reject replay and
enforce expiry/revocation at the host. Never accept an actor or capability declaration
from an untrusted payload as authority.

## Convergence roadmap

- R00: retain upstream history, license, existing tests and assets.
- R01: local seat + director controls, visible source labels; simulated/manual only.
- R02: versioned protocol, session and seat IDs, replay handling, adapters and transport tests.
- R03: one remote test seat with consent, scoped and revocable admission, visible recording
  state, preview and disconnect; no remote participation until these guardrails exist.
- R04: mixed host/camera guest/local model; explicitly approved model adapter.
- R05: minimal receipt export without conversation content by default; PaperGhost handoff
  only on explicit user approval. Recording integration requires separate tests and consent.
- R06: owned signaling and TURN, hardened reconnect, strict NAT tests, threat review.
- R07: optional ΦStream, ΦTrust Universal, Memora369/TMC and Infinite Home integrations.
  No integration is enabled by this pilot.

## Proof checks

```sh
node --test tests/nexus-seat-protocol.mjs tests/nexus-local-ui.mjs
npm install --no-save --no-package-lock playwright@1.56.1
npx playwright install chromium
node tests/nexus-studio-smoke.mjs
```

The local UI test uses a minimal DOM stub and fake camera tracks, not a real browser.
The separate Playwright smoke covers layout, local-only requests and camera lifecycle
with a fake Chromium device. Actual device camera and user review remain outstanding.
Run the upstream RTRN static/browser checks before integrating the pilot with the root
studio. Independent review required before acceptance.
