# Engine API

> This page came with the starter kit the voice engine was taken from. "The starter" means that
> kit's sample app. In this project the same jobs are done by `js/app.js` (the call) and
> `js/persona.js` (the agent); see [ARCHITECTURE.md](../ARCHITECTURE.md).

The engine is two plain script files that attach to `window.VA`. Load `live.js` and `audio.js` with ordinary `<script src>` tags (no modules, no bundler). Neither knows anything about the page; all UI lives in the app.

Contents: [LiveSession](#valivesession) · [events](#events) · [methods](#methods) · [a turn, in order](#a-turn-in-order) · [reconnecting](#reconnecting-and-the-ten-minute-limit) · [errors](#errors) · [AudioEngine](#vaaudioengine) · [using it without the starter](#using-the-engine-without-the-starter)

## VA.LiveSession

One logical conversation with a Gemini Live model, kept alive across connections.

```js
const live = new VA.LiveSession({ apiKey, buildSetup, on });
live.connect();
```

| Option | Meaning |
| :-- | :-- |
| `apiKey` | The person's Google API key. Sent only in the WebSocket URL to Google. |
| `buildSetup(ctx)` | Returns the setup payload (the object that goes under `setup`). Called on the first connection and again on every reconnect. `ctx.handle` is the session-resumption handle or `null`; `ctx.isReconnect` is `true` after the first connection. |
| `on` | Event handlers, all optional. A handler that throws is caught and logged, so one bad handler cannot break the session. |

`live.state` is `idle`, `connecting`, `reconnecting`, `open` or `closed`. `live.gen` is the connection generation, a counter that goes up on every new socket.

### Events

| Event | Argument | When |
| :-- | :-- | :-- |
| `state` | `{ state }` | Every state change: `connecting`, `reconnecting`, `open`, `closed`. |
| `ready` | `{ first, resumed }` | Google accepted the setup. `first` is true once per conversation: send the greeting prompt and start clocks here. On later connections `resumed` says whether a handle was used; `false` means a blank session (your `buildSetup` should have included a recap). |
| `audio` | base64 string | A chunk of the agent's speech: PCM16 mono, 24 kHz. Pass it to `audio.play()`. |
| `input` | `{ text, interim }` | Google's transcript of the user. Final pieces (`interim: false`) are increments: append them. Interim pieces are provisional: show them after the final text so far and replace them when the next piece arrives. |
| `output` | string | A piece of the transcript of the agent's speech. Append the pieces of one turn. |
| `thought` | string | A thought summary, only when thinking with `includeThoughts` is on. |
| `interrupted` | none | The user spoke over the agent and the server dropped the rest of the turn. Call `audio.flush()`. |
| `generationComplete` | none | The model finished generating this turn (audio may still be playing). |
| `turnComplete` | `{ status }` | The turn is over on the server. Audio is usually still playing on the client. |
| `toolCall` | `{ calls, gen }` | The model wants tools run. `calls` is `[{ id, name, args }]`. Answer with `sendToolResponse(responses, gen)`. |
| `toolCancel` | `[id, ...]` | The user moved on; do not answer these calls. |
| `grounding` | object | Search sources, only when Google Search is in the setup. |
| `usage` | object | `usageMetadata` from the server, with `promptTokenCount` and friends. |
| `error` | `{ kind, message, reason, code, hadSession }` | The session is over and will not retry. See [Errors](#errors). |

The transcript of the user often arrives after the agent has begun answering. An app that lists both should insert the user's bubble above an agent bubble that has only just opened (the starter's `log.user` does this).

### Methods

| Method | Use |
| :-- | :-- |
| `connect()` | Open the session. |
| `close()` | End it for good. No `error` event; `state` becomes `closed`. |
| `sendAudio(b64, rate)` | One microphone chunk, base64 PCM16 mono at `rate` Hz. Queued (about 3.5 seconds' worth) while a reconnect is in flight. |
| `sendAudioStreamEnd()` | Tell the server the microphone went quiet on purpose (mute, time up) so it stops waiting for the rest of a sentence. |
| `sendText(text)` | Send text as realtime input: a typed message from the user, or a prefixed note from the app. The model answers by voice. Queued across reconnects. |
| `sendVideo(b64, mimeType)` | One JPEG or PNG frame for vision. At most one a second. |
| `sendToolResponse(responses, gen)` | Answer tool calls: `[{ id, name, response }]` where `response` is a plain object. Dropped when `gen` is no longer the live connection, because a resumed session never saw that call. |
| `sendContextUpdate(text)` | Replace the system instruction mid-call without reconnecting (gemini-4-live). |

Every send method returns `true` if the message went out now, `false` if it was queued or dropped.

### A turn, in order

1. The user speaks. `input` events arrive (often late, see above).
2. The model may call tools: `toolCall`. With `BLOCKING` tools it waits for the answer before speaking.
3. `audio` chunks and `output` transcript pieces arrive interleaved, at about speaking speed (first sound was measured at 0.9 seconds).
4. `generationComplete`, then `turnComplete`. Playback on the client is typically still running; use `AudioEngine.onPlayback` or `audio.playing` to know when the voice has actually stopped.
5. If the user speaks during 3 or 4, `interrupted` arrives instead and the turn ends there.

### Reconnecting and the ten-minute limit

Google closes each connection after about ten minutes and sends `goAway` shortly before. The engine handles all of it:

- It stores the newest resumption handle from `sessionResumptionUpdate`. For this to work the setup must contain `sessionResumption` (`{}` the first time, `{ handle }` after), which is why `buildSetup` receives `ctx.handle`.
- On `goAway` it hops to a new connection at the next fresh handle, or 2.5 seconds before the deadline, whichever comes first. The app sees `state: reconnecting`, then `ready` with `resumed: true`. Audio already queued keeps playing through the hop.
- On an unexpected drop it retries after 0.3, 0.8, 1.5, 3 and 5 seconds, then gives up with an `error`. The retry count resets once a connection has been stable for 20 seconds.
- If Google rejects a handle, the engine drops it and connects fresh: `buildSetup` is called with `handle: null` and `isReconnect: true`. That is the moment to add a recap to the system instruction.
- Microphone audio and text sent during the gap are queued and delivered after `ready`.

Planned work for the app: show "reconnecting" from the `state` event, and on `ready` with `first: false, resumed: false` tell the model the line dropped so it apologises briefly and carries on.

### Errors

`error` fires once, when the session cannot continue. `kind` says what to tell the person:

| kind | Meaning | What to do |
| :-- | :-- | :-- |
| `key` | Google rejected the API key. | Send them back to the key field with the reason. |
| `quota` | A quota or rate-limit message. | If it came before any audio, it is a refusal of something in the request, not usage: retry with a plainer setup, and point to `aistudio.google.com/rate-limit`. Mid-call, it is the per-minute allowance: wait a minute. |
| `billing` | Google wants billing enabled on the key's project. | Say so. |
| `access` | Permission denied for this key's project. | Say so; a key from another project may work. |
| `unsupported` | The model or one of its settings is not available. | Retry plainer; if the reason says the model is not found, only another model helps. |
| `config` | Google rejected a field in the setup. | Retry plainer; the `reason` usually names the field. |
| `refused` | Google closed with some other reason. | Show the reason. |
| `network` | No reason at all: the network, a VPN or a firewall. | Ask them to check the connection. |

`reason` is Google's own sentence (a WebSocket close reason is capped at 123 bytes, so it may be cut short); always show it next to your own explanation. `hadSession` tells you whether the conversation had started. `code` is the WebSocket close code.

## VA.AudioEngine

Microphone in, speech out. Both directions run in AudioWorklets loaded from a Blob URL, so the page needs `script-src 'self' blob:` and `worker-src 'self' blob:` in its Content-Security-Policy and nothing else.

```js
if (!VA.AudioEngine.supported) { /* old browser, or the page is not on https or localhost */ }
const audio = new VA.AudioEngine();
await audio.start();          // must run inside a click or key press
```

`start()` creates the audio contexts while the gesture is still live, then asks for the microphone with echo cancellation, noise suppression and automatic gain. It rejects with the browser's own error: `NotAllowedError` or `SecurityError` (permission refused), `NotFoundError` or `OverconstrainedError` (no microphone), `UnsupportedError` (browser too old). On any failure it has already cleaned up after itself.

| Member | Meaning |
| :-- | :-- |
| `onChunk = (pcm, rms) => {}` | Called every 30 ms with an `ArrayBuffer` of PCM16 mono and its loudness (0 to 1). Send it with `live.sendAudio(VA.bufferToBase64(pcm), audio.micRate)`. |
| `micRate` | The sample rate of those chunks, normally 16000. Always pass this, never a constant. |
| `onPlayback = (playing) => {}` | The agent's voice started or stopped coming out of the speaker. |
| `playing` | Whether the agent's voice is audible right now. |
| `micLevel`, `outLevel` | Current loudness of the microphone and of the agent, 0 to 1, for meters and animations. Speech is roughly 0.03 and up. |
| `play(b64)` | Queue a chunk from the `audio` event. Playback is gapless with a 50 ms pre-roll. |
| `flush()` | Drop everything queued, without a click. Call on `interrupted`. |
| `setMuted(bool)` | Disable the microphone track. Also call `live.sendAudioStreamEnd()` when muting. |
| `chime()` | Two soft notes through the call's output, for timers and alerts. `VA.AudioEngine.standaloneChime()` works with no call running. |
| `stop()` | Release the microphone and close the audio contexts. Safe to call twice. |

`VA.bufferToBase64(arrayBuffer)` is the base64 helper for `sendAudio`.

Good to know:

- Echo cancellation is the browser's. Chrome and Edge do it best; on loud laptop speakers the agent can still hear itself and interrupt itself. Recommend headphones when that happens.
- A hidden or background tab keeps the audio running, but timers slow down. Anything time-critical should use wall-clock time (the starter's `SessionClock` does).
- `stop()` writes to `outLevel`, `micLevel` and `playing`. Tests that fake a level must define a setter as well as a getter, or `stop()` throws.

## VA.keys

`key.js`: where the user's Google API key is kept, and the check that it works. It has no screen of its own; the page decides how to ask and what to say. Both starters use it, under the same storage name (`va.key`), so served from one address they share one key.

| Member | Meaning |
| :-- | :-- |
| `VA.keys.vault.get()` | The saved key, or `''`. |
| `VA.keys.vault.set(key, remember)` | Keep it for this tab (`sessionStorage`); with `remember` also on this device (`localStorage`). If storage is blocked it lives in memory until the page reloads. |
| `VA.keys.vault.remembered()` | Whether a copy is kept on this device. |
| `VA.keys.vault.clear()` | Forget it everywhere. |
| `await VA.keys.check(key)` | Asks Google which models the key may use. Never rejects. Resolves `{ ok, status, reason, models }`: `status` is `ok`, `rejected` (Google refused the key; `reason` is its sentence), `error` (some other answer) or `offline`; `models` lists the Live models by short name. The key travels in a header, never in a URL. |

Check before saving, save only a key that passed, and warn (do not block) when `models` lacks the model the page will ask for: the list has been wrong before.

## Using the engine without the starter

Copy `live.js`, `audio.js` and `key.js`, load them with script tags, and wire them the way `connect()` and `buildSetup()` do in this project's `js/app.js`. The parts of the starter's `app.js` worth lifting even into a different framework:

- `checkKey` and the key dialog: turning `VA.keys.check` into words before a call.
- `buildSetup` and `buildInstruction`: the setup that is known to be accepted, and the recap on a blank reconnect.
- `connect`: the handler set with its `stale()` guard.
- `buildLadder`, `nextRung`, `onError`: the step-down ladder and the sentence for each error kind.
- `armEnd`, `onTimeUp`, `stopSession`: ending a call without cutting off the goodbye or stranding the user.

In React, Vue or similar, keep one `LiveSession` and one `AudioEngine` in a ref or a module variable for the life of a call. They are not serialisable state, and recreating them on re-render drops the call.
