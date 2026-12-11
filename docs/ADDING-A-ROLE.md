# Adding a role

A role is what a character is to the user: a secretary, a companion, an artist. Adding one is
mostly writing, not engineering: one new JavaScript file, some sentences in `js/text.js`, one
line in `index.html`. Read [ARCHITECTURE.md](ARCHITECTURE.md) first.

The two files to copy from:

- `js/companion.js` when the role is mainly a way of talking, with a few things to keep.
- `js/secretary.js` when the role keeps structured records and must be exact about them.

## Before writing code: decide these

Write the answers down; they become the persona. Each existing role started this way.

1. **Who calls, and what do they want from the call?** One sentence. "A quiet person who wants
   company, not advice."
2. **Who leads?** A secretary waits for instructions. A companion follows the user's pace. A
   teacher or a storyteller leads. This sets most of the persona's rules.
3. **What must be right?** Anything the character must not invent (dates, scores, what happened
   last time, facts about the user) has to come from a tool or be written into the instruction.
4. **What is kept between calls, and what is it called?** Lasting facts about the user go in
   `memories` for every role. Structured things go in the notebook, under names that fit the
   role (the companion calls to-dos "things to ask about").
5. **How does a call open?** The first call and later calls are different. A good opening on a
   later call picks up one thing from last time.
6. **What are the limits?** What the character refuses, what it is honest about, and what it
   does when the user is in trouble. Write these as plainly as the rest.
7. **How long may the user pause?** `silenceMs` is how long a silence ends the user's turn:
   700 for quick chat, 900 for dictation, 1100 for someone who thinks before speaking.

## 1. The role file

Create `js/<role>.js`. The whole contract is the object given to `VA.roles.add()`:

```js
(function () {
  'use strict';
  const VA = window.VA;
  const kit = VA.persona.kit;           // text, block, quoted, ageWords, dayFull, clockTool, END_TOOL, NOTICES
  const text = kit.text, quoted = kit.quoted, END = kit.END_TOOL;

  // c is the stored character. o is { friendName, firstCall, memories, profile, language }.
  // th is true when the character speaks Thai.
  function persona(c, o, th) {
    const s = c.sheet, L = [];
    L.push('You are ' + c.name + (s.role ? ', ' + s.role : '') + '. You are an AI ... on a voice call with ...');
    L.push('', '# Who you are');
    L.push('- Your name is ' + c.name + '. ...');
    // personality, backstory, speaking style and catchphrases from the sheet
    L.push('', '# What you know about them');
    o.memories.forEach((m) => L.push('- ' + m));
    L.push('', '# How you ...');        // the behaviour rules: the heart of the role
    L.push('', '# Limits');
    L.push('', '# Tools');              // one line per tool: when to use it
    return L.join('\n');
  }

  // What the app asks for when the call connects. It is sent as an [app] message.
  function greeting(c, o, th) {
    return o.firstCall
      ? 'The call just connected. This is the first time ... Two short sentences in ' + o.language + '.'
      : 'The call just connected. You have talked before. ...';
  }

  function tools(th) {
    return [
      {
        name: 'remember',
        fast: true,
        description: 'Keep one lasting fact about the person, as one short sentence. Call it when ...',
        parameters: { type: 'OBJECT', properties: { fact: { type: 'STRING', description: 'The fact.' } }, required: ['fact'] },
        run(args, ctx) {
          const fact = text(args.fact, 200);
          if (!fact) return { error: 'Nothing was sent. Listen for what they mean, then call the tool again.' };
          const r = ctx.remember(fact);                  // 'saved' | 'known' | 'failed'
          if (r === 'saved') return { saved: true, instruction: 'Kept. Carry on and do not say that you saved it.' };
          return r === 'known'
            ? { saved: false, instruction: 'You already had that. Carry on.' }
            : { error: 'It could not be kept because this browser\'s storage is full. Say so once, briefly.' };
        }
      },
      {
        name: END,                                       // 'end_call'
        fast: true,
        description: 'Hang up. Call it only after you have said goodbye.',
        run(args, ctx) { ctx.endCall(); return { ok: true, instruction: 'Say nothing more.' }; }
      }
    ];
  }

  VA.roles.add({
    id: 'teacher',            // lowercase, also the suffix of this role's text keys
    rank: 30,                 // order in the role picker (secretary 10, companion 15, artist 20)
    icon: 'spark',            // an icon that exists in index.html as <symbol id="i-spark">
    needsInput: false,        // true when a picture or a profile is required to set one up
    notebook: false,          // true, or the parts it keeps: { tasks: true, notes: true }
    silenceMs: 900,
    persona: persona,
    greeting: greeting,
    tools: tools
    // optional: designer, schemaText, notices (see below)
  });
})();
```

Optional parts:

| Field | Use it when |
| :-- | :-- |
| `designer(opts, appLanguage, given)` | The role needs its own instruction for working a character out. Without it the artist's is used, which assumes a performer |
| `schemaText(app)` | The fields of `save_character` need other descriptions for this role (what "role" and "topics" mean for it) |
| `notices(th)` | The role needs its own speaking-style block, time warnings or goodbye lines. Whatever it returns replaces the shared sentence of the same name in `NOTICES` (`persona.js`) |

Things that are easy to get wrong:

- **Write the persona in both languages** and pick by `th`. The model follows an instruction
  written in the language it speaks more faithfully. Both existing roles have a full
  `personaEnglish` and `personaThai`.
