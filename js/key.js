/*
 * The user's Google API key: where it lives, and how to check that it works.
 *
 *   VA.keys.vault.get()                 the saved key, or ''
 *   VA.keys.vault.set(key, remember)    keep it for this tab, or on this device
 *   VA.keys.vault.clear()
 *   await VA.keys.check(key)            ask Google; see check() below
 *
 * The key is typed into the page by its owner and is sent only to Google. It
 * is never written into a file, shown again, logged, or put in a visible URL.
 * No user interface here: the page decides how to ask for the key and what to
 * say about the result.
 */
(function () {
  'use strict';

  const API = 'https://generativelanguage.googleapis.com/v1beta';
  const NAME = 'va.key';

  const store = {
    get(area, name) { try { return window[area].getItem(name) || ''; } catch (e) { return ''; } },
    set(area, name, value) { try { window[area].setItem(name, value); } catch (e) { /* storage blocked */ } },
    del(area, name) { try { window[area].removeItem(name); } catch (e) { /* storage blocked */ } }
  };

  // sessionStorage by default: the key is gone when the tab closes. A copy
  // goes to localStorage only when the user asks to be remembered. If storage
  // is blocked (private windows), the key lives in memory until the page reloads.
  let memoryKey = '';
  const vault = {
    get() { return store.get('sessionStorage', NAME) || store.get('localStorage', NAME) || memoryKey; },
    remembered() { return !!store.get('localStorage', NAME); },
    set(key, remember) {
      memoryKey = key;
      store.set('sessionStorage', NAME, key);
      if (remember) store.set('localStorage', NAME, key);
      else store.del('localStorage', NAME);
    },
    clear() {
      memoryKey = '';
      store.del('sessionStorage', NAME);
      store.del('localStorage', NAME);
    }
  };

  /**
   * Ask Google whether a key works and which Live models it may use.
   * Resolves (never rejects) with { ok, status, reason, models }:
   *   'ok'        the key works; models lists the Live models it can use
   *   'rejected'  Google refused the key; reason is Google's sentence
   *   'error'     Google answered with some other error; reason says which
   *   'offline'   Google could not be reached
   * The key travels in a header, so it stays out of URLs, logs and history.
   */
  async function check(key) {
    let res;
    try {
      res = await fetch(API + '/models?pageSize=1000', {
        headers: { 'x-goog-api-key': key }, cache: 'no-store', referrerPolicy: 'no-referrer'
      });
    } catch (e) {
      return { ok: false, status: 'offline', reason: '', models: [] };
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason = (data && data.error && data.error.message) || ('HTTP ' + res.status);
      const rejected = res.status === 400 || res.status === 401 || res.status === 403;
      return { ok: false, status: rejected ? 'rejected' : 'error', reason: reason, models: [] };
    }
    const models = (data.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).indexOf('bidiGenerateContent') !== -1)
      .map((m) => String(m.name || '').replace(/^models\//, ''));
    return { ok: true, status: 'ok', reason: '', models: models };
  }

  window.VA = window.VA || {};
  window.VA.keys = { vault: vault, check: check, STORAGE_NAME: NAME };
})();
