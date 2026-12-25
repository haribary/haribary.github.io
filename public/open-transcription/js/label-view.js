/* How labels read on screen, shared by the recordings page (js/recorded.js, js/recording.js), the console's running
   text (js/transcript.js) and the clip-labels viewer (lab/labels_viewer.html, served at /label-view.js):
   - which labels a word carries (data/labels.js);
   - the word as heard: a phonemic error shows the letters the phone model heard, each changed sound marked with
     its lvsim type (SUB, DEL, INS, PRO), and a restart before a word (REP) is a token of its own;
   - the caption under a word: the label's plain name ("wrong word", "revision"), in its branch's colour, written
     once under the first word of a stretch; an error the labeller is not sure of (unsure) ends in "?";
   - the hover: one line per label, the same shape for every type, filled from the record's fields only:
     Name: what was said [for the target] · what ASR wrote. Sound counts and evidence are in the Dev tab.
   Works on saved events (scripts/demo_clips.py); the console adapts its records with eventOf. */
(() => {
  'use strict';
  const SET = window.PPA_LABELS;
  const LABEL = (id) => SET.labels[SET.aliases[id] || id];
  const SEM_NOTES = new Set(['meta', 'selfcorr', 'abandoned', 'repetition']);   // phrase-level notes
  // Labels that can cover a stretch of words: one span id, one highlight, one caption (server semantic.PHRASE).
  const PHRASE = new Set(['circumlocution', 'vague', 'repetition', 'selfcorr', 'abandoned', 'meta']);

  // via: the dysfluency event a label came from (part_word_repetition, prolongation), when it came from one.
  function entry(id, kind, evidence, via) {
    const l = LABEL(id);
    return { id: SET.aliases[id] || id, name: l.name, def: l.def, chat: l.chat, code: l.code, branch: l.branch,
      tag: SET.branches[l.branch].tag, text: l.name.toLowerCase(), kind, evidence, via };
  }

  const possible = (name) => `Possible ${name.toLowerCase()}`;
  const maybe = (l, e) => (e.unsure ? { ...l, name: possible(l.name), text: `${l.text}?`, unsure: true } : l);

  // Every label on one event: [{id, name, def, tag, branch, kind: 'error' | 'dys', evidence, via}]. Labels outside
  // the set (off_task, from runs before it) are not shown.
  function labelsOf(e) {
    const out = [];
    if (e.error && e.error !== 'none' && LABEL(e.error) && LABEL(e.error).kind === 'error') out.push(maybe(entry(e.error, 'error', e.evidence), e));
    if (e.note && LABEL(e.note)) out.push(entry(e.note, 'dys', e.error === 'none' ? e.evidence : ''));
    for (const d of e.dys || []) {
      if (!['prolongation', 'part_word_repetition'].includes(d) || (d === 'part_word_repetition' && e.note === 'fragment')) continue;
      out.push(entry(d, 'dys', '', d));
    }
    return out;
  }

  // The word form to show, if any: a phonemic error's sounds as heard, or a held sound (server/analysis/spell.py form).
  const shownForm = (e) => (e.form && (['phonemic', 'neologism'].includes(e.error) || (e.dys || []).includes('prolongation')) ? e.form : null);
  const formText = (form) => form.filter((s) => s[1] !== 'del').map((s) => s[0]).join('');

  // A word as the transcript shows it. A restart the recogniser wrote as a word reads as the start it matched
  // (“on” heard /hɪ/ before “his”: “hi-”); a phonemic error reads as heard.
  function wordOf(e) {
    if (e.kind === 'ghost') return e.target || e.word;
    if (e.note === 'fragment' && e.spelled) return e.spelled;
    const f = shownForm(e);
    return f ? formText(f) : e.word;
  }

  const CODE = { sub: 'SUB', del: 'DEL', ins: 'INS', pro: 'PRO' };
  const opText = ([, k, t, h]) => (k === 'sub' ? `SUB ${t}→${h}` : k === 'del' ? `DEL ${t}` : k === 'ins' ? `INS ${h}` : `PRO ${t}`);
  const opsOf = (form) => (form || []).filter((s) => s[1] !== 'ok').map(opText).join(', ');

  // {field} placeholders; a [bracketed] part is left out when a field in it is empty.
  function fill(tpl, v) {
    const put = (s) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
    return put(tpl.replace(/\[([^\]]*)\]/g, (_, part) => ((part.match(/\{\w+\}/g) || []).every((m) => v[m.slice(1, -1)]) ? part : '')));
  }

  // Who found an error, with its confidence. Phonemic errors the phone model found carry its "Heard /…/" evidence
  // (older runs tagged every phonemic label Dysfluent-WFST, so the evidence decides).
  function srcOf(e) {
    if (!e.error || e.error === 'none' || e.error === 'omission') return '';
    const who = /^Heard \//.test(e.evidence || '') ? 'WFST' : 'LLM';
    return e.confidence != null ? `${who} ${(+e.confidence).toFixed(2)}` : who;
  }

  function line(id, v) {
    const l = LABEL(id);
    return `${v.unsure ? possible(l.name) : l.name}: ${fill(l.hover, v)}` + (v.asr ? ` · ${v.asrName || 'ASR'} “${v.asr}”` : '');
  }
  // Which recogniser wrote a word: a pipeline tab's events carry src (pipeline/check.py); others are plain ASR.
  const ASR_NAME = { qwen: 'Qwen', both: 'Qwen', crisper: 'CrisperWhisper' };

  // The hover line for label `id` on event `e`. ctx: phrase (all words of a multi-word label), next (the next word).
  function hover(id, e, ctx = {}) {
    const lid = SET.aliases[id] || id;
    if (id === 'part_word_repetition' && e.restart) return line('fragment', { said: e.restart, next: e.word });
    // A gap the recogniser left that the VAD calls speech: a held sound, shown on its word (server/analysis/phonemic.py held_sounds).
    if (lid === 'pause') return line('pause', { dur: (e.end - e.t).toFixed(1), state: e.held ? `not silent: a held /${e.held.phone}/` : 'silent' });
    const err = LABEL(lid).kind === 'error';
    const f = shownForm(e);
    const said = ctx.phrase || wordOf(e);
    return line(lid, {
      said, target: e.target, next: ctx.next, unsure: err && e.unsure,
      ops: lid === 'prolongation' && e.held ? `PRO ${e.held.phone} ${(+e.held.duration).toFixed(1)} s`
        : f && (err || lid === 'prolongation') ? opsOf(f) || 'no sound changes heard' : '',
      src: err ? srcOf(e) : '',
      asr: e.kind === 'word' && !ctx.phrase && said !== e.word ? e.word : '', asrName: ASR_NAME[e.src],
    });
  }

  // The word as DOM nodes: changed sounds in <b class="ph sub|ins|pro">, deleted ones struck in <s class="ph del">.
  function formNodes(form) {
    return form.map((s) => {
      if (s[1] === 'ok') return document.createTextNode(s[0]);
      const n = document.createElement(s[1] === 'del' ? 's' : 'b');
      n.className = `ph ${s[1]}`; n.textContent = s[0]; n.title = opText(s);
      return n;
    });
  }
  function formHTML(form, esc) {
    return form.map((s) => (s[1] === 'ok' ? esc(s[0]) : `<${s[1] === 'del' ? 's' : 'b'} class="ph ${s[1]}">${esc(s[0])}</${s[1] === 'del' ? 's' : 'b'}>`)).join('');
  }

  // A wrong word on a span of its own is one word said as two ("bag pack"); in a dropped try, the span is the try's.
  const spanKey = (e, l) => (e.span && (PHRASE.has(l.id) || (l.kind === 'error' && !e.note)) ? `${e.span}:${l.name}` : null);
  // What to write under each word: [{text, lead}] per event. A single word's own label is always written. A
  // stretch is named once, under its first word that has no label of its own ("book not": "wrong word" under
  // book, "revision" under not); `lead` marks that word when the stretch goes on after it, so the name may run
  // on under the next words. A filler needs no caption (it reads in italics).
  function captions(events) {
    const out = events.map(() => ({ text: '', lead: false }));
    const named = new Set();
    events.forEach((e, k) => {
      if (e.kind !== 'word' && e.kind !== 'ghost') return;
      const labs = labelsOf(e).filter((l) => !(l.via === 'part_word_repetition' && e.restart));
      const own = labs.find((l) => l.kind === 'error' && !spanKey(e, l)) || (e.span ? null : labs.find((l) => l.kind === 'error') || labs[0]);
      if (own) { if (own.id !== 'filler') out[k].text = own.text; return; }
      const phrase = labs.find((l) => spanKey(e, l));
      if (!phrase || named.has(spanKey(e, phrase))) return;
      named.add(spanKey(e, phrase));
      out[k] = { text: phrase.text, lead: events.slice(k + 1).some((x) => x.span === e.span) };
    });
    return out;
  }

  // One entry per label, with a multi-word label (circumlocution, comment …: same span) merged into one phrase.
  function labelItems(rec) {
    const items = [], open = new Map();
    for (const e of rec.events || []) {
      for (const l of labelsOf(e)) {
        const key = spanKey(e, l);
        const word = l.via === 'part_word_repetition' && e.restart ? e.restart : wordOf(e);
        if (key && open.has(key)) { open.get(key).words.push(word); continue; }
        const item = { ...l, key, t: e.t, words: [word] };
        items.push(item);
        if (key) open.set(key, item);
      }
    }
    return items;
  }
  // Phrase of each multi-word label, by span key, for the hover.
  function phrases(rec) {
    return new Map(labelItems(rec).filter((l) => l.key && l.words.length > 1).map((l) => [l.key, l.words.join(' ')]));
  }
  function counts(rec) {
    const n = { phon: 0, sem: 0 };
    for (const l of labelItems(rec)) if (l.id !== 'filler') n[l.branch]++;
    return n;
  }

  // A console record (server/session.py) as a saved event, so the same helpers apply.
  const eventOf = (r) => ({
    kind: r.ui.kind, word: r.ui.display || '', t: r.t_start, end: r.t_end, note: r.ui.note, error: r.error_type,
    evidence: r.evidence, target: r.target_word, confidence: r.confidence, span: r.ui.span, restart: r.ui.restart,
    spelled: r.ui.spelled, form: r.ui.form, held: r.ui.held, unsure: r.ui.unsure, dys: (r.dysfluency || []).map((d) => d.type),
  });

  window.PPA_LABEL_VIEW = {
    SET, LABEL, SEM_NOTES, PHRASE, entry, labelsOf, shownForm, wordOf, opsOf, fill, srcOf, hover, formNodes, formHTML,
    spanKey, captions, labelItems, phrases, counts, eventOf,
  };
})();
