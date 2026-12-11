/*
 * The screens and the call.
 *
 * Reading order: helpers -> the key -> home -> new character -> working out
 * the character -> the character's page -> editing -> the call.
 *
 * What a character is and how it behaves on a call is in persona.js (roles,
 * and the artist), secretary.js and companion.js; the notebook is in notebook.js and its
 * part of the page in notebook-ui.js; the voices are in voices.js; every
 * sentence on screen is in text.js.
 *
 * A saved character is called "artist" in this code whatever its role: that
 * was the first role, and the stored data keeps the name.
 */
(function () {
  'use strict';

  const VA = window.VA;
  const t = VA.i18n.t;
  const store = VA.store;
  const vault = VA.keys.vault;
  const ui = VA.ui;
  const $ = ui.$, el = ui.el, icon = ui.icon, toast = ui.toast, confirmBox = ui.confirmBox;
  const app = $('app');

  const NOTE = VA.agent.NOTE;
  const SAFE_VOICE = VA.voices.safe;
  const GOODBYE_GRACE_MS = 15 * 1000;   // after time is up, how long the goodbye may run
  const WARN_MS = 2 * 60 * 1000;
  const CLOSING_MS = 30 * 1000;
  const IMAGE_SIDE = 768;               // longest side of the stored picture, in pixels
  const SOON_MIN = 10;                  // a schedule entry this close is mentioned during a call
  const NOTED_MS = 9000;                // how long a line about something written down stays on the call screen

  /* ───────── Helpers (el, icon, toast and confirmBox are in ui.js) ───────── */

  const quote = (reason) => (reason ? t('err.googleSaid', { reason: reason }) : '');

  /** The role of a saved character (see persona.js). Characters saved before there were roles are artists. */
  const roleOf = (artist) => VA.roles.get(artist && artist.kind);

  /** The text key for this role ("create.title" -> "create.title.secretary"), or the artist's when the role has none of its own. */
  function roleKey(key, kind) {
    const own = key + '.' + kind;
    return t(own) === own ? key + '.artist' : own;
  }
  const tr = (key, kind, vars) => t(roleKey(key, kind), vars);

  /** Give an element another text key and fill it. It then follows the language like any marked element. */
  function setT(node, key) {
    node.dataset.t = key;
    node.textContent = t(key);
  }

  /** The picture, or the first letter of the name when there is none. */
  function setPortrait(img, initial, artist) {
    const has = !!(artist && artist.image);
    img.hidden = !has;
    initial.hidden = has;
    if (has) img.src = artist.image; else img.removeAttribute('src');
    initial.textContent = has ? '' : Array.from(String((artist && artist.name) || '?').trim())[0] || '?';
  }

  const languageLabel = (code) => VA.persona.languageName(code, VA.i18n.lang);

  function ageLabel(s) {
    return s.ageYears ? t('age.years', { n: s.ageYears }) : t('age.' + s.ageGroup);
  }

  const autoVoice = (s) => VA.voices.pick({ gender: s.gender, leaning: s.leaning, ageYears: s.ageYears, ageGroup: s.ageGroup, style: s.voiceStyle });
  const voiceLabel = (v) => v.name + ' · ' + t('word.' + v.word);

  /* ───────── Views ───────── */

  let currentId = null;      // the artist whose page is open

  function show(view) {
    app.dataset.view = view;
    window.scrollTo(0, 0);
  }

  /* ───────── The user's key (storage and checking live in key.js) ───────── */

  let afterKey = null;       // what to carry on with once a key has been saved

  /** Check a key with Google and put the result into words. Resolves { ok, message?, warn? }. */
  async function checkKey(key) {
    const result = await VA.keys.check(key);
    if (result.status === 'offline') return { ok: false, message: t('key.offline') };
    if (!result.ok) {
      return { ok: false, message: (result.status === 'rejected' ? t('key.rejected') : t('key.unchecked')) + quote(result.reason) };
    }
    const usable = [VA.agent.MODEL, VA.agent.FALLBACK].some((m) => m && result.models.indexOf(m) !== -1);
    return usable ? { ok: true } : { ok: true, warn: t('key.noModel', { model: VA.agent.MODEL }) };
  }

  function setKeyNote(text, kind) {
    const note = $('keyNote');
    note.textContent = text || '';
    note.className = 'note' + (kind ? ' ' + kind : '');
  }

  function refreshKeyUI() {
    const has = !!vault.get();
    $('keyState').textContent = has ? t('key.saved') : t('key.none');
    $('btnKeyForget').hidden = !has;
    $('keyRemember').checked = vault.remembered();
    $('btnKey').classList.toggle('attention', !has);
    $('needKey').hidden = has;
  }

  function openKey(note, bad, then) {
    afterKey = then || null;
    refreshKeyUI();
    $('keyInput').value = '';
    setKeyNote(note || '', bad ? 'bad' : '');
    if (!$('keyDialog').open) $('keyDialog').showModal();
    $('keyInput').focus();
  }

  async function saveKey() {
    const key = $('keyInput').value.trim();
    if (!key) { setKeyNote(t('key.empty'), 'bad'); return; }
    $('btnKeySave').disabled = true;
    setKeyNote(t('key.checking'), '');
    const result = await checkKey(key);
    $('btnKeySave').disabled = false;
    if (!result.ok) { setKeyNote(result.message, 'bad'); return; }
    vault.set(key, $('keyRemember').checked);
    $('keyInput').value = '';
    refreshKeyUI();
    setKeyNote(result.warn || t('key.good'), result.warn ? 'warn' : 'good');
    const then = afterKey;
    afterKey = null;
    if (!result.warn || then) {
      setTimeout(() => {
        if ($('keyDialog').open) $('keyDialog').close();
        if (then) then();
      }, result.warn ? 2600 : 700);
    }
  }

  /* ───────── Home ───────── */

  function renderHome() {
    const all = store.artists.all();
    $('hero').hidden = all.length > 0;
    $('rosterWrap').hidden = all.length === 0;
    const list = $('roster');
    list.textContent = '';
    all.forEach((a) => {
      const s = a.sheet || {};
      const li = el('li', 'card');
      const open = el('button', 'card-main');
      open.type = 'button';
      open.setAttribute('aria-label', t('card.open', { name: a.name }));
      const pic = el('span', 'card-img');
      const img = el('img');
      img.alt = '';
      const initial = el('span', 'initial');
      pic.appendChild(img);
      pic.appendChild(initial);
      setPortrait(img, initial, a);
      const role = roleOf(a);
      const kind = el('span', 'card-kind');
      kind.appendChild(icon(role.icon));
      kind.appendChild(el('span', '', t('role.' + role.id)));
      const body = el('span', 'card-body');
      body.appendChild(el('b', '', a.name));
      body.appendChild(el('span', 'card-role', s.role || s.tagline || ''));
      const meta = el('span', 'card-meta');
      if (role.notebook) {
        // What needs attention today, seen without opening the page.
        const now = VA.notebook.todayOf(a);
        const n = now.events.length + now.tasks.length;
        if (n) meta.appendChild(el('span', 'today', t(VA.bookUI.key('card.today', role.id), { n: n })));
      }
      meta.appendChild(el('span', '', languageLabel(s.languageCode)));
      meta.appendChild(el('span', '', a.voice || autoVoice(s).voice));
      body.appendChild(meta);
      const go = el('span', 'card-go');
      go.appendChild(icon('mic'));
      go.appendChild(el('span', '', t('card.talk')));
      open.appendChild(pic);
      open.appendChild(kind);
      open.appendChild(body);
      open.appendChild(go);
      open.addEventListener('click', () => openArtist(a.id));
      li.appendChild(open);
      list.appendChild(li);
    });
    if (all.length) {
      // A last tile that invites the next character.
      const li = el('li', 'card');
      const add = el('button', 'card-add');
      add.type = 'button';
      add.appendChild(icon('plus'));
      add.appendChild(el('span', '', t('home.new')));
      add.addEventListener('click', () => openCreate());
      li.appendChild(add);
      list.appendChild(li);
    }
    refreshKeyUI();
  }

  function goHome() {
    currentId = null;
    lastCall = null;       // the note about the last call belongs to the visit that made it
    renderHome();
    show('home');
  }

  /* ───────── New character ───────── */

  const draft = { image: '', kind: '' };   // image: JPEG data URL, already made small. kind: the role picked

  const readAsDataUrl = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.readAsDataURL(file);
  });

  /** Any picture the browser can open -> a JPEG data URL no larger than IMAGE_SIDE. */
  function shrink(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth, h = img.naturalHeight;
        if (!w || !h) { reject(new Error('empty picture')); return; }
        const scale = Math.min(1, IMAGE_SIDE / Math.max(w, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#17131f';             // behind a transparent PNG
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        try { resolve(canvas.toDataURL('image/jpeg', 0.85)); } catch (e) { reject(e); }
      };
      img.onerror = () => reject(new Error('cannot open picture'));
      img.src = src;
    });
  }

  function setCreateNote(text, kind) {
    const note = $('createNote');
    note.textContent = text || '';
    note.className = 'note' + (kind ? ' ' + kind : '');
  }

  function showDraftImage() {
    const has = !!draft.image;
    $('dropPreview').hidden = !has;
    $('dropEmpty').hidden = has;
    $('btnImageChange').hidden = !has;
    $('btnImageRemove').hidden = !has;
    $('drop').classList.toggle('has', has);
    if (has) $('dropPreview').src = draft.image; else $('dropPreview').removeAttribute('src');
  }

  async function takeImage(file) {
    if (!file) return;
    try {
      draft.image = await shrink(await readAsDataUrl(file));
      setCreateNote('');
    } catch (e) {
      setCreateNote(t('create.imageBad'), 'bad');
    }
    showDraftImage();
  }

  async function takeProfileFile(file) {
    if (!file) return;
    try {
      const textIn = await file.text();
      // A binary file (PDF, Word) read as text is full of control characters.
      if (/[\u0000-\u0008\u000E-\u001F]/.test(textIn.slice(0, 4000))) throw new Error('not text');
      $('fProfile').value = textIn.replace(/^﻿/, '').trim();
      countProfile();
      setCreateNote(t('create.fileLoaded', { name: file.name }), 'good');
    } catch (e) {
      setCreateNote(t('create.fileBad'), 'bad');
    }
  }

  function countProfile() {
    const n = $('fProfile').value.length;
    const max = VA.persona.PROFILE_MAX;
    $('profileCount').textContent = n > max ? t('create.countOver', { n: n.toLocaleString(), max: max.toLocaleString() }) : n ? t('create.count', { n: n.toLocaleString() }) : '';
    $('profileCount').classList.toggle('over', n > max);
  }

  /** The roles to choose from, as buttons. Their words are marked, so they follow the language. */
  function buildRolePicker() {
    const box = $('roleOpts');
    box.textContent = '';
    VA.roles.list().forEach((role) => {
      const b = el('button', 'role-opt');
      b.type = 'button';
      b.dataset.kind = role.id;
      b.setAttribute('aria-pressed', 'false');
      const ico = el('span', 'role-ico');
      ico.appendChild(icon(role.icon));
      const name = el('b');
      name.dataset.t = 'role.' + role.id;
      const desc = el('span', 'role-desc');
      desc.dataset.t = 'role.' + role.id + '.desc';
      b.appendChild(ico);
      b.appendChild(name);
      b.appendChild(desc);
      b.addEventListener('click', () => setCreateKind(role.id));
      box.appendChild(b);
    });
  }

  /** Dress the form for a role. Every sentence that differs by role is switched here. */
  function setCreateKind(kind) {
    const role = VA.roles.get(kind);
    draft.kind = role.id;
    $('createTitle').dataset.t = roleKey('create.title', role.id);
    $('createLead').dataset.t = roleKey('create.lead', role.id);
    $('fName').dataset.tPh = roleKey('create.namePh', role.id);
    $('fProfileLabel').dataset.t = roleKey('create.profile', role.id);
    $('fProfile').dataset.tPh = roleKey('create.profilePh', role.id);
    $('btnReadLabel').dataset.t = roleKey('create.read', role.id);
    $('createFine').dataset.t = roleKey('create.fine', role.id);
    VA.i18n.apply($('viewCreate'));
    document.querySelectorAll('#roleOpts .role-opt').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === role.id)));
    setCreateNote('');
  }

  /** kind: the role to start with; the first role when it is left out. */
  function openCreate(kind) {
    draft.image = '';
    $('fName').value = '';
    $('fProfile').value = '';
    countProfile();
    showDraftImage();
    setCreateKind(kind || VA.roles.list()[0].id);
    show('create');
  }

  /** Put the picked role's sample character into the form. */
  async function fillSample() {
    const kind = draft.kind;
    const sample = VA.i18n.sample(kind, VA.i18n.lang);
    $('fName').value = sample.name;
    $('fProfile').value = sample.profile;
    countProfile();
    let image = '';
    try { image = await shrink(sample.image); } catch (e) { image = ''; }
    if (draft.kind !== kind) return;       // another role was picked while the picture loaded
    draft.image = image;
    showDraftImage();
    setCreateNote(tr('create.sampleReady', kind), 'good');
  }

  function openSample(kind) {
    openCreate(kind);
    fillSample();
  }

  function submitCreate() {
    const name = $('fName').value.trim();
    const profile = $('fProfile').value.trim();
    const role = VA.roles.get(draft.kind);
    if (role.needsInput && !draft.image && !profile) { setCreateNote(t('create.needSomething'), 'bad'); return; }
    setCreateNote('');
    startReading({ kind: role.id, image: draft.image, name: name, profile: profile, artistId: null, from: 'create' });
  }

  /* ───────── Working out the character ───────── */

  let reading = null;        // { handle, input } while Gemini is working an artist out

  function setReadStage(stage) {
    const order = ['connect', 'look', 'voice', 'done'];
    const at = order.indexOf(stage);
    [['rsConnect', 0], ['rsLook', 1], ['rsVoice', 2]].forEach((pair) => {
      const step = $(pair[0]);
      step.classList.toggle('now', pair[1] === at);
      step.classList.toggle('done', pair[1] < at);
    });
  }

  function readFailed(input, message, canRetry) {
    $('viewReading').classList.add('failed');
    $('readTitle').textContent = t('read.failed');
    $('readNote').textContent = message;
    $('readFail').hidden = false;
    $('btnReadRetry').hidden = !canRetry;
    $('btnReadManual').hidden = !canRetry;
    $('btnReadCancel').hidden = true;
    $('readSteps').hidden = true;
    reading = { handle: null, input: input };
  }

  function readErrorText(err) {
    if (err.kind === 'timeout') return t('read.timeout');
    if (err.kind === 'no_result') return t('read.noResult');
    const kind = err.kind === 'quota' ? 'quotaAtStart' : err.kind;
    const known = ['key', 'quotaAtStart', 'billing', 'access', 'unsupported', 'config', 'refused', 'network'].indexOf(kind) !== -1;
    return t('err.' + (known ? kind : 'refused'), { model: VA.agent.MODEL }) + quote(err.reason);
  }

  /** input: { kind, image, name, profile, artistId, from } */
  function startReading(input) {
    if (sess) return;
    const key = vault.get();
    if (!key) { openKey(t('key.needFirst'), true, () => startReading(input)); return; }
    // Only one reading at a time: let go of one that is still under way.
    if (reading && reading.handle) { const old = reading.handle; reading = null; old.cancel(); }

    $('viewReading').classList.remove('failed');
    $('readTitle').textContent = input.name ? t('read.titleNamed', { name: input.name }) : tr('read.title', input.kind);
    setT($('rsLookText'), input.image ? 'read.s2' : 'read.s2plain');
    $('readNote').textContent = '';
    $('readFail').hidden = true;
    $('btnReadCancel').hidden = false;
    $('readSteps').hidden = false;
    $('readImg').hidden = !input.image;
    $('readNoImg').toggleAttribute('hidden', !!input.image);
    if (input.image) $('readImg').src = input.image; else $('readImg').removeAttribute('src');
    setReadStage('connect');
    show('reading');

    // The first stage is reported while read() is still starting, before there
    // is a handle to compare with, so this reading is recognised by its own record.
    const mine = reading = { handle: null, input: input };
    const handle = mine.handle = VA.persona.read({
      apiKey: key,
      kind: input.kind,
      name: input.name,
      profile: input.profile,
      image: input.image ? input.image.slice(input.image.indexOf(',') + 1) : '',
      uiLang: VA.i18n.lang,
      onStage: (stage) => { if (reading === mine) setReadStage(stage); }
    });
    handle.promise.then((sheet) => {
      if (!reading || reading.handle !== handle) return;
      setReadStage('voice');
      // A beat on the last step, so the choice of voice is seen to happen.
      setTimeout(() => {
        if (!reading || reading.handle !== handle) return;
        reading = null;
        keepArtist(input, sheet);
      }, 900);
    }).catch((err) => {
      if (!reading || reading.handle !== handle) return;
      if (err && err.kind === 'cancelled') return;
      console.warn('[reading] failed:', err && err.kind, err && err.reason);
      readFailed(input, readErrorText(err || {}), true);
      if (err && err.kind === 'key') openKey(readErrorText(err), true, () => startReading(input));
    });
  }

  function leaveReading() {
    const r = reading;
    reading = null;
    if (r && r.handle) r.handle.cancel();
    if (r && r.input.artistId && store.artists.get(r.input.artistId)) openArtist(r.input.artistId);
    else show('create');
  }

  /** Store the character that was worked out (a new one, or an existing one read again). */
  function keepArtist(input, sheet, thenEdit) {
    const now = Date.now();
    const existing = input.artistId ? store.artists.get(input.artistId) : null;
    const artist = existing || { id: store.artists.newId(), kind: VA.roles.get(input.kind).id, createdAt: now, memories: [], calls: 0, voice: '' };
    artist.name = sheet.name || tr('artist.unnamed', artist.kind);
    sheet.name = artist.name;
    artist.image = input.image || '';
    artist.profile = input.profile || '';
    artist.sheet = sheet;
    artist.updatedAt = now;
    if (!store.artists.save(artist)) {
      readFailed(input, t('toast.storageFull'), false);
      show('reading');
      return;
    }
    lastCall = null;
    openArtist(artist.id);
    if (thenEdit) openEdit(); else toast(t('toast.meet', { name: artist.name }));
  }

  /* ───────── One artist ───────── */

  let lastCall = null;       // { artistId, reason, message, seconds, remembered, lines, name }

  function openArtist(id) {
    currentId = id;
    if (!renderArtist()) return;
    show('artist');
  }

  function fillChips(list, items, cls) {
    list.textContent = '';
    items.filter(Boolean).forEach((text) => list.appendChild(el('li', cls || '', text)));
  }

  function showSection(id, on) {
    $(id).hidden = !on;
  }

  function renderVoice(artist) {
    const s = artist.sheet;
    const auto = autoVoice(s);
    const name = artist.voice || auto.voice;
    const voice = VA.voices.byName(name) || VA.voices.byName(SAFE_VOICE);
    $('aVoiceName').textContent = voice.name;
    $('aVoiceWord').textContent = '· ' + t('word.' + voice.word);
    $('aVoiceWhy').textContent = artist.voice
      ? t('artist.voiceMine')
      : t('artist.voiceAuto', { who: t('who.' + auto.gender + '.' + auto.band), style: t('style.' + auto.style) });

    const select = $('aVoice');
    select.textContent = '';
    const first = el('option', '', t('artist.voiceAutoOpt', { voice: auto.voice }));
    first.value = '';
    select.appendChild(first);
    [['female', 'artist.voiceFemale'], ['male', 'artist.voiceMale']].forEach((pair) => {
      const group = document.createElement('optgroup');
      group.label = t(pair[1]);
      VA.voices.list.filter((v) => v.gender === pair[0]).forEach((v) => {
        const option = el('option', '', voiceLabel(v));
        option.value = v.name;
        group.appendChild(option);
      });
      select.appendChild(group);
    });
    select.value = artist.voice || '';
  }

  function renderMemories(artist) {
    const list = $('aMemories');
    const items = artist.memories || [];
    $('aMemoryTitle').textContent = t('artist.memoryTitle', { name: artist.name });
    $('aMemoryEmpty').textContent = t('artist.memoryEmpty', { name: artist.name });
    $('aMemoryEmpty').hidden = items.length > 0;
    list.textContent = '';
    items.forEach((m, index) => {
      const li = el('li');
      li.appendChild(el('span', '', m.text));
      const forget = el('button', 'btn quiet icon');
      forget.type = 'button';
      forget.setAttribute('aria-label', t('artist.forget'));
      forget.title = t('artist.forget');
      forget.appendChild(icon('x'));
      forget.addEventListener('click', () => {
        const fresh = store.artists.get(artist.id);
        if (!fresh) return;
        fresh.memories = (fresh.memories || []).filter((x, i) => i !== index);
        if (store.artists.save(fresh)) { toast(t('toast.forgot')); renderArtist(); }
      });
      li.appendChild(forget);
      list.appendChild(li);
    });
  }

  function durationText(seconds) {
    return seconds >= 60 ? t('after.min', { n: Math.round(seconds / 60) }) : t('after.sec', { n: seconds });
  }

  function renderAfter(artist) {
    const c = lastCall && lastCall.artistId === artist.id ? lastCall : null;
    $('afterCall').hidden = !c;
    if (!c) return;
    const bad = c.reason === 'error';
    $('afterCall').classList.toggle('bad', bad);
    const heard = c.lines.length > 0;
    $('afterTitle').textContent = bad && !heard ? t('after.notStarted', { name: artist.name })
      : bad ? t('after.cutShort', { name: artist.name, time: durationText(c.seconds) })
        : c.seconds < 1 ? t('after.ended', { name: artist.name })
          : t('after.title', { name: artist.name, time: durationText(c.seconds) });
    const notes = [];
    if (bad) notes.push(c.message);
    if (c.reason === 'time') notes.push(t('after.timeUp', { n: VA.agent.MAX_MINUTES }));
    if (c.remembered === 1) notes.push(t('after.remembered1', { name: artist.name }));
    if (c.remembered > 1) notes.push(t('after.remembered', { name: artist.name, n: c.remembered }));
    // What went into the notebook during the call: "2 schedule entries, 1 to-do", in the role's own words.
    const bk = (key) => VA.bookUI.key(key, roleOf(artist).id);
    const added = c.added || {};
    const counts = ['event', 'task', 'note'].filter((k) => added[k] > 0)
      .map((k) => (added[k] === 1 ? t(bk('count.' + k + '1')) : t(bk('count.' + k), { n: added[k] })));
    if (counts.length) notes.push(t(bk('after.noted'), { list: counts.join(', ') }));
    if (c.changes > 0) notes.push(t(bk('after.changes'), { n: c.changes }));
    $('afterNote').textContent = notes.join(' ');
    $('afterNote').hidden = !notes.length;
    $('btnSaveTalk').hidden = !c.lines.length;
  }

  /** Paints the open character's page. False when that character no longer exists. */
  function renderArtist() {
    const artist = currentId ? store.artists.get(currentId) : null;
    if (!artist) { goHome(); return false; }
    const s = artist.sheet;
    const role = roleOf(artist);
    // A role with a notebook shows it first, with what is remembered right under it.
    $('viewArtist').classList.toggle('has-book', !!role.notebook);
    $('book').hidden = !role.notebook;
    $('btnBookSave').hidden = !role.notebook;
    if (role.notebook) VA.bookUI.render(artist);
    $('sheet').insertBefore($('secMemory'), role.notebook ? $('secVoice') : $('sheetActions'));
    setT($('aStoryTitle'), roleKey('artist.story', role.id));
    setT($('aTopicsTitle'), roleKey('artist.topics', role.id));
    setPortrait($('aImg'), $('aInitial'), artist);
    $('btnTalkLabel').textContent = t('artist.talk', { name: artist.name });
    $('aRole').textContent = s.role;
    $('aRole').hidden = !s.role;
    $('aName').textContent = artist.name;
    $('aTagline').textContent = s.tagline;
    $('aTagline').hidden = !s.tagline;
    fillChips($('aChips'), [
      languageLabel(s.languageCode),
      s.gender === 'other' ? '' : t('gender.' + s.gender),
      s.manual && !s.ageYears ? '' : ageLabel(s)
    ]);
    const notice = s.manual ? t('artist.manual')
      : s.nameSource === 'invented' ? t('artist.nameInvented')
        : artist.image && !s.sawPicture ? t('artist.noPicture') : '';
    $('aNotice').textContent = notice;
    $('aNotice').hidden = !notice;

    renderVoice(artist);
    $('aLangNote').textContent = s.languageSupported ? '' : t('artist.langUnlisted', { language: languageLabel(s.languageCode), name: artist.name });
    $('aLangNote').hidden = !!s.languageSupported;
    fillChips($('aPersonality'), s.personality);
    showSection('secPersonality', s.personality.length > 0);
    $('aTalks').textContent = s.speakingStyle;
    showSection('secTalks', !!s.speakingStyle);
    $('aOwn').textContent = s.ownWords;
    $('aOwn').hidden = !s.ownWords;
    $('aGreeting').textContent = s.greeting;
    $('aGreetingWrap').hidden = !s.greeting;
    showSection('secOwn', !!(s.ownWords || s.greeting));
    $('aStory').textContent = s.backstory;
    showSection('secStory', !!s.backstory);
    fillChips($('aTopics'), s.topics);
    showSection('secTopics', s.topics.length > 0);
    $('aLook').textContent = s.look;
    showSection('secLook', !!s.look);
    renderMemories(artist);
    renderAfter(artist);
    return true;
  }

  function changeVoice() {
    const artist = store.artists.get(currentId);
    if (!artist) return;
    artist.voice = $('aVoice').value;
    artist.updatedAt = Date.now();
    if (!store.artists.save(artist)) { toast(t('toast.storageFull'), true); return; }
    renderArtist();
    toast(t('toast.voice', { voice: artist.voice || autoVoice(artist.sheet).voice }));
  }

  async function deleteArtist() {
    const artist = store.artists.get(currentId);
    if (!artist) return;
    const yes = await confirmBox(t('artist.deleteAsk', { name: artist.name }), t('artist.deleteBody', { name: artist.name }), t('artist.deleteYes'));
    if (!yes) return;
    store.artists.remove(artist.id);
    if (lastCall && lastCall.artistId === artist.id) lastCall = null;
    toast(t('toast.deleted', { name: artist.name }));
    goHome();
  }

  async function rereadArtist() {
    const artist = store.artists.get(currentId);
    if (!artist) return;
    const yes = await confirmBox(t('artist.rereadAsk'), t('artist.rereadBody'), t('artist.rereadYes'));
    if (!yes) return;
    // The name stays as it is unless Gemini invented it the first time.
    const keepName = artist.sheet.nameSource === 'invented' ? '' : artist.name;
    startReading({ kind: roleOf(artist).id, image: artist.image, name: keepName, profile: artist.profile, artistId: artist.id, from: 'artist' });
  }

  function saveTalk() {
    const c = lastCall;
    if (!c || !c.lines.length) return;
    ui.saveText(ui.slug(c.name, 'character') + '-conversation.txt', c.lines);
  }

  /* ───────── Editing ───────── */

  function fillEditSelects(s) {
    const style = $('eStyle');
    style.textContent = '';
    VA.voices.styles.forEach((name) => {
      const option = el('option', '', t('style.' + name));
      option.value = name;
      style.appendChild(option);
    });
    const lang = $('eLang');
    lang.textContent = '';
    const codes = VA.persona.languages.slice();
    if (codes.indexOf(s.languageCode) === -1) codes.unshift(s.languageCode);
    codes.map((code) => ({ code: code, label: languageLabel(code) }))
      .sort((a, b) => a.label.localeCompare(b.label, VA.i18n.lang))
      .forEach((item) => {
        const option = el('option', '', item.label);
        option.value = item.code;
        lang.appendChild(option);
      });
  }

  function openEdit() {
    const artist = store.artists.get(currentId);
    if (!artist) return;
    const s = artist.sheet;
    const kind = roleOf(artist).id;
    fillEditSelects(s);
    $('editTitle').textContent = t('edit.title', { name: artist.name });
    setT($('eRoleLabel'), roleKey('edit.role', kind));
    setT($('eStoryLabel'), roleKey('edit.story', kind));
    setT($('eTopicsLabel'), roleKey('edit.topics', kind));
    $('eName').value = artist.name;
    $('eRole').value = s.role;
    $('eTagline').value = s.tagline;
    $('eGender').value = s.gender;
    $('eAge').value = s.ageYears || '';
    $('eStyle').value = s.voiceStyle;
    $('eLang').value = s.languageCode;
    $('ePersonality').value = s.personality.join(', ');
    $('eTalks').value = s.speakingStyle;
    $('eOwn').value = s.ownWords;
    $('eGreeting').value = s.greeting;
    $('eStory').value = s.backstory;
    $('eTopics').value = s.topics.join(', ');
    $('eProfile').value = artist.profile || '';
    $('editNote').textContent = '';
    if (!$('editDialog').open) $('editDialog').showModal();
    $('editDialog').scrollTop = 0;
  }

  function saveEdit() {
    const artist = store.artists.get(currentId);
    if (!artist) { $('editDialog').close(); return; }
    const name = $('eName').value.trim();
    if (!name) { $('editNote').textContent = t('edit.needName'); $('editNote').className = 'note bad'; $('eName').focus(); return; }
    const old = artist.sheet;
    const gender = $('eGender').value;
    const next = VA.persona.sheet({
      name: name,
      gender: gender,
      voice_leaning: gender === 'male' ? 'masculine' : gender === 'female' ? 'feminine' : old.leaning,
      age_years: $('eAge').value,
      age_group: old.ageGroup,
      language_code: $('eLang').value,
      voice_style: $('eStyle').value,
      role: $('eRole').value,
      tagline: $('eTagline').value,
      personality: $('ePersonality').value,
      backstory: $('eStory').value,
      topics: $('eTopics').value,
      speaking_style: $('eTalks').value,
      look: old.look,
      saw_picture: old.sawPicture,
      own_words: $('eOwn').value,
      greeting: $('eGreeting').value,
      catchphrases: old.catchphrases
    }, { name: name, uiLang: old.uiLang });
    next.nameSource = 'given';
    next.readAt = old.readAt;
    next.model = old.model;
    // Still "filled in by hand" only while there is nothing to go on.
    next.manual = !!old.manual && !(next.role || next.speakingStyle || next.personality.length || next.ownWords);
    artist.name = name;
    artist.sheet = next;
    artist.profile = $('eProfile').value.trim();
    artist.updatedAt = Date.now();
    if (!store.artists.save(artist)) { $('editNote').textContent = t('toast.storageFull'); $('editNote').className = 'note bad'; return; }
    $('editDialog').close();
    renderArtist();
    toast(t('toast.saved'));
  }

  /* ───────── Session clock ───────── */

  class SessionClock {
    /**
     * @param {number} totalMs
     * @param {{tick?:Function, warn?:Function, closing?:Function, end?:Function}} on
     * @param {{warnMs:number, closingMs:number}} marks
     */
    constructor(totalMs, on, marks) {
      this.total = totalMs;
      this.on = on || {};
      this.warnMs = marks.warnMs;
      this.closingMs = marks.closingMs;
      this.startedAt = 0;
      this.timer = null;
      this.fired = {};
    }
    /** Wall-clock based, so a throttled background tab still ends on time. */
    get remaining() {
      return this.startedAt ? Math.max(0, this.total - (Date.now() - this.startedAt)) : this.total;
    }
    get elapsed() {
      return this.startedAt ? Math.min(this.total, Date.now() - this.startedAt) : 0;
    }
    start() {
      if (this.timer !== null) return;
      this.startedAt = Date.now();
      this.timer = setInterval(() => this.tick(), 250);
      this.tick();
    }
    tick() {
      const left = this.remaining;
      this._emit('tick', left);
      if (left <= this.warnMs) this._once('warn', left);
      if (left <= this.closingMs) this._once('closing', left);
      if (left <= 0) { this.stop(); this._once('end', 0); }
    }
    stop() {
      if (this.timer !== null) clearInterval(this.timer);
      this.timer = null;
    }
    _once(name, left) {
      if (this.fired[name]) return;
      this.fired[name] = true;
      this._emit(name, left);
    }
    _emit(name, left) {
      const fn = this.on[name];
      if (fn) { try { fn(left); } catch (e) { console.error('[clock] ' + name + ' failed', e); } }
    }
  }
  VA.SessionClock = SessionClock;

  const clockText = (ms) => {
    const sec = Math.floor(ms / 1000);
    return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
  };
  const spoken = (N, ms) => (ms >= 90000 ? N.minutes(Math.round(ms / 60000)) : N.seconds(Math.round(ms / 1000)));

  /* ───────── Transcript ───────── */

  const log = (() => {
    const list = $('log');
    let names = { you: 'You', agent: 'Artist', note: 'Note' };
    let userEl = null, userText = '', userBarge = false;
    let agentEl = null, agentText = '', agentStart = 0;
    const nearBottom = () => list.scrollHeight - list.scrollTop - list.clientHeight < 90;
    const stick = (was) => { if (was) list.scrollTop = list.scrollHeight; };

    function bubble(kind, who) {
      const node = el('div', 'msg ' + kind);
      node.dataset.who = who;
      node.appendChild(el('div', 'who', who));
      node.appendChild(el('div', 'txt'));
      return node;
    }
    const closeUser = () => {
      if (userEl && !userText.trim()) userEl.remove();
      userEl = null; userText = '';
    };
    const closeAgent = () => {
      if (agentEl && !agentText.trim()) agentEl.remove();
      agentEl = null; agentText = '';
    };

    return {
      begin(n) { names = n; list.textContent = ''; userEl = agentEl = null; userText = agentText = ''; },
      /** Google's transcript of the user. Interim text replaces itself; final text adds up. */
      user(text, interim) {
        const was = nearBottom();
        if (!userEl) {
          userEl = bubble('user', names.you);
          userText = '';
          // The transcript of a question often arrives after the answer has
          // begun. Speech well into an answer is the user cutting in.
          userBarge = !!agentEl && Date.now() - agentStart >= 2500;
          if (agentEl && !userBarge) list.insertBefore(userEl, agentEl);
          else list.appendChild(userEl);
        }
        if (!interim) userText += text;
        userEl.lastChild.textContent = interim ? userText + text : userText;
        stick(was);
      },
      /** A piece of the artist's turn. Returns the turn so far. */
      agent(text) {
        const was = nearBottom();
        if (!agentEl) {
          agentEl = bubble('agent', names.agent);
          agentText = '';
          agentStart = Date.now();
          userBarge = false;
          list.appendChild(agentEl);
        }
        agentText += text;
        agentEl.lastChild.textContent = agentText;
        stick(was);
        return agentText;
      },
      /** The artist's turn ended (finished or cut off). */
      closeTurn() {
        closeAgent();
        if (!userBarge) closeUser();
      },
      typed(text) {
        closeUser();
        const node = bubble('user', names.you);
        node.lastChild.textContent = text;
        list.appendChild(node);
        list.scrollTop = list.scrollHeight;
      },
      sys(text, bad) {
        const was = nearBottom();
        const node = el('div', 'sys' + (bad ? ' bad' : ''), text);
        node.dataset.who = names.note;
        list.appendChild(node);
        stick(was);
      },
      /** The conversation as text lines. talkOnly leaves out the app's own notes. */
      /** The transcript as lines. userLabel replaces the on-screen "You" where the reader is the character itself. */
      lines(limit, talkOnly, userLabel) {
        const out = [];
        Array.prototype.forEach.call(list.children, (node) => {
          const talk = node.classList.contains('msg');
          if (talkOnly && !talk) return;
          const text = (talk ? node.lastChild.textContent : node.textContent).trim();
          const who = userLabel && node.classList.contains('user') ? userLabel : node.dataset.who;
          if (text) out.push(who + ': ' + text);
        });
        return limit ? out.slice(-limit) : out;
      }
    };
  })();

  /**
   * The end of a long text, starting at a whole word. Uses the browser's word
   * segmenter, so it also works for languages written without spaces (Thai,
   * Japanese, Chinese), where cutting by character would split a word.
   */
  function tailOf(text, max) {
    if (text.length <= max) return text;
    let out = '';
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      const pieces = Array.from(new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text.slice(-(max + 60))), (p) => p.segment);
      pieces.shift();   // the first piece may itself be cut in half
      while (pieces.length && out.length + pieces[pieces.length - 1].length <= max) out = pieces.pop() + out;
    } else {
      out = text.slice(-max).replace(/^\S*\s/, '');
    }
    return '…' + out.replace(/^\s+/, '');
  }

  /** The artist's latest words under the picture. Shows the tail of a long turn. */
  function setCaption(text) {
    $('caption').textContent = tailOf(text, 200);
  }

  /* ───────── What the artist is told ───────── */

  function clockNow(locale) {
    const now = new Date();
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const read = (loc) => ({
      date: now.toLocaleDateString(loc, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
      time: now.toLocaleTimeString(loc, { hour: 'numeric', minute: '2-digit' }),
      zone: zone
    });
    try { return read(locale); } catch (e) { return read('en-US'); }
  }

  function buildInstruction(s, lostContext) {
    const agent = s.agent, N = agent.N;
    const style = N.style.slice();
    style.push(agent.respondIn);
    const notes = [N.appHeading, N.aboutNotes, N.callLength(spoken(N, s.sessionMs))];
    const now = clockNow(N.dateLocale);
    const context = N.contextHeading + '\n' + N.context(now.date, now.time, now.zone);
    // The persona is written afresh for every connection, so that what was
    // saved during the call (a memory, a notebook entry) is in it after a reconnect.
    const persona = typeof agent.persona === 'function' ? agent.persona() : agent.persona;
    const parts = [String(persona || '').trim(), style.join('\n'), notes.join('\n'), context];
    if (lostContext) {
      // The session could not be resumed, so the model starts blank: hand it
      // the recent conversation or the character greets the user all over again.
      const recap = log.lines(14, true, N.recapThem).join('\n');
      parts.push(N.recapHeading + '\n' +
        (s.clock ? N.remaining(spoken(N, Math.max(1000, s.clock.remaining))) + '\n' : '') + recap);
    }
    return parts.filter(Boolean).join('\n\n');
  }

  function toolDeclarations(agent) {
    return (agent.tools || []).map((tool) => {
      const d = { name: tool.name, description: tool.description };
      if (tool.parameters) d.parameters = tool.parameters;
      if (tool.fast) d.behavior = 'BLOCKING';
      return d;
    });
  }

  /**
   * Setups to try, plainest last: { model, voice, languageCode }. The voice
   * was matched to the artist, so the language code is given up before the
   * voice (the instruction itself still keeps the artist in their language);
   * only then does the voice step down to Zephyr. Then the same again on the
   * fallback model. The tools are never dropped.
   */
  function buildLadder(agent) {
    const voice = agent.voice || SAFE_VOICE;
    const lang = agent.language || '';
    const steps = [{ voice: voice, languageCode: lang }];
    if (lang) steps.push({ voice: voice, languageCode: '' });
    if (voice !== SAFE_VOICE) {
      if (lang) steps.push({ voice: SAFE_VOICE, languageCode: lang });
      steps.push({ voice: SAFE_VOICE, languageCode: '' });
    }
    const models = [agent.model];
    if (agent.fallbackModel && agent.fallbackModel !== agent.model) models.push(agent.fallbackModel);
    const rungs = [];
    models.forEach((model) => steps.forEach((v) => rungs.push({ model: model, voice: v.voice, languageCode: v.languageCode })));
    return rungs;
  }

  /** The setup message for a connection. Called again on every reconnect. */
  function buildSetup(s, ctx) {
    const rung = s.ladder[s.rung];
    const speech = { voiceConfig: { prebuiltVoiceConfig: { voiceName: rung.voice } } };
    if (rung.languageCode) speech.languageCode = rung.languageCode;
    const setup = {
      model: 'models/' + rung.model,
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: speech },
      systemInstruction: { parts: [{ text: buildInstruction(s, ctx.isReconnect && !ctx.handle) }] },
      realtimeInputConfig: { automaticActivityDetection: { silenceDurationMs: Number(s.agent.silenceMs) || 600 } },
      sessionResumption: ctx.handle ? { handle: ctx.handle } : {},
      // Every turn re-reads the conversation so far. This keeps a long call
      // inside the free tier's tokens-per-minute allowance.
      contextWindowCompression: { triggerTokens: 25600, slidingWindow: { targetTokens: 12800 } },
      inputAudioTranscription: {},
      outputAudioTranscription: {}
    };
    const tools = toolDeclarations(s.agent);
    if (tools.length) setup.tools = [{ functionDeclarations: tools }];
    return setup;
  }

  /* ───────── The call ───────── */

  let sess = null;           // the call in progress
  let level = 0;
  let shown = '';

  function renderCall() {
    const s = sess;
    if (!s) return;
    const name = s.agent.name;
    let state, status, hint = '';
    if (s.conn !== 'open') {
      state = 'connecting';
      status = s.everOpen ? t('call.reconnecting') : t('call.connecting');
    } else if (s.audio.playing) {
      state = 'speaking';
      status = t('call.speaking', { name: name });
      hint = s.timeUp ? '' : t('call.hintSpeaking', { name: name });
    } else if (s.timeUp) {
      state = 'thinking';
      status = t('call.timeUp');
    } else if (s.waiting) {
      state = 'thinking';
      status = s.toolsRunning ? t('call.working') : t('call.thinking');
    } else if (s.muted) {
      state = 'muted';
      status = t('call.muted');
      hint = t('call.hintMuted');
    } else {
      state = 'listening';
      status = t('call.listening');
      hint = t('call.hintListening');
    }
    const view = [state, status, hint, s.muted].join('|');
    if (view === shown) return;
    shown = view;
    app.dataset.state = state;
    $('status').textContent = status;
    $('hint').textContent = hint;
    $('btnMuteLabel').textContent = s.muted ? t('call.unmute') : t('call.mute');
    $('btnMute').setAttribute('aria-pressed', String(s.muted));
  }

  /** Drives the ring around the picture from the loudness of whoever is talking. */
  function frame() {
    const s = sess;
    if (!s) return;
    let target = 0;
    if (s.audio.playing) target = Math.min(1, s.audio.outLevel * 5);
    else if (!s.muted && s.micOpen) target = Math.min(1, s.audio.micLevel * 6);
    level += (target - level) * 0.3;
    app.style.setProperty('--level', level.toFixed(3));
    s.raf = requestAnimationFrame(frame);
  }

  function setWaiting(on) {
    const s = sess;
    if (!s) return;
    clearTimeout(s.waitTimer);
    s.waiting = on;
    // Never leave the screen "thinking" forever if no answer comes.
    if (on) s.waitTimer = setTimeout(() => { if (sess === s) { s.waiting = false; renderCall(); } }, 12000);
    renderCall();
  }

  /** Every 30 ms of microphone audio. */
  function onMic(pcm, rms) {
    const s = sess;
    if (!s || s.finished) return;
    const now = Date.now();
    if (!s.muted && rms > 0.03) {
      s.loud++;
      s.lastLoud = now;
    } else if (now - s.lastLoud > 800) {
      // A stretch of speech followed by silence: the user just finished a sentence.
      if (s.loud > 8 && !s.turnOpen && s.conn === 'open' && !s.timeUp) setWaiting(true);
      s.loud = 0;
    }
    if (s.micOpen && !s.muted) s.live.sendAudio(VA.bufferToBase64(pcm), s.audio.micRate);
  }

  /* Notes from the app to the artist ("two minutes left"). They wait for a quiet
     moment so they do not cut the artist off mid-sentence, up to a deadline. */
  function queueNotice(text, withinMs) {
    const s = sess;
    if (s) s.notices.push({ text: NOTE + ' ' + text, due: Date.now() + withinMs });
  }

  function pumpNotices() {
    const s = sess;
    if (!s || !s.notices.length || s.conn !== 'open') return;
    const note = s.notices[0];
    const quiet = !s.audio.playing && !s.turnOpen && Date.now() - s.lastLoud > 900;
    if (!quiet && Date.now() < note.due) return;
    s.notices.shift();
    s.live.sendText(note.text);
  }

  /**
   * Something was written down during the call: show it on the call screen for
   * a moment, keep it in the transcript, and count it for the note after the call.
   * verb: added | done | changed | removed. kind: event | task | note | fact.
   */
  function showNoted(s, verb, kind, item) {
    const label = t(VA.bookUI.key('noted.' + verb + '.' + kind, s.agent.kind));
    const what = kind === 'fact' ? String(item) : VA.bookUI.describe(kind, item, s.agent.kind);
    if (verb === 'added' && kind !== 'fact') s.added[kind] = (s.added[kind] || 0) + 1;
    else if (kind !== 'fact') s.changes++;
    log.sys(label + ': ' + what);
    const list = $('noted');
    const li = el('li');
    li.appendChild(icon('check'));
    li.appendChild(el('span', '', label + ' · ' + what));
    list.appendChild(li);
    while (list.children.length > 3) list.firstChild.remove();
    setTimeout(() => li.remove(), NOTED_MS);
  }

  /** Keep one lasting fact about the user with this character. Returns 'saved', 'known' (it was there already) or 'failed' (it could not be stored). */
  function rememberFact(s, fact) {
    const artist = store.artists.get(s.artistId);
    if (!artist) return 'failed';
    const norm = (x) => String(x).toLowerCase().replace(/\s+/g, ' ').trim();
    const list = Array.isArray(artist.memories) ? artist.memories : [];
    if (list.some((m) => norm(m.text) === norm(fact))) return 'known';
    list.push({ text: fact, at: Date.now() });
    while (list.length > VA.persona.MEMORY_MAX) list.shift();
    artist.memories = list;
    if (!store.artists.save(artist)) return 'failed';
    s.newFacts++;
    showNoted(s, 'added', 'fact', fact);
    return 'saved';
  }

  // What a character may do with the notebook during a call (the names are those of VA.notebook).
  const BOOK_OPS = ['addNote', 'addTask', 'completeTask', 'addEvent', 'changeEvent', 'removeEvent', 'drop', 'agenda', 'search'];

  /**
   * One notebook operation for the character on the call. It works on the
   * stored record, and what it changed is on disk before the character is told
   * it was saved. Returns the notebook's own result (see notebook.js).
   */
  function bookOp(s, op, a, b) {
    const artist = store.artists.get(s.artistId);
    if (!artist || BOOK_OPS.indexOf(op) === -1) return { ok: false, why: 'other' };
    const r = VA.notebook[op](artist, a, b) || { ok: false, why: 'other' };
    if (r.ok && r.changed) {
      artist.updatedAt = Date.now();
      if (!store.artists.save(artist)) return { ok: false, why: 'storage' };
      showNoted(s, r.verb, r.kind, r.item);
      // An entry made for a few minutes from now was just talked about: no reminder for it.
      if (r.kind === 'event') checkSoon(s, true);
    }
    return r;
  }

  /**
   * Mention a schedule entry that starts within SOON_MIN minutes, once. With
   * quiet set, entries inside that window are only marked as mentioned: at the
   * start of a call the greeting has just covered the day.
   */
  function checkSoon(s, quiet) {
    const N = s.agent.N;
    if (!N.eventSoon || s.finished) return;
    const artist = store.artists.get(s.artistId);
    if (!artist) return;
    const book = VA.notebook;
    const now = new Date();
    const minuteNow = now.getHours() * 60 + now.getMinutes();
    book.todayOf(artist).events.forEach((e) => {
      if (!e.time) return;
      const mins = book.minutes(e.time) - minuteNow;
      const mark = e.id + '@' + e.time;
      if (mins < 0 || mins > SOON_MIN || s.reminded[mark]) return;
      s.reminded[mark] = true;
      if (quiet || s.ending || s.timeUp) return;
      queueNotice(N.eventSoon(e.title, e.time, Math.max(1, mins)), 20000);
      log.sys(t('call.reminded', { text: e.time + ' ' + e.title }));
    });
  }

  async function runTool(s, fc, gen) {
    const live = s.live;
    const tool = (s.agent.tools || []).find((x) => x.name === fc.name);
    const ctx = {
      endCall() {
        s.ending = true;
        // If the goodbye turn never completes cleanly, close anyway.
        clearTimeout(s.endTimer);
        s.endTimer = setTimeout(() => { if (sess === s) finish(s.timeUp ? 'time' : 'goodbye'); }, 12000);
      },
      remember: (fact) => rememberFact(s, fact),
      book: (op, a, b) => bookOp(s, op, a, b),
      note(text) { log.sys(String(text)); },
      say(text) { queueNotice(String(text), 8000); }
    };
    let response;
    s.toolsRunning++;
    setWaiting(true);
    try {
      const result = tool ? await tool.run(fc.args || {}, ctx) : { error: s.agent.N.noSuchTool(fc.name) };
      response = result && typeof result === 'object' ? result : { result: result };
    } catch (e) {
      console.error('[artist] tool ' + fc.name + ' failed', e);
      response = { error: s.agent.N.toolFailed };
    }
    if (sess !== s || s.live !== live || s.finished) return;   // the call ended while the tool ran
    s.toolsRunning = Math.max(0, s.toolsRunning - 1);
    if (s.cancelled.delete(fc.id)) { renderCall(); return; }    // the user moved on before it finished
    live.sendToolResponse([{ id: fc.id, name: fc.name, response: response }], gen);
    renderCall();
  }

  function connect(s) {
    const live = new VA.LiveSession({
      apiKey: s.key,
      buildSetup: (ctx) => buildSetup(s, ctx),
      on: {
        state: (e) => { if (stale()) return; s.conn = e.state; renderCall(); },
        ready: (e) => {
          if (stale()) return;
          s.conn = 'open';
          if (!s.everOpen) {
            s.everOpen = true;
            s.startedAt = Date.now();
            s.clock.start();
            live.sendText(NOTE + ' ' + s.agent.greeting);
            setWaiting(true);
          } else if (!e.resumed) {
            // A fresh session with a recap in its instruction (see buildInstruction).
            log.sys(t('call.reconnected'));
            live.sendText(NOTE + ' ' + s.agent.N.reconnected);
          }
          renderCall();
        },
        audio: (b64) => {
          if (stale()) return;
          if (!s.heardAgent) { s.heardAgent = true; announceRung(s); }
          s.turnOpen = true;
          if (s.timeUp && Date.now() - s.timeUpAt > 600) s.goodbyeAudio = true;
          if (s.waiting) setWaiting(false);
          s.audio.play(b64);
        },
        input: (e) => { if (!stale() && !s.timeUp) log.user(e.text, e.interim); },
        output: (text) => { if (stale()) return; s.turnOpen = true; setCaption(log.agent(text)); },
        interrupted: () => {
          if (stale()) return;
          s.audio.flush();          // the user cut in: drop what is still queued
          s.turnOpen = false;
          log.closeTurn();
          setCaption('');
          renderCall();
        },
        turnComplete: () => {
          if (stale()) return;
          s.turnOpen = false;
          setWaiting(false);
          log.closeTurn();
          if (s.ending || (s.timeUp && s.goodbyeAudio)) armEnd(s);
        },
        toolCall: (e) => { if (!stale()) e.calls.forEach((fc) => runTool(s, fc, e.gen)); },
        toolCancel: (ids) => { if (!stale()) ids.forEach((id) => s.cancelled.add(id)); },
        error: (e) => { if (!stale()) onError(s, e); }
      }
    });
    const stale = () => sess !== s || s.live !== live || s.finished;
    s.live = live;
    s.conn = 'connecting';
    renderCall();
    live.connect();
  }

  /** Google accepted a plainer setup than the one chosen: say so. */
  function announceRung(s) {
    if (s.rung === 0 || !s.refused) return;
    const now = s.ladder[s.rung], first = s.ladder[0];
    const parts = [];
    if (now.model !== first.model) parts.push(now.model);
    parts.push(t('call.voiceWord', { voice: now.voice }) + (now.languageCode ? ' (' + now.languageCode + ')' : ''));
    const text = t('call.steppedDown', { what: parts.join(', ') }) + quote(s.refused.reason);
    log.sys(text);
    if (now.voice !== first.voice || now.model !== first.model) toast(text, true);
  }

  /**
   * Which rung to try after a refusal that came before the artist ever spoke
   * (so nothing was lost), or -1 when there is nothing plainer left.
   *  - About a setting (config, unsupported): the next rung.
   *  - About the model itself (not found, or a quota, billing or access
   *    refusal with no audio exchanged): no voice setting helps, so skip to
   *    the first rung of the next model.
   */
  function nextRung(s, e) {
    if (s.heardAgent) return -1;
    const modelMissing = /is not found for API version|models\/\S+ is not (found|supported)/i.test(e.reason || '');
    const aboutModel = modelMissing || e.kind === 'quota' || e.kind === 'billing' || e.kind === 'access';
    const aboutSetting = !modelMissing && (e.kind === 'config' || e.kind === 'unsupported');
    if (!aboutModel && !aboutSetting) return -1;
    const model = s.ladder[s.rung].model;
    for (let i = s.rung + 1; i < s.ladder.length; i++) {
      if (aboutSetting || s.ladder[i].model !== model) return i;
    }
    return -1;
  }

  function onError(s, e) {
    const next = nextRung(s, e);
    if (next !== -1) {
      s.refused = s.refused || e;   // the first refusal is the one about what was actually chosen
      s.rung = next;
      connect(s);
      return;
    }
    // Nothing plainer is left. If rungs were tried, report the first refusal:
    // it is about the settings the artist was meant to have.
    const first = !s.heardAgent && s.refused ? s.refused : e;
    const kind = first.kind === 'quota' && !s.heardAgent ? 'quotaAtStart' : first.kind;
    const known = ['key', 'quotaAtStart', 'quota', 'billing', 'access', 'unsupported', 'config', 'refused', 'network'].indexOf(kind) !== -1;
    const message = t('err.' + (known ? kind : 'refused'), { model: s.agent.model }) + quote(first.reason);
    finish('error', message);
    if (first.kind === 'key') openKey(message, true);
  }

  /** The goodbye is under way: close once the artist's voice has actually finished playing. */
  function armEnd(s) {
    if (s.endPoll) return;
    let quiet = 0;
    s.endPoll = setInterval(() => {
      if (sess !== s) { clearInterval(s.endPoll); return; }
      quiet = s.audio.playing ? 0 : quiet + 1;
      if (quiet >= 2) finish(s.timeUp ? 'time' : 'goodbye');
    }, 250);
  }

  function onTimeUp(s) {
    s.timeUp = true;
    s.timeUpAt = Date.now();
    s.micOpen = false;
    s.notices = [];
    s.live.sendAudioStreamEnd();
    $('sayInput').disabled = true;
    if (!s.ending) s.live.sendText(NOTE + ' ' + s.agent.N.timeUp);
    s.hardStop = setTimeout(() => { if (sess === s) finish('time'); }, GOODBYE_GRACE_MS);
    renderCall();
  }

  function stopSession(s) {
    s.finished = true;
    clearTimeout(s.waitTimer);
    clearTimeout(s.endTimer);
    clearTimeout(s.hardStop);
    clearInterval(s.endPoll);
    clearInterval(s.pump);
    clearInterval(s.soon);
    cancelAnimationFrame(s.raf);
    if (s.clock) s.clock.stop();
    // Whatever goes wrong while letting go of the line or the microphone, the
    // user must not be left on the call screen.
    try { if (s.live) s.live.close(); } catch (e) { console.error('[artist] closing the connection failed', e); }
    try { s.audio.stop(); } catch (e) { console.error('[artist] stopping audio failed', e); }
    if (s.wakeLock) { try { s.wakeLock.release(); } catch (e) { /* already released */ } }
    $('sayInput').disabled = false;
    $('sayInput').value = '';
    app.style.setProperty('--level', '0');
    app.dataset.state = 'idle';
    sess = null;
  }

  /** reason: goodbye | user | time | error */
  function finish(reason, message) {
    const s = sess;
    if (!s || s.finished) return;
    const seconds = s.startedAt ? Math.max(0, Math.round((Date.now() - s.startedAt) / 1000)) : 0;
    stopSession(s);
    log.closeTurn();
    setCaption('');
    // Keep the reason with a conversation that was under way (it is saved with the transcript).
    if (reason === 'error' && log.lines().length) log.sys(message, true);
    const artist = store.artists.get(s.artistId);
    if (artist && s.heardAgent) {
      artist.calls = (artist.calls || 0) + 1;
      artist.lastCallAt = Date.now();
      store.artists.save(artist);
    }
    lastCall = {
      artistId: s.artistId, name: s.agent.name, reason: reason, message: message || '',
      seconds: seconds, remembered: s.newFacts, added: s.added, changes: s.changes, lines: log.lines()
    };
    $('noted').textContent = '';
    setPanels(false, false);
    openArtist(s.artistId);
  }

  function setPanels(typing, words) {
    $('sayForm').hidden = !typing;
    $('btnType').setAttribute('aria-pressed', String(typing));
    $('logPanel').hidden = !words;
    $('btnLog').setAttribute('aria-pressed', String(words));
  }

  /** Must run inside a click or key press: browsers only start audio from a user gesture. */
  async function startCall() {
    if (sess || (reading && reading.handle)) return;
    const artist = currentId ? store.artists.get(currentId) : null;
    if (!artist) return;
    lastCall = null;
    const failed = (message) => {
      lastCall = { artistId: artist.id, name: artist.name, reason: 'error', message: message, seconds: 0, remembered: 0, added: {}, changes: 0, lines: [] };
      openArtist(artist.id);
    };
    const key = vault.get();
    if (!key) { renderAfter(artist); openKey(t('key.needFirst'), true); return; }
    if (!VA.AudioEngine.supported) { failed(window.isSecureContext ? t('err.noAudio') : t('err.needHttps')); return; }

    const agent = VA.agent.build(artist, { friendName: store.settings.get().friendName });
    const sessionMs = agent.maxMinutes * 60000;
    const s = sess = {
      key: key, agent: agent, artistId: artist.id, sessionMs: sessionMs,
      ladder: buildLadder(agent), rung: 0, refused: null,
      audio: new VA.AudioEngine(), live: null, clock: null,
      conn: 'connecting', everOpen: false, heardAgent: false, finished: false, startedAt: 0,
      muted: false, micOpen: true, waiting: false, toolsRunning: 0, turnOpen: false,
      loud: 0, lastLoud: 0, notices: [], cancelled: new Set(), newFacts: 0,
      added: {}, changes: 0, reminded: {},      // what was written down, and which entries were mentioned
      ending: false, timeUp: false, timeUpAt: 0, goodbyeAudio: false
    };
    s.clock = new SessionClock(sessionMs, {
      tick: () => { $('clock').textContent = clockText(s.clock.elapsed); },
      warn: () => { if (!s.ending) queueNotice(agent.N.warn(spoken(agent.N, WARN_MS)), 25000); },
      closing: () => { if (!s.ending) queueNotice(agent.N.closing(spoken(agent.N, CLOSING_MS)), 6000); },
      end: () => onTimeUp(s)
    }, { warnMs: WARN_MS, closingMs: CLOSING_MS });

    // The call screen, dressed for this artist.
    setPortrait($('callImg'), $('callInitial'), artist);
    if (artist.image) $('callBg').src = artist.image; else $('callBg').removeAttribute('src');
    $('callBg').hidden = !artist.image;
    $('callName').textContent = artist.name;
    $('callRole').textContent = artist.sheet.role || artist.sheet.tagline || '';
    $('clock').textContent = clockText(0);
    $('noted').textContent = '';
    log.begin({ you: t('call.you'), agent: artist.name, note: t('call.note') });
    setCaption('');
    setPanels(false, false);
    level = 0;
    shown = '';
    show('call');
    renderCall();

    try {
      await s.audio.start();   // asks for the microphone
    } catch (e) {
      if (sess !== s) return;
      const name = e && e.name;
      stopSession(s);
      failed(name === 'NotAllowedError' || name === 'SecurityError' ? t('err.micBlocked')
        : name === 'NotFoundError' || name === 'OverconstrainedError' ? t('err.micMissing')
          : t('err.micFailed', { why: (e && e.message) || name || '?' }));
      return;
    }
    if (sess !== s) return;    // the user pressed End during the microphone prompt
    s.audio.onChunk = onMic;
    s.audio.onPlayback = () => renderCall();
    s.pump = setInterval(pumpNotices, 250);
    // Entries that are about to start are covered by the greeting; later ones get a reminder.
    checkSoon(s, true);
    s.soon = setInterval(() => { if (sess === s && s.everOpen) checkSoon(s, false); }, 20000);
    s.raf = requestAnimationFrame(frame);
    if (navigator.wakeLock) {
      navigator.wakeLock.request('screen').then((lock) => {
        if (sess === s) s.wakeLock = lock; else lock.release();
      }).catch(() => { /* the screen may dim; the call still works */ });
    }
    connect(s);
  }

  function toggleMute() {
    const s = sess;
    if (!s) return;
    s.muted = !s.muted;
    s.audio.setMuted(s.muted);
    if (s.muted) { s.loud = 0; s.live.sendAudioStreamEnd(); }
    renderCall();
  }

  function sendTyped(text) {
    const s = sess;
    if (!s || s.conn !== 'open' || s.timeUp) return;
    log.typed(text);
    s.live.sendText(text);
    setWaiting(true);
  }

  /* ───────── Settings ───────── */

  function openSettings() {
    $('friendName').value = store.settings.get().friendName || '';
    if (!$('settingsDialog').open) $('settingsDialog').showModal();
  }

  async function wipeAll() {
    const n = store.artists.all().length;
    if (!n) { toast(t('settings.wipeNone')); return; }
    const yes = await confirmBox(t('settings.wipeAsk'), t('settings.wipeAskBody', { n: n }), t('settings.wipeYes'));
    if (!yes) return;
    store.artists.clear();
    lastCall = null;
    if ($('settingsDialog').open) $('settingsDialog').close();
    toast(t('toast.wiped'));
    goHome();
  }

  /* ───────── Events and first paint ───────── */

  // Language
  document.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => VA.i18n.set(b.dataset.lang)));
  VA.i18n.onChange(() => {
    refreshKeyUI();
    renderHome();
    countProfile();
    if (app.dataset.view === 'artist') renderArtist();
    if (sess) { shown = ''; renderCall(); }
  });

  // Top bar
  $('brand').addEventListener('click', (e) => {
    e.preventDefault();
    if (sess) return;
    if (reading) { const r = reading; reading = null; if (r.handle) r.handle.cancel(); }
    goHome();
  });
  $('btnKey').addEventListener('click', () => openKey('', false));
  $('btnNeedKey').addEventListener('click', () => openKey('', false));
  $('btnSettings').addEventListener('click', openSettings);

  // Key dialog
  $('btnKeyClose').addEventListener('click', () => { afterKey = null; $('keyDialog').close(); });
  $('keyDialog').addEventListener('cancel', () => { afterKey = null; });
  $('btnKeyForget').addEventListener('click', () => {
    vault.clear();
    refreshKeyUI();
    setKeyNote(t('key.forgotten'), '');
  });
  $('keyForm').addEventListener('submit', (e) => { e.preventDefault(); saveKey(); });

  // Settings dialog
  $('friendName').addEventListener('input', () => store.settings.set({ friendName: $('friendName').value.trim().slice(0, 40) }));
  $('btnSettingsClose').addEventListener('click', () => $('settingsDialog').close());
  $('btnWipe').addEventListener('click', wipeAll);

  // Home
  $('btnNew').addEventListener('click', () => openCreate());
  $('btnNew2').addEventListener('click', () => openCreate());
  $('btnSample').addEventListener('click', () => openSample('secretary'));
  $('btnSample2').addEventListener('click', () => openSample('companion'));
  $('btnSample3').addEventListener('click', () => openSample('artist'));

  // New character
  $('btnCreateBack').addEventListener('click', goHome);
  $('btnCreateSample').addEventListener('click', fillSample);
  const drop = $('drop');
  drop.addEventListener('click', () => $('imageFile').click());
  drop.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('imageFile').click(); }
  });
  ['dragenter', 'dragover'].forEach((name) => drop.addEventListener(name, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((name) => drop.addEventListener(name, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => {
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) takeImage(file);
  });
  // A file dropped beside the box must not replace the page.
  ['dragover', 'drop'].forEach((name) => window.addEventListener(name, (e) => { if (!drop.contains(e.target)) e.preventDefault(); }));
  $('imageFile').addEventListener('change', (e) => { takeImage(e.target.files[0]); e.target.value = ''; });
  $('btnImageChange').addEventListener('click', () => $('imageFile').click());
  $('btnImageRemove').addEventListener('click', () => { draft.image = ''; showDraftImage(); });
  $('btnProfileFile').addEventListener('click', () => $('profileFile').click());
  $('profileFile').addEventListener('change', (e) => { takeProfileFile(e.target.files[0]); e.target.value = ''; });
  $('fProfile').addEventListener('input', countProfile);
  $('btnRead').addEventListener('click', submitCreate);

  // Working out the character
  $('btnReadCancel').addEventListener('click', leaveReading);
  $('btnReadBack').addEventListener('click', leaveReading);
  $('btnReadRetry').addEventListener('click', () => { if (reading) startReading(reading.input); });
  $('btnReadManual').addEventListener('click', () => {
    if (!reading) return;
    const input = reading.input;
    reading = null;
    const existing = input.artistId ? store.artists.get(input.artistId) : null;
    if (existing) { openArtist(existing.id); openEdit(); return; }
    keepArtist(input, VA.persona.manual({ name: input.name, uiLang: VA.i18n.lang, fallbackName: tr('artist.unnamed', input.kind) }), true);
  });

  // One character
  $('btnArtistBack').addEventListener('click', goHome);
  $('btnTalk').addEventListener('click', startCall);
  $('aVoice').addEventListener('change', changeVoice);
  $('btnEdit').addEventListener('click', openEdit);
  $('btnReread').addEventListener('click', rereadArtist);
  $('btnDelete').addEventListener('click', deleteArtist);
  $('btnSaveTalk').addEventListener('click', saveTalk);
  $('editForm').addEventListener('submit', (e) => { e.preventDefault(); saveEdit(); });
  $('btnEditCancel').addEventListener('click', () => $('editDialog').close());

  // The call
  $('btnEnd').addEventListener('click', () => finish('user'));
  $('btnMute').addEventListener('click', toggleMute);
  $('btnType').addEventListener('click', () => {
    const open = $('sayForm').hidden;
    setPanels(open, false);
    if (open) $('sayInput').focus();
  });
  $('btnLog').addEventListener('click', () => {
    const open = $('logPanel').hidden;
    setPanels(false, open);
    if (open) $('log').scrollTop = $('log').scrollHeight;
  });
  $('btnLogClose').addEventListener('click', () => setPanels(false, false));
  $('sayForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('sayInput').value.trim();
    if (!text) return;
    $('sayInput').value = '';
    sendTyped(text);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sess && (!$('logPanel').hidden || !$('sayForm').hidden)) setPanels(false, false);
  });
  // Leaving the page: let go of the microphone and the line.
  window.addEventListener('pagehide', () => {
    if (sess) stopSession(sess);
    if (reading && reading.handle) reading.handle.cancel();
  });

  buildRolePicker();
  setCreateKind(VA.roles.list()[0].id);
  VA.i18n.apply();
  renderHome();
  show('home');

  // A handle for tests and debugging (see the skill's testing notes).
  VA.app = {
    get session() { return sess; },
    get reading() { return reading; },
    get view() { return app.dataset.view; },
    get current() { return currentId; },
    get lastCall() { return lastCall; },
    get draft() { return draft; },
    transcript: () => log.lines(),
    openArtist: openArtist,
    checkSoon: () => { if (sess) checkSoon(sess, false); }
  };
})();
