# Working on this project

Thank you for helping. This page is the short version; the detail is in `docs/`.

| Read | When |
| :-- | :-- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Before your first change: what each file does and how a call runs |
| [docs/ADDING-A-ROLE.md](docs/ADDING-A-ROLE.md) | You are adding or changing a role |
| [docs/TESTING.md](docs/TESTING.md) | Before you say something works |
| [docs/ROADMAP.md](docs/ROADMAP.md) | You are looking for something to do |
| [docs/engine/](docs/engine/) | You are touching `live.js`, `audio.js`, `key.js`, or the setup sent to Google |

## Getting started

1. Clone the repository.
2. Double-click `start.cmd` (Windows), or run any static server in the folder, and open
   `http://localhost:8800`.
3. To talk to a character you need your own free Google API key
   (<https://aistudio.google.com/apikey>), pasted into the app's own key dialog. To work on the
   code you do not need one: see the simulated Google in [docs/TESTING.md](docs/TESTING.md).

There is nothing to install and nothing to build.

## Ground rules

**Keys and private data**

- Never commit an API key, and never put one in a URL, a log line, a screenshot or an issue.
- Never commit your own characters, transcripts or notebooks.
- The app sends data to Google's Gemini API and nowhere else. A change that contacts any other
  host needs a reason in the pull request and a change to the Content-Security-Policy in
  `index.html`, one host at a time.

**Code**

- Plain JavaScript in ordinary script files, each wrapped in `(function () { 'use strict'; ... })()`
  and attached to `window.VA`. No modules, no bundler, no framework, no dependencies.
- No inline scripts and no `style=""` attributes: the Content-Security-Policy forbids them.
  Styles go in `app.css`; `el.style.setProperty(...)` from JavaScript is fine.
- Comments say why, not what. If a line is there because of a failure someone hit, say so.
- Keep `js/live.js`, `js/audio.js` and `js/key.js` as they are unless the change is to the
  engine itself. They are shared with other apps built on the same engine.
- `js/notebook.js` stays free of screen and network code.

**Words**

- Every sentence on screen lives in `js/text.js`, in English **and** Thai. Do not put visible
  text in HTML or in other script files.
- What a character is told lives with its role, also in both languages.
- Write for people who are not developers: say what happened and what to do next.

**Characters**

- Characters are AI characters and original characters. No real people, no existing fictional
  characters, no likenesses in sample pictures.
- A character says it is an AI when sincerely asked.
- A tool never reports something as saved unless it is on disk, and a character is never given
  a reason to invent a fact, a date or a memory.
- Roles for vulnerable people (lonely, elderly, young) get their limits designed first. See the
  last section of [docs/ADDING-A-ROLE.md](docs/ADDING-A-ROLE.md).

## Before you open a pull request

- Tested in simulation, for the role you changed **and** the others if you touched shared code.
  The checklist is in [docs/TESTING.md](docs/TESTING.md).
- No errors in the browser console.
- Phone layout looked at if you changed anything visible.
- Thai wording added for every new English sentence.
- README and `docs/` updated where they describe what you changed. In the README's "What has
  been tested" section, be exact about what was simulated and what was heard on a real call.
- `test/fake-live.js` is still not linked from any page.

Say in the pull request what you tested and what you could not. "Simulated only" is a fine
answer; "works" without saying how is not.

## Commit messages

One line that says what changed for the user, then a blank line, then the why and anything a
reviewer should know. For example:

```
Add the Companion role: a friend who listens and keeps a journal

A third role on the same engine, next to Secretary and Artist.
...
Tested in simulation only (no real key).
```

## Proposing a role or a bigger change

Open an issue first. For a role, answer the seven questions at the top of
[docs/ADDING-A-ROLE.md](docs/ADDING-A-ROLE.md). For a platform change, say what it unblocks and
what it costs (a backend, a storage migration, a new browser permission).