- **`persona` is called again on every reconnect** with the record as stored at that moment.
  Read what was saved during the call from `c` (the record), never from a variable of your own.
- **Do not repeat the shared rules.** Speaking style, the note about `[app]` messages, the date
  and the "respond in this language" line are added by the app.
- **A tool's `description` decides when the model calls it.** Say exactly when, and when not.
- **Never let a tool say "saved" for something that is not on disk.** `ctx.remember` and
  `ctx.book` tell you; pass the truth on.
- **A role that saves dates needs the clock tool:** `kit.clockTool(th, description, instruction)`.
  Tell the model in the persona never to work out a date in its head.

## 2. A notebook, if the role keeps one

Set `notebook` to the parts the role keeps: `true` (today, schedule, to-dos, notes) or an object
such as `{ tasks: true, notes: true, journal: true }`. `journal: true` shows a to-do's date as
"the day it happens" instead of a deadline.

In a tool, use `ctx.book(op, a, b)`. The operations a character may use are in `BOOK_OPS` in
`js/app.js`:

| Operation | Arguments | Notes |
| :-- | :-- | :-- |
| `addNote` | text | |
| `addTask` | `{ title, due }` | `due` is `YYYY-MM-DD` or empty |
| `completeTask` | a code such as `t3`, or words from the title | |
| `addEvent`, `changeEvent`, `removeEvent` | see `js/notebook.js` | The schedule |
| `drop` | a code or words | Removes one to-do or note |
| `agenda` | from, to (dates) | Reads the schedule; today and the week after when left out |
| `search` | words | Entries that hold every word, newest first |

Each returns `{ ok: true, changed, kind, verb, item }` or `{ ok: false, why }`. Turn every `why`
into a sentence that tells the model what to do next (see the `why` table in `companion.js`).

If the role needs something the notebook cannot hold (a score, a chapter, a lesson plan), add it
to `js/notebook.js` as a new function that returns the same kind of result, add its name to
`BOOK_OPS`, and show it in `js/notebook-ui.js`. Keep `notebook.js` free of screen and network code.

Put what the character should know at the start of a call into the persona itself (the
companion's "Your journal" block), not behind a tool: it is cheaper and the model cannot forget
to look.

## 3. Wording

In `js/text.js`, add to **both** `EN` and `TH`:

| Key | What |
| :-- | :-- |
| `role.<id>`, `role.<id>.desc` | The name and one line in the role picker. Required |
| `create.title.<id>`, `create.lead.<id>`, `create.namePh.<id>`, `create.profile.<id>`, `create.profilePh.<id>`, `create.read.<id>`, `create.fine.<id>`, `create.sampleReady.<id>` | The "new character" form |
| `read.title.<id>` | The heading while the character is being worked out |
| `artist.topics.<id>`, `artist.story.<id>`, `artist.unnamed.<id>` | Headings on the character's page |
| `edit.role.<id>`, `edit.topics.<id>`, `edit.story.<id>` | Labels in the edit form |
| `book.*.<id>`, `noted.*.<id>`, `count.*.<id>`, `after.*.<id>`, `card.today.<id>` | Only for a role with a notebook under other names |

Any of these left out falls back to the artist's wording (or, for the notebook, the
secretary's), so start with `role.<id>` and `role.<id>.desc`, look at the result, and add the
sentences that read wrong.

Also update `role.soon`, `home.lead` and `home.how1d` if they list the roles.

Then add a sample character: a `<ROLE>_SAMPLE` with `en` and `th` profiles, an entry in
`SAMPLES`, and an original picture in `img/` (640 by 800, SVG). Do not use a real person's
likeness or an existing character.

## 4. The page

In `index.html`:

- Add `<script src="js/<role>.js"></script>` after `persona.js` and before `notebook-ui.js`.
- If the role needs a new icon, add a `<symbol id="i-name">` to the sprite at the top.
- No inline scripts or styles: the Content-Security-Policy forbids them.

## 5. Test it

Follow [TESTING.md](TESTING.md). A role is not done until, in simulation:

- it can be set up from the sample, in English and Thai, and from nothing if `needsInput` is false;
- the first setup message has the right voice, language, `silenceMs`, tools and instruction;
- every tool has been called with good input, empty input, a duplicate, and with storage full;
- the greeting is right on a first call and on a later call;
- a dropped line that starts blank does not greet again and still knows what was saved;
- the note after the call and the character's page use the role's wording;
- the phone layout has been looked at;
- the other roles still work.

Then say plainly, in the README's "What has been tested" section, what was only simulated.
How a role sounds and behaves can only be judged on a real call.

## 6. Ship it

- Add the role to the README (what it does, its limits) and to [ROADMAP.md](ROADMAP.md).
- If the app is hosted, refresh the upload copy: everything except `test/`, `docs/`, the README
  and the start files. Never upload `test/fake-live.js`.

## Roles that involve vulnerable people

A companion, a memory helper for an elderly person, anything for children: treat the limits as
part of the feature, not an afterthought.

- The character says it is an AI when sincerely asked, and never claims to be a real person.
- No medical, legal or financial advice. It can say when something sounds like more than it
  should handle, and point to a real person.
- It never makes the user feel guilty for leaving, and never suggests it is better company than
  people are.
- Write down what it does when the user is in danger, and test that the words are in the
  instruction. Check any helpline number against an official source before shipping it.
- For someone who cannot manage the app themselves, decide who is in control (a family member,
  a carer) before deciding what the character does.
