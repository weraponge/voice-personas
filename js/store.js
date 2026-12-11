/*
 * What this app keeps, all of it in this browser on this device:
 *
 *   aa.artists    the characters, whatever their role: picture, profile,
 *                 character sheet, voice, what each one remembers about the
 *                 user, and the notebook of a role that keeps one (localStorage)
 *   aa.settings   the name the user likes to be called
 *
 * There is no server. Pictures, profiles and notebooks are sent only to Google,
 * when a character is being worked out and during a call.
 */
(function () {
  'use strict';

  const K = { artists: 'aa.artists', settings: 'aa.settings' };

  function read(name, fallback) {
    try {
      const raw = window.localStorage.getItem(name);
      if (!raw) return fallback;
      const value = JSON.parse(raw);
      return value == null ? fallback : value;
    } catch (e) {
      return fallback;
    }
  }

  // True only when the value is really on disk, so a failed save is never reported as saved.
  function write(name, value) {
    try {
      const text = JSON.stringify(value);
      window.localStorage.setItem(name, text);
      return window.localStorage.getItem(name) === text;
    } catch (e) {
      return false;
    }
  }

  function drop(name) {
    try { window.localStorage.removeItem(name); } catch (e) { /* storage blocked */ }
  }

  const list = () => { const l = read(K.artists, []); return Array.isArray(l) ? l : []; };

  const artists = {
    /** Newest first. */
    all: list,
    get(id) { return list().find((a) => a.id === id) || null; },
    /** Add an artist, or replace the one with the same id. False when it could not be stored (storage full). */
    save(artist) {
      const all = list();
      const at = all.findIndex((a) => a.id === artist.id);
      if (at === -1) all.unshift(artist); else all[at] = artist;
      return write(K.artists, all);
    },
    remove(id) { return write(K.artists, list().filter((a) => a.id !== id)); },
    clear() { drop(K.artists); },
    newId() {
      return 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    }
  };

  const settings = {
    get() { const s = read(K.settings, {}); return s && typeof s === 'object' ? s : {}; },
    set(patch) { return write(K.settings, Object.assign(settings.get(), patch)); },
    clear() { drop(K.settings); }
  };

  window.VA = window.VA || {};
  window.VA.store = { artists: artists, settings: settings };
})();
