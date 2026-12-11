/*
 * fake-live.js: a stand-in for Google's Live API, the key check and the
 * microphone, so a voice-agent page can be exercised end to end with no API
 * key, no network and no audio device.
 *
 * TEST ONLY. Never deploy this file and never link it from a page.
 *
 * Use (see references/testing.md in the skill for full recipes):
 *   1. Copy this file into the project under test/ and serve the project.
 *   2. In the page, from the browser tool's JavaScript console:
 *        await new Promise((ok, no) => { const s = document.createElement('script');
 *          s.src = 'test/fake-live.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
 *        VAFake.install();
 *   3. Press the page's Start button with a REAL click (audio needs a user
 *      gesture), then play Google's part: VAFake.say('Hello'), VAFake.hear(...),
 *      await VAFake.call('tool_name', {...}), VAFake.drop(), ...
 *
 * While installed, connections to generativelanguage.googleapis.com never
 * leave the page, and the key in the WebSocket URL is not recorded.
 */
(function () {
  'use strict';
  if (window.VAFake) return;

  const HOST = 'generativelanguage.googleapis.com';
  const real = { WebSocket: window.WebSocket, fetch: window.fetch, gum: null };
  const hideKey = (url) => String(url).replace(/([?&]key=)[^&]*/, '$1(hidden)');
  const waiting = new Map();   // tool call id -> resolve
  let seq = 0;
  let micRig = null;

  const T = {
    /* ── What the page did ── */
    sockets: [],        // one record per connection: { url, setup, closedBy, code }
    setups: [],         // setup payloads, in order
    texts: [],          // realtimeInput.text messages (typed text and app notices)
    toolResponses: [],  // functionResponses the page sent back
    audioChunks: 0,     // microphone chunks received
    audioMime: '',      // mimeType of the last microphone chunk
    streamEnds: 0,      // audioStreamEnd messages (mute, time up)
    videoFrames: 0,
    other: [],          // anything else the page sent
    fetches: [],        // key-check requests

    /* ── How the fake world behaves (set before or during a test) ── */
    mic: 'ok',          // 'ok' | 'deny' (permission refused) | 'none' (no device)
    key: 'ok',          // 'ok' | 'bad' (Google rejects it) | 'offline' (no network)
    models: ['gemini-4-live', 'gemini-3.8-live'],   // what the key check lists as live models
    autoReady: true,    // answer every setup with setupComplete
    autoHandle: true,   // ...and hand out a session-resumption handle
    latency: 30,        // ms before the socket opens and before setup is answered
    refusals: [],       // queue of { code, reason }: the next connections are closed at setup
    onSetup: null,      // (setup, socket) => void; call socket.refuse(reason, code) to refuse by content
    onText: null,       // (text, socket) => void; called for every text the page sends (see echo())
    installed: false,
    ws: null,           // the current socket

    install() {
      if (T.installed) return T;
      window.WebSocket = RoutedWS;
      window.fetch = fakeFetch;
      if (navigator.mediaDevices) {
        real.gum = navigator.mediaDevices.getUserMedia;
        navigator.mediaDevices.getUserMedia = fakeGetUserMedia;
      }
      T.installed = true;
      console.info('[VAFake] installed: Google, the key check and the microphone are simulated.');
      return T;
    },

    uninstall() {
      if (!T.installed) return;
      window.WebSocket = real.WebSocket;
      window.fetch = real.fetch;
      if (navigator.mediaDevices && real.gum) navigator.mediaDevices.getUserMedia = real.gum;
      T.installed = false;
    },

    /** Forget what the page did so far (behaviour settings are kept). */
    reset() {
      T.sockets = []; T.setups = []; T.texts = []; T.toolResponses = []; T.other = []; T.fetches = [];
      T.audioChunks = 0; T.streamEnds = 0; T.videoFrames = 0; T.audioMime = '';
    },

    /** A small view of the state, safe to print. */
    summary() {
      return {
        installed: T.installed,
        connections: T.sockets.length,
        open: !!(T.ws && T.ws.readyState === 1),
        lastSetup: T.setups.length ? briefSetup(T.setups[T.setups.length - 1]) : null,
        texts: T.texts.slice(-6),
        toolResponses: T.toolResponses.slice(-4),
        audioChunks: T.audioChunks,
        streamEnds: T.streamEnds
      };
    },

    /* ── Playing Google's part ── */

    /** Send any server message on the current socket. Delivered synchronously. */
    srv(msg) {
      return !!(T.ws && T.ws._deliver(msg));
    },

    /** Only needed when autoReady is false. */
    ready() {
      return T.srv({ setupComplete: {} });
    },

    newHandle() {
      return T.srv({ sessionResumptionUpdate: { resumable: true, newHandle: 'fake-handle-' + (++seq) } });
    },

    /**
     * One complete agent turn: transcript, audio, generationComplete, turnComplete.
     * Like the real server, turnComplete arrives while the audio is still
     * playing, so the page must wait for playback to end before hanging up.
     * Everything is delivered at once; the returned promise resolves when the
     * audio should have finished playing, so `await VAFake.say(...)` when the
     * next step needs the agent to be quiet.
     * @param {string} text what the agent "says" (the output transcript)
     * @param {number} [seconds=1.5] length of the audio
     * @param {{amp?: number, hold?: boolean}} [opts] amp: loudness 0..1 (default
     *        0.003, close to silent); hold: true leaves the turn open (no turnComplete)
     */
    say(text, seconds, opts) {
      const o = opts || {};
      const total = seconds == null ? 1.5 : seconds;
      const words = String(text || '').split(' ');
      const half = Math.ceil(words.length / 2);
      const pieces = [words.slice(0, half).join(' '), words.slice(half).join(' ')].filter(Boolean);
      if (pieces.length === 2) pieces[1] = ' ' + pieces[1];
      const chunks = Math.max(1, Math.round(total / 0.2));
      for (let i = 0; i < chunks; i++) {
        if (i < pieces.length) T.srv({ serverContent: { outputTranscription: { text: pieces[i] } } });
        T.srv({
          serverContent: {
            modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: tone(total / chunks, o.amp, i === 0, i === chunks - 1) } }] }
          }
        });
      }
      for (let i = chunks; i < pieces.length; i++) T.srv({ serverContent: { outputTranscription: { text: pieces[i] } } });
      if (!o.hold) {
        T.srv({ serverContent: { generationComplete: true } });
        T.srv({ serverContent: { turnComplete: true } });
      }
      return T.wait(total * 1000 + 300);
    },

    /**
     * For pages that read a script aloud (VA.speak): answer every text the
     * page sends by "speaking" it straight back, the way a well-behaved model
     * reads a script. Call echo(false) to stop.
     * @param {{seconds?: number | ((text: string) => number), amp?: number,
     *          change?: (text: string, n: number) => (string | null)}} [opts]
     *        seconds: audio length per text (default 0.6);
     *        change: return what is "said" instead, to simulate a misread;
     *        return null for a turn with no sound at all. n counts texts from 0.
     */
    echo(opts) {
      if (opts === false) { T.onText = null; return T; }
      const o = opts || {};
      let n = 0;
      T.onText = (text) => {
        const said = o.change ? o.change(text, n++) : text;
        if (said === null) { T.srv({ serverContent: { turnComplete: true } }); return; }
        const secs = typeof o.seconds === 'function' ? o.seconds(text) : (o.seconds == null ? 0.6 : o.seconds);
        T.say(said, secs, { amp: o.amp });
      };
      return T;
    },

    /** Google's transcript of what the user said. interim = a provisional piece. */
    hear(text, interim) {
      return T.srv({ serverContent: interim ? { interimInputTranscription: { text: text } } : { inputTranscription: { text: text } } });
    },

    /** The user spoke over the agent: the server cancels the rest of the turn. */
    interrupt() {
      return T.srv({ serverContent: { interrupted: true } });
    },

    /**
     * The model calls a tool. Resolves with the response object the page sends
     * back, or rejects after timeoutMs (default 5000) if it never answers.
     */
    call(name, args, timeoutMs) {
      const id = 'fake-call-' + (++seq);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(new Error('The page did not answer the tool call "' + name + '".'));
        }, timeoutMs || 5000);
        waiting.set(id, (response) => { clearTimeout(timer); resolve(response); });
        if (!T.srv({ toolCall: { functionCalls: [{ id: id, name: name, args: args || {} }] } })) {
          clearTimeout(timer);
          waiting.delete(id);
          reject(new Error('No open connection.'));
        }
      });
    },

    cancelCalls(ids) {
      return T.srv({ toolCallCancellation: { ids: ids } });
    },

    /** "This connection ends in N seconds": the page should hop to a new one by itself. */
    goAway(seconds) {
      return T.srv({ goAway: { timeLeft: (seconds == null ? 3 : seconds) + 's' } });
    },

    usage(promptTokens) {
      return T.srv({ usageMetadata: { promptTokenCount: promptTokens || 0 } });
    },

    /**
     * The line drops. No reason = a network failure (the page should reconnect);
     * a reason such as 'You exceeded your current quota' = Google ending it.
     */
    drop(code, reason) {
      if (!T.ws || T.ws.readyState !== 1) return false;
      T.ws._serverClose(code || 1006, reason || '');
      return true;
    },

    /** Refuse the next connection(s) at setup, the way Google reports a bad key, quota or setting. */
    refuseNext(reason, code, times) {
      for (let i = 0; i < (times || 1); i++) T.refusals.push({ code: code || 1008, reason: reason || '' });
    },

    /** Stop handing out handles and forget them, so the next reconnect cannot resume. */
    loseHandles() {
      T.autoHandle = false;
    },

    /** The simulated user talks for ms milliseconds (drives the microphone level). */
    async talk(ms) {
      if (!micRig) return false;
      micRig.gain.gain.value = 0.4;
      await T.wait(ms || 1200);
      micRig.gain.gain.value = 0.0001;
      return true;
    },

    wait(ms) {
      return new Promise((r) => setTimeout(r, ms));
    },

    /** Poll until fn() is truthy. Resolves with its value, or rejects after timeoutMs (default 4000). */
    async until(fn, timeoutMs, label) {
      const end = Date.now() + (timeoutMs || 4000);
      for (;;) {
        const v = fn();
        if (v) return v;
        if (Date.now() > end) throw new Error('Timed out waiting for ' + (label || 'the condition'));
        await T.wait(40);
      }
    }
  };

  function briefSetup(s) {
    const gc = s.generationConfig || {};
    const sp = gc.speechConfig || {};
    const voice = sp.voiceConfig && sp.voiceConfig.prebuiltVoiceConfig && sp.voiceConfig.prebuiltVoiceConfig.voiceName;
    const decls = [];
    (s.tools || []).forEach((t) => {
      (t.functionDeclarations || []).forEach((d) => decls.push(d.name + (d.behavior ? ':' + d.behavior : '')));
      if (t.googleSearch) decls.push('googleSearch');
    });
    const text = s.systemInstruction && s.systemInstruction.parts && s.systemInstruction.parts[0] && s.systemInstruction.parts[0].text;
    return {
      model: s.model,
      voice: voice || null,
      languageCode: sp.languageCode || null,
      tools: decls,
      handle: (s.sessionResumption && s.sessionResumption.handle) || null,
      compression: s.contextWindowCompression || null,
      instructionChars: text ? text.length : 0
    };
  }

  /* ───────── Fake WebSocket ───────── */

  class FakeWS {
    constructor(url) {
      this.url = hideKey(url);
      this.readyState = 0;
      this.binaryType = 'blob';
      this.protocol = '';
      this.extensions = '';
      this.bufferedAmount = 0;
      this.onopen = this.onmessage = this.onclose = this.onerror = null;
      this._listeners = {};
      this.record = { url: this.url, setup: null, closedBy: '', code: 0 };
      T.sockets.push(this.record);
      T.ws = this;
      setTimeout(() => {
        if (this.readyState !== 0) return;
        this.readyState = 1;
        this._fire('open', {});
      }, T.latency);
    }
    addEventListener(type, fn) {
      (this._listeners[type] = this._listeners[type] || []).push(fn);
    }
    removeEventListener(type, fn) {
      this._listeners[type] = (this._listeners[type] || []).filter((f) => f !== fn);
    }
    _fire(type, ev) {
      ev.type = type;
      ev.target = this;
      const handler = this['on' + type];
      try { if (handler) handler.call(this, ev); } catch (e) { console.error('[VAFake] on' + type + ' threw', e); }
      (this._listeners[type] || []).slice().forEach((fn) => {
        try { fn.call(this, ev); } catch (e) { console.error('[VAFake] ' + type + ' listener threw', e); }
      });
    }
    send(data) {
      if (this.readyState !== 1) throw new DOMException('The socket is not open.', 'InvalidStateError');
      let msg;
      try { msg = JSON.parse(data); } catch (e) { T.other.push(String(data).slice(0, 200)); return; }
      fromPage(this, msg);
    }
    /** The page closes the socket. */
    close(code) {
      if (this.readyState >= 2) return;
      this.record.closedBy = 'page';
      this._end(code || 1005, '');
    }
    /** For onSetup: refuse this connection the way Google does. */
    refuse(reason, code) {
      this._serverClose(code || 1008, reason || '');
    }
    _serverClose(code, reason) {
      if (this.readyState >= 2) return;
      this.record.closedBy = 'server';
      this._end(code, reason);
    }
    _end(code, reason) {
      this.readyState = 3;
      this.record.code = code;
      setTimeout(() => this._fire('close', { code: code, reason: reason, wasClean: code === 1000 }), 0);
    }
    _deliver(obj) {
      if (this.readyState !== 1) return false;
      this._fire('message', { data: JSON.stringify(obj) });
      return true;
    }
  }
  FakeWS.CONNECTING = 0; FakeWS.OPEN = 1; FakeWS.CLOSING = 2; FakeWS.CLOSED = 3;

  // Only connections to Google are faked; anything else gets the real WebSocket.
  function RoutedWS(url, protocols) {
    if (String(url).indexOf(HOST) !== -1) return new FakeWS(url);
    return protocols === undefined ? new real.WebSocket(url) : new real.WebSocket(url, protocols);
  }
  RoutedWS.CONNECTING = 0; RoutedWS.OPEN = 1; RoutedWS.CLOSING = 2; RoutedWS.CLOSED = 3;

  function fromPage(sock, msg) {
    if (msg.setup) {
      sock.record.setup = msg.setup;
      T.setups.push(msg.setup);
      setTimeout(() => {
        if (sock.readyState !== 1) return;
        if (T.onSetup) {
          try { T.onSetup(msg.setup, sock); } catch (e) { console.error('[VAFake] onSetup threw', e); }
          if (sock.readyState !== 1) return;
        }
        const refusal = T.refusals.shift();
        if (refusal) { sock._serverClose(refusal.code, refusal.reason); return; }
        if (T.autoReady) {
          sock._deliver({ setupComplete: {} });
          if (T.autoHandle) sock._deliver({ sessionResumptionUpdate: { resumable: true, newHandle: 'fake-handle-' + (++seq) } });
        }
      }, T.latency);
      return;
    }
    const ri = msg.realtimeInput;
    if (ri) {
      if (ri.audio) { T.audioChunks++; T.audioMime = ri.audio.mimeType || ''; return; }
      if (ri.audioStreamEnd) { T.streamEnds++; return; }
      if (typeof ri.text === 'string') {
        T.texts.push(ri.text);
        if (T.onText) {
          setTimeout(() => {
            if (sock.readyState !== 1 || !T.onText) return;
            try { T.onText(ri.text, sock); } catch (e) { console.error('[VAFake] onText threw', e); }
          }, T.latency);
        }
        return;
      }
      if (ri.video) { T.videoFrames++; return; }
    }
    if (msg.toolResponse) {
      (msg.toolResponse.functionResponses || []).forEach((fr) => {
        T.toolResponses.push(fr);
        const resolve = waiting.get(fr.id);
        if (resolve) { waiting.delete(fr.id); resolve(fr.response); }
      });
      return;
    }
    T.other.push(msg);
  }

  /* ───────── Fake key check ───────── */

  function jsonResponse(status, body) {
    return new Response(JSON.stringify(body), { status: status, headers: { 'Content-Type': 'application/json' } });
  }

  function fakeFetch(input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.indexOf('https://' + HOST + '/') !== 0) return real.fetch.call(window, input, init);
    T.fetches.push(hideKey(url));
    if (T.key === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
    if (T.key === 'bad') {
      return Promise.resolve(jsonResponse(400, {
        error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' }
      }));
    }
    return Promise.resolve(jsonResponse(200, {
      models: T.models.map((m) => ({ name: 'models/' + m, supportedGenerationMethods: ['bidiGenerateContent'] }))
    }));
  }

  /* ───────── Fake microphone ───────── */

  function fakeGetUserMedia() {
    if (T.mic === 'deny') return Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
    if (T.mic === 'none') return Promise.reject(new DOMException('Requested device not found', 'NotFoundError'));
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!micRig) {
        const ctx = new AC();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 180;
        gain.gain.value = 0.0001;   // as good as silent until VAFake.talk()
        osc.connect(gain);
        osc.start();
        micRig = { ctx: ctx, gain: gain };
      }
      micRig.ctx.resume().catch(() => {});
      const dest = micRig.ctx.createMediaStreamDestination();
      micRig.gain.connect(dest);
      return Promise.resolve(dest.stream);
    } catch (e) {
      return Promise.reject(e);
    }
  }

  /* ───────── Fake agent audio ───────── */

  /** base64 PCM16 mono at 24 kHz: a soft hum, faded at the ends of a turn. */
  function tone(seconds, amp, fadeIn, fadeOut) {
    const rate = 24000;
    const n = Math.max(1, Math.round(rate * seconds));
    const a = amp == null ? 0.003 : amp;
    const pcm = new Int16Array(n);
    const ramp = Math.min(n / 2, rate * 0.02);
    for (let i = 0; i < n; i++) {
      let env = 1;
      if (fadeIn && i < ramp) env = i / ramp;
      if (fadeOut && n - i < ramp) env = (n - i) / ramp;
      pcm[i] = Math.round(Math.sin(2 * Math.PI * 220 * i / rate) * a * env * 32767);
    }
    const bytes = new Uint8Array(pcm.buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  T.tone = tone;

  window.VAFake = T;
})();
