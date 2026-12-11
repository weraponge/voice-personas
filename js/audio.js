/*
 * Audio engine.
 *
 *   Mic  -> 16 kHz mono PCM16 chunks (30 ms each), with echo cancellation.
 *   Play <- 24 kHz mono PCM16 chunks, queued gaplessly, flushed instantly on barge-in.
 *
 * Both directions run in AudioWorklets so the main thread never touches samples
 * on the hot path. The worklet code is inlined (loaded from a Blob URL) so the
 * app has no build step and works from any static host.
 */
(function () {
  'use strict';

  const INPUT_RATE = 16000;   // what the Live API wants natively
  const OUTPUT_RATE = 24000;  // what the Live API always returns

  // Runs on the audio thread. Keep it free of backticks and "${".
  const WORKLET_SOURCE = `
    // Downsamples the mic to the target rate with a box filter and emits
    // fixed-size Int16 chunks plus their RMS level.
    class VACapture extends AudioWorkletProcessor {
      constructor(options) {
        super();
        const o = (options && options.processorOptions) || {};
        this.ratio = Math.max(1, sampleRate / (o.targetRate || 16000));
        this.chunk = o.chunkSamples || 480;
        this.buf = new Int16Array(this.chunk);
        this.n = 0;
        this.acc = 0;
        this.accCount = 0;
        this.phase = 0;
        this.sq = 0;
      }
      process(inputs) {
        const ch = inputs[0] && inputs[0][0];
        if (!ch) return true;
        for (let i = 0; i < ch.length; i++) {
          this.acc += ch[i];
          this.accCount++;
          this.phase += 1;
          if (this.phase >= this.ratio) {
            this.phase -= this.ratio;
            let s = this.acc / this.accCount;
            this.acc = 0;
            this.accCount = 0;
            if (s > 1) s = 1; else if (s < -1) s = -1;
            this.sq += s * s;
            this.buf[this.n++] = s < 0 ? s * 32768 : s * 32767;
            if (this.n === this.chunk) {
              const out = this.buf;
              const rms = Math.sqrt(this.sq / this.chunk);
              this.port.postMessage({ pcm: out.buffer, rms: rms }, [out.buffer]);
              this.buf = new Int16Array(this.chunk);
              this.n = 0;
              this.sq = 0;
            }
          }
        }
        return true;
      }
    }
    registerProcessor('va-capture', VACapture);

    // Plays queued PCM from a growable ring buffer. Linear-interpolates if the
    // context rate differs from the source rate. A short pre-roll absorbs
    // network jitter; "flush" drops everything queued (barge-in).
    class VAPlayer extends AudioWorkletProcessor {
      constructor(options) {
        super();
        const o = (options && options.processorOptions) || {};
        this.srcRate = o.sourceRate || 24000;
        this.step = this.srcRate / sampleRate;
        this.cap = this.srcRate * 30;
        this.ring = new Float32Array(this.cap);
        this.w = 0;            // absolute index of the next sample to write
        this.r = 0;            // absolute (fractional) read position
        this.playing = false;
        this.preroll = Math.floor(this.srcRate * 0.05);
        this.waitBlocks = 0;
        this.last = 0;         // last sample sent to the speakers
        this.declick = false;
        this.sq = 0;
        this.sqN = 0;
        this.blocks = 0;
        this.port.onmessage = (e) => {
          const d = e.data;
          if (d.type === 'audio') {
            this.push(new Int16Array(d.pcm, 0, d.pcm.byteLength >> 1));
          } else if (d.type === 'flush') {
            this.r = this.w;
            this.waitBlocks = 0;
            this.declick = true;
            if (this.playing) {
              this.playing = false;
              this.port.postMessage({ type: 'state', playing: false });
            }
          }
        };
      }
      push(pcm) {
        const need = (this.w - Math.floor(this.r)) + pcm.length + 2;
        if (need > this.cap) this.grow(need);
        let idx = this.w % this.cap;
        for (let i = 0; i < pcm.length; i++) {
          this.ring[idx] = pcm[i] / 32768;
          if (++idx === this.cap) idx = 0;
        }
        this.w += pcm.length;
      }
      grow(need) {
        let cap = this.cap;
        while (cap < need) cap *= 2;
        const ring = new Float32Array(cap);
        for (let a = Math.floor(this.r); a < this.w; a++) ring[a % cap] = this.ring[a % this.cap];
        this.ring = ring;
        this.cap = cap;
      }
      process(inputs, outputs) {
        const out = outputs[0];
        const o0 = out[0];
        const n = o0.length;

        if (this.declick) {
          // Ramp the last played sample to zero so a flush does not click.
          this.declick = false;
          for (let i = 0; i < n; i++) o0[i] = this.last * (1 - (i + 1) / n);
          this.last = 0;
        } else {
          if (!this.playing) {
            const avail = this.w - this.r - 1;
            if (avail >= this.preroll || (avail > 0 && ++this.waitBlocks > 20)) {
              this.playing = true;
              this.waitBlocks = 0;
              this.port.postMessage({ type: 'state', playing: true });
            }
          }
          if (this.playing) {
            let dry = false;
            for (let i = 0; i < n; i++) {
              if (this.w - this.r - 1 <= 0) { o0[i] = 0; dry = true; continue; }
              const i0 = Math.floor(this.r);
              const f = this.r - i0;
              const a = this.ring[i0 % this.cap];
              const b = this.ring[(i0 + 1) % this.cap];
              const s = a + (b - a) * f;
              this.r += this.step;
              o0[i] = s;
              this.sq += s * s;
            }
            this.last = o0[n - 1];
            if (dry) {
              this.playing = false;
              this.waitBlocks = 0;
              this.port.postMessage({ type: 'state', playing: false });
            }
          }
        }

        for (let c = 1; c < out.length; c++) out[c].set(o0);

        this.sqN += n;
        if (++this.blocks >= 6) {
          this.port.postMessage({ type: 'level', rms: Math.sqrt(this.sq / this.sqN) });
          this.blocks = 0;
          this.sq = 0;
          this.sqN = 0;
        }
        return true;
      }
    }
    registerProcessor('va-player', VAPlayer);
  `;

  const AC = window.AudioContext || window.webkitAudioContext;
  let workletUrl = null;

  function getWorkletUrl() {
    if (!workletUrl) {
      workletUrl = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'text/javascript' }));
    }
    return workletUrl;
  }

  function makeContext(sampleRate) {
    try {
      return new AC({ sampleRate: sampleRate, latencyHint: 'interactive' });
    } catch (e) {
      return new AC({ latencyHint: 'interactive' });
    }
  }

  function bufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let bin = '';
    const STEP = 0x8000;
    for (let i = 0; i < bytes.length; i += STEP) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + STEP));
    }
    return btoa(bin);
  }

  function base64ToBuffer(b64) {
    const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  class AudioEngine {
    constructor() {
      this.onChunk = null;     // (ArrayBuffer pcm16, rms) => void, every 30 ms
      this.onPlayback = null;  // (playing: boolean) => void
      this.micLevel = 0;       // RMS 0..1
      this.outLevel = 0;       // RMS 0..1
      this.playing = false;
      this.micRate = INPUT_RATE;
      this.outCtx = null;
      this.inCtx = null;
      this.stream = null;
      this.player = null;
      this.capture = null;
      this.stopped = false;
    }

    static get supported() {
      return !!(AC && window.AudioWorkletNode && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    }

    /** Must be called from a user gesture (click / key press). */
    async start() {
      if (!AudioEngine.supported) {
        const err = new Error('This browser does not support real-time audio. Use a current Chrome, Edge, Firefox or Safari.');
        err.name = 'UnsupportedError';
        throw err;
      }
      // Create and resume the contexts synchronously, while the gesture is
      // still "live" - the mic permission prompt below can outlast it.
      this.outCtx = makeContext(OUTPUT_RATE);
      this.inCtx = makeContext(INPUT_RATE);
      this.outCtx.resume().catch(() => {});
      this.inCtx.resume().catch(() => {});

      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
          video: false
        });
        if (this.stopped) throw new Error('cancelled');
        await this._setupOutput();
        await this._setupInput();
        if (this.stopped) throw new Error('cancelled');
      } catch (e) {
        this.stop();
        throw e;
      }
    }

    async _setupOutput() {
      await this.outCtx.audioWorklet.addModule(getWorkletUrl());
      this.player = new AudioWorkletNode(this.outCtx, 'va-player', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: { sourceRate: OUTPUT_RATE }
      });
      this.player.port.onmessage = (e) => {
        const d = e.data;
        if (d.type === 'level') {
          this.outLevel = d.rms;
        } else if (d.type === 'state') {
          this._setPlaying(d.playing);
        }
      };
      this.player.connect(this.outCtx.destination);
    }

    async _setupInput() {
      let source;
      try {
        source = this.inCtx.createMediaStreamSource(this.stream);
      } catch (e) {
        // Some browsers refuse a mic stream on a context with a different
        // sample rate. Fall back to the hardware rate; the worklet resamples.
        try { this.inCtx.close(); } catch (_) { /* ignore */ }
        this.inCtx = new AC({ latencyHint: 'interactive' });
        source = this.inCtx.createMediaStreamSource(this.stream);
      }
      await this.inCtx.audioWorklet.addModule(getWorkletUrl());
      this.micRate = Math.min(INPUT_RATE, this.inCtx.sampleRate);
      this.capture = new AudioWorkletNode(this.inCtx, 'va-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 1,
        channelCountMode: 'explicit',
        processorOptions: { targetRate: this.micRate, chunkSamples: Math.round(this.micRate * 0.03) }
      });
      this.capture.port.onmessage = (e) => {
        this.micLevel = e.data.rms;
        if (this.onChunk) this.onChunk(e.data.pcm, e.data.rms);
      };
      // Route through a silent gain into the destination so the graph is
      // always pulled, without ever playing the mic back.
      const sink = this.inCtx.createGain();
      sink.gain.value = 0;
      source.connect(this.capture);
      this.capture.connect(sink);
      sink.connect(this.inCtx.destination);
      if (this.inCtx.state === 'suspended') await this.inCtx.resume().catch(() => {});
      if (this.outCtx.state === 'suspended') await this.outCtx.resume().catch(() => {});
    }

    _setPlaying(playing) {
      if (this.playing === playing) return;
      this.playing = playing;
      if (!playing) this.outLevel = 0;
      if (this.onPlayback) this.onPlayback(playing);
    }

    /** Queue a base64 PCM16 chunk from the model. */
    play(b64) {
      if (!this.player) return;
      const buf = base64ToBuffer(b64);
      this.player.port.postMessage({ type: 'audio', pcm: buf }, [buf]);
    }

    /** Drop everything queued - the user interrupted. */
    flush() {
      if (!this.player) return;
      this.player.port.postMessage({ type: 'flush' });
      this._setPlaying(false);
    }

    setMuted(muted) {
      if (!this.stream) return;
      this.stream.getAudioTracks().forEach((t) => { t.enabled = !muted; });
      if (muted) this.micLevel = 0;
    }

    /** Two soft notes - used for timers. */
    chime() {
      const ctx = this.outCtx;
      if (!ctx || ctx.state === 'closed') return;
      AudioEngine.chimeOn(ctx);
    }

    static chimeOn(ctx) {
      const t0 = ctx.currentTime + 0.02;
      [[880, 0], [1174.66, 0.16]].forEach(([freq, offset]) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t0 + offset);
        gain.gain.exponentialRampToValueAtTime(0.22, t0 + offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + 0.5);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0 + offset);
        osc.stop(t0 + offset + 0.55);
      });
    }

    /** Chime without an active call (timer finished after hanging up). */
    static standaloneChime() {
      if (!AC) return;
      try {
        const ctx = new AC();
        ctx.resume().catch(() => {});
        AudioEngine.chimeOn(ctx);
        setTimeout(() => { ctx.close().catch(() => {}); }, 1200);
      } catch (e) { /* audio is best-effort here */ }
    }

    stop() {
      this.stopped = true;
      this.onChunk = null;
      this.onPlayback = null;
      if (this.stream) {
        this.stream.getTracks().forEach((t) => t.stop());
        this.stream = null;
      }
      [this.capture, this.player].forEach((node) => {
        if (node) {
          try { node.port.onmessage = null; node.disconnect(); } catch (e) { /* ignore */ }
        }
      });
      this.capture = null;
      this.player = null;
      [this.inCtx, this.outCtx].forEach((ctx) => {
        if (ctx && ctx.state !== 'closed') ctx.close().catch(() => {});
      });
      this.inCtx = null;
      this.outCtx = null;
      this.playing = false;
      this.micLevel = 0;
      this.outLevel = 0;
    }
  }

  window.VA = window.VA || {};
  window.VA.AudioEngine = AudioEngine;
  window.VA.bufferToBase64 = bufferToBase64;
})();
