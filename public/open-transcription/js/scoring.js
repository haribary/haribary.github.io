/* Items and scoring, shared by the console, the review page and the demo seed.
   Which items a session runs, how a label resolves after review, QAB suggestions from the
   records, and per-subtest totals. Nothing here touches the DOM. */
(() => {
  'use strict';
  const D = window.PPA_DATA;
  const P = window.PPA_PERCEPTION;
  const { LABELS, RULES } = D;
  const f1 = (n) => n.toFixed(1);
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

  // ── items ──────────────────────────────────────────────────────
  const battery = D.BATTERY.sections.flatMap((sec) => sec.items.map((it, i) => ({ ...it, sec, n: i, of: sec.items.length })));
  const byId = Object.fromEntries(battery.map((it) => [it.id, it]));
  const THERAPY = { id: 'therapy', name: 'Open transcription', kind: 'connected' };
  const TYPES = { qab: 'QAB Form 1', qab_subset: 'QAB subtests', therapy: 'Open transcription' };
  // Demo replay for therapy recordings, in turn.
  const THERAPY_DEMO = ['cv_trip', 'cv_job', 'cs_picture'];

  const recordingIds = (session) => {
    const n = Object.keys(session.items).filter((k) => /^tx_\d+$/.test(k)).length;
    return Array.from({ length: Math.max(1, n) }, (_, i) => `tx_${i + 1}`);
  };
  const recordingItem = (id, of) => {
    const n = +id.slice(3) - 1;
    return { id, sec: THERAPY, n, of, letter: '', label: `Recording ${n + 1}`, prompt: 'Open transcription', target: null };
  };

  function sectionsOf(session) {
    if (session.type === 'therapy') return [];
    const want = session.type === 'qab_subset' ? new Set(session.sections) : null;
    return D.BATTERY.sections.filter((sec) => !want || want.has(sec.id));
  }

  // The items a session runs, in order.
  function itemsOf(session) {
    if (session.type === 'therapy') {
      const ids = recordingIds(session);
      return ids.map((id) => recordingItem(id, ids.length));
    }
    const secs = new Set(sectionsOf(session));
    return battery.filter((it) => secs.has(it.sec));
  }

  const demoResponse = (it) => {
    const M = window.PPA_MOCK;
    if (!M) return null;
    if (it.sec === THERAPY) return M.responses[THERAPY_DEMO[it.n % THERAPY_DEMO.length]] || null;
    return M.responses[it.id] || null;
  };

  const newItem = () => ({
    grade: null, scales: {}, notes: '', recs: [], selection: null, latency: null,
    repeated: 0, skipped: false, review: {}, suggest: null, dur: 0, partial: false, gradeBy: null,
  });

  // ── labels ─────────────────────────────────────────────────────
  // Labels on a span are reviewed together.
  const rkey = (r, i) => (r.ui.span ? `span:${r.ui.span}` : String(i));

  function labelOf(r, i, s) {
    const rv = s.review[rkey(r, i)];
    if (rv && rv.action === 'dismissed') return null;
    if (rv && rv.action === 'relabelled') return rv.label;
    if (!r.error_type || r.error_type === 'none') return null;
    const lab = LABELS[r.error_type];
    if (!lab) return null;                 // not in the label set (e.g. off_task from an older run)
    return (lab.branch === 'phon' ? r.ui.stage.phon : r.ui.stage.sem) ? r.error_type : null;
  }

  function pendingReviews(s) {
    const keys = new Map();
    s.recs.forEach((r, i) => { if (labelOf(r, i, s) && !s.review[rkey(r, i)]) keys.set(rkey(r, i), i); });
    return [...keys.values()];
  }

  // Label tallies and review counts across items, one count per span.
  function labelTally(states) {
    const tallies = {};
    const counts = { confirmed: 0, changed: 0, dismissed: 0, pending: 0 };
    states.forEach((s) => {
      const seen = new Set();
      s.recs.forEach((r, i) => {
        const key = rkey(r, i);
        if (seen.has(key)) return;
        const rv = s.review[key];
        const orig = r.error_type !== 'none' ? r.error_type : null;
        if (!orig && !rv) return;
        seen.add(key);
        if (rv && rv.action === 'dismissed') { counts.dismissed += 1; return; }
        const lab = labelOf(r, i, s);
        if (!lab) return;
        tallies[lab] = (tallies[lab] || 0) + 1;
        if (!rv) counts.pending += 1; else if (rv.action === 'confirmed') counts.confirmed += 1; else counts.changed += 1;
      });
    });
    return { tallies, counts };
  }

  // ── suggestions ────────────────────────────────────────────────
  function onsetOf(resp, recs) {
    if (resp.onset != null) return resp.onset;
    const first = recs.find((r) => r.ui.kind === 'word' && !r.ui.note) || recs[0];
    return first ? first.t_start : null;
  }
  const durOf = (resp, recs) => resp.dur || (recs.length ? recs[recs.length - 1].t_end + 1.2 : 2);

  function pointingSuggest(it, sel, lat) {
    if (!sel) return null;
    if (sel === it.target) {
      return lat > RULES.delayed
        ? { score: 3, reason: `Correct, but delayed (${f1(lat)} s > ${RULES.delayed} s).` }
        : { score: 4, reason: `Correct, response at ${f1(lat)} s.` };
    }
    if (it.related.includes(sel)) return { score: 1, reason: `Related foil (“${sel}”).` };
    return { score: 0, reason: `Unrelated foil (“${sel}”).` };
  }

  function speechStats(all) {
    const recs = all.filter((r) => r.ui.speaker !== 'other');      // a session recorded whole: the patient's words only
    const words = recs.filter((r) => r.ui.kind === 'word');
    const content = words.filter((r) => !r.ui.note || ['repetition', 'selfcorr', 'abandoned'].includes(r.ui.note));
    const span = words.length ? words[words.length - 1].t_end - words[0].t_start : 0;
    const count = (pred) => recs.filter(pred).length;
    const spans = (type) => new Set(recs.filter((r) => r.error_type === type).map((r, k) => r.ui.span || k)).size;
    return {
      words: content.length,
      secs: span,
      wpm: span > 0 ? Math.round((content.length / span) * 60) : 0,
      fillers: count((r) => r.ui.note === 'filler'),
      pauses: count((r) => r.ui.kind === 'pause'),
      meta: new Set(recs.filter((r) => r.ui.note === 'meta').map((r) => Math.round(r.t_start))).size,
      selfcorr: count((r) => r.ui.note === 'selfcorr' || r.ui.note === 'fragment') + count((r) => r.ui.note === 'repetition') / 2,
      circ: spans('circumlocution'),
      vague: spans('vague'),
      abandoned: new Set(recs.filter((r) => r.ui.note === 'abandoned').map((r, k) => r.ui.span || k)).size,
      sem: spans('semantic') + spans('perseveration'),
      phon: spans('phonemic') + spans('neologism'),
    };
  }

  // QAB connected-speech scales from label frequency (per 100 words); speech rate uses the QAB wpm bands.
  function suggestScales(recs) {
    const k = speechStats(recs);
    const per = (n) => (k.words ? (n / k.words) * 100 : 0);
    const band = (x) => (x === 0 ? 4 : x < 5 ? 3 : x < 10 ? 2 : x < 20 ? 1 : 0);
    return {
      rate: k.wpm >= 100 ? 4 : k.wpm >= 75 ? 3 : k.wpm >= 50 ? 2 : k.wpm >= 25 ? 1 : 0,
      anomia: band(per(k.fillers + k.pauses + k.circ + k.vague + k.meta + k.abandoned)),
      empty: band(per(k.circ + k.vague)),
      sem: band(per(k.sem)),
      phon: band(per(k.phon)),
      selfcorr: band(per(k.selfcorr)),
    };
  }

  function scaleReason(recs) {
    const k = speechStats(recs);
    const parts = [
      k.circ && plural(k.circ, 'circumlocution'),
      k.vague && plural(k.vague, 'vague word'),
      k.sem && plural(k.sem, 'semantic paraphasia'),
      k.phon && plural(k.phon, 'phonemic paraphasia'),
      k.fillers && plural(k.fillers, 'filled pause'),
    ].filter(Boolean);
    return `From ${parts.length ? parts.join(', ') : 'no labels'} in ${k.words} words (${k.wpm} wpm).`;
  }

  // Fill an item's state as if its response had been recorded and fully analysed.
  function complete(it, resp, s = newItem()) {
    if (!resp) return s;
    if (it.sec.kind === 'pointing') {
      s.selection = resp.select;
      s.latency = resp.latency;
      s.suggest = pointingSuggest(it, resp.select, resp.latency);
    } else {
      s.recs = P.buildRecords(it, it.sec.id, resp);
      s.recs.forEach((x) => { x.ui.stage = { asr: true, phon: true, sem: true }; });
      s.latency = onsetOf(resp, s.recs);
      s.dur = durOf(resp, s.recs);
      s.suggest = it.sec.kind === 'connected'
        ? { scales: (resp.suggest && resp.suggest.scales) || suggestScales(s.recs), reason: scaleReason(s.recs) }
        : resp.suggest ? { ...resp.suggest } : null;
    }
    s.notes = resp.notes || '';
    return s;
  }

  // Take the suggested score (or connected-speech ratings) unless the clinician has scored the item.
  // A grade that only came from an earlier suggestion is replaced; therapy recordings are never scored.
  function applySuggestion(it, s) {
    if (it.sec.id === 'therapy' || s.gradeBy === 'slp' || !s.suggest) return false;
    if (it.sec.kind === 'connected') {
      if (!s.suggest.scales || (Object.keys(s.scales).length && s.gradeBy !== 'suggested')) return false;
      s.scales = { ...s.suggest.scales };
    } else {
      if (s.suggest.score == null || (s.grade != null && s.gradeBy !== 'suggested')) return false;
      s.grade = s.suggest.score;
      s.skipped = false;
    }
    s.gradeBy = 'suggested';
    return true;
  }

  const isScored = (it, s) => (it.sec.kind === 'connected' ? Object.keys(s.scales).length > 0 : s.grade != null);

  // ── totals ─────────────────────────────────────────────────────
  // Per-subtest results; connected speech reports its mean rating instead of points. An unscored item is left
  // out rather than counted as 0: `frac` is the share of points on the scored items (`scoredMax`), `max` the full.
  function sectionTotals(session) {
    return sectionsOf(session).map((sec) => {
      const items = battery.filter((it) => it.sec === sec);
      const states = items.map((it) => session.items[it.id] || newItem());
      const scored = items.filter((it, k) => isScored(it, states[k])).length;
      if (sec.kind === 'connected') {
        const vals = Object.values(states[0].scales);
        const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
        return { id: sec.id, name: sec.name, kind: sec.kind, n: items.length, scored, mean, frac: mean == null ? 0 : mean / 4 };
      }
      const total = states.reduce((a, s) => a + (s.grade || 0), 0);
      const max = items.length * 4;
      const scoredMax = scored * 4;
      return { id: sec.id, name: sec.name, kind: sec.kind, n: items.length, scored, total, max, scoredMax, frac: scoredMax ? total / scoredMax : 0 };
    });
  }

  // Points on the scored items of the point subtests (connected speech excluded), for lists and trends.
  // `partial`: some items were not scored, so the percentage covers fewer items than the full battery.
  function overall(session) {
    const rows = sectionTotals(session).filter((r) => r.kind !== 'connected');
    const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
    const total = sum('total'); const max = sum('scoredMax'); const scored = sum('scored'); const n = sum('n');
    return { total, max, pct: max ? Math.round((total / max) * 100) : null, scored, n, partial: scored < n };
  }

  // Complete full-QAB sessions that have a percentage, oldest first, as chart points.
  function trendPoints(sessions) {
    return sessions.filter((s) => s.type === 'qab' && s.status === 'complete')
      .map((session) => ({ session, ...overall(session) }))
      .filter((p) => p.pct != null)
      .sort((a, b) => Date.parse(a.session.started_at) - Date.parse(b.session.started_at))
      .map(({ session, pct, partial }) => ({ session, pct, partial }));
  }

  window.PPA_SCORING = {
    battery, byId, THERAPY, TYPES, sectionsOf, itemsOf, recordingItem, demoResponse, newItem,
    rkey, labelOf, pendingReviews, labelTally,
    onsetOf, durOf, pointingSuggest, speechStats, suggestScales, scaleReason, complete, isScored, applySuggestion,
    sectionTotals, overall, trendPoints,
  };
})();
