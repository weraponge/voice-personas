/*
 * The notebook a character keeps for the user: notes, to-dos and a schedule.
 * (What a character knows about the user as a person is in its "memories".)
 * A role decides which parts it uses and what it calls them: a secretary keeps
 * all three, a companion keeps the to-dos as "things to ask about" and the
 * notes as "moments".
 *
 * Every function works on a character record and changes it in place. Saving
 * the record is the caller's job (see store.js). Nothing here touches the
 * screen or the network.
 *
 * Dates are the user's own calendar dates, "YYYY-MM-DD", and times are their
 * own clock, "HH:MM" in 24 hours. A schedule belongs to the user's day, so
 * nothing is converted to UTC.
 *
 * A function that changes the notebook returns
 *   { ok: true, changed: true, kind, verb, item, ... }
 * and one that cannot returns
 *   { ok: false, why }   why: empty | duplicate | bad_date | bad_time |
 *                             not_found | unclear (with matches)
 */
(function () {
  'use strict';

  const LIMIT = { notes: 200, tasks: 200, events: 300 };
  const PREFIX = { notes: 'n', tasks: 't', events: 'e' };

  const clean = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  const norm = (v) => clean(v, 600).toLowerCase();
  const pad = (n) => String(n).padStart(2, '0');

  /* ───────── Dates and times ───────── */

  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => iso(new Date());

  /** "YYYY-MM-DD" -> a Date at local midnight, or null when it is not a real day. */
  function toDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3]);
    return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? d : null;
  }

  function addDays(s, n) {
    const d = toDate(s) || new Date();
    d.setDate(d.getDate() + n);
    return iso(d);
  }

  /**
   * What a person or a model may send for a day -> "YYYY-MM-DD", or "".
   * Takes 2026-12-17, 2026/12/17, a date with a time after it, "today" and
   * "tomorrow". A Buddhist-era year (2569) is read as its Gregorian year.
   */
  function parseDate(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    if (!s) return '';
    if (s === 'today') return today();
    if (s === 'tomorrow') return addDays(today(), 1);
    const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(s);
    if (!m) return '';
    let year = +m[1];
    if (year >= 2400) year -= 543;
    const out = year + '-' + pad(+m[2]) + '-' + pad(+m[3]);
    return toDate(out) ? out : '';
  }

  /** "15:00", "9.30", "3pm", "3:30 PM", "1500", "15.00 น." -> "HH:MM", or "". */
  function parseTime(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, '').replace(/น\.?$/, '');
    if (!s) return '';
    const m = /^(\d{1,2})(?:[:.h](\d{2}))?(?::\d{2})?(am|pm|a\.m\.|p\.m\.)?$/.exec(s) || /^(\d{2})(\d{2})()$/.exec(s);
    if (!m) return '';
    let hour = +m[1];
    const minute = m[2] ? +m[2] : 0;
    const half = (m[3] || '').replace(/\./g, '');
    if (half === 'pm' && hour < 12) hour += 12;
    if (half === 'am' && hour === 12) hour = 0;
    return hour > 23 || minute > 59 ? '' : pad(hour) + ':' + pad(minute);
  }

  const minutes = (t) => +t.slice(0, 2) * 60 + +t.slice(3);

  /* ───────── The notebook itself ───────── */

  /** The character's notebook, made if it is missing or damaged. */
  function of(char) {
    const b = char.notebook && typeof char.notebook === 'object' ? char.notebook : (char.notebook = {});
    ['notes', 'tasks', 'events'].forEach((k) => { if (!Array.isArray(b[k])) b[k] = []; });
    b.seq = Number(b.seq) || 0;
    return b;
  }

  const nextId = (b, list) => PREFIX[list] + (++b.seq);
  const when = (e) => e.date + ' ' + (e.time || '00:00');
  const byWhen = (a, b) => (when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : 0);
  // To-dos with a date first, soonest first; then the rest in the order they were added.
  const byDue = (a, b) => (a.due && b.due ? (a.due < b.due ? -1 : a.due > b.due ? 1 : a.at - b.at) : a.due ? -1 : b.due ? 1 : a.at - b.at);

  /** Keep the notebook inside its limits: days gone by, finished to-dos and the oldest notes go first. */
  function trim(b) {
    const t = today();
    while (b.events.length > LIMIT.events) {
      const sorted = b.events.slice().sort(byWhen);
      b.events.splice(b.events.indexOf(sorted.find((e) => e.date < t) || sorted[0]), 1);
    }
    while (b.tasks.length > LIMIT.tasks) b.tasks.splice(b.tasks.indexOf(b.tasks.find((x) => x.done) || b.tasks[0]), 1);
    while (b.notes.length > LIMIT.notes) b.notes.shift();
  }

  /**
   * Find one entry from what a model or a person calls it: its code ("e4",
   * "[e4]") or words from its title. Several fitting entries are "unclear".
   */
  function find(list, ref, live) {
    const raw = clean(ref, 200).replace(/^\[|\]$/g, '');
    if (!raw) return { ok: false, why: 'empty' };
    const byId = list.find((x) => x.id === raw.toLowerCase());
    if (byId) return { ok: true, item: byId };
    const q = norm(raw);
    const pool = list.filter(live);
    let hits = pool.filter((x) => norm(x.title) === q);
    if (!hits.length) hits = pool.filter((x) => norm(x.title).indexOf(q) !== -1 || q.indexOf(norm(x.title)) !== -1);
    if (hits.length === 1) return { ok: true, item: hits[0] };
    return hits.length ? { ok: false, why: 'unclear', matches: hits.slice(0, 5) } : { ok: false, why: 'not_found' };
  }

  /* ───────── Notes ───────── */

  function addNote(char, text) {
    const b = of(char);
    const body = clean(text, 600);
    if (!body) return { ok: false, why: 'empty' };
    if (b.notes.some((n) => norm(n.text) === norm(body))) return { ok: false, why: 'duplicate' };
    const item = { id: nextId(b, 'notes'), text: body, at: Date.now() };
    b.notes.push(item);
    trim(b);
    return { ok: true, changed: true, kind: 'note', verb: 'added', item: item };
  }

  /* ───────── To-dos ───────── */

  /** a: { title, due? } */
  function addTask(char, a) {
    const b = of(char);
    const title = clean(a && a.title, 200);
    if (!title) return { ok: false, why: 'empty' };
    let due = '';
    if (a.due) {
      due = parseDate(a.due);
      if (!due) return { ok: false, why: 'bad_date' };
    }
    const same = b.tasks.find((x) => !x.done && norm(x.title) === norm(title));
    if (same) return { ok: false, why: 'duplicate', item: same };
    const item = { id: nextId(b, 'tasks'), title: title, due: due, done: false, at: Date.now() };
    b.tasks.push(item);
    trim(b);
    return { ok: true, changed: true, kind: 'task', verb: 'added', item: item };
  }

  function completeTask(char, ref) {
    const hit = find(of(char).tasks, ref, (x) => !x.done);
    if (!hit.ok) return hit;
    hit.item.done = true;
    hit.item.doneAt = Date.now();
    return { ok: true, changed: true, kind: 'task', verb: 'done', item: hit.item };
  }

  /* ───────── Schedule ───────── */

  // An entry with no end is taken to last an hour when looking for clashes.
  const span = (e) => { const s = minutes(e.time); return [s, e.end ? minutes(e.end) : s + 60]; };

  function clashes(b, ev) {
    if (!ev.time) return [];
    const mine = span(ev);
    return b.events.filter((o) => {
      if (o.id === ev.id || o.date !== ev.date || !o.time) return false;
      const other = span(o);
      return mine[0] < other[1] && other[0] < mine[1];
    }).sort(byWhen);
  }

  /** The when and where of an entry from what was sent. { ok, date?, time?, end?, place? } or { ok:false, why }. */
  function readWhen(a, must) {
    const out = { ok: true };
    if (a.date != null && a.date !== '') {
      out.date = parseDate(a.date);
      if (!out.date) return { ok: false, why: 'bad_date' };
    } else if (must) {
      return { ok: false, why: 'bad_date' };
    }
    if (a.time != null && a.time !== '') {
      out.time = parseTime(a.time);
      if (!out.time) return { ok: false, why: 'bad_time' };
    }
    if (a.end != null && a.end !== '') {
      out.end = parseTime(a.end);
      if (!out.end) return { ok: false, why: 'bad_time' };
    }
    if (a.place != null) out.place = clean(a.place, 120);
    return out;
  }

  /** a: { title, date, time?, end?, place? } */
  function addEvent(char, a) {
    const b = of(char);
    const title = clean(a && a.title, 200);
    if (!title) return { ok: false, why: 'empty' };
    const w = readWhen(a, true);
    if (!w.ok) return w;
    const time = w.time || '';
    const end = time && w.end && w.end > time ? w.end : '';
    const same = b.events.find((e) => e.date === w.date && (e.time || '') === time && norm(e.title) === norm(title));
    if (same) return { ok: false, why: 'duplicate', item: same };
    const item = { id: nextId(b, 'events'), title: title, date: w.date, time: time, end: end, place: w.place || '', at: Date.now() };
    b.events.push(item);
    trim(b);
    return { ok: true, changed: true, kind: 'event', verb: 'added', item: item, conflicts: clashes(b, item) };
  }

  /** Change what was sent in patch ({ title?, date?, time?, end?, place? }) and leave the rest. */
  function changeEvent(char, ref, patch) {
    const b = of(char);
    const t = today();
    const hit = find(b.events, ref, (e) => e.date >= t);
    if (!hit.ok) return hit;
    const p = patch || {};
    const w = readWhen(p, false);
    if (!w.ok) return w;
    const ev = hit.item;
    const before = Object.assign({}, ev);
    const title = clean(p.title, 200);
    if (title) ev.title = title;
    if (w.date) ev.date = w.date;
    if (w.time) {
      // A moved entry keeps its length.
      if (ev.time && ev.end && !w.end) {
        const length = minutes(ev.end) - minutes(ev.time);
        const until = minutes(w.time) + length;
        ev.end = until < 24 * 60 ? pad(Math.floor(until / 60)) + ':' + pad(until % 60) : '';
      }
      ev.time = w.time;
    }
    if (w.end) ev.end = w.end;
    if (!ev.time || !(ev.end > ev.time)) ev.end = '';
    if (w.place != null && (w.place || p.place === '')) ev.place = w.place;
    const same = ['title', 'date', 'time', 'end', 'place'].every((k) => (before[k] || '') === (ev[k] || ''));
    if (same) return { ok: true, changed: false, kind: 'event', item: ev, conflicts: [] };
    return { ok: true, changed: true, kind: 'event', verb: 'changed', item: ev, before: before, conflicts: clashes(b, ev) };
  }

  function removeEvent(char, ref) {
    const b = of(char);
    const t = today();
    const hit = find(b.events, ref, (e) => e.date >= t);
    if (!hit.ok) return hit;
    b.events.splice(b.events.indexOf(hit.item), 1);
    return { ok: true, changed: true, kind: 'event', verb: 'removed', item: hit.item };
  }

  /* ───────── Reading it back ───────── */

  /**
   * The schedule from one day to another (both included; today and the week
   * after by default), with the to-dos that are still open.
   */
  function agenda(char, from, to) {
    const b = of(char);
    const t = today();
    const a = from || t;
    const z = to && to >= a ? to : addDays(a, 7);
    const open = b.tasks.filter((x) => !x.done).sort(byDue);
    return {
      ok: true,
      from: a,
      to: z,
      events: b.events.filter((e) => e.date >= a && e.date <= z).sort(byWhen),
      tasks: open,
      overdue: open.filter((x) => x.due && x.due < t)
    };
  }

  /** Entries that hold every word of the query, newest first. */
  function search(char, query) {
    const b = of(char);
    const words = norm(query).split(' ').filter(Boolean);
    if (!words.length) return { ok: false, why: 'empty' };
    const has = (text) => { const hay = norm(text); return words.every((w) => hay.indexOf(w) !== -1); };
    const out = [];
    b.events.forEach((e) => { if (has(e.title + ' ' + (e.place || ''))) out.push({ kind: 'event', item: e }); });
    b.tasks.forEach((x) => { if (has(x.title)) out.push({ kind: 'task', item: x }); });
    b.notes.forEach((n) => { if (has(n.text)) out.push({ kind: 'note', item: n }); });
    (char.memories || []).forEach((m) => { if (has(m.text)) out.push({ kind: 'fact', item: m }); });
    out.sort((x, y) => (y.item.at || 0) - (x.item.at || 0));
    return { ok: true, results: out.slice(0, 12), total: out.length };
  }

  /** What needs attention today: entries on today's schedule, and open to-dos due today or earlier. */
  function todayOf(char) {
    const b = of(char);
    const t = today();
    return {
      date: t,
      events: b.events.filter((e) => e.date === t).sort(byWhen),
      tasks: b.tasks.filter((x) => !x.done && x.due && x.due <= t).sort(byDue)
    };
  }

  /* ───────── Changes made by hand on the page ───────── */

  const LISTS = { note: 'notes', task: 'tasks', event: 'events' };

  /** Add an entry (id empty) or rewrite one. fields: note { text }, task { title, due }, event { title, date, time, end, place }. */
  function put(char, kind, id, fields) {
    const b = of(char);
    const f = fields || {};
    if (!id) {
      return kind === 'note' ? addNote(char, f.text) : kind === 'task' ? addTask(char, f) : kind === 'event' ? addEvent(char, f) : { ok: false, why: 'empty' };
    }
    const item = (b[LISTS[kind]] || []).find((x) => x.id === id);
    if (!item) return { ok: false, why: 'not_found' };
    if (kind === 'note') {
      const body = clean(f.text, 600);
      if (!body) return { ok: false, why: 'empty' };
      item.text = body;
    } else if (kind === 'task') {
      const title = clean(f.title, 200);
      if (!title) return { ok: false, why: 'empty' };
      const due = f.due ? parseDate(f.due) : '';
      if (f.due && !due) return { ok: false, why: 'bad_date' };
      item.title = title;
      item.due = due;
    } else {
      const title = clean(f.title, 200);
      if (!title) return { ok: false, why: 'empty' };
      const w = readWhen(f, true);
      if (!w.ok) return w;
      item.title = title;
      item.date = w.date;
      item.time = w.time || '';
      item.end = item.time && w.end && w.end > item.time ? w.end : '';
      item.place = w.place || '';
    }
    return { ok: true, changed: true, kind: kind, verb: 'changed', item: item, conflicts: kind === 'event' ? clashes(b, item) : [] };
  }

  function remove(char, kind, id) {
    const list = of(char)[LISTS[kind]] || [];
    const at = list.findIndex((x) => x.id === id);
    if (at === -1) return { ok: false, why: 'not_found' };
    const item = list.splice(at, 1)[0];
    return { ok: true, changed: true, kind: kind, verb: 'removed', item: item };
  }

  /**
   * Remove one open to-do or one note, found by its code ("t3", "[n5]") or by
   * words in it. Several fitting entries are "unclear", with matches as
   * { kind, item }.
   */
  function drop(char, ref) {
    const b = of(char);
    const raw = clean(ref, 200).replace(/^\[|\]$/g, '');
    if (!raw) return { ok: false, why: 'empty' };
    const id = raw.toLowerCase();
    if (b.tasks.some((x) => x.id === id)) return remove(char, 'task', id);
    if (b.notes.some((n) => n.id === id)) return remove(char, 'note', id);
    const q = norm(raw);
    const hits = [];
    b.tasks.forEach((x) => { if (!x.done && norm(x.title).indexOf(q) !== -1) hits.push({ kind: 'task', item: x }); });
    b.notes.forEach((n) => { if (norm(n.text).indexOf(q) !== -1) hits.push({ kind: 'note', item: n }); });
    if (hits.length === 1) return remove(char, hits[0].kind, hits[0].item.id);
    return hits.length ? { ok: false, why: 'unclear', matches: hits.slice(0, 5) } : { ok: false, why: 'not_found' };
  }

  function setDone(char, id, done) {
    const item = of(char).tasks.find((x) => x.id === id);
    if (!item) return { ok: false, why: 'not_found' };
    item.done = !!done;
    item.doneAt = done ? Date.now() : 0;
    return { ok: true, changed: true, kind: 'task', verb: done ? 'done' : 'changed', item: item };
  }

  window.VA = window.VA || {};
  window.VA.notebook = {
    of: of,
    addNote: addNote,
    addTask: addTask,
    completeTask: completeTask,
    addEvent: addEvent,
    changeEvent: changeEvent,
    removeEvent: removeEvent,
    agenda: agenda,
    search: search,
    todayOf: todayOf,
    put: put,
    remove: remove,
    drop: drop,
    setDone: setDone,
    byWhen: byWhen,
    byDue: byDue,
    iso: iso,
    today: today,
    toDate: toDate,
    addDays: addDays,
    parseDate: parseDate,
    parseTime: parseTime,
    minutes: minutes,
    LIMIT: LIMIT
  };
})();
