# Gemini Live API notes

> This page came with the starter kit the voice engine was taken from. "The starter" means that
> kit's sample app; this project sends the same setup from `buildSetup()` in `js/app.js`.

What the engine and the apps built on it rely on, as observed on 3 and 4 December 2026 with `gemini-4-live`. Model names, limits and prices change. When Google refuses something that this page says works, trust Google: read the close reason, then the current documentation (the header of `live.js` names the protocol page), and update the app.

Contents: [endpoint](#endpoint) · [setup message](#the-setup-message) · [optional features](#optional-features) · [voices](#voices) · [languages](#languages) · [limits and cost](#limits-and-cost) · [refusals](#what-a-refusal-means) · [what was proven how](#what-was-proven-and-how)

## Endpoint

```
wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=API_KEY
```

JSON text frames in both directions (the server may send them as binary; the engine decodes both). The first client message is `{ "setup": { ... } }`; nothing else is accepted until the server answers `{ "setupComplete": {} }`.

To list the Live models a key can use (this is also the key check):

```
GET https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000
x-goog-api-key: API_KEY
```

A Live model has `bidiGenerateContent` in `supportedGenerationMethods`. Send the key in the header, not in the query string, so it stays out of logs and history.

## The setup message

The setup the starter sends, which is known to be accepted on a free-tier key:

```js
{
  model: 'models/gemini-4-live',
  generationConfig: {
    responseModalities: ['AUDIO'],
    speechConfig: {
      voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
      languageCode: 'th'                       // optional
    }
  },
  systemInstruction: { parts: [{ text: '...' }] },
  tools: [{ functionDeclarations: [ /* see below */ ] }],          // optional
  realtimeInputConfig: { automaticActivityDetection: { silenceDurationMs: 600 } },
  sessionResumption: {},                       // {} first time, { handle } when resuming
  contextWindowCompression: { triggerTokens: 25600, slidingWindow: { targetTokens: 12800 } },
  inputAudioTranscription: {},                 // ask for the transcript of the user
  outputAudioTranscription: {}                 // ask for the transcript of the agent
}
```

| Field | Notes |
| :-- | :-- |
| `responseModalities` | `['AUDIO']`. The transcripts come from the two transcription fields, not from a text modality. |
| `voiceName` | A preset from the list below. Expect an unknown name to be refused at setup. |
| `languageCode` | BCP-47. Without it the voice pronounces with English rules. Not every voice and language pair is guaranteed; the starter falls back to Zephyr, then to no code. |
| `systemInstruction` | The persona plus speaking rules. Rebuilt on every reconnect. |
| `silenceDurationMs` | Silence that ends the user's turn. 600 is brisk; 700 to 900 suits people who pause, older users, and languages spoken with longer gaps. |
| `sessionResumption` | Must be present (even empty) or the server never issues handles. |
| `contextWindowCompression` | Older turns are dropped once the context passes `triggerTokens`, down to `targetTokens`. `{ slidingWindow: {} }` uses Google's much larger default, which can exceed the free tier's per-minute allowance in a long call. |
| `inputAudioTranscription`, `outputAudioTranscription` | Empty objects switch the transcripts on. |

A function declaration:

```js
{
  name: 'draw_card',
  description: 'Say exactly when to call it.',
  behavior: 'BLOCKING',                        // optional; see below
  parameters: {                                // optional
    type: 'OBJECT',
    properties: {
      spread: { type: 'STRING', enum: ['one', 'three'], description: '...' },
      count: { type: 'INTEGER', description: '...' }
    },
    required: ['spread']
  }
}
```

Schema types are written in capitals: `OBJECT`, `STRING`, `INTEGER`, `NUMBER`, `BOOLEAN`, `ARRAY`. With `behavior: 'BLOCKING'` the model stops and waits for the tool's answer. Without it, gemini-4-live treats the call as non-blocking: it keeps talking and picks the result up when it arrives, which suits slow lookups. Blocking tools are only accepted in the default (fast) thinking mode.

The minimal setup, when everything else is being refused and you need to find out what Google will accept: `model`, `generationConfig: { responseModalities: ['AUDIO'] }` and `systemInstruction` only.

### Messages the client sends after setup

| Message | Sent by |
| :-- | :-- |
| `{ realtimeInput: { audio: { data, mimeType: 'audio/pcm;rate=16000' } } }` | `sendAudio` |
| `{ realtimeInput: { audioStreamEnd: true } }` | `sendAudioStreamEnd` |
| `{ realtimeInput: { text } }` | `sendText` |
| `{ realtimeInput: { video: { data, mimeType: 'image/jpeg' } } }` | `sendVideo` |
| `{ toolResponse: { functionResponses: [{ id, name, response }] } }` | `sendToolResponse` |
| `{ contextUpdate: { systemInstruction: { parts: [{ text }] } } }` | `sendContextUpdate` |

### Messages the server sends

`setupComplete`; `serverContent` with any of `modelTurn.parts[].inlineData` (audio), `inputTranscription.text`, `interimInputTranscription.text`, `outputTranscription.text`, `interrupted`, `generationComplete`, `turnComplete`, `groundingMetadata`; `toolCall.functionCalls[]`; `toolCallCancellation.ids[]`; `sessionResumptionUpdate { resumable, newHandle }`; `goAway { timeLeft }`; `usageMetadata`.

## Optional features

Add these to the setup only when the agent needs them. Each is one more thing Google can refuse for a given key, so pair any of them with a step-down ladder (see `buildLadder()` in `js/app.js`).

| Feature | Setup | Notes |
| :-- | :-- | :-- |
| Reasoning levels | `generationConfig.thinkingConfig = { thinkingLevel: 'LOW' \| 'MEDIUM' \| 'HIGH', includeThoughts: true }` | gemini-4-live. The default is minimal thinking, which is the fastest. Higher levels answer harder questions and respond more slowly. Blocking tools are not allowed with them: drop `behavior`. Thoughts arrive as `thought` events. |
| Google Search | `tools: [{ googleSearch: {} }, ...]` | Sources arrive as `grounding` events. **Refused on free-tier keys** with a quota error at setup, although listed as supported (observed 3 December 2026). Whether a project with billing switched on is accepted was never tried with these files: present it as something to test, behind a ladder. Without it, give the agent function tools for the facts it needs (see "Tools" in [ARCHITECTURE.md](../ARCHITECTURE.md)). |
| Vision | no setup change; `sendVideo` frames | One JPEG a second, longest side about 1024 px, quality about 0.7. Works for camera and screen share. |
| Proactive audio and video | `proactivity: { proactiveAudio: true, proactiveVideo: true }` | gemini-4-live. The model may speak about what it sees without being asked. |
| Live instruction change | `sendContextUpdate(text)` | gemini-4-live. Takes effect in about a second, no reconnect. |
| Fallback model | `model: 'models/gemini-3.8-live'` | Accepted by some projects that are refused `gemini-4-live`. It lacks the gemini-4-only features above. The starter tries it by itself (`agent.fallbackModel`); that path passed in simulation and was not seen against Google. |

## Voices

Thirty preset voices, with Google's one-word description:

Zephyr (bright) · Puck (upbeat) · Charon (informative) · Kore (firm) · Fenrir (excitable) · Leda (youthful) · Orus (firm) · Aoede (breezy) · Callirrhoe (easy-going) · Autonoe (bright) · Enceladus (breathy) · Iapetus (clear) · Umbriel (easy-going) · Algieba (smooth) · Despina (smooth) · Erinome (clear) · Algenib (gravelly) · Rasalgethi (informative) · Laomedeia (upbeat) · Achernar (soft) · Alnilam (firm) · Schedar (even) · Gacrux (mature) · Pulcherrima (forward) · Achird (friendly) · Zubenelgenubi (casual) · Vindemiatrix (gentle) · Sadachbia (lively) · Sadaltager (knowledgeable) · Sulafat (warm)

Zephyr is the safe default and the last rung of every ladder. The descriptions say little about how a voice sounds in a given language or whether it reads as male or female; let the user choose by ear, and offer two or three in a settings control when it matters. Google also has a much larger voice library that these apps did not use.

## Languages

Codes the first app offered, taken from Google's list of supported languages at the time (they were not each tried on a call): `en-US`, `en-GB`, `en-AU`, `en-IN`, `es`, `fr`, `de`, `it`, `pt-BR`, `nl`, `pl`, `uk`, `ru`, `tr`, `ar`, `hi`, `bn`, `ta`, `ur`, `id`, `vi`, `th`, `ja`, `ko`, `zh-Hans`.

The code is sent as `speechConfig.languageCode` and steers pronunciation. To make the model also answer in that language, say so in the system instruction; the form Google's own guidance uses is blunt: `RESPOND IN THAI. YOU MUST RESPOND UNMISTAKABLY IN THAI.` (the starter adds this line when `language` is set). Writing the whole persona in the target language helps more.

When to set it: for a conversation with a known audience, set it. For reading a script aloud, leave it out first, because the script itself carries the language, and set it only if the accent is wrong. Neither case has been heard in a language other than English on a real call with these files.

## Limits and cost

Free tier, as shown in Google's documentation and AI Studio on 3 December 2026:

| | Free tier |
| :-- | :-- |
| Price | Free of charge, input and output |
| Rate limit | 65,000 tokens per minute; no per-day request cap listed |
| Data use | Google may use free-tier conversations to improve its products |
| Guarantee | None. Capacity for a model can be withdrawn for a project without notice |

- Audio costs roughly 25 tokens per second, but every turn re-reads the conversation so far, so a long call costs more per turn than a short one. This is why compression matters.
- Limits belong to the key's **project**, not the key. A new key in the same project changes nothing; a key in a new project can.
- A person's own limits are at `https://aistudio.google.com/rate-limit`. Statuses such as "Free tier unavailable", "Verification needed" or "Restricted" explain a refusal.
- With billing enabled on the project, usage is paid and is no longer used for product improvement.
- One connection lasts about ten minutes; the engine hops connections so a call can run longer. A fifteen-minute timed session was designed around this and passes in simulation; it has not yet been run for fifteen real minutes.

Tell the end user about the data-use point when the agent handles anything personal.

## What a refusal means

Google reports most problems by closing the socket with a sentence. The engine turns that into an `error` with a `kind`.

| What you see | What it means |
| :-- | :-- |
| "You exceeded your current quota…" **before any audio** | Not usage. Something in the setup is not allowed for this project: most often `googleSearch` on the free tier, sometimes the model itself. Take out optional features first; if none are left, try the other model; then look at the project's status page. |
| The same message mid-call | The per-minute token allowance. Long history is the usual cause; wait a minute, keep compression on. |
| "API key not valid…" | Wrong or incomplete key, or a key from another Google product. |
| "models/X is not found for API version…" or "…is not supported" | This project cannot use that model. Only another model helps; stepping down other settings does not. |
| "Request contains an invalid argument" or "Unknown name…" / "Cannot find field…" | A field in the setup is wrong or not accepted for this model. The sentence often names it. |
| No reason, code 1006 | Network, VPN, firewall or proxy blocking WebSockets. |

When a refusal arrives before the agent has spoken, nothing has been lost: step down and try again without bothering the user, then tell them afterwards what changed.

## What was proven, and how

Be honest with users about this distinction when reporting on a new agent.

| Claim | Evidence |
| :-- | :-- |
| A session on gemini-4-live connects and produces speech on a free-tier key once Google Search is left out; with Google Search in the setup the same key is refused with a quota error | Real key, 3 December 2026 |
| Script reading: 153 of 153 words, first sound at 0.9 s, 72 s of audio made in 74 s | Real key, 3 December 2026 |
| Barge-in, tool calls, transcripts, typed input, mute, reconnect and recap, the voice and model ladder, timed session and time-up goodbye, rejected key, blocked microphone | Written to Google's documented protocol and passed in simulation with `fake-live.js`. Confirm each on the first real call of a new agent |
| The narration page: stop, refusals and its ladder, silent passages, a dropped line, the word check for Thai | Simulation only |
| Google Search on a project with billing; `gemini-3.8-live` as a fallback | Not tried |
| Thai speech with `languageCode: 'th'` and the Sulafat voice | Configured, not yet heard on a real call |
