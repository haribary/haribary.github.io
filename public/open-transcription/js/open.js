/* Open transcription alone (open.html): one page, no account. Press record and talk; the server writes the words
   (Fusion), tells the voices apart and marks the sound and word errors of the person who talks most, exactly as an
   Open transcription session in the app does (js/app.js sends the same item). The transcript is the app's own
   (js/transcript.js, js/label-view.js, data/labels.js): this file only records, draws and plays back.

   Spanish mode (the Español button, or #es in the address): the item says the speech is Spanish and asks for its
   English translation. The words, the speakers and the marks are the same pipeline in Spanish (server/lang.py); the
   translation arrives line by line as the words are committed (server/translate.py) and is shown under the transcript.

   The server is the one that serves the page, or window.PPA_SERVER (config.js) on the public site. A public server
   records for a few visitors at once and for a few minutes each (its /health says so: `public`). Nothing is kept:
   the recording lives in this tab until it is closed or another one is made. */
(() => {
  'use strict';
  const { LABELS } = window.PPA_DATA;
  const SC = window.PPA_SCORING;
  const T = window.PPA_TRANSCRIPT;
  const V = window.PPA_LABEL_VIEW;
  const { $, esc, mmss, tclock, icon, toast } = window.PPA_UI;
  const SERVER = (window.PPA_SERVER || '').replace(/\/$/, '');

  const S = {
    s: SC.newItem(),      // the recording on screen, in the console's shape: { recs, review, dur, audio, env }
    rec: null,            // while recording or finishing: { t0, stopping, started, partialWords, env }
    health: null,         // the server's /health; null when it does not answer
    asked: false,         // /health has been asked at least once
    client: null,
    play: { on: false, t: 0, last: 0, raf: 0, stop: null },
    pop: null,
    seen: new Set(),
    labSeen: new Set(),
    es: location.hash === '#es',      // Spanish mode: what the next recording will be
  };
  // A recording's translation: lines that will not change, and the last ones, which still do.
  const noLines = () => ({ closed: [], open: [], error: null });
  S.s.tr = noLines();
  const el = { state: $('#state'), toks: $('#toks'), stats: $('#stats'), status: $('#txStatus'), note: $('#note'),
    recBtn: $('#recBtn'), recT: $('#recT'), waveRow: $('#waveRow'), wave: $('#wave'), waveT: $('#waveT'),
    playBtn: $('#playBtn'), pop: $('#pop'), box: $('#toks').parentElement, lede: $('#lede'), langBtn: $('#langBtn'),
    trCard: $('#trCard'), trBody: $('#trBody'), trStatus: $('#trStatus') };
  const LEDE = {
    en: el.lede.textContent,
    es: 'Spanish mode: press record and speak Spanish. The words appear as they are spoken, with the sound errors and word errors of the person who talks most marked, and the English translation follows below.',
  };

  // ── the server ─────────────────────────────────────────────────
  // What the page can do right now, from /health: { ok, text (the badge), why (shown when record is pressed) }.
  function server() {
    const h = S.health;
    if (!h || !h.ok) return { ok: false, text: S.asked ? 'Offline' : 'Connecting', why: 'The transcription server is not running right now. Try again later.' };
    const pub = h.public;
    if (pub && pub.free <= 0 && !S.rec) return { ok: false, busy: true, text: 'Busy', why: 'Other people are recording right now. Try again in a minute.' };
    const fusion = (h.pipelines || {}).fusion;
    if (fusion === 'loading') return { ok: true, text: 'Starting up' };
    return { ok: true, text: 'Ready' };
  }
  const maxSecs = () => (S.health && S.health.public ? S.health.public.max_s : null);
  const span = (secs) => (secs % 60 ? `${Math.round(secs)} seconds` : secs === 60 ? 'a minute' : `${secs / 60} minutes`);

  async function ask() {
    try {
      // A server that is switched off answers nothing, or its CDN answers for it after half a minute: do not wait.
      const r = await fetch(`${SERVER}/health`, { cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(6000) : undefined });
      S.health = r.ok ? await r.json() : null;
    } catch (e) { S.health = null; }
    S.asked = true;
    renderState();
  }
  // Asked again while the page is in view and idle, so the badge is true when record is pressed.
  setInterval(() => { if (!document.hidden && !S.rec) ask(); }, 15000);

  function renderState() {
    const now = server();
    el.state.textContent = S.rec ? (S.rec.stopping ? 'Finishing' : 'Recording') : now.text;
    el.state.classList.toggle('is-live', !!S.rec && !S.rec.stopping);
    el.state.classList.toggle('is-off', !S.rec && !now.ok);
    el.state.title = S.rec ? '' : now.why || '';
    const h = S.health;
    const max = maxSecs();
    el.note.innerHTML = [
      'A research demo, not a medical device.',
      'The sound goes to our server to be written down and is not kept.',
      h && h.llm_available ? `The words, not the sound, are sent to OpenAI to be marked${S.es ? ' and translated' : ''}.` : '',
      max ? `A recording is up to ${span(max)} long.` : '',
      'Record only people who have agreed to it.',
    ].filter(Boolean).map(esc).join(' ');
    renderMode();
  }

  // ── Spanish mode ───────────────────────────────────────────────
  const canSpanish = () => !!(S.health && (S.health.languages || []).includes('es'));

  function renderMode() {
    // The button is offered once the server says it takes Spanish (an older server does not).
    el.langBtn.hidden = !canSpanish() && !S.es;
    el.langBtn.setAttribute('aria-pressed', String(S.es));
    el.langBtn.disabled = !!S.rec || !canSpanish();
    el.lede.textContent = LEDE[S.es ? 'es' : 'en'];
    const tr = S.s.tr;
    el.trCard.hidden = !(S.es || tr.closed.length || tr.open.length);
  }

  function setSpanish(on) {
    if (S.rec) return;
    S.es = on;
    history.replaceState(null, '', on ? '#es' : location.pathname + location.search);
    renderState(); renderTokens(); renderLines();
  }

  // Who a line belongs to, by the words it covers, named as the transcript names its turns (js/transcript.js).
  const side = (u) => u.speaker || (u.voice ? `voice:${u.voice}` : null);
  function wordsOf(line) {
    return S.s.recs.filter((r) => r.ui.kind === 'word' && r.ui.rid >= line.from && r.ui.rid <= line.to);
  }
  function whoOf(line, sides, voices) {
    const n = new Map();
    wordsOf(line).forEach((r) => { const k = side(r.ui); if (k) n.set(k, (n.get(k) || 0) + 1); });
    const top = [...n.entries()].sort((a, b) => b[1] - a[1])[0];
    if (!top || sides.size < 2) return { key: top ? top[0] : null, name: '' };
    const k = top[0];
    return { key: k, name: k === 'other' ? 'Other' : k === 'patient' ? 'Patient' : `Speaker ${voices.indexOf(k.slice(6)) + 1}` };
  }

  function renderLines() {
    const tr = S.s.tr;
    renderMode();
    if (el.trCard.hidden) return;
    const lines = [...tr.closed.map((l) => ({ ...l, open: false })), ...tr.open.map((l) => ({ ...l, open: true }))];
    const words = S.s.recs.filter((r) => r.ui.kind === 'word');
    const sides = new Set(words.map((r) => side(r.ui)).filter(Boolean));
    const voices = [...new Set(S.s.recs.map((r) => r.ui.voice).filter(Boolean))];
    const atEnd = el.trBody.scrollHeight - el.trBody.scrollTop - el.trBody.clientHeight < 60;
    let last = null;
    el.trBody.innerHTML = lines.map((l) => {
      const who = whoOf(l, sides, voices);
      const head = who.name && who.key !== last ? `<span class="tr-who">${esc(who.name)}</span>` : '';
      last = who.key;
      // A line still being said ends in an ellipsis; a new speaker's first line starts with a capital.
      let text = l.open && S.rec ? `${l.text.replace(/[.…]+$/, '')}…` : l.text;
      if (head) text = text.charAt(0).toUpperCase() + text.slice(1);
      return `<p class="tr-line${l.open ? ' is-open' : ''}${who.key === 'other' ? ' is-other' : ''}" data-from="${l.from}" data-to="${l.to}">${head}${esc(text)}</p>`;
    }).join('') || `<p class="tr-empty">${tr.error ? esc(`No translation right now: ${tr.error}.`)
      : S.rec ? 'The translation follows the words by a few seconds.'
        : S.health && !S.health.llm_available ? 'The translation is not available on this server right now; the Spanish transcript is.'
          : 'The English translation of what is said appears here.'}</p>`;
    el.trStatus.textContent = lines.length && tr.error ? 'Paused' : '';
    el.trStatus.title = tr.error || '';
    if (S.rec && atEnd) el.trBody.scrollTop = el.trBody.scrollHeight;
  }

  // A line of the translation was pressed: show its words in the transcript.
  function showWords(line) {
    const from = +line.dataset.from; const to = +line.dataset.to;
    let first = null;
    el.toks.querySelectorAll('.tok[data-i]').forEach((t) => {
      const r = S.s.recs[+t.dataset.i];
      const hit = !!r && r.ui.kind === 'word' && r.ui.rid >= from && r.ui.rid <= to;
      t.classList.remove('is-flash');
      if (hit) { void t.offsetWidth; t.classList.add('is-flash'); first = first || t; }
    });
    if (first) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  // ── transcript ─────────────────────────────────────────────────
  const playingAt = (r) => S.play.on && S.play.t >= r.t_start && S.play.t <= r.t_end;

  function renderTokens() {
    const s = S.s;
    const tail = S.rec && S.rec.partialWords.length
      ? `<span class="toks-partial" aria-live="polite">${esc(S.rec.partialWords.join(' '))}…</span>` : '';
    if (!s.recs.length && !tail) {
      el.toks.innerHTML = S.rec && S.rec.started
        ? '<p class="toks-empty"><span class="listening"><i></i><i></i><i></i></span>Listening…</p>'
        : S.rec ? '<p class="toks-empty">Opening the microphone…</p>'
          : `<p class="toks-empty">${S.es ? 'Nothing recorded yet. Speak Spanish for a minute: tell about your day, or describe a picture. Two people can talk and each is told apart.'
            : 'Nothing recorded yet. Talk for a minute about your day, or describe a picture; two people can talk and each is told apart.'}</p>`;
    } else {
      const o = { seen: S.seen, labSeen: S.labSeen, waiting: !!S.rec, flow: true };
      // The newest words stay in view while recording, unless the reader has scrolled back.
      const atEnd = el.box.scrollHeight - el.box.scrollTop - el.box.clientHeight < 60;
      el.toks.innerHTML = s.recs.map((r, i) => T.tokHTML(s, r, i, { ...o, now: playingAt(r) })).join('') + tail;
      s.recs.forEach((r, i) => {
        S.seen.add(i);
        const l = SC.labelOf(r, i, s);
        if (l) S.labSeen.add(`${i}:${l}`);
      });
      if (S.rec && atEnd) el.box.scrollTop = el.box.scrollHeight;
    }

    // One status line: what the pipeline is doing, then the marks by branch, counted as a recording's page counts
    // them (label-view.js counts: every label but fillers, a phrase once).
    const busy = (k) => s.recs.some((r) => r.ui.stage.asr && !r.ui.stage[k]);
    const doing = S.rec && !S.rec.stopping ? (S.rec.started ? 'Transcribing…' : '')
      : busy('phon') ? 'Checking sounds…' : busy('sem') ? 'Checking meaning…' : S.rec ? 'Finishing…' : '';
    const n = V.counts({ events: s.recs.filter((r) => r.ui.speaker !== 'other').map(V.eventOf) });
    const counts = `${n.phon ? `<span class="d phon">${n.phon} phonemic</span>` : ''}${n.sem ? `<span class="d sem">${n.sem} semantic</span>` : ''}`;
    el.status.innerHTML = doing ? `<span class="spin"></span>${doing}` : !s.recs.length ? '' : counts || 'Nothing marked';

    const k = SC.speechStats(s.recs);
    el.stats.innerHTML = s.recs.length ? `
      <div><dt>Words</dt><dd>${k.words}</dd></div>
      <div><dt>Rate</dt><dd>${k.wpm}<small> wpm</small></dd></div>
      <div><dt>Length</dt><dd>${tclock(S.rec ? elapsed() : s.dur || 0).replace(/\.\d$/, '')}</dd></div>` : '';
    el.waveRow.classList.toggle('is-empty', !S.rec && !s.audio);
    el.playBtn.hidden = !!S.rec;
    el.waveT.textContent = S.rec ? '' : `${tclock(S.play.t)} / ${tclock(s.dur || 0)}`;
  }

  // ── waveform ───────────────────────────────────────────────────
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const elapsed = () => (S.rec && S.rec.started ? (performance.now() - S.rec.t0) / 1000 : 0);

  function drawWave() {
    const c = el.wave;
    const w = c.clientWidth; const h = c.clientHeight;
    if (!w) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const live = !!S.rec;
    const s = S.s;
    const env = live ? S.rec.env : s.env;
    const at = live ? elapsed() : S.play.t;
    const dur = live ? Math.max(20, at + 0.5) : s.dur;
    if (!dur || !env || !env.length) return;
    const col = { base: cssVar('--wave'), played: cssVar('--wave-played'), phon: cssVar('--phon'), sem: cssVar('--sem'), head: cssVar('--ink') };
    const words = s.recs.map((r, i) => [r, i]).filter(([r]) => r.ui.kind === 'word');
    const branchAt = (t) => {
      const hit = words.find(([r]) => t >= r.t_start && t <= r.t_end);
      const l = hit && SC.labelOf(hit[0], hit[1], s);
      return l ? LABELS[l].branch : null;
    };
    const bw = 2; const gap = 2; const n = Math.floor(w / (bw + gap));
    for (let b = 0; b < n; b += 1) {
      const t = ((b + 0.5) / n) * dur;
      if (live && t > at) break;
      const bh = Math.max(2, Math.max(0.04, window.PPA_LIVE.envAt(env, t, dur / n)) * (h - 6));
      const br = branchAt(t);
      g.fillStyle = br ? col[br] : live || (at > 0 && t <= at) ? col.played : col.base;
      g.fillRect(b * (bw + gap), (h - bh) / 2, bw, bh);
    }
    if (live || at > 0) { g.fillStyle = col.head; g.fillRect(Math.min(w - 2, Math.max(0, (at / dur) * w - 1)), 0, 2, h); }
  }

  // ── playback ───────────────────────────────────────────────────
  function setPlayIcon() {
    el.playBtn.innerHTML = icon(S.play.on ? 'pause' : 'play');
    el.playBtn.setAttribute('aria-label', S.play.on ? 'Pause' : 'Play the recording');
  }
  function markNow() {
    el.toks.querySelectorAll('.tok[data-i]').forEach((t) => {
      const r = S.s.recs[+t.dataset.i];
      t.classList.toggle('is-now', !!(r && S.play.t > 0 && S.play.t >= r.t_start && S.play.t <= r.t_end));
    });
    el.waveT.textContent = `${tclock(S.play.t)} / ${tclock(S.s.dur || 0)}`;
    // the line of the translation being played
    const now = S.play.t > 0 ? S.s.recs.find((r) => r.ui.kind === 'word' && S.play.t >= r.t_start && S.play.t <= r.t_end) : null;
    el.trBody.querySelectorAll('.tr-line').forEach((p) => {
      p.classList.toggle('is-now', !!now && now.ui.rid >= +p.dataset.from && now.ui.rid <= +p.dataset.to);
    });
  }
  function stopPlay(reset = true) {
    S.play.on = false;
    cancelAnimationFrame(S.play.raf);
    if (S.play.stop) { S.play.stop(); S.play.stop = null; }
    if (reset) S.play.t = 0;
    setPlayIcon();
  }
  function playLoop(now) {
    if (!S.play.on) return;
    S.play.t += (now - S.play.last) / 1000;
    S.play.last = now;
    if (S.play.t >= S.s.dur) stopPlay();
    drawWave(); markNow();
    if (S.play.on) S.play.raf = requestAnimationFrame(playLoop);
  }
  function togglePlay() {
    if (S.rec || !S.s.audio) return;
    if (S.play.on) { stopPlay(false); return; }
    S.play.on = true;
    S.play.stop = window.PPA_LIVE.play(S.s.audio, S.play.t);
    S.play.last = performance.now();
    S.play.raf = requestAnimationFrame(playLoop);
    setPlayIcon();
  }
  function seek(t) {
    if (S.rec || !S.s.audio) return;
    S.play.t = Math.max(0, Math.min(t, S.s.dur));
    if (S.play.on) { S.play.stop(); S.play.stop = window.PPA_LIVE.play(S.s.audio, S.play.t); }
    drawWave(); markNow();
  }

  // ── recording ──────────────────────────────────────────────────
  // The item the app's Open transcription sends (js/app.js itemSpec). A public server builds its own whatever is sent.
  const ITEM = { id: 'open', section: 'therapy', kind: 'connected', prompt: 'Open transcription', target: null, phones: null,
    alternatives: [], rubric: null, pipeline: 'fusion', passive: true, speaker: { diagnosis: '' } };

  function renderRec() {
    const live = !!S.rec;
    el.recBtn.setAttribute('aria-pressed', String(live));
    el.recBtn.disabled = live && (S.rec.stopping || !S.rec.started);
    el.recBtn.setAttribute('aria-label', live ? 'Stop recording' : 'Record');
    el.recBtn.title = `${live ? 'Stop' : S.s.recs.length ? 'Record again' : 'Record'} (Space)`;
    el.recT.classList.toggle('is-live', live);
    if (!live) el.recT.textContent = S.s.recs.length ? 'Record again' : '';
    renderState();
  }

  function recLoop() {
    if (!S.rec) return;
    if (S.rec.started && !S.rec.stopping) {
      const t = elapsed();
      const max = maxSecs();
      el.recT.textContent = max ? `${mmss(t)} / ${mmss(max)}` : mmss(t);
      drawWave();
    }
    requestAnimationFrame(recLoop);
  }

  // The recording is over, whole or not: keep what was heard and give the microphone back.
  function settle(audio, dur) {
    const s = S.s;
    s.recs.forEach((x) => { x.ui.stage = { asr: true, phon: true, sem: true }; });
    if (audio && audio.chunks.length) { s.audio = audio; s.env = audio.env; }
    s.dur = Math.max(dur || 0, s.recs.length ? s.recs[s.recs.length - 1].t_end + 0.4 : 0);
    if (!s.dur && s.audio) s.dur = s.audio.chunks.reduce((a, c) => a + c.length, 0) / s.audio.rate;
    S.rec = null;
    S.client.release();
    renderRec(); renderTokens(); renderLines(); drawWave(); setPlayIcon();
    ask();
  }

  async function start() {
    if (S.rec) return;
    const now = server();
    if (!now.ok) { toast(now.why); ask(); return; }
    stopPlay(); closePop();
    S.s = SC.newItem();
    S.s.tr = noLines();
    S.s.language = S.es ? 'es' : 'en';
    S.seen = new Set(); S.labSeen = new Set();
    const s = S.s;
    el.toks.lang = s.language;
    const rec = { t0: 0, started: false, stopping: false, partialWords: [], env: [] };
    S.rec = rec;
    renderRec(); renderTokens(); renderLines(); drawWave();
    const client = S.client || (S.client = new window.PPA_LIVE.LiveClient());
    const mine = () => S.rec === rec;
    const refresh = () => { if (!mine()) return; renderTokens(); if (s.tr.closed.length || s.tr.open.length) renderLines(); };
    try {
      await client.begin(S.es ? { ...ITEM, language: 'es', translate: 'en' } : ITEM, {
        rec(r) { s.recs.push(r); rec.partialWords = []; refresh(); },
        update: refresh,
        insert(after, r) { s.recs.splice(s.recs.findIndex((x) => x.ui.rid === after) + 1, 0, r); refresh(); },
        partial(words) { rec.partialWords = words; refresh(); },
        translation(m) {
          if (!mine()) return;
          s.tr.closed.push(...(m.closed || []));
          s.tr.open = m.open || [];
          s.tr.error = m.error || null;
          renderLines();
        },
        end(m, audio) {
          if (!mine()) return;
          s.tr.closed.push(...s.tr.open);     // the last lines are final now
          s.tr.open = [];
          settle(audio, m.dur);
          if (m.reason === 'max') toast(`Stopped: a recording is up to ${span(maxSecs() || Math.round(m.dur))} long.`);
          else if (m.llm && m.llm.skipped) toast('The word errors were not marked this time; the sound errors were.');
          else if (m.speakers === null && m.dur > 5) toast('The voices could not be told apart: every word is shown as one speaker’s.');
        },
        busy(msg) { if (!mine()) return; S.rec = null; client.release(); renderRec(); renderTokens(); renderLines(); toast(msg); ask(); },
        lost() { if (!mine()) return; settle(client.capture, 0); toast('The connection to the server was lost. What was heard so far is kept.'); },
        error(msg) { if (mine()) toast(msg); },
      });
    } catch (e) {
      if (!mine()) return;
      S.rec = null;
      client.release();
      renderRec(); renderTokens();
      const down = e.message === 'unreachable' || e.message === 'timeout';
      toast(down ? 'The transcription server is not answering. Try again in a minute.'
        : /denied|NotAllowed|Permission/i.test(`${e.name} ${e.message}`) ? 'The microphone is blocked for this page. Allow it in the browser’s address bar, then press record.'
          : `The microphone could not be opened: ${e.message}`);
      ask();
      return;
    }
    if (!mine()) return;
    rec.started = true;
    rec.t0 = performance.now();
    rec.env = client.capture.env;
    renderRec(); renderTokens();
    requestAnimationFrame(recLoop);
  }

  function stop() {
    if (!S.rec || S.rec.stopping || !S.rec.started) return;
    S.rec.stopping = true;
    S.rec.partialWords = [];
    S.client.stop();
    el.recT.textContent = 'Finishing…';
    renderRec(); renderTokens();
  }

  // ── a word's details ───────────────────────────────────────────
  function closePop() {
    if (S.pop) S.pop.classList.remove('is-open');
    S.pop = null;
    el.pop.hidden = true;
  }
  function openPop(tok) {
    const i = +tok.dataset.i;
    if (!S.s.recs[i]) return;
    closePop();
    el.pop.innerHTML = T.popHTML(S.s, i, { readOnly: true, review: false });
    el.pop.hidden = false;
    tok.classList.add('is-open');
    S.pop = tok;
    T.placePop(el.pop, tok);
  }

  // ── events ─────────────────────────────────────────────────────
  el.recBtn.addEventListener('click', () => (S.rec ? stop() : start()));
  el.playBtn.addEventListener('click', togglePlay);
  el.wave.addEventListener('click', (e) => { const b = el.wave.getBoundingClientRect(); seek(((e.clientX - b.left) / b.width) * (S.s.dur || 0)); });
  el.toks.addEventListener('click', (e) => {
    const tok = e.target.closest('.tok[data-i]');
    if (!tok) return;
    if (S.pop === tok) closePop(); else openPop(tok);
  });
  el.pop.addEventListener('click', (e) => { if (e.target.closest('[data-act="close-pop"]')) closePop(); });
  el.langBtn.addEventListener('click', () => setSpanish(!S.es));
  el.trBody.addEventListener('click', (e) => { const p = e.target.closest('.tr-line'); if (p) showWords(p); });
  document.addEventListener('click', (e) => { if (S.pop && !e.target.closest('.pop, .tok')) closePop(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePop();
    if (e.code === 'Space' && !e.target.closest('button, input, textarea, select, a')) { e.preventDefault(); if (S.rec) stop(); else start(); }
  });
  addEventListener('resize', () => { drawWave(); if (S.pop) T.placePop(el.pop, S.pop); });
  el.box.addEventListener('scroll', closePop, { passive: true });
  // Leaving with a recording running: the server drops it.
  addEventListener('pagehide', () => { if (S.rec && S.client) S.client.cancel(); });

  setPlayIcon(); renderRec(); renderTokens(); renderLines();
  ask();
})();
