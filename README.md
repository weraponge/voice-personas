# Backstage: AI characters who talk with you, and remember

Set up an AI character with a role, a name, a personality and a voice of their own, then talk
with them by voice over Gemini Live. Two roles so far:

- **Secretary**: keeps your notes, to-dos and schedule, briefs you when you call, and remembers
  how you like things.
- **Artist**: a virtual performer worked out from a picture and a written profile, who talks with
  you like a friend.

More roles are planned on the same engine: a companion, a teacher, a memory helper.

## Start it

Double-click `start.cmd`. It opens `http://localhost:8800` in your browser.
The microphone only works on `localhost` or `https`, so do not open `index.html` directly.

You need a free Google API key: <https://aistudio.google.com/apikey>. Paste it into the
app's own **API key** dialog. It stays in your browser and is sent only to Google.

## How it works

1. **New character**: pick a role. A secretary can be set up with nothing filled in; an artist
   needs a picture or a profile. "Fill in a sample" gives you one to try.
2. **Set up**: a short Gemini Live session reads what you wrote and looks at the picture, then
   returns a character sheet. Nothing is spoken in this step.
3. **Voice**: picked automatically from Google's 30 voices by gender, age band
   (under 25, 25 to 44, 45 and over) and voice feel (soft, warm, bright, clear, smooth).
   You can pick another voice on the character's page at any time.
4. **Talk**: the character knows their name, speaks their own language, and remembers lasting
   things you tell them (you can delete each memory). A call lasts up to 30 minutes.

Everything on the character sheet can be edited, and the profile can be read again.

## The secretary's notebook

Each secretary keeps a notebook: a schedule, to-dos and notes.

- **By voice**: "Put the bank on Monday at three", "remind me to renew the insurance",
  "note that the landlord wants a transfer", "what is on tomorrow?", "move the dentist to four",
  "the quotation is done". What was written down shows on the call screen for a few seconds and
  stays in the transcript.
- **By hand**: the character's page shows Today, Schedule, To-dos and Notes. Add, change, tick
  off and delete entries there, and save the whole notebook as a text file.
- The secretary looks up dates with a tool instead of working them out, reports a clash when two
  entries overlap, and mentions an entry that starts within ten minutes while you are on a call.
- Limits: the secretary cannot phone, email, book anything or search the internet. Reminders
  only happen during a call; nothing notifies you when the app is closed. The notebook lives in
  this browser only and is not synced to a calendar or another device.

## Good to know

- For AI characters and original characters. Do not upload a real person's picture or profile
  without their permission. A character says they are an AI when sincerely asked.
- Characters, pictures, notebooks and memories are kept in this browser only (`localStorage`).
  Another browser or device starts empty. Settings has "Delete all characters".
- What you write, and during calls the notebook, is sent to Google's Gemini with your key.
  Keep passwords and card numbers out of it; the secretary is told not to store them.
- Google lists which voices are female and male. It publishes nothing about age, so the age fit
  is this app's estimate from Google's one-word description of each voice. Trust your ears and change it if needed.
- Languages Google lists for Gemini Live get the right accent setting. Other languages are still
  attempted, and the character's page says so.
- On the free tier Google limits usage per minute. If a call is refused, the app shows Google's own words.

## Files

| File | What it is |
| :-- | :-- |
| `js/persona.js` | Roles, the character reading and sheet, and the artist role |
| `js/secretary.js` | The secretary role: what the secretary is told on a call, and the notebook tools |
| `js/notebook.js` | The notebook itself: schedule, to-dos and notes, with dates and clashes |
| `js/notebook-ui.js` | The notebook on the character's page |
| `js/voices.js` | Google's voices and the automatic choice |
| `js/text.js` | Every sentence on screen, in English and Thai, and the sample characters |
| `js/app.js` | The screens and the call |
| `js/ui.js` | Small shared pieces: icons, the toast, the "are you sure?" box, saving a file |
| `js/store.js` | Saving characters and settings in the browser |
| `js/live.js`, `js/audio.js`, `js/key.js` | The Gemini Live voice engine (unchanged) |
| `test/fake-live.js` | A simulated Google for testing without a key. Never put it online. |

To add a role, write a file like `js/secretary.js` that ends with `VA.roles.add({...})`, add its
words to `js/text.js` (keys ending in the role's id), and load it in `index.html` after `persona.js`.

## What has been tested

Tested in simulation (a fake Google, no real key):

- Secretary: setting one up from the sample and from nothing, in English and Thai; adding,
  changing, ticking off and deleting notebook entries by hand; saving the notebook as a file;
  calls where the secretary remembers facts, takes notes, adds to-dos and schedule entries,
  moves and cancels entries, reads the schedule and searches the notebook; unreadable dates,
  duplicates, unclear references and clashes; a full browser storage; the in-call reminder;
  a dropped line that starts blank (the new entries are still known); the note after the call.
- Artist: creating one, a call with memory, a dropped line that resumes, and a character saved
  before roles existed still opening as an artist.
- Phone and desktop layouts.

Not yet tested on a real call: whether Gemini calls the notebook tools at the right moments and
with the right dates when you speak naturally, how each voice sounds, how well the character
holds in a real conversation, and speech in languages other than English.
