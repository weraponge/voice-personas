# Testing

There is no test runner. The app is tested by driving the real page in a browser against a
simulated Google, `test/fake-live.js`. It replaces the browser's WebSocket, `fetch` and
microphone for Google's host, so a whole call can be played with no API key, no network and no
audio device.

Simulation proves the wiring: what the app sends, what it does with what comes back, what it
saves and shows. It cannot prove how a voice sounds, whether the model behaves as the persona
asks, or what Google allows for a given key. Those need a real call. Keep the two apart when you
report results.

## Rules

- **Never test with a real key, and never paste one anywhere but the app's own dialog.** In
  simulation any made-up string of twenty or more characters works.
- **Do not use the page's "save key" or "forget key" on a browser profile that holds a real key.**
  Saving without "remember" deletes the remembered copy. Set the session key directly instead
  (below) and remove it afterwards.
- **Never clear all storage.** Remove only what the test created. A tester's own characters live
  in the same `aa.artists` entry.
- **Never deploy `test/fake-live.js`** and never link it from a page.
- Downloads: capture them in memory (below) instead of writing files.

## Set up a simulated session

Serve the folder (`start.cmd`), open `http://localhost:8800`, and run this in the browser's
console (or through a browser automation tool):

```js
await new Promise((ok, no) => { const s = document.createElement('script');
  s.src = 'test/fake-live.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
VAFake.install();
sessionStorage.setItem('va.key', 'TEST-not-a-real-key-000000');
```

The page's Content-Security-Policy allows scripts from its own folder, so this works without
changing the page. Reloading the page removes the fake.

Afterwards:

```js
sessionStorage.removeItem('va.key');
// remove the characters the test made, by id, with VA.store.artists.remove(id)
// remove 'aa.lang' if the test switched language and it was not there before
```

## Playing Google's part

The call's Start button needs a **real click** (audio needs a user gesture). Everything else can
be driven from code.

| Command | What it does |
| :-- | :-- |
| `VAFake.say(text, seconds)` | The character speaks: audio plus the transcript |
| `VAFake.hear(text)` | Google's transcript of what the user said |
| `await VAFake.call(name, args)` | The model calls a tool. Resolves with what the app answered |
| `VAFake.interrupt()` | The user talked over the character |
| `VAFake.drop()` | The line drops; the app should reconnect |
| `VAFake.loseHandles()` | Stop handing out resumption handles, so the next reconnect starts blank |
| `VAFake.refuseNext(reason, code, times)` | Google refuses the next connection(s) at setup |
| `VAFake.goAway(seconds)` | "This connection ends in N seconds" |
| `await VAFake.wait(ms)`, `await VAFake.until(fn, timeoutMs)` | Timing helpers |
| `VAFake.setups`, `VAFake.texts`, `VAFake.toolResponses`, `VAFake.videoFrames` | What the page sent |
| `VAFake.mic = 'deny'`, `VAFake.key = 'bad'` | A blocked microphone, a rejected key |

`VA.app` gives a view into the page: `VA.app.view`, `VA.app.session`, `VA.app.draft`,
`VA.app.openArtist(id)`, `VA.app.transcript()`.

### Recipes

**What was sent at the start of a call**

```js
const setup = VAFake.setups[VAFake.setups.length - 1];
setup.model;                                                        // 'models/gemini-4-live'
setup.generationConfig.speechConfig;                                // voice and languageCode
setup.realtimeInputConfig.automaticActivityDetection.silenceDurationMs;
setup.tools[0].functionDeclarations.map(d => d.name + ':' + d.behavior);
setup.systemInstruction.parts[0].text;                              // the whole instruction
VAFake.texts[VAFake.texts.length - 1];                              // the [app] greeting request
```

**Setting a character up** (the reading session answers with one tool call)

