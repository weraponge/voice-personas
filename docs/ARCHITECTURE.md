# How the app is put together

Read this before changing anything. It says what each file is for, what is stored, and what
happens between pressing "Talk" and the call ending. The step-by-step guide for a new role is in
[ADDING-A-ROLE.md](ADDING-A-ROLE.md).

## The shape of it

- A static site: plain HTML, CSS and JavaScript. No build step, no framework, no dependencies,
  no backend.
- The page opens a WebSocket straight to Google's Gemini Live API with the user's own API key.
  Speech goes in and out as raw audio; there is no separate speech-to-text or text-to-speech step.
- Everything the app keeps (characters, pictures, notebooks, memories, the key) stays in the
  browser's own storage on that device.

Because of that, "deploying" is copying the files to any static host, and "installing" is nothing.

## Run it

Double-click `start.cmd` (Windows, nothing to install). It serves the folder at
`http://localhost:8800`. Any other static server works too, for example `python -m http.server 8800`.
The microphone only works on `localhost` or `https`, so opening `index.html` from disk does not work.

## The layers

```
index.html, app.css        the page: every screen, icons, styles, the Content-Security-Policy
        │
js/app.js                  screens and the call: wiring between everything below
js/notebook-ui.js          the notebook / journal on a character's page
js/ui.js                   icons, toast, "are you sure?" box, saving a file
js/text.js                 every sentence on screen (English, Thai) and the sample characters
        │
js/persona.js              roles, the character sheet, building the agent for a call, the artist role
js/secretary.js            the secretary role
js/companion.js            the companion role
js/voices.js               Google's 30 voices and the automatic choice
        │
js/store.js                saving characters and settings in the browser
js/notebook.js             the notebook data: schedule, to-dos, notes (no screen, no network)
        │
js/live.js                 engine: the Gemini Live protocol over a WebSocket, reconnect, resumption
js/audio.js                engine: microphone capture and gapless playback (AudioWorklets)
js/key.js                  engine: where the API key is kept, and the check that it works
```

Scripts are ordinary `<script src>` tags, loaded in this order at the end of `index.html`:
`live, audio, key, text, ui, store, notebook, voices, persona, secretary, companion, notebook-ui, app`.
A role file must come after `persona.js` (it uses `VA.roles` and `VA.persona.kit`) and before `app.js`.

Everything hangs off one global, `window.VA`:

| Name | File | What it is |
| :-- | :-- | :-- |
| `VA.LiveSession`, `VA.bufferToBase64` | live.js | One conversation with Gemini Live, kept alive across connections |
| `VA.AudioEngine` | audio.js | Microphone in, speech out |
| `VA.keys` | key.js | `vault` (`get`, `set`, `clear`, `remembered`) and `check` (ask Google whether the key works) |
| `VA.i18n` | text.js | `t(key, vars)`, `apply()`, `set(lang)`, `sample(kind, lang)` |
| `VA.ui` | ui.js | Small shared screen pieces |
| `VA.store` | store.js | `artists` (all, get, save, remove, clear, newId) and `settings` |
| `VA.notebook` | notebook.js | Notebook operations on a character record |
| `VA.voices` | voices.js | The voice list and `pick(...)` |
| `VA.roles` | persona.js | `add(def)`, `get(id)`, `list()` |
| `VA.persona` | persona.js | `read`, `sheet`, `manual`, `language`, and `kit` (helpers for role files) |
| `VA.agent` | persona.js | `build(character, opts)`: the agent for one call |
| `VA.bookUI` | notebook-ui.js | `render`, `describe`, `key`, `parts` |
| `VA.app` | app.js | A handle for tests: `session`, `view`, `draft`, `openArtist(id)`, `transcript()` |

The engine files are documented in [engine/engine-api.md](engine/engine-api.md), and what is known
about Google's API in [engine/live-api-notes.md](engine/live-api-notes.md).

## Naming you will trip over

A saved character is called an **artist** in the code and in storage, whatever its role. The artist
was the first role and the stored data keeps the name. The character's role is its `kind`.
A character saved before roles existed has no `kind` and is treated as an artist.

## What is stored

All in `localStorage` unless noted. There is no server and no sync.

| Name | What |
| :-- | :-- |
| `aa.artists` | Array of characters, newest first |
| `aa.settings` | `{ friendName }`: what the user likes to be called |
| `aa.lang` | `en` or `th`, once the user has picked a language |
| `va.key` | The Google API key. In `sessionStorage` by default; copied to `localStorage` only when the user ticks "remember" |

One character:

```js
{
  id, kind,                 // kind: 'secretary' | 'companion' | 'artist' (missing = artist)
  name, image, profile,     // image is a small data URL; profile is what the user wrote
  sheet: { ... },           // the character sheet, see VA.persona.sheet in persona.js
  voice,                    // '' = chosen automatically, else a Google voice name
  memories: [{ text, at }], // lasting facts about the user, at most 40
  calls,                    // how many calls have been had
  notebook: {               // only for roles that keep one
    seq,
    notes:  [{ id: 'n1', text, at }],
    tasks:  [{ id: 't2', title, due, done, at }],           // due: 'YYYY-MM-DD' or ''
    events: [{ id: 'e3', title, date, time, end, place, at }] // time, end: 'HH:MM' or ''
  },
  createdAt, updatedAt
}
```

Dates are the user's own calendar dates and times their own clock. Nothing is converted to UTC.
`VA.store.artists.save()` returns `false` when the browser's storage is full, and the code never
reports something as saved unless it is really on disk.

## Life of a character

1. The user picks a role, and may add a picture and a written profile (`app.js`, "create" view).
2. `VA.persona.read()` opens a short Gemini Live session. The system instruction comes from the
   role's `designer()` (or the artist's). The picture is sent as one video frame. Gemini answers
   with a single tool call, `save_character`; nothing is spoken.
3. `VA.persona.sheet()` tidies the arguments into the sheet the app keeps (name, gender, age,
   language, voice feel, personality, backstory, greeting, and so on).
4. `VA.voices.pick()` chooses one of Google's voices from gender, age band and voice feel. The
   user can override it on the character's page.

If the reading fails, `VA.persona.manual()` makes a plain sheet the user can fill in by hand.

## Life of a call

1. **Click.** Audio and the microphone only start inside a user gesture, so `startCall()` runs
   directly from the button's click handler and calls `AudioEngine.start()` there.
2. **Agent.** `VA.agent.build(character, { friendName })` returns
   `{ name, kind, model, fallbackModel, voice, language, silenceMs, maxMinutes, persona(), greeting, tools, N }`.
   `persona` is a function: it is called again for every connection, so anything saved during the
   call is in the instruction after a reconnect. `N` is the set of sentences the app says to the
   character (shared `NOTICES` in `persona.js`, with the role's own on top).
3. **Ladder.** `buildLadder()` lists setups to try, from the wanted one down to the plainest:
   the chosen voice with the language code, without the code, a safe voice, then the same again
   on the fallback model. When Google refuses a setup before the character has spoken, the call
   steps down a rung instead of failing.
4. **Setup.** `buildSetup()` sends: model, `responseModalities: ['AUDIO']`, the voice, the system
   instruction, `silenceDurationMs`, `sessionResumption`, `contextWindowCompression`, both
   transcriptions, and the tools as function declarations (`behavior: 'BLOCKING'` when `fast`).
5. **Greeting.** When the first connection is ready the app sends `[app] ` + the role's greeting
   as text. The character speaks first.
6. **Turns.** Microphone chunks go out every 30 ms. Speech comes back as audio and is played
   gaplessly. When the user talks over the character, Google sends `interrupted` and the app
   flushes the audio buffer. Both sides are transcribed and shown.
7. **Tools.** A tool call runs the matching tool's `run(args, ctx)` and the result goes back to
   Google. See "Tools" below.
8. **Messages from the app.** Time warnings, the reconnect note and reminders are sent as text
   starting with `[app]`. The system instruction tells the character these come from the app and
   are never read aloud. They are queued for a quiet moment (`queueNotice`).
9. **Reconnects.** Google ends every connection after about ten minutes. The engine hops to a
   new one and resumes with a handle. If no handle is available the new session starts blank, so
   `buildInstruction()` adds a recap of the last 14 lines and the time left.
10. **Ending.** The character says goodbye and calls `end_call`, or the user presses End, or the
    30-minute clock runs out. The call closes only after the goodbye audio has finished playing,
    with a timer as a fallback. `finish()` counts the call and shows the note about it on the
    character's page.

### The system instruction

Built by `buildInstruction()` in `app.js`, in this order:

1. The role's persona (who you are, what you know about the user, the notebook or journal, how
   to behave, limits, tools).
2. Speaking style: no markdown, short replies, one question at a time, and the "respond in this
   language" line.
3. Notes from the app: what `[app]` messages are, and how long a call lasts.
4. Context: the date, time and time zone when the call started.
5. Only after a blank reconnect: the recap.

### Tools

A tool is an object in the array a role's `tools(th)` returns:

```js
{
  name: 'follow_up',
  fast: true,                         // the model waits for the result before it speaks
  description: 'When to call it, said exactly. This decides whether the model uses it.',
  parameters: { type: 'OBJECT', properties: { topic: { type: 'STRING', description: '...' } }, required: ['topic'] },
  run(args, ctx) { return { saved: true, instruction: 'What to do with the result.' }; }
}
```

