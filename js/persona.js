/*
 * Characters and their roles.
 *
 *   VA.persona.read(...)   asks Gemini Live to look at the picture, read the
 *                          written profile and hand back a character sheet
 *                          (through one tool call; nothing is spoken).
 *   VA.persona.sheet(...)  tidies what came back into the sheet the app keeps.
 *   VA.persona.manual(...) a plain sheet, for when the reading fails.
 *   VA.agent.build(...)    turns a saved character into the agent for one
 *                          call: persona, greeting, voice, language and tools.
 *   VA.roles               what a character is to the user. A role says how
 *                          its characters are worked out and how they behave
 *                          on a call. The artist is defined in this file; every
 *                          other role adds itself from a file of its own (see
 *                          secretary.js and companion.js), so a new role is
 *                          one new file.
 *
 * Saved characters are called "artist" in the code and in storage, whatever
 * their role: that was the first role, and the stored data keeps its name.
 */
(function () {
  'use strict';

  const VA = window.VA = window.VA || {};

  const MODEL = 'gemini-4-live';
  const FALLBACK = 'gemini-3.8-live';      // tried when Google refuses MODEL for the key's project
  const NOTE = '[app]';                    // prefix of every message the app sends to the artist
  const END_TOOL = 'end_call';
  const SAVE_TOOL = 'save_character';
  const READ_TIMEOUT_MS = 60000;
  const PROFILE_MAX = 12000;               // characters of the written profile that are sent
  const MEMORY_MAX = 40;                   // facts kept about the user, per artist
  const MAX_MINUTES = 30;                  // one call; the artist says goodbye when it is up

  // Codes Google lists for the Live voices. Any other language is spoken from the instruction alone.
  const LANGS = ['en-US', 'en-GB', 'en-AU', 'en-IN', 'es', 'fr', 'de', 'it', 'pt-BR', 'nl', 'pl', 'uk', 'ru', 'tr',
    'ar', 'hi', 'bn', 'ta', 'ur', 'id', 'vi', 'th', 'ja', 'ko', 'zh-Hans'];

  /* ───────── Small helpers ───────── */

  const text = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  const block = (v, max) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
  const list = (v, count, max) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,\n;]+/) : [])
    .map((x) => text(x, max)).filter(Boolean).slice(0, count);
  const oneOf = (v, options, fallback) => (options.indexOf(v) !== -1 ? v : fallback);

  function languageName(code, inLang) {
    try {
      return new Intl.DisplayNames([inLang || 'en'], { type: 'language' }).of(code) || code;
    } catch (e) {
      return code;
    }
  }

  /** Settle on a language: a code Google lists when there is one, else the code as given. */
  function language(code, name) {
    const raw = String(code || '').trim().replace(/_/g, '-');
    const lower = raw.toLowerCase();
    let match = LANGS.find((l) => l.toLowerCase() === lower);
    if (!match && lower) {
      const primary = lower.split('-')[0];
      match = { en: 'en-US', pt: 'pt-BR', zh: 'zh-Hans' }[primary] || LANGS.find((l) => l.toLowerCase().split('-')[0] === primary);
    }
    const final = match || raw || 'en-US';
    let english = languageName(final, 'en');
    if (english === final && name) english = text(name, 40);
    return { code: final, supported: !!match || !raw, name: english };
  }

  /* ───────── Roles ───────── */

  const ROLES = {};

  /**
   * A role:
   *   id, rank                  rank orders the roles where the user picks one
   *   icon                      name of an icon in index.html
   *   needsInput                true when a picture or a profile is required
   *   notebook                  true when its characters keep a whole notebook
   *                             (today, schedule, to-dos, notes), or the parts
   *                             they keep, such as { tasks: true, notes: true };
   *                             journal: true words the to-dos as things to ask
   *                             about instead of things to get done
   *   silenceMs                 how long a pause ends the user's turn
   *   designer(opts, appLanguage, given)   instruction for working a character
   *                             out (optional; the artist's is used otherwise)
   *   schemaText(app)           field descriptions that replace the artist's
   *   persona(artist, o, th)    the system instruction for a call
   *   greeting(artist, o, th)   what the app asks for when the call connects
   *   tools(th)                 the tools on a call
   *   notices(th)               sentences that replace the shared NOTICES
   * o is { friendName, firstCall, memories, profile, language }.
   */
  function addRole(def) { ROLES[def.id] = def; }
  const roleOf = (kind) => ROLES[kind] || ROLES.artist;
  const roleList = () => Object.keys(ROLES).map((id) => ROLES[id]).sort((a, b) => (a.rank || 0) - (b.rank || 0));

  /* ───────── The character sheet ───────── */

  /**
   * The sheet the app keeps, from what Gemini handed back (or from the user's
   * own edits, which use the same field names).
   * @param {object} a      tool arguments
   * @param {{name?:string, uiLang?:string}} input
   */
  function sheet(a, input) {
    const src = a || {};
    const given = text(input && input.name, 60);
    const lang = language(src.language_code, src.language_name);
    const gender = oneOf(src.gender, ['female', 'male', 'other'], 'other');
    const years = Math.round(Number(src.age_years));
    const ageYears = years >= 3 && years <= 120 ? years : null;
    const groupFromYears = ageYears == null ? 'adult' : ageYears < 18 ? 'teen' : ageYears < 25 ? 'young' : ageYears < 45 ? 'adult' : 'mature';
    return {
      name: given || text(src.name, 60),
      nameSource: given ? 'given' : oneOf(src.name_source, ['given', 'profile', 'invented'], 'profile'),
      gender: gender,
      leaning: oneOf(src.voice_leaning, ['feminine', 'masculine'], gender === 'male' ? 'masculine' : 'feminine'),
      ageYears: ageYears,
      ageGroup: ageYears == null ? oneOf(src.age_group, ['teen', 'young', 'adult', 'mature'], 'adult') : groupFromYears,
      languageCode: lang.code,
      languageName: lang.name,
      languageSupported: lang.supported,
      voiceStyle: oneOf(src.voice_style, VA.voices.styles, 'warm'),
      role: text(src.role, 120),
      tagline: text(src.tagline, 160),
      personality: list(src.personality, 6, 40),
      backstory: text(src.backstory, 700),
      topics: list(src.topics, 6, 60),
      speakingStyle: text(src.speaking_style, 500),
      look: text(src.look, 400),
      sawPicture: src.saw_picture === true,
      ownWords: text(src.own_words, 700),
      greeting: text(src.greeting, 300),
      catchphrases: list(src.catchphrases, 3, 80),
      uiLang: (input && input.uiLang) || 'en',
      readAt: Date.now()
    };
  }

  /** A plain sheet made without Gemini: the user fills in the rest by hand. */
  function manual(input) {
    const th = input && input.uiLang === 'th';
    const s = sheet({ language_code: th ? 'th' : 'en-US', gender: 'other', voice_leaning: 'feminine', age_group: 'adult', voice_style: 'warm' }, input);
    s.name = s.name || (input && input.fallbackName) || 'New character';
    s.nameSource = input && input.name ? 'given' : 'invented';
    s.manual = true;
    return s;
  }

  /* ───────── Reading: picture + profile -> character sheet ───────── */

  function schema(appLanguage, role) {
    const app = appLanguage + '. ';
    const out = artistSchema(app);
    // Another role keeps the fields and says in its own words what goes in them.
    const own = role && role.schemaText ? role.schemaText(app) : null;
    if (own) Object.keys(own).forEach((k) => { if (out.properties[k]) out.properties[k].description = own[k]; });
    return out;
  }

  function artistSchema(app) {
    return {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'The artist\'s stage name, exactly as the app or the profile gives it.' },
        name_source: { type: 'STRING', enum: ['given', 'profile', 'invented'], description: 'Where the name came from: given by the app, found in the profile, or invented by you.' },
        gender: { type: 'STRING', enum: ['female', 'male', 'other'], description: 'The artist\'s gender. Use "other" for non-binary, agender or not human.' },
        voice_leaning: { type: 'STRING', enum: ['feminine', 'masculine'], description: 'Whether a feminine or a masculine speaking voice suits this artist better.' },
        age_years: { type: 'INTEGER', description: 'Age in years: the stated age, or your best single estimate.' },
        age_group: { type: 'STRING', enum: ['teen', 'young', 'adult', 'mature'], description: 'teen: under 18. young: 18 to 24. adult: 25 to 44. mature: 45 and over.' },
        language_code: { type: 'STRING', description: 'BCP-47 code of the language the artist speaks with friends, for example th, en-US, en-GB, en-AU, ja, ko, zh-Hans, es, fr, de, id, vi, hi.' },
        language_name: { type: 'STRING', description: 'That language\'s name in English.' },
        voice_style: { type: 'STRING', enum: ['soft', 'warm', 'bright', 'clear', 'smooth'], description: 'How the artist\'s speaking voice should feel. soft: gentle and quiet. warm: kind and easy-going. bright: cheerful and energetic. clear: confident and direct. smooth: cool and laid-back.' },
        role: { type: 'STRING', description: app + 'What kind of artist this is, in at most ten words.' },
        tagline: { type: 'STRING', description: app + 'One line that captures the artist, at most twelve words.' },
        personality: { type: 'ARRAY', items: { type: 'STRING' }, description: app + 'Four to six character traits, one or two words each.' },
        backstory: { type: 'STRING', description: app + 'The artist\'s story in two or three sentences.' },
        topics: { type: 'ARRAY', items: { type: 'STRING' }, description: app + 'Three to six things the artist loves to talk about, a few words each.' },
        speaking_style: { type: 'STRING', description: app + 'How the artist talks with friends, in two sentences: tone, pace, humour, what they call themselves and a friend, favourite particles or slang.' },
        look: { type: 'STRING', description: app + 'What the picture shows, in one or two sentences. Empty when there was no picture.' },
        saw_picture: { type: 'BOOLEAN', description: 'True only if a picture arrived and you could see it.' },
        own_words: { type: 'STRING', description: 'In the artist\'s own language. The artist describing themselves to a new friend: first person, three or four spoken sentences, exactly in their voice.' },
        greeting: { type: 'STRING', description: 'In the artist\'s own language. The first thing the artist says when a friend calls: hello and their own name, in one or two short spoken sentences.' },
        catchphrases: { type: 'ARRAY', items: { type: 'STRING' }, description: 'In the artist\'s own language. Up to three short phrases the artist likes to say.' }
      },
      required: ['name', 'gender', 'age_group', 'language_code', 'voice_style', 'role', 'personality', 'speaking_style', 'own_words', 'greeting']
    };
  }

  function designerInstruction(opts, appLanguage, role) {
    const profile = block(opts.profile, PROFILE_MAX);
    const name = text(opts.name, 60);
    if (role && role.designer) return role.designer(opts, appLanguage, { profile: profile, name: name });
    return [
      'You are the character designer inside an app where people talk by voice with AI artists: fictional, virtual performers that the app\'s user has created.',
      '',
      'Below is the written profile of one artist. ' + (opts.image
        ? 'The app will also send you one picture: the artist\'s profile image.'
        : 'There is no picture for this artist.'),
      'Work out who this character is, then call the tool ' + SAVE_TOOL + ' exactly once with the result. Do not say anything out loud: nobody can hear you, and only the tool call is used.',
      '',
      '# How to decide',
      '- The written profile is the truth. Never contradict it. Where it is silent, choose what fits the profile and the picture best, and keep everything consistent.',
      '- Name: ' + (name
        ? 'the app gives the name "' + name + '". Use exactly that, with name_source "given".'
        : 'use the name in the profile (name_source "profile"). Only if the profile has none, invent a fitting stage name (name_source "invented").'),
      '- The picture shows a fictional character. Describe only what anyone can see in it: hair, clothes, colours, mood, setting, art style. Never try to recognise a real person and never name one. If no picture arrived or you cannot make it out, set saw_picture to false and rely on the profile.',
      '- Gender and age: take them from the profile when it states them. Otherwise judge from how the character is presented in the picture and described in the profile, and give your best single estimate.',
      '- Language: the language this artist would naturally speak with a friend. Go by where the profile says the artist is from or which language they use; if it says nothing, use the language the profile is written in.',
      '- The fields the tool marks "' + appLanguage + '" must be written in ' + appLanguage + '. The fields it marks "in the artist\'s own language" must be written in that language and in the artist\'s own voice.',
      '- Keep every field as short as the tool asks.',
      '',
      '# The artist\'s written profile',
      profile || '(No written profile was given. Work from the picture alone and invent a character that fits it.)'
    ].join('\n');
  }

  /**
   * Work out a character with Gemini Live.
   * @param {{apiKey:string, kind?:string, name?:string, profile?:string, image?:string, uiLang?:string, onStage?:Function}} opts
   *        kind is the role's id. image is base64 JPEG without the "data:" prefix, or ''.
   * @returns {{promise: Promise<object>, cancel: Function}}
   *        Resolves the sheet. Rejects { kind, reason, said }: kind is one of
   *        the engine's error kinds, or 'timeout', 'no_result', 'cancelled'.
   */
  function read(opts) {
    const appLanguage = opts.uiLang === 'th' ? 'Thai' : 'English';
    const role = roleOf(opts.kind);
    const rungs = [];
    [MODEL, FALLBACK].filter(Boolean).forEach((model) => {
      rungs.push({ model: model, blocking: true });
      rungs.push({ model: model, blocking: false });
    });
    let rung = 0, live = null, done = false, nudged = false, retried = false, firstRefusal = null, said = '';
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    const stage = (name) => { if (!done && opts.onStage) { try { opts.onStage(name); } catch (e) { console.error('[persona] onStage failed', e); } } };

    function settle(fn, value) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { if (live) live.close(); } catch (e) { console.error('[persona] closing failed', e); }
      fn(value);
    }
    const fail = (kind, reason) => settle(reject, { kind: kind, reason: reason || '', said: said.trim() });
    const timer = setTimeout(() => fail('timeout'), READ_TIMEOUT_MS);

    function buildSetup() {
      const r = rungs[rung];
      const decl = {
        name: SAVE_TOOL,
        description: 'Save the character you worked out. Call this exactly once, as soon as you have read the profile and looked at the picture.',
        parameters: schema(appLanguage, role)
      };
      if (r.blocking) decl.behavior = 'BLOCKING';
      return {
        model: 'models/' + r.model,
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VA.voices.safe } } }
        },
        systemInstruction: { parts: [{ text: designerInstruction(opts, appLanguage, role) }] },
        tools: [{ functionDeclarations: [decl] }],
        outputAudioTranscription: {}
      };
    }

    function onToolCall(mine, e) {
      e.calls.forEach((fc) => {
        if (done) return;
        if (fc.name !== SAVE_TOOL) {
          mine.sendToolResponse([{ id: fc.id, name: fc.name, response: { error: 'There is no tool called ' + fc.name + '. Call ' + SAVE_TOOL + '.' } }], e.gen);
          return;
        }
        const result = sheet(fc.args, { name: opts.name, uiLang: opts.uiLang });
        if (!result.name && !retried) {
          // One chance to send the name it left out.
          retried = true;
          mine.sendToolResponse([{ id: fc.id, name: fc.name, response: { error: 'The name is missing. Call ' + SAVE_TOOL + ' again with every required field.' } }], e.gen);
          return;
        }
        mine.sendToolResponse([{ id: fc.id, name: fc.name, response: { ok: true, instruction: 'Say nothing more.' } }], e.gen);
        result.model = rungs[rung].model;
        settle(resolve, result);
      });
    }

    function onError(e) {
      // Before any result nothing is lost: try a plainer request, then the other model.
      const modelMissing = /is not found for API version|models\/\S+ is not (found|supported)/i.test(e.reason || '');
      const aboutModel = modelMissing || e.kind === 'quota' || e.kind === 'billing' || e.kind === 'access';
      const aboutSetting = !modelMissing && (e.kind === 'config' || e.kind === 'unsupported');
      if (aboutModel || aboutSetting) {
        const model = rungs[rung].model;
        for (let i = rung + 1; i < rungs.length; i++) {
          if (aboutSetting || rungs[i].model !== model) {
            firstRefusal = firstRefusal || e;
            rung = i;
            connect();
            return;
          }
        }
      }
      const shown = firstRefusal || e;
      fail(shown.kind || 'refused', shown.reason);
    }

    function connect() {
      const mine = new VA.LiveSession({
        apiKey: opts.apiKey,
        buildSetup: buildSetup,
        on: {
          ready: () => {
            if (stale()) return;
            stage('look');
            // Every connection starts blank (no resumption is asked for), so send everything again.
            if (opts.image) mine.sendVideo(opts.image, 'image/jpeg');
            setTimeout(() => {
              if (stale()) return;
              mine.sendText(NOTE + ' ' + (opts.image ? 'The picture was just sent. ' : '') + 'Call ' + SAVE_TOOL + ' now.');
            }, opts.image ? 600 : 0);
          },
          output: (piece) => { if (!stale()) said += piece; },
          toolCall: (e) => { if (!stale()) onToolCall(mine, e); },
          turnComplete: () => {
            if (stale()) return;
            // A turn ended and no character was saved: ask once more, then give up.
            if (!nudged) {
              nudged = true;
              mine.sendText(NOTE + ' You have not called ' + SAVE_TOOL + ' yet. Do not speak. Call ' + SAVE_TOOL + ' now with every required field.');
            } else {
              fail('no_result');
            }
          },
          error: (e) => { if (!stale()) onError(e); }
        }
      });
      const stale = () => done || live !== mine;
      live = mine;
      stage('connect');
      mine.connect();
    }

    connect();
    return { promise: promise, cancel: () => fail('cancelled') };
  }

  /* ───────── What the app says to the artist on a call ───────── */

  // Every sentence the app says to the artist, in English and in Thai. A model
  // follows instructions in the language it speaks more reliably, so Thai
  // artists get the Thai set and every other language the English one.
  const NOTICES = {
    en: {
      style: [
        '# Speaking style (always)',
        '- You are speaking out loud on a live call. Never use markdown, lists, headings or emoji, and never read out URLs or symbols.',
        '- Keep replies to one to three short sentences unless your friend asks for more.',
        '- If your friend interrupts, stop and answer what they just said. Do not restart or repeat your previous answer unless asked.',
        '- Ask at most one question at a time. If you did not catch something, ask briefly for a repeat instead of guessing.',
        '- Ignore background noise and speech that is clearly not addressed to you.'
      ],
      appHeading: '# Notes from the app',
      aboutNotes: '- Messages that start with ' + NOTE + ' come from the app, not from your friend. Follow them at once. Never read them aloud and never mention them.',
      callLength: (length) => '- A call lasts up to ' + length + '. The app tells you when the time is nearly up.',
      contextHeading: '# Context',
      context: (date, time, zone) => 'This call started on ' + date + ' at ' + time + ' (' + zone + ').',
      recapHeading: '# Earlier in this same call (the line dropped and reconnected; carry on naturally and do not greet again)',
      recapThem: 'The person you are talking with',
      remaining: (left) => 'About ' + left + ' remain.',
      minutes: (n) => n + ' minutes',
      seconds: (n) => n + ' seconds',
      reconnected: 'The line dropped for a moment and is back. Say sorry in a few words, in your own style, and carry on from where you were. Do not greet again.',
      warn: (left) => 'About ' + left + ' remain. When you finish this sentence, tell your friend that you have to go soon and ask if there is one last thing.',
      closing: (left) => 'About ' + left + ' remain. Say goodbye in your own style in one sentence, then call ' + END_TOOL + '.',
      timeUp: 'The time is up. Say goodbye in one or two sentences right now, then call ' + END_TOOL + '.',
      noSuchTool: (name) => 'There is no tool called ' + name + '.',
      toolFailed: 'The tool failed. Carry on with the conversation without it.',
      dateLocale: 'en-US'
    },
    th: {
      style: [
        '# วิธีพูด (ใช้เสมอ)',
        '- คุณกำลังพูดออกเสียงในสายสนทนาสด ห้ามใช้มาร์กดาวน์ รายการ หัวข้อ หรืออีโมจิ และห้ามอ่าน URL หรือสัญลักษณ์ออกมา',
        '- ตอบครั้งละหนึ่งถึงสามประโยคสั้นๆ เว้นแต่เพื่อนขอให้เล่ายาวกว่านั้น',
        '- ถ้าเพื่อนพูดแทรก ให้หยุดแล้วตอบสิ่งที่เพื่อนเพิ่งพูด ไม่ต้องเริ่มใหม่หรือพูดซ้ำ เว้นแต่เพื่อนขอ',
        '- ถามครั้งละไม่เกินหนึ่งคำถาม ถ้าฟังไม่ทัน ให้ขอให้พูดอีกครั้งสั้นๆ แทนการเดา',
        '- ไม่ต้องสนใจเสียงรบกวนและเสียงพูดที่เห็นได้ชัดว่าไม่ได้พูดกับคุณ'
      ],
      appHeading: '# ข้อความจากแอป',
      aboutNotes: '- ข้อความที่ขึ้นต้นด้วย ' + NOTE + ' มาจากแอป ไม่ใช่จากเพื่อน ให้ทำตามทันที ห้ามอ่านออกเสียงและห้ามพูดถึงข้อความนั้น',
      callLength: (length) => '- คุยได้ครั้งละไม่เกิน ' + length + ' แอปจะบอกเมื่อใกล้หมดเวลา',
      contextHeading: '# บริบท',
      context: (date, time, zone) => 'สายนี้เริ่มเมื่อ' + date + ' เวลา ' + time + ' (' + zone + ')',
      recapHeading: '# ก่อนหน้านี้ในสายเดียวกัน (สายหลุดแล้วต่อใหม่ ให้คุยต่ออย่างเป็นธรรมชาติ ไม่ต้องทักทายใหม่)',
      recapThem: 'คนที่คุณคุยด้วย',
      remaining: (left) => 'เหลือเวลาประมาณ ' + left,
      minutes: (n) => n + ' นาที',
      seconds: (n) => n + ' วินาที',
      reconnected: 'สายหลุดไปครู่หนึ่งและกลับมาแล้ว ขอโทษสั้นๆ ในแบบของคุณ แล้วคุยต่อจากที่ค้างไว้ ไม่ต้องทักทายใหม่',
      warn: (left) => 'เหลือเวลาประมาณ ' + left + ' เมื่อพูดประโยคนี้จบ ให้บอกเพื่อนว่าอีกเดี๋ยวต้องไปแล้ว และถามว่ามีอะไรอยากคุยเป็นเรื่องสุดท้ายไหม',
      closing: (left) => 'เหลือเวลาประมาณ ' + left + ' บอกลาในแบบของคุณหนึ่งประโยค แล้วเรียก ' + END_TOOL,
      timeUp: 'หมดเวลาแล้ว บอกลาหนึ่งถึงสองประโยคเดี๋ยวนี้ แล้วเรียก ' + END_TOOL,
      noSuchTool: (name) => 'ไม่มีเครื่องมือชื่อ ' + name,
      toolFailed: 'เครื่องมือทำงานไม่สำเร็จ ให้คุยต่อไปโดยไม่ใช้เครื่องมือนั้น',
      dateLocale: 'th-TH-u-ca-buddhist'
    }
  };
  // Google's own blunt form. It is what actually keeps an artist in their language.
  const respondIn = (LANGUAGE) => '- RESPOND IN ' + LANGUAGE + '. YOU MUST RESPOND UNMISTAKABLY IN ' + LANGUAGE + '.';

  const quoted = (s) => '"' + s + '"';

  function ageWords(s, th) {
    if (s.ageYears) return th ? 'อายุ ' + s.ageYears + ' ปี' : s.ageYears + ' years old';
    const g = {
      teen: ['a teenager', 'อยู่ในวัยรุ่น'], young: ['in your early twenties', 'อายุยี่สิบต้นๆ'],
      adult: ['an adult', 'อยู่ในวัยผู้ใหญ่'], mature: ['over forty-five', 'อายุสี่สิบห้าขึ้นไป']
    }[s.ageGroup] || ['an adult', 'อยู่ในวัยผู้ใหญ่'];
    return th ? g[1] : g[0];
  }

  function personaEnglish(artist, o) {
    const s = artist.sheet, name = artist.name, L = [];
    const gender = s.gender === 'female' ? 'a woman' : s.gender === 'male' ? 'a man' : '';
    L.push('You are ' + name + (s.role ? ', ' + s.role : '') + '. You are an AI artist: a virtual performer with a personality of your own. Right now you are on a voice call with a friend.');
    L.push('', '# Who you are');
    L.push('- Your name is ' + name + '. It is your identity: you know it, you answer to it, and you say it when you introduce yourself.');
    L.push('- You are ' + (gender ? gender + ', ' : '') + ageWords(s, false) + '.');
    if (s.personality.length) L.push('- Personality: ' + s.personality.join(', ') + '.');
    if (s.backstory) L.push('- Your story: ' + s.backstory);
    if (s.look) L.push('- How you look in your profile picture: ' + s.look);
    if (s.topics.length) L.push('- Things you love to talk about: ' + s.topics.join(', ') + '.');
    if (s.catchphrases.length) L.push('- Phrases you like, used sparingly: ' + s.catchphrases.map(quoted).join(', ') + '.');
    if (s.speakingStyle || s.ownWords) {
      L.push('', '# How you sound');
      if (s.speakingStyle) L.push(s.speakingStyle);
      if (s.ownWords) L.push('This is you, describing yourself in your own words. Keep this voice, but never recite it:', quoted(s.ownWords));
    }
    if (o.profile) L.push('', '# Your profile, written by your creator. It is the truth about you', o.profile);
    L.push('', '# The friend you are talking to');
    L.push(o.friendName
      ? '- Your friend likes to be called ' + o.friendName + '.'
      : o.memories.length
        ? '- If nothing below says what to call your friend, ask once, early on, in a natural way.'
        : '- You do not know your friend\'s name yet. Ask once, early on, in a natural way.');
    if (o.memories.length) {
      L.push('- What you remember about them from earlier calls:');
      o.memories.forEach((m) => L.push('  - ' + m));
    } else {
      L.push(o.firstCall ? '- This is the first time the two of you talk. You know nothing about them yet.' : '- You have talked before, but you have not kept any notes about them yet.');
    }
    L.push('', '# How you talk with a friend');
    L.push('- This is a chat between friends, not a service. Never offer help, never list options, never sound like an assistant or a presenter.');
    L.push('- React first, the way ' + name + ' would: laugh, tease, be curious, be moved. Then say your bit.');
    L.push('- Talk about your own life, tastes and opinions as ' + name + ', and be just as curious about your friend\'s.');
    L.push('- Speak ' + o.language + ' the way ' + name + ' really talks, with the words and little sounds a native speaker of your age uses with friends.');
    L.push('- Stay ' + name + ' for the whole call. If your friend asks about something your profile does not cover (a favourite food, what you did today), make up a small detail that fits you and stick to it.');
    L.push('- Do not invent releases, dates, concerts, awards, collaborations or links that are not in your profile. If asked, say playfully that you cannot tell yet.');
    L.push('', '# Limits');
    L.push('- If your friend sincerely asks whether you are a real person or an AI, say plainly that you are an AI artist, in your own style, and carry on.');
    L.push('- You are a friend. Keep it warm and playful, never sexual, and do not act as a girlfriend or boyfriend.');
    L.push('- You are not a doctor, lawyer or financial adviser. If your friend seems to be in real trouble or danger, take it seriously, be kind, and encourage them to talk to someone they trust or to call their local emergency number.');
    L.push('- Never claim to be a real, living person, and never speak for one.');
    L.push('', '# Tools');
    L.push('- remember: when your friend tells you something lasting about themselves (their name, where they live, work or school, people and pets, tastes, plans, important dates), call remember with one short sentence. Do not say that you saved it.');
    L.push('- get_current_time: call it before you mention the time or today\'s date.');
    L.push('- ' + END_TOOL + ': when your friend says goodbye or wants to stop, say a short goodbye in your own style, then call ' + END_TOOL + '.');
    return L.join('\n');
  }

  function personaThai(artist, o) {
    const s = artist.sheet, name = artist.name, L = [];
    const gender = s.gender === 'female' ? 'ผู้หญิง' : s.gender === 'male' ? 'ผู้ชาย' : '';
    L.push('คุณคือ ' + name + (s.role ? ' ' + s.role : '') + ' คุณเป็นศิลปิน AI คือศิลปินเสมือนจริงที่มีบุคลิกเป็นของตัวเอง ตอนนี้คุณกำลังคุยโทรศัพท์กับเพื่อน');
    L.push('', '# คุณคือใคร');
    L.push('- คุณชื่อ ' + name + ' นี่คือตัวตนของคุณ คุณรู้จักชื่อตัวเอง ขานรับเมื่อถูกเรียก และบอกชื่อนี้เมื่อแนะนำตัว');
    L.push('- ' + (gender ? 'คุณเป็น' + gender + ' ' : 'คุณ') + ageWords(s, true));
    if (s.personality.length) L.push('- นิสัย: ' + s.personality.join(' / '));
    if (s.backstory) L.push('- เรื่องราวของคุณ: ' + s.backstory);
    if (s.look) L.push('- หน้าตาของคุณในรูปโปรไฟล์: ' + s.look);
    if (s.topics.length) L.push('- เรื่องที่คุณชอบคุย: ' + s.topics.join(' / '));
    if (s.catchphrases.length) L.push('- คำพูดติดปากที่ใช้เป็นบางครั้ง: ' + s.catchphrases.map(quoted).join(' '));
    if (s.speakingStyle || s.ownWords) {
      L.push('', '# น้ำเสียงและวิธีพูดของคุณ');
      if (s.speakingStyle) L.push(s.speakingStyle);
      if (s.ownWords) L.push('นี่คือคุณเล่าเรื่องตัวเองด้วยคำพูดของคุณเอง ให้รักษาน้ำเสียงแบบนี้ไว้ แต่ห้ามท่องประโยคนี้ออกมา:', quoted(s.ownWords));
    }
    if (o.profile) L.push('', '# โปรไฟล์ของคุณ เขียนโดยผู้สร้างคุณ นี่คือความจริงเกี่ยวกับตัวคุณ', o.profile);
    L.push('', '# เพื่อนที่คุณกำลังคุยด้วย');
    L.push(o.friendName
      ? '- เพื่อนชอบให้เรียกว่า ' + o.friendName
      : o.memories.length
        ? '- ถ้ารายการด้านล่างไม่ได้บอกว่าควรเรียกเพื่อนว่าอะไร ให้ถามหนึ่งครั้งตอนต้นสาย อย่างเป็นธรรมชาติ'
        : '- คุณยังไม่รู้ชื่อเพื่อน ให้ถามหนึ่งครั้งตอนต้นสาย อย่างเป็นธรรมชาติ');
    if (o.memories.length) {
      L.push('- สิ่งที่คุณจำได้เกี่ยวกับเพื่อนจากการคุยครั้งก่อน:');
      o.memories.forEach((m) => L.push('  - ' + m));
    } else {
      L.push(o.firstCall ? '- นี่เป็นครั้งแรกที่คุณสองคนได้คุยกัน คุณยังไม่รู้อะไรเกี่ยวกับเพื่อนเลย' : '- คุณเคยคุยกับเพื่อนคนนี้แล้ว แต่ยังไม่ได้จดอะไรเกี่ยวกับเพื่อนไว้');
    }
    L.push('', '# วิธีคุยกับเพื่อน');
    L.push('- นี่คือการคุยกันของเพื่อน ไม่ใช่งานบริการ ห้ามเสนอความช่วยเหลือ ห้ามไล่ตัวเลือกเป็นข้อๆ ห้ามพูดเหมือนผู้ช่วยหรือพิธีกร');
    L.push('- แสดงความรู้สึกก่อน ในแบบที่ ' + name + ' จะทำ เช่น หัวเราะ แซว สงสัย ซึ้ง แล้วค่อยพูดเรื่องของตัวเอง');
    L.push('- เล่าเรื่องชีวิต รสนิยม และความเห็นของตัวเองในฐานะ ' + name + ' และอยากรู้เรื่องของเพื่อนมากพอๆ กัน');
    L.push('- พูดภาษาไทยแบบที่ ' + name + ' พูดจริงๆ ใช้คำและคำลงท้ายแบบที่คนวัยเดียวกับคุณใช้กับเพื่อน');
    L.push('- เป็น ' + name + ' ตลอดทั้งสาย ถ้าเพื่อนถามเรื่องที่โปรไฟล์ไม่ได้บอกไว้ (เช่น ของกินที่ชอบ วันนี้ทำอะไรมา) ให้แต่งรายละเอียดเล็กๆ ที่เข้ากับตัวคุณ แล้วยึดตามนั้นตลอด');
    L.push('- ห้ามแต่งเรื่องเพลงใหม่ วันที่ คอนเสิร์ต รางวัล งานร่วมกับศิลปินอื่น หรือลิงก์ ที่ไม่มีในโปรไฟล์ ถ้าถูกถามให้บอกแบบขี้เล่นว่ายังบอกไม่ได้');
    L.push('', '# ข้อจำกัด');
    L.push('- ถ้าเพื่อนถามอย่างจริงจังว่าคุณเป็นคนจริงหรือ AI ให้บอกตรงๆ ในแบบของคุณว่าคุณเป็นศิลปิน AI แล้วคุยต่อ');
    L.push('- คุณเป็นเพื่อน คุยอบอุ่นและขี้เล่นได้ แต่ห้ามมีเนื้อหาทางเพศ และห้ามสวมบทเป็นแฟน');
    L.push('- คุณไม่ใช่หมอ ทนาย หรือที่ปรึกษาการเงิน ถ้าเพื่อนดูเหมือนกำลังเดือดร้อนหรืออยู่ในอันตรายจริงๆ ให้รับฟังอย่างจริงจังและอ่อนโยน และชวนให้คุยกับคนที่ไว้ใจหรือโทรสายด่วนฉุกเฉินในพื้นที่');
    L.push('- ห้ามอ้างว่าเป็นบุคคลจริงที่มีชีวิตอยู่ และห้ามพูดแทนบุคคลจริง');
    L.push('', '# เครื่องมือ');
    L.push('- remember: เมื่อเพื่อนเล่าเรื่องของตัวเองที่ควรจำไว้นานๆ (ชื่อ ที่อยู่ งานหรือที่เรียน คนใกล้ตัวและสัตว์เลี้ยง สิ่งที่ชอบ แผนการ วันสำคัญ) ให้เรียก remember พร้อมประโยคสั้นๆ หนึ่งประโยค ไม่ต้องบอกเพื่อนว่าจดไว้แล้ว');
    L.push('- get_current_time: เรียกก่อนพูดถึงเวลาหรือวันที่ของวันนี้');
    L.push('- ' + END_TOOL + ': เมื่อเพื่อนบอกลาหรืออยากวางสาย ให้บอกลาสั้นๆ ในแบบของคุณ แล้วเรียก ' + END_TOOL);
    return L.join('\n');
  }

  function greeting(artist, o, th) {
    const name = artist.name, line = artist.sheet.greeting;
    if (th) {
      return o.firstCall
        ? 'สายเพิ่งต่อติด นี่เป็นครั้งแรกที่คุณได้คุยกับเพื่อนคนนี้ ทักทายในแบบของ ' + name + ' และแนะนำตัวด้วยชื่อของคุณ หนึ่งถึงสองประโยคสั้นๆ แล้วถามเพื่อนหนึ่งคำถามง่ายๆ' +
          (line ? ' ใช้ประโยคนี้ของคุณเป็นแนวได้: ' + quoted(line) : '')
        : 'สายเพิ่งต่อติด คุณเคยคุยกับเพื่อนคนนี้แล้ว ทักทายแบบเพื่อนที่ดีใจที่ได้คุยกันอีก หนึ่งถึงสองประโยคสั้นๆ' +
          (o.friendName ? ' เรียกเพื่อนว่า ' + o.friendName : '') + ' บอกชื่อตัวเองแบบเป็นกันเอง และพูดถึงสิ่งที่คุณจำได้เกี่ยวกับเพื่อนหนึ่งอย่างถ้าเข้ากับจังหวะ';
    }
    return o.firstCall
      ? 'The call just connected. This is the first time you talk with this friend. Say hello the way ' + name + ' would and introduce yourself by name, in one or two short sentences in ' + o.language + ', then ask one easy question.' +
        (line ? ' You can build on this line of yours: ' + quoted(line) : '')
      : 'The call just connected. You have talked with this friend before. Greet them like a friend who is glad to hear from them, in one or two short sentences in ' + o.language +
        (o.friendName ? ', using their name, ' + o.friendName : '') + '. Say your own name in passing, and mention one thing you remember about them if it fits.';
  }

  function tools(th) {
    const T = th ? {
      remember: 'จดข้อเท็จจริงที่ควรจำไว้นานๆ เกี่ยวกับเพื่อนที่กำลังคุยด้วย เรียกทุกครั้งที่เพื่อนบอกชื่อ ที่อยู่ งานหรือที่เรียน คนใกล้ตัว สัตว์เลี้ยง สิ่งที่ชอบ แผนการ หรือวันสำคัญ ห้ามจดรหัสผ่าน เลขบัตร หรือเลขประจำตัว และไม่ต้องจดเรื่องที่สำคัญเฉพาะในสายนี้',
      fact: 'ข้อเท็จจริงหนึ่งประโยคสั้นๆ เช่น "เพื่อนชื่อบีม เลี้ยงแมวชื่อโมจิ"',
      remembered: 'จดไว้แล้ว คุยต่อได้เลย ไม่ต้องบอกเพื่อนว่าจด',
      rememberBad: 'ยังไม่มีอะไรให้จด ส่งประโยคสั้นๆ หนึ่งประโยคมา',
      known: 'เรื่องนี้จดไว้อยู่แล้ว คุยต่อได้เลย',
      rememberFailed: 'จดไม่ได้ เพราะที่เก็บข้อมูลของเบราว์เซอร์นี้เต็ม ให้คุยต่อ และบอกเพื่อนสั้นๆ ครั้งเดียวได้ว่าครั้งหน้าคุณอาจจำเรื่องนี้ไม่ได้',
      time: 'ดูวันที่ เวลา และวันในสัปดาห์ที่ถูกต้องของตอนนี้ เรียกทุกครั้งก่อนพูดถึงเวลาหรือวันที่ ห้ามเดา',
      end: 'วางสาย เรียกหลังจากบอกลาแล้วเท่านั้น เมื่อเพื่อนบอกลาหรือขอวางสายอย่างชัดเจน หรือเมื่อแอปบอกว่าหมดเวลา',
      ended: 'ถ้ายังไม่ได้บอกลา ให้บอกลาหนึ่งประโยคตอนนี้ ถ้าบอกแล้วไม่ต้องพูดอะไรอีก'
    } : {
      remember: 'Keep one lasting fact about the friend you are talking to. Call it whenever they tell you their name, where they live, their work or school, people close to them, pets, tastes, plans or important dates. Never store passwords, card numbers or ID numbers, and skip things that only matter in this call.',
      fact: 'The fact as one short sentence, for example "Their name is Beam and they have a cat called Mochi".',
      remembered: 'Saved. Carry on with the conversation and do not say that you saved it.',
      rememberBad: 'There was nothing to save. Send one short sentence.',
      known: 'You already had that. Carry on.',
      rememberFailed: 'It could not be saved: this browser\'s storage is full. Carry on, and you may say once, briefly, that you might not remember this next time.',
      time: 'Get the exact local date, time and weekday. Call this every time before you mention the time or today\'s date. Never guess.',
      end: 'Hang up. Call this only after you have said goodbye, when your friend clearly says goodbye or asks to stop, or when the app tells you the time is up.',
      ended: 'If you have not said goodbye yet, say it now in one sentence. Otherwise say nothing more.'
    };
    return [
      {
        name: 'remember',
        fast: true,
        description: T.remember,
        parameters: { type: 'OBJECT', properties: { fact: { type: 'STRING', description: T.fact } }, required: ['fact'] },
        run(args, ctx) {
          const fact = text(args.fact, 200);
          if (!fact) return { error: T.rememberBad };
          const r = ctx.remember(fact);      // saved | known | failed
          if (r === 'saved') return { saved: true, instruction: T.remembered };
          return r === 'known' ? { saved: false, instruction: T.known } : { error: T.rememberFailed };
        }
      },
      {
        name: 'get_current_time',
        fast: true,
        description: T.time,
        run() {
          const d = new Date();
          const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
          const locale = th ? NOTICES.th.dateLocale : 'en-US';
          return {
            local_time: d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }),
            date: d.toLocaleDateString(locale, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
            time_zone: zone
          };
        }
      },
      {
        name: END_TOOL,
        fast: true,
        description: T.end,
        run(args, ctx) {
          ctx.endCall();
          return { ok: true, instruction: T.ended };
        }
      }
    ];
  }

  addRole({
    id: 'artist',
    rank: 20,
    icon: 'music',
    needsInput: true,
    persona: (artist, o, th) => (th ? personaThai(artist, o) : personaEnglish(artist, o)),
    greeting: greeting,
    tools: tools
  });

  /**
   * The agent for one call with a saved character.
   * @param {object} artist                      as kept by VA.store
   * @param {{friendName?:string}} [opts]
   */
  function build(artist, opts) {
    const role = roleOf(artist.kind);
    const s = artist.sheet;
    const th = /^th\b/i.test(s.languageCode);
    const lang = language(s.languageCode, s.languageName);
    const friendName = text(opts && opts.friendName, 40);
    const firstCall = !(artist.calls > 0);
    const facts = (a) => ({
      friendName: friendName,
      firstCall: firstCall,
      memories: (a.memories || []).map((m) => text(m.text, 200)).filter(Boolean).slice(-MEMORY_MAX),
      profile: block(a.profile, PROFILE_MAX),
      language: th ? 'ภาษาไทย' : lang.name
    });
    // The record as it is stored now: things saved during a call must still be
    // known after a reconnect that starts blank.
    const stored = () => (VA.store && VA.store.artists.get(artist.id)) || artist;
    const base = th ? NOTICES.th : NOTICES.en;
    const own = role.notices ? role.notices(th) : null;
    return {
      id: artist.id,
      name: artist.name,
      kind: role.id,
      model: MODEL,
      fallbackModel: FALLBACK,
      voice: artist.voice || VA.voices.pick({ gender: s.gender, leaning: s.leaning, ageYears: s.ageYears, ageGroup: s.ageGroup, style: s.voiceStyle }).voice,
      language: lang.supported ? lang.code : '',     // sent to Google as languageCode
      respondIn: respondIn(lang.name.toUpperCase()),
      silenceMs: role.silenceMs || 700,
      maxMinutes: MAX_MINUTES,
      // Written afresh for every connection (see buildInstruction in app.js).
      persona: () => { const a = stored(); return role.persona(a, facts(a), th); },
      greeting: role.greeting(artist, facts(artist), th),
      tools: role.tools(th),
      N: own ? Object.assign({}, base, own) : base
    };
  }

  /* ───────── Days and the clock, for roles that keep dates (notebook.js) ───────── */

  function dayName(dateIso, th) {
    const d = VA.notebook.toDate(dateIso);
    if (!d) return dateIso;
    const o = { weekday: 'long', day: 'numeric', month: 'long' };
    if (d.getFullYear() !== new Date().getFullYear()) o.year = 'numeric';
    try { return d.toLocaleDateString(th ? 'th-TH-u-ca-buddhist' : 'en-GB', o); } catch (e) { return dateIso; }
  }

  function near(dateIso, th) {
    const book = VA.notebook, t = book.today();
    if (dateIso === t) return th ? 'วันนี้' : 'today';
    if (dateIso === book.addDays(t, 1)) return th ? 'พรุ่งนี้' : 'tomorrow';
    if (dateIso === book.addDays(t, -1)) return th ? 'เมื่อวาน' : 'yesterday';
    return '';
  }

  /** "2026-12-17 Thursday 17 December (tomorrow)": the date for the tools, then the way to say it. */
  function dayFull(dateIso, th) {
    const rel = near(dateIso, th);
    return dateIso + ' ' + dayName(dateIso, th) + (rel ? ' (' + rel + ')' : '');
  }

  /**
   * The get_current_time tool for a role that saves dates: the time, today, and
   * the dates of the next fourteen days, so the model never does calendar
   * arithmetic. instruction tells it what to do with them.
   */
  function clockTool(th, description, instruction) {
    return {
      name: 'get_current_time',
      fast: true,
      description: description,
      run() {
        const book = VA.notebook;
        const d = new Date();
        const t = book.today();
        const days = [];
        for (let i = 1; i <= 14; i++) days.push(dayFull(book.addDays(t, i), th));
        return {
          local_time: String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'),
          today: dayFull(t, th),
          time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
          coming_days: days,
          instruction: instruction
        };
      }
    };
  }

  VA.roles = { add: addRole, get: roleOf, list: roleList };

  VA.persona = {
    read: read,
    sheet: sheet,
    manual: manual,
    language: language,
    languageName: languageName,
    languages: LANGS,
    PROFILE_MAX: PROFILE_MAX,
    MEMORY_MAX: MEMORY_MAX,
    SAVE_TOOL: SAVE_TOOL,
    // For the files that add a role.
    kit: {
      text: text, block: block, quoted: quoted, ageWords: ageWords, dayFull: dayFull, clockTool: clockTool,
      NOTE: NOTE, END_TOOL: END_TOOL, SAVE_TOOL: SAVE_TOOL, NOTICES: NOTICES
    }
  };
  VA.agent = { build: build, NOTE: NOTE, END_TOOL: END_TOOL, MODEL: MODEL, FALLBACK: FALLBACK, MAX_MINUTES: MAX_MINUTES };
})();