```js
document.getElementById('btnRead').click();
await VAFake.wait(1200);
await VAFake.call('save_character', { name: 'Test Ada', name_source: 'profile', gender: 'female',
  voice_leaning: 'feminine', age_years: 34, age_group: 'adult', language_code: 'en-US',
  language_name: 'English', voice_style: 'clear', role: '...', tagline: '...', personality: ['calm'],
  backstory: '...', topics: ['...'], speaking_style: '...', look: '...', saw_picture: true,
  own_words: '...', greeting: '...', catchphrases: [] });
```

**A tool, including the awkward cases**

```js
await VAFake.call('follow_up', { topic: 'Dentist', date: '2026-12-13' });   // good
await VAFake.call('follow_up', { topic: '  ' });                            // empty
await VAFake.call('follow_up', { topic: 'Dentist' });                       // duplicate
await VAFake.call('follow_up', { topic: 'Trip', date: 'next Friday' });     // unreadable date
await VAFake.call('no_such_tool', {});                                      // unknown tool
```

**Storage full**

```js
const realSet = Storage.prototype.setItem;
Storage.prototype.setItem = function (k, v) {
  if (this === localStorage) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; }
  return realSet.call(this, k, v);
};
try { /* call the tools */ } finally { Storage.prototype.setItem = realSet; }
```

The tool must answer with an error, and nothing may be reported as saved.

**A dropped line that starts blank**

```js
const n = VAFake.setups.length;
VAFake.loseHandles(); VA.app.session.live.handle = null; VAFake.drop();
await VAFake.until(() => VAFake.setups.length > n, 8000);
const again = VAFake.setups[VAFake.setups.length - 1].systemInstruction.parts[0].text;
again.slice(again.indexOf('# Earlier in this same call'));   // the recap
```

Check that the recap is there, that what was saved during the call is in the new instruction,
and that the app sent the "line dropped, do not greet again" note.

**The 30-minute limit** (move the clock instead of waiting)

```js
const c = VA.app.session.clock;
c.startedAt = Date.now() - (c.total - 110000);   // under two minutes left: the warning
c.startedAt = Date.now() - (c.total - 25000);    // under thirty seconds: the goodbye request
c.startedAt = Date.now() - c.total - 500;        // time is up
```

**Downloads, captured in memory**

```js
window.__dl = [];
const realCreate = URL.createObjectURL.bind(URL);
URL.createObjectURL = (blob) => { blob.text().then((t) => window.__dl.push({ text: t })); return realCreate(blob); };
const realClick = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function () {
  if (this.download) window.__dl.push({ name: this.download }); else realClick.call(this);
};
```

Keep the `else` branch: replacing every link's `click()` also breaks the app's own "home" link.

**Checking the wording keys** (from the page; `fetch` of local files is blocked by the CSP)

```js
VA.i18n.set('th');   // then look for raw keys such as "book.tasks.companion" on screen
```

Every key should exist in both `EN` and `TH`; compare the two lists on disk with a text search.

## What to check for a change

| Change | Check |
| :-- | :-- |
| A role's persona or tools | The setup message; every tool with good, empty, duplicate and storage-full input; the greeting on a first and a later call; a blank reconnect; Thai as well as English |
| The notebook | By hand on the page (add, edit, tick, delete, save as file) and through tools; duplicates; unreadable dates and times; clashes |
| Shared code (`app.js`, `persona.js`, `notebook*.js`, `text.js`) | One call for **every** role, plus a character saved without a `kind` |
| Layout or styles | Phone (375 wide) and desktop; no sideways scrolling; Thai text does not overflow |
| Anything | The console has no errors, and the test left nothing behind in storage |

## Without a browser you can drive

Say plainly that the page was not run. What can still be checked on disk: every file the page
loads exists with exactly that name (upper and lower case matter on a real host), every text key
used in the code is defined in both languages, and the scripts parse.

## A real call

Only the person who owns the key makes it. Things worth listening for, per role:

- Does the character introduce itself by name and stay in its language?
- Does it use the tools at the right moments, with the right dates, without announcing them?
- Does it stop when interrupted?
- Secretary: are entries confirmed back correctly? Companion: does it listen more than it talks,
  and ask about last time?
- After ten minutes, does the call carry on without a hitch?

Write down what you heard in the README's "What has been tested" section, with the date.
