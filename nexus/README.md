# RTRN Nexus369 — R02 local roundtable and model adapter

**Roads to Recognition**, created by Larrina Salva. This is an additive experimental
fork lane, retaining the original root studio and MIT license. One Mic, Many Voices.
This is not a public livestreaming service or a replacement for RTRN. The Nexus pilot
does not connect to the original guest room or recording pipeline.

## Manual mode (R01 preserved)

Serve the repository locally (do not open the page using file://):

```powershell
python -m http.server 8765 --bind 127.0.0.1
```

Open http://127.0.0.1:8765/nexus/ in Edge or Chrome. Enable the optional video-only
host camera, admit a manual participant with consent, raise a hand, grant the floor,
enter a message or sample, and speak. No model is required. Leaving or ending the
session discards the latest message, unpublished drafts and counts. No recording,
microphone capture, transcript persistence or automatic export is implemented.

## Opt-in local model mode (R02)

Requirements: Node.js 22+, Ollama installed and on PATH, and an already installed
local model. Use an exact model tag from `ollama list`; select a small model that fits
your machine. Stop the manual Python server first if using port 8765.

```powershell
ollama list
node nexus/serve-local.mjs --model YOUR_INSTALLED_MODEL_TAG
```

Replace YOUR_INSTALLED_MODEL_TAG with the actual local tag. The explicit command
starts a **separate** Ollama daemon on 127.0.0.1:11439 with
`OLLAMA_NO_CLOUD=1` and a Nexus HTTP companion on 127.0.0.1:8765. It does not
reconfigure your regular Ollama service, download a model, or call a cloud provider.
Both ports must be free. The selected model must be present in the dedicated daemon's
installed-model list; cloud-shaped identifiers are refused. The server requests one
bounded nonstreaming generation with `num_predict: 180` and `keep_alive: 0`.
Ctrl+C stops the companion and requests termination of the daemon it started.

Open the local studio URL printed by the companion:

1. Check local companion; verify the exact configured model.
2. Select Local model participant, name the seat, and explicitly admit it.
3. Raise the hand and grant the seat one contribution.
4. Enter the exact prompt you want to send. Approve that prompt, then Request draft.
5. Review the unpublished response and select Publish reviewed draft to seat. This
   consumes the floor. Revoke, cancel, leave, or end instead to discard the draft.

The model sees only the explicitly entered prompt plus a fixed concise-contribution
instruction. It receives no video, microphone, participant history, files, tools,
memory, or automatic context. The human drives the hand/floor controls; the model
does not autonomously participate. The named seat displays the configured model
identity, not a claim that a particular commercial assistant or persistent agent
is connected. A model output is never executed. Cancel/revoke discards late results
and aborts the local request; it does not guarantee Ollama instantly stops GPU work.
No model or prompt is automatically downloaded or sent.

Official protocol references:
- https://docs.ollama.com/api/generate
- https://docs.ollama.com/faq (local-only mode and cloud disable)

## ASP369 v1 local envelope

Every local event is wrapped in `{version, sessionId, seatId, grantId, seq, event}`.
Session IDs rotate on end; seat IDs rotate on admission; grant IDs rotate on each
floor grant. Each trusted role has a strictly increasing sequence within its
session/seat scope. Wrong version, stale IDs, unknown fields, actor mismatch,
duplicate or out-of-order events are rejected without consuming sequence.
The snapshot is detached from internal state. The host is the local
director; the agent actor is a trusted UI handler, **not an authenticated remote identity**.

| Event | Local actor | Preconditions |
| --- | --- | --- |
| seat.join(name) | host | Empty seat; explicit admission in UI |
| seat.join.model(name, model) | host | Empty seat; checked adapter and admission in UI |
| floor.request | agent UI | Seated |
| floor.grant | host | Pending request |
| floor.revoke | host | Requested or granted |
| message.submit(text) | agent UI | Granted; 1–1200 characters; model draft requires human publication |
| consent.withdraw | agent UI | Occupied |
| seat.remove | host | Occupied |
| session.end | host | Any |

### Local HTTP threat boundary

The companion serves an allowlist of seven Nexus asset paths and two narrow API routes;
nothing in the upstream root or repository is served by it. Host must equal the
loopback listener, cross-origin requests are rejected, no CORS is enabled, and
API POSTs require exact Origin, JSON, and a per-process same-origin token retrieved
only after an explicit check. Requests contain a single prompt (max 2000 characters);
the model is fixed at startup, one generation is allowed in flight, the upstream
URL is fixed, redirects fail, responses are bounded, and no raw daemon errors are
returned. No app-level storage or prompt logs. This is protection against accidental
and ordinary cross-origin browser requests, not authentication against malicious
local processes, compromised same-origin scripts, or a modified Ollama binary.
The dedicated daemon's configuration relies on the installed Ollama version honoring
its documented local-only environment setting. Real-device/real-Ollama validation
is a separate owner-controlled test. Do not expose these ports beyond loopback.

## Convergence roadmap

- R00: retain upstream history, license, existing tests and assets.
- R01: local seat + director controls, manual simulation.
- R02: local versioned protocol, session/seat/grant boundaries, replay checks, optional
  local model adapter, explicitly approved prompt and host-reviewed draft.
- R03: scoped, revocable invitation and authenticated transport, recording state and
  disconnect; no remote participation until these guardrails exist.
- R04: mixed host/camera guest/local model; device and transport checks.
- R05: minimal receipt export without conversation content by default; PaperGhost
  handoff only on explicit user approval. Recording separate.
- R06: owned signaling and TURN, reconnect and strict NAT tests, threat review.
- R07: optional ΦStream, ΦTrust Universal, Memora369/TMC and Infinite Home adapters.
  No such integration is enabled by this pilot.

## Proof checks

```sh
node --test tests/nexus-seat-protocol.mjs tests/nexus-seat-session.mjs tests/nexus-local-ui.mjs tests/nexus-local-server.mjs tests/nexus-daemon-startup.mjs
npm install --no-save --no-package-lock playwright@1.56.1
npx playwright install chromium
node tests/nexus-studio-smoke.mjs
node tests/nexus-model-smoke.mjs
```

Unit tests use a DOM stub, fake camera tracks, and deterministic model responses. The POSIX process-lifecycle test launches a fake Ollama executable to check the dedicated launch configuration and teardown (skipped on Windows).
Browser checks exercise the original manual path and real loopback HTTP with a fake
model. Neither proves real Ollama inference, dedicated-daemon startup on WaveLab,
physical camera operation, or remote authentication. Human review and real local
model testing remain necessary before expanding the pilot. Run the upstream RTRN
checks before integrating with the root studio.
