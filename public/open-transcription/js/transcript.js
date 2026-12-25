/* Transcript tokens (words over phonemes, coloured by branch) and the label inspector, shared by the
   console and the review page. The review page renders the same markup read-only. Connected speech uses
   the running-text form from Harrison's clip-labels viewer: words in a line, a short tag under each label. */
(() => {
  'use strict';
  const { LABELS, NOTES } = window.PPA_DATA;
  const { esc, f1, icon } = window.PPA_UI;
  const { rkey, labelOf } = window.PPA_SCORING;
  const bare = (p) => p.replace(/[ˈˌ]/g, '');
  const PHRASE_NOTES = new Set(['meta', 'selfcorr', 'abandoned', 'repetition']);
  // Caption under a labelled word in running text, as in lab/labels_viewer.html: the label's plain name in its
  // branch's colour (a filler needs none); hovering shows the label's line.
  // Hovering gives one line per label, and a phonemic error reads as heard (js/label-view.js).
  const SET = window.PPA_LABELS;
  const V = window.PPA_LABEL_VIEW;
  const branchOf = (id) => (SET.labels[id] || {}).branch || 'phon';
  const tagOf = (id) => (id === 'filler' || !V.LABEL(id) ? '' : V.LABEL(id).name.toLowerCase());

  function phonesHTML(r) {
    const u = r.ui;
    if (u.kind === 'ghost') return '<span class="nil">∅</span>';
    if (!u.stage.phon) {
      const n = u.heard.filter((p) => p !== '-').length + (u.pre ? u.pre.length : 0);
      return `<span class="skel" style="width:${Math.max(1.4, n * 0.55)}em"></span>`;
    }
    let out = u.pre ? `<span class="dys">${esc(u.pre.join(''))}-</span>` : '';
    (u.heard || []).forEach((p, k) => {
      const a = u.align && u.align[k];
      if (p === '-') { out += a ? `<i class="del" title="/${esc(bare(a[0]))}/ deleted"></i>` : ''; return; }
      if (a && bare(a[0]) !== bare(a[1])) out += `<b class="sub">${esc(p)}</b>`;
      else if (u.prol === k) out += `<span class="dys">${esc(p)}ː</span>`;
      else out += esc(p);
    });
    return out;
  }

  // A label the labeller is not sure of (ui.unsure), until the clinician has decided on it.
  const isUnsure = (s, r, i, lab) => !!(lab && r.ui.unsure && !s.review[rkey(r, i)]);

  function spanJoin(s, i, lab) {
    const r = s.recs[i];
    const same = (j) => j >= 0 && j < s.recs.length && s.recs[j].ui.span === r.ui.span && labelOf(s.recs[j], j, s) === lab;
    return `${same(i - 1) ? ' join-l' : ''}${same(i + 1) ? ' join-r' : ''}`;
  }

  // o.seen / o.labSeen: indices and labels already on screen (new ones animate in);
  // o.now: the token under the playhead; o.waiting: a recording is in progress; o.flow: running text.
  function tokHTML(s, r, i, o = {}) {
    const u = r.ui;
    const isNew = o.seen && !o.seen.has(i) ? ' is-new' : '';
    const now = o.now ? ' is-now' : '';
    if (u.kind === 'pause' && u.held && o.flow) return '';   // not silent: the held sound shows on its word
    // A session recorded whole (ui.speaker, ui.voice; server/analysis/speakers.py): someone else's words are shown
    // grey with no labels, and each change of speaker starts a line with who is speaking. Until the server takes one
    // voice as the patient (the first minute or so), the voices are "Speaker 1", "Speaker 2". A transcript with one
    // speaker throughout has no headings.
    let turn = '';
    const side = (x) => x.speaker || (x.voice ? `voice:${x.voice}` : null);
    if (side(u) && u.kind !== 'pause') {
      const prev = s.recs.slice(0, i).reverse().find((x) => x.ui.kind !== 'pause' && side(x.ui));
      if (!prev || side(prev.ui) !== side(u)) {
        const sides = new Set(s.recs.filter((x) => x.ui.kind !== 'pause').map((x) => side(x.ui)).filter(Boolean));
        const voices = [...new Set(s.recs.map((x) => x.ui.voice).filter(Boolean))];
        const name = sides.size < 2 ? '' : u.speaker === 'other' ? 'Other' : u.speaker ? 'Patient' : `Speaker ${voices.indexOf(u.voice) + 1}`;
        if (name) turn = `<span class="turn${u.speaker === 'other' ? ' is-other' : ''}">${name}</span>`;
      }
    }
    if (u.speaker === 'other') {
      if (u.kind === 'pause') return '';
      return `${turn}<button class="tok tok-other${isNew}${now}" data-i="${i}" aria-label="${esc(u.display)}, another speaker"><span class="tw">${esc(u.display)}</span><span class="ftag"></span></button>`;
    }
    if (u.kind === 'pause') {
      const d = r.t_end - r.t_start;
      return `<button class="tok tok-pause${isNew}${now}" data-i="${i}" aria-label="Pause, ${f1(d)} seconds"><span class="pz">${f1(d)} s</span></button>`;
    }
    const lab = labelOf(r, i, s);
    if (u.kind === 'ghost' && !lab) return '';
    let cls = `tok${isNew}${now}`;
    if (lab) cls += LABELS[lab].branch === 'phon' ? ' is-phon' : ' is-sem';
    if (lab && o.labSeen && !o.labSeen.has(`${i}:${lab}`)) cls += ' lab-in';
    if (lab && u.span) cls += spanJoin(s, i, lab);
    if (u.kind === 'ghost') cls += ' tok-ghost';
    if (u.note && (u.noteBranch === 'sem' ? u.stage.sem : u.stage.phon)) cls += ' is-note';
    if (lab && s.review[rkey(r, i)]) cls += ' is-reviewed';
    const unsure = isUnsure(s, r, i, lab);
    if (unsure) cls += ' is-unsure';
    if (!u.stage.sem && o.waiting) cls += ' wait-sem';
    // Phonemic dysfluencies in word form (server/analysis/spell.py): a restart ASR wrote as a word reads as the start it
    // matched ("on" heard /hɪ/ before "his": "hi-"); a phonemic error reads as heard, changed sounds marked.
    const e = { ...V.eventOf(r), unsure };
    const word = u.kind === 'ghost' ? r.target_word : V.wordOf(e);
    const form = u.kind === 'word' ? V.shownForm(e) : null;
    const wordHTML = form ? V.formHTML(form, esc) : esc(word);
    const aria = `${word}${lab ? `, ${LABELS[lab].name}` : ''}${u.note ? `, ${NOTES[u.note]}` : ''}`;
    if (o.flow) {
      // A label on a span (circumlocution, revision, comment …) is tagged on its first word only.
      const noteOn = u.note && (u.noteBranch === 'sem' ? u.stage.sem : u.stage.phon);
      // Demo data marks phrase-level notes word by word, without a span: a run of the same one is one phrase.
      const prev = i > 0 ? s.recs[i - 1].ui : null;
      const sameSpan = prev && (u.span ? prev.span === u.span : PHRASE_NOTES.has(u.note) && prev.note === u.note);
      const tag = sameSpan ? '' : lab ? tagOf(lab) + (unsure ? '?' : '') : noteOn ? tagOf(u.note) : '';
      if (noteOn && !lab) cls += ` note-${branchOf(u.note)}`;
      if (u.note === 'filler') cls += ' is-filler';
      const members = u.span ? spanMembers(s, i) : [i];
      const ctx = { phrase: members.length > 1 ? members.map((k) => s.recs[k].ui.display).join(' ') : undefined,
        next: (s.recs.slice(i + 1).find((x) => x.ui.kind === 'word') || { ui: {} }).ui.display };
      const hover = [lab && V.hover(lab, e, ctx), noteOn && V.hover(u.note, e, ctx)].filter(Boolean).join('\n');
      // A restart heard at the start of the word ("b- book") is its own token, tagged phn; the word keeps its own labels.
      const restart = u.restart && u.stage.phon
        ? `<span class="tok note-phon" title="${esc(V.hover('part_word_repetition', e))}"><span class="tw">${esc(u.restart)}</span><span class="ftag">${esc(tagOf('fragment'))}</span></span>`
        : '';
      return `${turn}${restart}<button class="${cls}" data-i="${i}" aria-label="${esc(aria)}"${hover ? ` title="${esc(hover)}"` : ''}><span class="tw">${wordHTML}</span><span class="ftag">${esc(tag || '')}</span></button>`;
    }
    return `<button class="${cls}" data-i="${i}" aria-label="${esc(aria)}"><span class="tw">${wordHTML}</span><span class="tp">${phonesHTML(r)}</span></button>`;
  }

  function spanMembers(s, i) {
    const r = s.recs[i];
    if (!r.ui.span) return [i];
    return s.recs.map((x, k) => (x.ui.span === r.ui.span ? k : -1)).filter((k) => k >= 0);
  }

  const xBtn = () => `<button class="icon-btn pop-x" data-act="close-pop" aria-label="Close">${icon('x')}</button>`;

  // Inspector body for record i. Read-only drops the review actions but keeps any decision already made;
  // review: false leaves the review out altogether (open.html, where nobody reviews).
  function popHTML(s, i, { readOnly = false, review = true } = {}) {
    const r = s.recs[i];
    const u = r.ui;
    const rv = s.review[rkey(r, i)];
    const lab = labelOf(r, i, s);
    const members = spanMembers(s, i);
    const heardText = members.map((k) => s.recs[k].ui.display).join(' ');
    const head = s.recs[members[0]];
    const t0 = s.recs[members[0]].t_start; const t1 = s.recs[members[members.length - 1]].t_end;

    if (u.speaker === 'other') {
      return `<div class="pop-head"><span class="pop-kind">Another speaker</span>${xBtn()}</div>
        <div class="pop-word"><span>${esc(u.display)}</span></div>
        <p class="pop-ev">Not the patient’s voice, so it is not labelled or counted.</p>
        <dl class="pop-meta"><div><dt>Time</dt><dd>${f1(r.t_start)}–${f1(r.t_end)} s</dd></div><div><dt>Source</dt><dd>Sortformer</dd></div></dl>`;
    }
    if (u.kind === 'pause') {
      return `<div class="pop-head"><span class="pop-kind">Pause</span>${xBtn()}</div>
        <p class="pop-ev">${esc(r.evidence)} Counted toward anomia in connected speech.</p>
        <dl class="pop-meta"><div><dt>Time</dt><dd>${f1(r.t_start)}–${f1(r.t_end)} s</dd></div><div><dt>Source</dt><dd>Dysfluent-WFST</dd></div></dl>`;
    }

    const kindName = lab ? (isUnsure(s, r, i, lab) ? `Possible ${LABELS[lab].name.toLowerCase()}` : LABELS[lab].name) : u.note ? NOTES[u.note] : 'No label';
    const branch = lab ? LABELS[lab].branch : null;
    let body = '';
    if (lab && u.kind === 'ghost') {
      body += `<div class="pop-word"><span class="pop-miss">Not produced</span>${icon('right')}<span class="pop-target">${esc(r.target_word)}</span></div>`;
    } else if (lab) {
      body += `<div class="pop-word"><span>${esc(heardText)}</span>${head.target_word ? `${icon('right')}<span class="pop-target">${esc(head.target_word)}</span>` : ''}</div>`;
    } else {
      body += `<div class="pop-word"><span>${esc(u.display)}</span><span class="pop-ipa">/${esc(r.phones)}/</span></div>`;
    }
    if (u.align) {
      const cols = u.align.map(([t, h]) => {
        const diff = bare(t) !== bare(h);
        return `<span class="al-c${diff ? ' is-diff' : ''}"><span>${t === '-' ? '·' : esc(t)}</span><span>${h === '-' ? '·' : esc(h)}</span></span>`;
      }).join('');
      body += `<div class="pop-align"><span class="al-k"><span>Target</span><span>Heard</span></span>${cols}</div>`;
    }
    const events = r.dysfluency.filter((d) => ['part_word_repetition', 'prolongation'].includes(d.type));
    if (events.length) {
      body += `<p class="pop-dys">${events.map((d) => d.type === 'prolongation' ? `Prolonged /${esc(d.phone)}/` : `Part-word repetition /${esc(d.phones)}/`).join(' · ')}</p>`;
    }
    const ev = head.evidence || r.evidence;
    if (ev) body += `<p class="pop-ev">${esc(ev)}</p>`;
    body += `<dl class="pop-meta">
      <div><dt>Time</dt><dd>${f1(t0)}–${f1(t1)} s</dd></div>
      <div><dt>Source</dt><dd>${lab && u.source === 'Dictionary' ? 'Dictionary' : lab ? (branch === 'phon' ? 'Dysfluent-WFST' : 'Semantic LLM') : u.note ? (u.noteBranch === 'sem' ? 'Semantic LLM' : 'Dysfluent-WFST') : 'ASR'}</dd></div>
      <div><dt>Confidence</dt><dd>${Math.round((head.confidence || r.confidence) * 100)}%</dd></div>
    </dl>`;

    const what = rv && (rv.action === 'confirmed' ? 'Confirmed' : rv.action === 'dismissed' ? 'Dismissed' : `Changed to ${LABELS[rv.label].name.toLowerCase()}`);
    const options = Object.entries(LABELS).filter(([k]) => k !== lab).map(([k, l]) => `<option value="${k}">${l.name}</option>`).join('');
    let actions;
    if (!review) {
      actions = '';
    } else if (readOnly) {
      actions = rv ? `<span class="pop-status">${icon('check')}${what} by the clinician</span>`
        : lab ? '<span class="pop-status is-muted">Not reviewed</span>' : '';
    } else if (lab && !rv) {
      actions = `<button class="btn sm primary" data-act="confirm">${icon('check')}<span>Confirm</span></button>
        <select class="sel" id="relabel" aria-label="Change label"><option value="" disabled selected>Change…</option>${options}</select>
        <button class="btn sm ghost" data-act="dismiss">Dismiss</button>`;
    } else if (rv) {
      actions = `<span class="pop-status">${icon('check')}${what}</span><button class="btn sm ghost" data-act="undo">Undo</button>`;
    } else {
      actions = `<select class="sel" id="relabel" aria-label="Add a label"><option value="" disabled selected>Add label…</option>${options}</select>`;
    }

    return `<div class="pop-head"><span class="pop-kind${branch ? ` pop-${branch}` : ''}">${esc(kindName)}</span>${xBtn()}</div>
      ${body}${actions ? `<div class="pop-actions">${actions}</div>` : ''}`;
  }

  // Keep the inspector next to its token and inside the viewport.
  function placePop(pop, tok) {
    const a = tok.getBoundingClientRect();
    const w = pop.offsetWidth; const h = pop.offsetHeight;
    const vw = document.documentElement.clientWidth; const vh = window.innerHeight;
    let top = a.bottom + 8;
    if (top + h > vh - 12) top = Math.max(12, a.top - h - 8);
    const left = Math.min(Math.max(16, a.left + a.width / 2 - w / 2), vw - w - 16);
    pop.style.top = `${top}px`;
    pop.style.left = `${left}px`;
  }

  window.PPA_TRANSCRIPT = { phonesHTML, tokHTML, popHTML, placePop };
})();
