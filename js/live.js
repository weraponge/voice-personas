/*
 * Gemini Live API session over a raw WebSocket (client-to-server).
 *
 * Handles the protocol (setup, realtime input, server content, tool calls) and
 * keeps one logical conversation alive across the ~10 minute connection
 * lifetime using session-resumption handles, GoAway notices and backoff.
 *
 * Protocol reference: https://aistudio.google.com/docs/live-api
 */
(function () {
  'use strict';

  const WS_URL = 'wss://generativelanguage.googleapis.com/ws/' +
    'google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

  const RETRY_DELAYS = [300, 800, 1500, 3000, 5000];
  const OUTBOX_LIMIT = 120;  // about 3.5 s of 30 ms audio chunks

  // Close reasons that will not get better by retrying.
  const FATAL_RE = /api[ _]?key|permission|denied|quota|rate.?limit|resource[_ ]?exhausted|billing|payment|not found|not supported|unsupported|invalid|unknown name|unregistered|blocked|expired/i;
  const QUOTA_RE = /quota|rate.?limit|resource[_ ]?exhausted|too many requests/i;

  function parseDuration(value) {
    // Protobuf Duration as JSON: "9.5s". Be liberal in what we accept.
    if (typeof value === 'number') return value * 1000;
    if (typeof value === 'string') {
      const n = parseFloat(value);
      if (!isNaN(n)) return n * 1000;
    }
    if (value && typeof value === 'object' && value.seconds != null) return Number(value.seconds) * 1000;
    return 5000;
  }

  // A WebSocket close reason is capped at 123 bytes, so Google's sentence is
  // often cut off in the middle of its "for more information" link.
  function cleanReason(reason) {
    return String(reason || '')
      .replace(/\s*For more information on this error.*$/i, '')
      .replace(/\s*https?:\/\/\S*$/i, '')
      .trim();
  }

  /**
   * Turn a close event into { kind, message, reason, code }.
   * kind: key | quota | billing | access | unsupported | config | refused | network
   * quota, billing, access, unsupported and config mean Google looked at the
   * request and said no - the caller may retry with a simpler configuration.
   * "refused" is any other reason Google gave; "network" is no reason at all.
   */
  function describeClose(code, reason, everReady) {
    const r = cleanReason(reason);
    const info = { kind: 'refused', message: 'Gemini closed the session.', reason: r, code: code };
    if (/api[ _]?key/i.test(r)) {
      info.kind = 'key';
      info.message = 'Google rejected the API key. Copy it again from aistudio.google.com/apikey.';
    } else if (QUOTA_RE.test(r)) {
      info.kind = 'quota';
      info.message = 'Google refused this session with a quota error.';
    } else if (/billing|payment/i.test(r)) {
      info.kind = 'billing';
      info.message = 'Google says this needs billing on the key’s project.';
    } else if (/permission|denied|verif/i.test(r)) {
      info.kind = 'access';
      info.message = 'Google denied access for this key’s project.';
    } else if (/not found|not supported|unsupported|not available/i.test(r)) {
      info.kind = 'unsupported';
      info.message = 'Google did not accept the model or one of its settings.';
    } else if (/invalid|unknown name|cannot find field|not allowed|not enabled|precondition/i.test(r)) {
      info.kind = 'config';
      info.message = 'Google rejected one of the session settings.';
    } else if (!r) {
      info.kind = 'network';
      info.message = everReady
        ? 'The connection to Gemini was lost.'
        : 'Could not reach Gemini Live (code ' + code + '). Check your internet connection, VPN or firewall and try again.';
    }
    return info;
  }

  class LiveSession {
    /**
     * @param {object} opts
     * @param {string} opts.apiKey
     * @param {(ctx: {handle: string|null, isReconnect: boolean}) => object} opts.buildSetup
     *        Returns the BidiGenerateContentSetup payload for a (re)connection.
     * @param {object} opts.on  Event handlers: state, ready, audio, input,
     *        output, thought, interrupted, generationComplete, turnComplete,
     *        toolCall, toolCancel, grounding, usage, error.
     */
    constructor(opts) {
      this.apiKey = opts.apiKey;
      this.buildSetup = opts.buildSetup;
      this.on = opts.on || {};
      this.ws = null;
      this.state = 'idle';
      this.gen = 0;              // connection generation; stale sockets are ignored
      this.ready = false;        // setupComplete received on the current socket
      this.everReady = false;
      this.userClosed = false;
      this.handle = null;        // latest session-resumption handle
      this.usedHandle = false;
      this.retries = 0;
      this.retryTimer = null;
      this.outbox = [];
      this.goAwayTimer = null;
      this.reconnectPending = false;
      this.decoder = new TextDecoder();
    }

    _emit(name, arg) {
      const fn = this.on[name];
      if (!fn) return;
      try { fn(arg); } catch (e) { console.error('[live] handler "' + name + '" failed', e); }
    }

    _setState(state) {
      this.state = state;
      this._emit('state', { state: state });
    }

    connect() {
      this.userClosed = false;
      this._open(false);
    }

    _open(isReconnect) {
      const gen = ++this.gen;
      this.ready = false;
      this._setState(isReconnect ? 'reconnecting' : 'connecting');

      let ws;
      try {
        ws = new WebSocket(WS_URL + '?key=' + encodeURIComponent(this.apiKey));
      } catch (e) {
        this._fail({ kind: 'network', message: 'Could not open a connection: ' + (e && e.message ? e.message : e) });
        return;
      }
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      ws.onopen = () => {
        if (gen !== this.gen) return;
        this.usedHandle = !!this.handle;
        let setup;
        try {
          setup = this.buildSetup({ handle: this.handle, isReconnect: isReconnect });
        } catch (e) {
          this._fail({ kind: 'network', message: 'Could not build the session config: ' + (e && e.message ? e.message : e) });
          return;
        }
        ws.send(JSON.stringify({ setup: setup }));
      };

      ws.onmessage = (ev) => {
        if (gen !== this.gen) return;
        let msg;
        try {
          msg = JSON.parse(typeof ev.data === 'string' ? ev.data : this.decoder.decode(ev.data));
        } catch (e) {
          return;
        }
        this._handle(msg);
      };

      ws.onerror = () => { /* the close event carries the useful details */ };

      ws.onclose = (ev) => {
        if (gen !== this.gen) return;
        this._onClose(ev);
      };
    }

    _handle(msg) {
      if (msg.setupComplete) {
        const first = !this.everReady;
        this.ready = true;
        this.everReady = true;
        // Only forgive earlier failures once this connection has proved
        // stable; otherwise a connect-then-crash loop would retry forever.
        clearTimeout(this.stableTimer);
        this.stableTimer = setTimeout(() => { this.retries = 0; }, 20000);
        this._setState('open');
        this._emit('ready', { first: first, resumed: this.usedHandle });
        const queued = this.outbox;
        this.outbox = [];
        for (let i = 0; i < queued.length; i++) this.ws.send(JSON.stringify(queued[i]));
      }

      const sc = msg.serverContent;
      if (sc) {
        const parts = sc.modelTurn && sc.modelTurn.parts;
        if (parts) {
          for (let i = 0; i < parts.length; i++) {
            const p = parts[i];
            if (p.inlineData && p.inlineData.data) this._emit('audio', p.inlineData.data);
            else if (p.text && p.thought) this._emit('thought', p.text);
          }
        }
        if (sc.interimInputTranscription && sc.interimInputTranscription.text) {
          this._emit('input', { text: sc.interimInputTranscription.text, interim: true });
        }
        if (sc.inputTranscription && sc.inputTranscription.text) {
          this._emit('input', { text: sc.inputTranscription.text, interim: false });
        }
        if (sc.outputTranscription && sc.outputTranscription.text) {
          this._emit('output', sc.outputTranscription.text);
        }
        if (sc.groundingMetadata) this._emit('grounding', sc.groundingMetadata);
        if (sc.interrupted) this._emit('interrupted');
        if (sc.generationComplete) this._emit('generationComplete');
        if (sc.turnComplete) this._emit('turnComplete', { status: sc.interactionStatus || null });
      }

      if (msg.toolCall && msg.toolCall.functionCalls) {
        this._emit('toolCall', { calls: msg.toolCall.functionCalls, gen: this.gen });
      }
      if (msg.toolCallCancellation && msg.toolCallCancellation.ids) {
        this._emit('toolCancel', msg.toolCallCancellation.ids);
      }

      const upd = msg.sessionResumptionUpdate;
      if (upd && upd.resumable && upd.newHandle) {
        this.handle = upd.newHandle;
        // A fresh handle marks a clean point: ideal moment for a planned hop.
        if (this.reconnectPending) this._plannedReconnect();
      }

      if (msg.goAway) {
        const ms = parseDuration(msg.goAway.timeLeft);
        this.reconnectPending = true;
        clearTimeout(this.goAwayTimer);
        this.goAwayTimer = setTimeout(() => this._plannedReconnect(), Math.max(0, ms - 2500));
      }

      if (msg.usageMetadata) this._emit('usage', msg.usageMetadata);
    }

    /** Hop to a new connection before the server drops this one. */
    _plannedReconnect() {
      if (!this.reconnectPending || this.userClosed) return;
      this.reconnectPending = false;
      clearTimeout(this.goAwayTimer);
      const old = this.ws;
      this.gen++;   // silence the old socket's events
      try { if (old) old.close(1000); } catch (e) { /* ignore */ }
      this._open(true);
    }

    _onClose(ev) {
      const wasReady = this.ready;
      this.ready = false;
      this.reconnectPending = false;
      clearTimeout(this.goAwayTimer);
      clearTimeout(this.stableTimer);
      if (this.userClosed) {
        this._setState('closed');
        return;
      }

      const reason = ev.reason || '';
      const info = describeClose(ev.code, reason, this.everReady);
      // Never got a session: there is nothing to resume, so report it.
      if (!this.everReady) {
        this._fail(info);
        return;
      }
      // Did a resume attempt get turned away before setup completed?
      const resumeRejected = !wasReady && this.usedHandle && !!this.handle;
      if (FATAL_RE.test(reason)) {
        if (!resumeRejected) {
          this._fail(info);
          return;
        }
        this.handle = null;   // stale handle: fall back to a fresh session
      } else if (resumeRejected && this.retries >= 1) {
        this.handle = null;   // resuming failed twice: stop insisting
      }
      if (this.retries >= RETRY_DELAYS.length) {
        info.message = (info.kind === 'network' ? 'The connection to Gemini kept dropping.' : info.message) +
          ' Reconnecting did not work.';
        this._fail(info);
        return;
      }

      const delay = RETRY_DELAYS[this.retries++];
      this._setState('reconnecting');
      clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => {
        if (!this.userClosed) this._open(true);
      }, delay);
    }

    /** @param {{kind: string, message: string, reason?: string, code?: number}} info */
    _fail(info) {
      const hadSession = this.everReady;
      this.userClosed = true;
      this.ready = false;
      clearTimeout(this.goAwayTimer);
      clearTimeout(this.retryTimer);
      clearTimeout(this.stableTimer);
      try { if (this.ws) this.ws.close(); } catch (e) { /* ignore */ }
      this._setState('closed');
      this._emit('error', {
        kind: info.kind,
        message: info.message,
        reason: info.reason || '',
        code: info.code || 0,
        hadSession: hadSession
      });
    }

    _send(obj, queueWhileDown) {
      if (this.ready && this.ws && this.ws.readyState === 1) {
        this.ws.send(JSON.stringify(obj));
        return true;
      }
      if (queueWhileDown && this.everReady && !this.userClosed) {
        this.outbox.push(obj);
        if (this.outbox.length > OUTBOX_LIMIT) this.outbox.shift();
      }
      return false;
    }

    /** base64 PCM16 mono. Buffered briefly across reconnects. */
    sendAudio(b64, rate) {
      return this._send({ realtimeInput: { audio: { data: b64, mimeType: 'audio/pcm;rate=' + rate } } }, true);
    }

    /** Tell the server the mic went quiet on purpose (mute) so it flushes. */
    sendAudioStreamEnd() {
      return this._send({ realtimeInput: { audioStreamEnd: true } }, false);
    }

    sendText(text) {
      return this._send({ realtimeInput: { text: text } }, true);
    }

    /** One JPEG/PNG frame, at most one per second. */
    sendVideo(b64, mimeType) {
      return this._send({ realtimeInput: { video: { data: b64, mimeType: mimeType || 'image/jpeg' } } }, false);
    }

    /**
     * Answer tool calls. `gen` is the connection generation the call arrived
     * on; answers for a connection that no longer exists are dropped, because
     * a resumed session never saw that call.
     */
    sendToolResponse(functionResponses, gen) {
      if (gen !== this.gen) return false;
      return this._send({ toolResponse: { functionResponses: functionResponses } }, false);
    }

    /** gemini-4-live: swap the system instruction mid-session, no reconnect. */
    sendContextUpdate(systemInstructionText) {
      return this._send({
        contextUpdate: { systemInstruction: { parts: [{ text: systemInstructionText }] } }
      }, false);
    }

    close() {
      this.userClosed = true;
      this.ready = false;
      this.outbox = [];
      clearTimeout(this.goAwayTimer);
      clearTimeout(this.retryTimer);
      clearTimeout(this.stableTimer);
      try { if (this.ws) this.ws.close(1000); } catch (e) { /* ignore */ }
      this._setState('closed');
    }
  }

  window.VA = window.VA || {};
  window.VA.LiveSession = LiveSession;
})();
