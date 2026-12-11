/*
 * The notebook on a character's page: today, the schedule, the to-dos and the
 * notes, with adding, changing and deleting by hand, and saving it as a file.
 *
 * The notebook itself is in notebook.js. This file only shows it and edits it.
 * The character's role says which parts are shown (persona.js, "notebook"),
 * and a text key that ends in the role's id replaces the plain one, so a
 * companion's to-dos read "To ask you about" (text.js).
 */
(function () {
  'use strict';

  const VA = window.VA;
  const t = VA.i18n.t;
  const store = VA.store;
  const book = VA.notebook;
  const ui = VA.ui;
  const $ = ui.$, el = ui.el, icon = ui.icon;

  const NOTES_SHOWN = 6;          // notes on the page before "show all"
  let charId = null;              // the character whose notebook is on the page
  let roleId = 'artist';          // that character's role
  let parts = {};                 // the parts of the notebook that role keeps
  let open = { earlier: false, done: false, notes: false };
  let editing = null;             // { kind, id } while the entry dialog is open

  /* ───────── What a role keeps, and its own words for it ───────── */

  /** The text key for a role ("book.tasks" -> "book.tasks.companion"), or the plain key when the role has no wording of its own. */
  function keyFor(key, role) {
    const own = key + '.' + role;
    return t(own) === own ? key : own;
  }
  const k = (key) => keyFor(key, roleId);

  /** The parts of the notebook that a character's role keeps: { today, events, tasks, notes, journal }. */
  function partsOf(char) {
    const n = VA.roles.get(char && char.kind).notebook;
    if (n === true) return { today: true, events: true, tasks: true, notes: true, journal: false };
    return Object.assign({ today: false, events: false, tasks: false, notes: false, journal: false }, n || {});
  }

  /** Give an element the role's wording. It then follows the language like any marked element. */
  function label(id, key) {
    const node = $(id);
    node.dataset.t = k(key);
    node.textContent = t(node.dataset.t);
  }

  /* ───────── Days and times in words ───────── */

  const locale = () => (VA.i18n.lang === 'th' ? 'th-TH' : 'en-GB');

  function plainDay(dateIso, long) {
    const d = book.toDate(dateIso);
    if (!d) return dateIso;
    const o = { weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short' };
    if (d.getFullYear() !== new Date().getFullYear()) o.year = 'numeric';
    try { return d.toLocaleDateString(locale(), o); } catch (e) { return dateIso; }
  }

  /** "Thu 17 Dec", with "Today" or "Tomorrow" in front when it is. */
  function dayText(dateIso, long) {
    const label = plainDay(dateIso, long);
    const today = book.today();
    if (dateIso === today) return t('book.todayIs', { date: label });
    if (dateIso === book.addDays(today, 1)) return t('book.tomorrowIs', { date: label });
    return label;
  }

  const timeText = (e) => (e.time ? e.time + (e.end ? '–' + e.end : '') : t('book.allDay'));

  function stamp(at) {
    try { return new Date(at).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return book.iso(new Date(at)); }
  }

  /** One entry in words: for the call screen, the transcript and the after-call note. role is the character's role id. */
  function describe(kind, item, role) {
    if (kind === 'event') return dayText(item.date) + ' · ' + timeText(item) + ' · ' + item.title + (item.place ? ' · ' + item.place : '');
    if (kind === 'task') return item.title + (item.due ? ' · ' + t(keyFor('book.due', role || roleId), { date: dayText(item.due) }) : '');
    return item.text;
  }

  /* ───────── Changing it ───────── */

  /** Change the stored notebook and paint it again. fn gets the stored record and returns the notebook's result. */
  function change(fn) {
    const c = charId ? store.artists.get(charId) : null;
    if (!c) return { ok: false, why: 'not_found' };
    const r = fn(c) || { ok: false, why: 'other' };
    if (r.ok && r.changed) {
      c.updatedAt = Date.now();
      if (!store.artists.save(c)) {
        ui.toast(t('toast.storageFull'), true);
        return { ok: false, why: 'storage' };
      }
      render(c);
    }
    return r;
  }

  async function removeItem(kind, item) {
    const label = kind === 'note' ? item.text : item.title;
    const short = label.length > 80 ? label.slice(0, 80) + '…' : label;
    const yes = await ui.confirmBox(t('book.deleteAsk'), t(k('book.deleteBody'), { text: short }), t('book.deleteYes'));
    if (yes) change((c) => book.remove(c, kind, item.id));
  }

  /* ───────── Rows ───────── */

  function actions(kind, item) {
    const box = el('span', 'row-acts');
    const edit = ui.iconButton('edit', t('book.edit'));
    edit.addEventListener('click', () => openItem(kind, item));
    const del = ui.iconButton('trash', t('book.delete'));
    del.addEventListener('click', () => removeItem(kind, item));
    box.appendChild(edit);
    box.appendChild(del);
    return box;
  }

  /** True for an entry of today whose time has passed (its end, or its start when it has no end). */
  function isOver(e) {
    if (e.date !== book.today() || !e.time) return false;
    const now = new Date();
    return book.minutes(e.end || e.time) < now.getHours() * 60 + now.getMinutes();
  }

  function eventRow(e) {
    const li = el('li', 'entry timed' + (isOver(e) ? ' is-over' : ''));
    li.appendChild(el('span', 'entry-when', timeText(e)));
    const what = el('span', 'entry-what');
    what.appendChild(el('b', '', e.title));
    if (e.place) what.appendChild(el('small', '', e.place));
    li.appendChild(what);
    li.appendChild(actions('event', e));
    return li;
  }

  function taskRow(x) {
    const li = el('li', 'entry' + (x.done ? ' is-done' : ''));
    const tick = el('button', 'tick');
    const words = t(k(x.done ? 'book.markOpen' : 'book.markDone'));
    tick.type = 'button';
    tick.setAttribute('role', 'checkbox');
    tick.setAttribute('aria-checked', String(!!x.done));
    tick.setAttribute('aria-label', words + ': ' + x.title);
    tick.title = words;
    tick.appendChild(icon('check'));
    tick.addEventListener('click', () => change((c) => book.setDone(c, x.id, !x.done)));
    li.appendChild(tick);
    const what = el('span', 'entry-what');
    what.appendChild(el('b', '', x.title));
    if (x.due) {
      // In a journal a day that has passed is not a failure: it is the moment to ask.
      const late = !x.done && x.due < book.today();
      what.appendChild(el('small', late ? (parts.journal ? 'ripe' : 'late') : '', t(k(late ? 'book.overdue' : 'book.due'), { date: dayText(x.due) })));
    }
    li.appendChild(what);
    li.appendChild(actions('task', x));
    return li;
  }

  function noteRow(n) {
    const li = el('li', 'entry');
    const what = el('span', 'entry-what');
    what.appendChild(el('span', 'note-text', n.text));
    what.appendChild(el('small', '', stamp(n.at)));
    li.appendChild(what);
    li.appendChild(actions('note', n));
    return li;
  }

  /** Schedule entries under the name of their day. */
  function fillDays(box, events) {
    box.textContent = '';
    let day = '', list = null;
    events.forEach((e) => {
      if (e.date !== day) {
        day = e.date;
        const group = el('div', 'day');
        group.appendChild(el('h3', 'day-name', dayText(day, true)));
        list = el('ul', 'rows');
        group.appendChild(list);
        box.appendChild(group);
      }
      list.appendChild(eventRow(e));
    });
  }

  function fill(list, items, row) {
    list.textContent = '';
    items.forEach((x) => list.appendChild(row(x)));
  }

  /* ───────── The page ───────── */

  /** Paint the notebook of this character. */
  function render(char) {
    if (charId !== char.id) open = { earlier: false, done: false, notes: false };
    charId = char.id;
    roleId = VA.roles.get(char.kind).id;
    parts = partsOf(char);
    const b = book.of(char);
    const today = book.today();
    const name = char.name;

    $('todayBox').hidden = !parts.today;
    $('scheduleBox').hidden = !parts.events;
    $('tasksBox').hidden = !parts.tasks;
    $('notesBox').hidden = !parts.notes;
    label('tasksLabel', 'book.tasks');
    label('notesLabel', 'book.notes');
    label('bookSaveLabel', 'book.save');

    const now = book.todayOf(char);
    $('todayDate').textContent = plainDay(today, true);
    const todayList = $('todayList');
    todayList.textContent = '';
    now.events.forEach((e) => todayList.appendChild(eventRow(e)));
    now.tasks.forEach((x) => todayList.appendChild(taskRow(x)));
    $('todayEmpty').hidden = now.events.length + now.tasks.length > 0;

    const events = b.events.slice().sort(book.byWhen);
    const coming = events.filter((e) => e.date >= today);
    const past = events.filter((e) => e.date < today).reverse();
    $('scheduleEmpty').textContent = t('book.scheduleEmpty', { name: name });
    $('scheduleEmpty').hidden = coming.length > 0;
    fillDays($('scheduleList'), coming);
    $('btnEarlier').hidden = !past.length;
    $('btnEarlier').textContent = open.earlier ? t('book.earlierHide') : t('book.earlier', { n: past.length });
    $('earlierList').hidden = !open.earlier || !past.length;
    fillDays($('earlierList'), open.earlier ? past : []);

    const todo = b.tasks.filter((x) => !x.done).sort(book.byDue);
    const done = b.tasks.filter((x) => x.done).sort((x, y) => (y.doneAt || 0) - (x.doneAt || 0));
    $('tasksEmpty').textContent = t(k('book.tasksEmpty'), { name: name });
    $('tasksEmpty').hidden = todo.length > 0;
    fill($('taskList'), todo, taskRow);
    $('btnDone').hidden = !done.length;
    $('btnDone').textContent = open.done ? t(k('book.doneHide')) : t(k('book.done'), { n: done.length });
    $('doneList').hidden = !open.done || !done.length;
    fill($('doneList'), open.done ? done : [], taskRow);

    const notes = b.notes.slice().reverse();
    $('notesEmpty').textContent = t(k('book.notesEmpty'), { name: name });
    $('notesEmpty').hidden = notes.length > 0;
    fill($('noteList'), open.notes ? notes : notes.slice(0, NOTES_SHOWN), noteRow);
    $('btnMoreNotes').hidden = notes.length <= NOTES_SHOWN;
    $('btnMoreNotes').textContent = open.notes ? t(k('book.lessNotes')) : t(k('book.moreNotes'), { n: notes.length });
  }

  function toggle(which) {
    open[which] = !open[which];
    const c = charId ? store.artists.get(charId) : null;
    if (c) render(c);
  }

  /* ───────── The entry dialog ───────── */

  function setNote(text) {
    $('itemNote').textContent = text || '';
    $('itemNote').className = 'note' + (text ? ' bad' : '');
  }

  /** Open the dialog for a new entry (item empty) or an existing one. kind: event | task | note. */
  function openItem(kind, item) {
    const isEvent = kind === 'event', isTask = kind === 'task', isNote = kind === 'note';
    editing = { kind: kind, id: item ? item.id : '' };
    $('itemTitle').textContent = t(k('book.' + (item ? 'edit' : 'new') + (isEvent ? 'Event' : isTask ? 'Task' : 'Note')));
    $('iTextLabel').textContent = t(k(isEvent ? 'book.fEvent' : isTask ? 'book.fTask' : 'book.fNote'));
    $('iText').rows = isNote ? 5 : 2;
    $('iText').value = item ? (isNote ? item.text : item.title) : '';
    $('iWhen').hidden = isNote;
    $('iTimeField').hidden = !isEvent;
    $('iMore').hidden = !isEvent;
    $('iDateLabel').textContent = t(k(isTask ? 'book.fDue' : 'book.fDate'));
    $('iDateOptional').hidden = !isTask;
    $('iDate').value = item ? (isEvent ? item.date : isTask ? item.due : '') || '' : (isEvent ? book.today() : '');
    $('iTime').value = item && isEvent ? item.time || '' : '';
    $('iEnd').value = item && isEvent ? item.end || '' : '';
    $('iPlace').value = item && isEvent ? item.place || '' : '';
    setNote('');
    if (!$('itemDialog').open) $('itemDialog').showModal();
    $('iText').focus();
  }

  function closeItem() {
    editing = null;
    if ($('itemDialog').open) $('itemDialog').close();
  }

  function saveItem() {
    if (!editing) return;
    const kind = editing.kind, id = editing.id;
    const words = $('iText').value.trim();
    if (!words) { setNote(t('book.needText')); $('iText').focus(); return; }
    let fields;
    if (kind === 'note') {
      fields = { text: words };
    } else if (kind === 'task') {
      fields = { title: words, due: $('iDate').value };
    } else {
      const date = $('iDate').value, time = $('iTime').value, end = $('iEnd').value;
      if (!date) { setNote(t('book.needDate')); $('iDate').focus(); return; }
      if (end && (!time || end <= time)) { setNote(t('book.badEnd')); $('iEnd').focus(); return; }
      fields = { title: words, date: date, time: time, end: end, place: $('iPlace').value };
    }
    const r = change((c) => book.put(c, kind, id, fields));
    if (!r.ok) {
      if (r.why === 'storage') { closeItem(); return; }      // the reason is already on screen
      setNote(t(k(r.why === 'duplicate' ? 'book.duplicate' : r.why === 'bad_date' ? 'book.needDate' : r.why === 'bad_time' ? 'book.badEnd' : 'book.needText')));
      return;
    }
    closeItem();
    const clash = r.conflicts && r.conflicts[0];
    ui.toast(clash ? t('book.clash', { title: clash.title, time: clash.time }) : t('toast.saved'), !!clash);
  }

  /* ───────── The notebook as a file ───────── */

  function saveFile() {
    const c = charId ? store.artists.get(charId) : null;
    if (!c) return;
    const b = book.of(c);
    const role = VA.roles.get(c.kind).id;
    const has = partsOf(c);
    const kk = (key) => keyFor(key, role);
    const lines = [t(kk('book.fileTitle'), { name: c.name }), stamp(Date.now()), ''];
    const section = (title, rows) => {
      lines.push(title.toUpperCase());
      if (rows.length) rows.forEach((r) => lines.push('- ' + r)); else lines.push(t('book.fileNone'));
      lines.push('');
    };
    if (has.events) section(t('book.schedule'), b.events.slice().sort(book.byWhen).map((e) => e.date + '  ' + timeText(e) + '  ' + e.title + (e.place ? ' (' + e.place + ')' : '')));
    if (has.tasks) section(t(kk('book.tasks')), b.tasks.slice().sort(book.byDue).map((x) => (x.done ? '[x] ' : '[ ] ') + x.title + (x.due ? '  (' + x.due + ')' : '')));
    if (has.notes) section(t(kk('book.notes')), b.notes.map((n) => book.iso(new Date(n.at)) + '  ' + n.text));
    section(t('book.fileAbout', { name: c.name }), (c.memories || []).map((m) => m.text));
    ui.saveText(ui.slug(c.name, 'character') + (has.journal ? '-journal.txt' : '-notebook.txt'), lines);
  }

  /* ───────── Wiring ───────── */

  $('btnAddEvent').addEventListener('click', () => openItem('event', null));
  $('btnAddTask').addEventListener('click', () => openItem('task', null));
  $('btnAddNote').addEventListener('click', () => openItem('note', null));
  $('btnEarlier').addEventListener('click', () => toggle('earlier'));
  $('btnDone').addEventListener('click', () => toggle('done'));
  $('btnMoreNotes').addEventListener('click', () => toggle('notes'));
  $('itemForm').addEventListener('submit', (e) => { e.preventDefault(); saveItem(); });
  $('btnItemCancel').addEventListener('click', closeItem);
  $('itemDialog').addEventListener('cancel', () => { editing = null; });   // the Escape key
  $('btnBookSave').addEventListener('click', saveFile);

  VA.bookUI = { render: render, describe: describe, dayText: dayText, timeText: timeText, key: keyFor, parts: partsOf };
})();