`ctx` is what a tool may do:

| Call | What it does |
| :-- | :-- |
| `ctx.remember(fact)` | Keep one lasting fact about the user. Returns `'saved'`, `'known'` or `'failed'` |
| `ctx.book(op, a, b)` | One notebook operation (see below). Saves the record before it returns |
| `ctx.endCall()` | End the call once the goodbye has been heard |
| `ctx.note(text)` | A line in the on-screen transcript |
| `ctx.say(text)` | A private `[app]` instruction to the character |

Conventions that keep the character honest:

- Return plain data plus an `instruction` saying what to do with it.
- On failure return `{ error: 'what went wrong and what to do next' }`. The model reads it and
  recovers out loud. Never return "saved" for something that is not on disk.
- Anything that must be right (a date, a fact, a list) comes from a tool. A voice model asked for
  something it does not have will invent it, fluently. This is why every role that saves dates
  has `get_current_time`, which hands over today and the next fourteen days ready-made.

### The notebook

`js/notebook.js` works on a character record and changes it in place; it never touches the
screen or the network. A function that changes something returns
`{ ok: true, changed: true, kind, verb, item }`; one that cannot returns `{ ok: false, why }`
with `why` one of `empty, duplicate, bad_date, bad_time, not_found, unclear` (`unclear` comes with
`matches`).

During a call a character can only use the operations listed in `BOOK_OPS` in `app.js`:
`addNote, addTask, completeTask, addEvent, changeEvent, removeEvent, drop, agenda, search`.
`ctx.book()` saves the record, shows the "written down" chip on the call screen, and counts it
for the note after the call.

A role says which parts of the notebook it uses (`notebook: true` for all of it, or an object
such as `{ tasks: true, notes: true, journal: true }`). `notebook-ui.js` shows only those parts
and uses the role's wording for them.

## Wording

Every sentence the user sees is a key in `js/text.js`, in English and Thai.

- In HTML: `data-t="key"` (text), `data-t-ph="key"` (placeholder), `data-t-label="key"` (aria-label).
- In code: `VA.i18n.t('key', { name: value })`. A missing key comes back as the key itself.
- A key that ends in a role's id is that role's wording: `create.title.companion`. `roleKey()` in
  `app.js` falls back to the `.artist` key, and `VA.bookUI.key()` falls back to the plain key, so
  a new role only writes the sentences that differ.

What the app says **to the character** is not in `text.js`. It lives with the role
(`persona.js`, `secretary.js`, `companion.js`), also in English and Thai, and is chosen by the
character's language, not the screen's.

## Rules that keep it working

Each one was learned from a failure. Keep them, and keep the reason in mind.

- **The key belongs to the user and stays in their browser.** Never in source code, a URL you
  show or log, a screenshot or a commit. A key in a deployed page is public.
- **Keep the Content-Security-Policy.** No inline scripts, no `style=""` attributes, no CDN fonts
  or libraries. The page may connect to Google's API host and nothing else, which also means
  page code cannot `fetch` its own files. `el.style.setProperty(...)` from JavaScript is fine.
- **Start audio from a click.** Auto-starting fails silently.
- **`buildSetup` is a function, called again on every reconnect.** A blank reconnect must carry
  the recap or the character greets the user all over again.
- **On `interrupted`, flush the audio.** That is the whole of barge-in on the client.
- **Guard every handler against a finished call** (`stale()`, and `gen` on tool responses).
- **A "quota" refusal before any audio is not about usage.** Google is refusing something in the
  setup for that key's project. On the free tier, asking for Google Search does exactly this. Do
  not add `googleSearch` without a ladder rung that drops it.
- **Keep `contextWindowCompression`.** Without it a long call outgrows the free tier's
  tokens-per-minute allowance.
- **End a call only after the goodbye has been heard**, and always keep a timer as a fallback.
- **Never leave the user on a dead screen.** Every failure becomes a sentence that says what
  happened and what to do, with Google's own words quoted.

## What is known not to be there

- No accounts, no server, no sync between devices, no backup. Clearing the browser's data
  deletes everything.
- Nothing happens when the app is closed: no notifications, no reminders outside a call.
- One voice per call. The voice is part of the connection's setup; changing it means reconnecting.
- Characters cannot phone, email, search the internet or act outside the page.
- Pictures are stored as small data URLs inside `aa.artists`, so many characters with pictures
  fill the browser's storage (about 5 MB) fairly quickly.
- Only tested in simulation so far. See [TESTING.md](TESTING.md) and the "What has been tested"
  section of the README.
