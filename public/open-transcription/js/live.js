/* Live perception source: microphone -> PPA server (server/session.py) -> Stage 1 records.

   LiveClient keeps one mic stream and one WebSocket for the whole session. For each item it streams
   audio while recording and turns server messages into handler calls, the way MockPerception
   replays demo data:
     rec(rec)             a new ASR word or pause record (stage.asr set)
     update()             a record changed (phonemic / semantic patch, or a branch finished)
     insert(afterRid, r)  a record for an omitted word
     partial(words)       the uncommitted ASR tail
     end(msg, audio)      analysis finished; audio = { chunks, rate, env } for playback
     error(text)
     busy(text)           a public server is recording for as many visitors as it takes: nothing was started
     translation(msg)     lines of the transcript in another language (optional; an item with "translate")
     lost()               the connection closed mid-recording (optional; without it, error(text) is called)
   The mic must be reached over localhost or HTTPS (e.g. an SSH port forward). The server is the one that serves
   the page, or window.PPA_SERVER when the page is hosted elsewhere (open.html on the public site). */
(() => {
  const BRANCH = { phon: 'phon', sem: 'sem' };

  function merge(rec, patch) {
    Object.entries(patch).forEach(([k, v]) => {
      if (k === 'ui') Object.assign(rec.ui, v);
      else rec[k] = v;
    });
  }

  class LiveClient {
    constructor() {
      this.ws = null;
      this.status = null;
      this.ctx = null;
      this.node = null;
      this.stream = null;
      this.h = null;
      this.byRid = new Map();
      this.capture = null;
    }

    url() {
      const at = window.PPA_SERVER ? new URL(window.PPA_SERVER) : location;
      return `${at.protocol === 'https:' ? 'wss' : 'ws'}://${at.host}/ws`;
    }

    // Opens the socket; resolves with the server status once its models are ready.
    connect() {
      if (this.ready) return this.ready;
      this.ready = new Promise((resolve, reject) => {
        const ws = new WebSocket(this.url());
        ws.binaryType = 'arraybuffer';
        const fail = (why) => { this.ready = null; this.ws = null; reject(new Error(why)); };
        const timer = setTimeout(() => { ws.close(); fail('timeout'); }, 8000);
        ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', sample_rate: this.rate() }));
        ws.onerror = () => { clearTimeout(timer); fail('unreachable'); };
        ws.onclose = () => {
          if (this.ws !== ws) return;
          this.ws = null; this.ready = null;
          const h = this.h;
          if (h && h.lost) { this.h = null; h.lost(); }       // the recording is over: the page keeps what was heard
          else if (h) h.error('Lost the connection to the PPA server.');
        };
        ws.onmessage = (e) => {
          const m = JSON.parse(e.data);
          if (m.type === 'ready') { clearTimeout(timer); this.status = m; resolve(m); return; }
          this.onMessage(m);
        };
        this.ws = ws;
      });
      return this.ready;
    }

    // The device rate is what the AudioContext runs at; it is fixed once the context exists.
    rate() { return this.ctx ? this.ctx.sampleRate : 48000; }

    async mic() {
      if (this.node) return;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('The microphone needs this page on localhost or HTTPS.');
      }
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      this.ctx = new AudioContext();
      await this.ctx.audioWorklet.addModule('js/pcm-worklet.js');
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.node = new AudioWorkletNode(this.ctx, 'pcm-tap');
      src.connect(this.node);
      this.node.port.onmessage = (e) => this.onPcm(e.data);
      const t = this.stream.getAudioTracks()[0];
      this.trackSettings = t && t.getSettings ? t.getSettings() : {};
      // The hello sent on connect assumed 48 kHz; tell the server the real rate.
      if (this.ws) this.ws.send(JSON.stringify({ type: 'hello', sample_rate: this.rate() }));
    }

    async begin(item, handlers) {
      await this.mic();
      await this.connect();
      await this.ctx.resume();
      this.h = handlers;
      this.byRid = new Map();
      this.capture = { chunks: [], rate: this.rate(), env: [] };
      this.ws.send(JSON.stringify({ type: 'start', item }));
      this.node.port.postMessage({ on: true });
    }

    // Gives the microphone back (the browser's recording mark goes out) and closes the connection; the next
    // recording opens both again. For a page that records now and then (open.html), not the console.
    release() {
      if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
      if (this.ctx) this.ctx.close();
      this.stream = null; this.ctx = null; this.node = null;
      const ws = this.ws;
      this.ws = null; this.ready = null; this.h = null;
      if (ws) ws.close();
    }

    // Clinician pressed stop: stop sending audio and wait for the analysis to finish.
    stop() {
      if (this.node) this.node.port.postMessage({ on: false });
      if (this.ws) this.ws.send(JSON.stringify({ type: 'stop' }));
    }

    // Clinician left the item: drop it on the server too.
    cancel() {
      if (this.node) this.node.port.postMessage({ on: false });
      if (this.ws && this.h) this.ws.send(JSON.stringify({ type: 'cancel' }));
      this.h = null;
    }

    onPcm({ pcm, rms }) {
      if (!this.h || !this.ws) return;
      this.ws.send(pcm);
      this.capture.chunks.push(new Int16Array(pcm));
      this.capture.env.push(rms);
    }

    onMessage(m) {
      const h = this.h;
      if (!h) return;
      if (m.type === 'rec') {
        const r = m.rec;
        r.ui.stage = { asr: true, phon: r.ui.kind === 'pause', sem: false };
        this.byRid.set(r.ui.rid, r);
        h.rec(r);
      } else if (m.type === 'patch') {
        const r = this.byRid.get(m.rid);
        if (!r) return;
        merge(r, m.patch);
        if (BRANCH[m.stage]) r.ui.stage[BRANCH[m.stage]] = true;
        h.update();
      } else if (m.type === 'insert') {
        const r = m.rec;
        r.ui.stage = { asr: true, phon: true, sem: true };
        this.byRid.set(r.ui.rid, r);
        h.insert(m.after, r);
      } else if (m.type === 'stage') {
        m.rids.forEach((rid) => { const r = this.byRid.get(rid); if (r) r.ui.stage[BRANCH[m.stage]] = true; });
        h.update();
      } else if (m.type === 'partial') {
        h.partial(m.words);
      } else if (m.type === 'end') {
        this.h = null;
        if (this.node) this.node.port.postMessage({ on: false });
        h.end(m, this.capture);
      } else if (m.type === 'error') {
        h.error(m.message);
      } else if (m.type === 'translation') {
        if (h.translation) h.translation(m);
      } else if (m.type === 'busy') {
        this.h = null;
        if (this.node) this.node.port.postMessage({ on: false });
        if (h.busy) h.busy(m.message);
      }
    }
  }

  // Plays a captured response from `offset` seconds; returns a function that stops it.
  let playCtx = null;
  function play(audio, offset) {
    if (!audio || !audio.chunks.length) return () => {};
    playCtx = playCtx || new AudioContext();
    const n = audio.chunks.reduce((a, c) => a + c.length, 0);
    const buf = playCtx.createBuffer(1, n, audio.rate);
    const ch = buf.getChannelData(0);
    let k = 0;
    audio.chunks.forEach((c) => { for (let i = 0; i < c.length; i += 1) ch[k + i] = c[i] / 32768; k += c.length; });
    const src = playCtx.createBufferSource();
    src.buffer = buf;
    src.connect(playCtx.destination);
    playCtx.resume();
    src.start(0, Math.min(offset, buf.duration));
    return () => { try { src.stop(); } catch (e) { /* already ended */ } };
  }

  // Waveform height (0..1) at time t from per-20 ms RMS, taking the loudest block in [t - dt/2, t + dt/2].
  function envAt(env, t, dt) {
    const a = Math.max(0, Math.floor((t - dt / 2) / 0.02));
    const b = Math.min(env.length, Math.max(a + 1, Math.ceil((t + dt / 2) / 0.02)));
    let m = 0;
    for (let i = a; i < b; i += 1) m = Math.max(m, env[i]);
    return Math.min(1, Math.sqrt(m) * 2.4);
  }

  window.PPA_LIVE = { LiveClient, play, envAt };
})();
