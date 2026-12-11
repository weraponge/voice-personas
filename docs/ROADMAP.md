# Roadmap

Where the project is going, what is built, and where help is wanted. Last updated 11 December 2026.

## The idea

One voice engine, many roles. A person sets up an AI character with a name, a personality and a
voice of their own, and that character does a job for them by voice: a secretary who keeps notes
and a schedule, a companion for someone who spends a lot of time alone, a teacher, a helper for
an elderly person whose memory is failing, a scene partner in a story. The character remembers
the person from one call to the next.

It started as "Backstage", an app for talking with an AI artist. The artist is now one role
among several, and the app's name may change to fit the wider idea.

## Built

| Role | What it does | Keeps between calls | State |
| :-- | :-- | :-- | :-- |
| Artist | A virtual performer worked out from a picture and a profile; talks like a friend | Facts about the user | Tested in simulation |
| Secretary | Takes notes, to-dos and a schedule by voice; briefs you when you call | Facts, plus a notebook: schedule, to-dos, notes | Tested in simulation |
| Companion | Listens, gives no advice unless asked, asks how things went | Facts, plus a journal: things to ask about, moments | Tested in simulation |

"Tested in simulation" means the wiring is proven against a fake Google
([TESTING.md](TESTING.md)). **No role has been heard on a real call yet.** That is the most
useful thing anyone can do next: one real call per role, in English and Thai, written up.

## Next roles

Each of these should start from the seven questions in [ADDING-A-ROLE.md](ADDING-A-ROLE.md).
The notes below are a first sketch, not a decision.

### Story partner: role-play in a drama

The user and an AI character act out a story together, by voice, across many calls. The user
plays one part all the way through; the character plays the other lead, and also narrates.

How a story could run:

- **Setting it up.** Pick a ready-made story seed (office drama, detective, ghost story, period
  romance, family saga) or describe your own. Decide the two parts: who the user plays and who
  the character plays. This is the story's "session zero" and can be a short guided call.
- **An episode.** One call is one episode (the 30-minute limit fits). It opens with a one-line
  "previously" and drops straight into the scene. The character narrates briefly, plays its
  part, and leaves room for the user's lines. It ends on a small cliffhanger.
- **Stepping out.** The user can say "pause the story" at any time. The character answers as
  itself, an AI actor, takes direction ("less gloomy", "skip to the wedding"), then carries on.
  It also steps out by itself when sincerely asked whether it is real, or when the user seems
  upset for real rather than in the story.
- **Remembering.** The plot so far, loose ends, and who is who must be kept, or the story falls
  apart after the first reconnect. The conversation's own memory is not enough: the engine
  compresses long calls.

What it needs:

| Need | First idea |
| :-- | :-- |
| The story itself | A `story` record on the character: title, premise, setting, tone, the two parts, the supporting cast, a rating |
| The plot so far | Notebook notes under another name ("the story so far"), written by a `story_beat` tool, grouped by episode |
| Loose ends | Notebook to-dos under another name, opened and closed by tools, so the next episode can pick one up |
| Episodes | An `end_episode` tool that saves a short summary and the cliffhanger; the next greeting is built from it |
| The scene on screen | A `set_scene` tool (place, time, mood) that shows a scene card on the call screen |
| Chance | Optional: a `chance` tool that rolls for uncertain outcomes, so the story can surprise both players |
| Two kinds of memory | Facts about the **user** (`remember`) kept apart from facts about the user's **part** in the story |
| The page | A story cover: title, premise, "Episode 4", the last summary, loose ends; "Continue the story"; save the story as a script |

Things to decide before building:

- **One voice.** A call has one voice, set when the connection opens. The character can "do
  voices" for the supporting cast, but they will all share its voice. A second voice means a
  second connection.
- **A rating, written into the instruction.** What a story may contain: romance as a story line
  or not, how much violence, nothing sexual, no real people, and what happens when the user
  pushes past it. Fiction must not become a way around the limits the other roles keep.
- **One story per character, or many?** One is simpler and makes the character and the story
  feel like one thing. Many needs a story picker and separate memories.
- **Who writes the seeds?** Good seeds in Thai and English matter more than code here.

### Teacher or instructor

Leads a lesson, checks understanding, remembers where the learner is. Voice suits language
practice best, so a language tutor is the natural first subject.

- Keeps: level, what was covered, what the learner got wrong, what to revise next.
- Tools: a lesson plan to follow, recording a result, picking the next exercise. Scores must
  come from a tool, never from the model's impression.
- Decide: fixed courses or free practice; how mistakes are corrected (at once, or after the
  sentence); whether there is a visible progress page.

### Memory helper for an older person

For someone whose memory is failing, set up and overseen by a family member. This one needs the
most care and should not be built from a developer's assumptions alone.

- Likely shape: gentle orientation (what day it is, who is coming today), familiar stories and
  names supplied by the family, patient repetition without ever saying "you already asked".
- The family is in control: they write what the character knows, and see what was said.
- Never medical advice, never a diagnosis, never contradicting the person harshly.
- Open problems: the person may not be able to press a button or allow the microphone; there is
  no backend, so nothing can alert a carer; privacy of a vulnerable person's conversations.
- Wanted: input from someone who works in dementia care before any design is fixed.

## The platform, apart from roles

Roughly in order of how much they unblock.

| Item | Why | Size |
| :-- | :-- | :-- |
| Real-call checks for each role | Nothing has been heard yet | Small, needs a key |
| Backup: save and load all characters as a file | Everything lives in one browser; clearing it loses all | Small |
| Pictures out of `localStorage` (IndexedDB) | Storage fills up after a handful of characters | Medium |
| An automated test run | Today's tests are driven by hand; a Playwright script over `fake-live.js` would catch regressions | Medium |
| Install as an app (PWA) | A phone icon and a full-screen call | Small |
| A small backend for short-lived tokens | So visitors can talk without bringing their own Google key | Medium, changes the hosting |
| Accounts and sync | The same characters on phone and laptop | Large, needs the backend |
| Reminders when the app is closed | A secretary that can nudge you | Large, needs the backend |
| Calendar import and export | A schedule that lives where the user's other dates are | Medium |
| More screen languages | Only English and Thai today; characters already speak others | Small per language |
| Rename "artist" in code and storage | Every character is an "artist" internally; needs a storage migration | Medium, risky |
| A licence | Until one is chosen, nobody else may legally reuse the code | A decision |

## Where help is wanted

- **Thai wording.** Both the screen text and what the characters are told were written without
  a native review. A reader's pass over `js/text.js` and the Thai personas would help.
- **Listening.** Real calls with each role, written up honestly: where it interrupted, invented
  something, forgot, or talked too much.
- **Safety review** of the companion's limits, and of the story partner's rating before it is built.
- **Design.** The call screen and the character page were built for three roles; a story needs
  more of a stage.
- **Story seeds**, in Thai and English.

## How to propose something

Open an issue that answers the seven questions in [ADDING-A-ROLE.md](ADDING-A-ROLE.md), or for
a platform change says what it unblocks and what it costs (a backend, a migration, a new
permission). Small fixes can go straight to a pull request; see [CONTRIBUTING.md](../CONTRIBUTING.md).
