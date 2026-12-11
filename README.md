# Backstage: talk with your AI artist

Add an AI artist's picture and written profile. Gemini Live works out who they are
(name, role, personality, language, how they talk), a Gemini voice is chosen to fit
their gender and age, and then you talk with them by voice, like a friend.

## Start it

Double-click `start.cmd`. It opens `http://localhost:8800` in your browser.
The microphone only works on `localhost` or `https`, so do not open `index.html` directly.

You need a free Google API key: <https://aistudio.google.com/apikey>. Paste it into the
app's own **API key** dialog. It stays in your browser and is sent only to Google.

## How it works

1. **New artist**: add a picture (JPG, PNG, WebP) and paste or load the profile. The name is optional.
2. **Bring to life**: a short Gemini Live session reads the profile and looks at the picture, then
   returns a character sheet. Nothing is spoken in this step.
3. **Voice**: picked automatically from Google's 30 voices by gender, age band
   (under 25, 25 to 44, 45 and over) and voice feel (soft, warm, bright, clear, smooth).
   You can pick another voice on the artist's page at any time.
4. **Talk**: the artist knows their name, introduces themselves, speaks their own language,
   and remembers lasting things you tell them (you can delete each memory). A call lasts up to 30 minutes.

Everything on the character sheet can be edited, and the profile can be read again.

## Good to know

- For AI artists and original characters. Do not upload a real person's picture or profile
  without their permission. The artist says they are an AI when sincerely asked.
- Artists, pictures and memories are kept in this browser only (`localStorage`). Another browser
  or device starts empty. Settings has "Delete everything".
- Google lists which voices are female and male. It publishes nothing about age, so the age fit
  is this app's estimate from Google's one-word description of each voice. Trust your ears and change it if needed.
- Languages Google lists for Gemini Live get the right accent setting. Other languages are still
  attempted, and the artist's page says so.
- On the free tier Google limits usage per minute. If a call is refused, the app shows Google's own words.

## Files

| File | What it is |
| :-- | :-- |
| `js/persona.js` | The character reading, the character sheet, and what the artist is told on a call |
| `js/voices.js` | Google's voices and the automatic choice |
| `js/text.js` | Every sentence on screen, in English and Thai, and the sample artists |
| `js/app.js` | The screens and the call |
| `js/store.js` | Saving artists and settings in the browser |
| `js/live.js`, `js/audio.js`, `js/key.js` | The Gemini Live voice engine (unchanged) |
| `test/fake-live.js` | A simulated Google for testing without a key. Never put it online. |

## What has been tested

Tested in simulation (a fake Google, no real key): creating an artist with and without a picture,
the character reading and its failures, automatic voice choice, calls in English and Thai, memories,
interruption, mute, typed messages, dropped lines, the 30-minute limit, refusals, a blocked microphone,
editing, deleting, and the phone layout.

Not yet tested with a real key: whether Gemini Live reads the picture and returns the sheet as designed,
how each voice sounds, how well the personality holds in a real conversation, and speech in languages other than English.
