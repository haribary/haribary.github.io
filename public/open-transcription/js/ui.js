/* Small helpers shared by every page: DOM lookup, escaping, number and time formats, line icons, toast. */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f1 = (n) => n.toFixed(1);
  const mmss = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  const tclock = (sec) => `${Math.floor(sec / 60)}:${(sec % 60).toFixed(1).padStart(4, '0')}`;
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  const date = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const minutes = (sec) => (sec < 60 ? '<1 min' : `${Math.round(sec / 60)} min`);
  const param = (k) => new URLSearchParams(location.search).get(k);

  const ICON = {
    left: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
    right: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
    chev: '<path d="m6 9 6 6 6-6"/>',
    play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>',
    pause: '<rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/>',
    repeat: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    skip: '<path d="m5 4 10 8-10 8z"/><path d="M19 5v14"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    menu: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>',
    lock: '<rect width="16" height="10" x="4" y="11" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    chart: '<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/>',
    copy: '<rect width="13" height="13" x="9" y="9" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    export: '<path d="M12 3v12"/><path d="m7 8 5-5 5 5"/><path d="M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/>',
    download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
    reset: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>',
    list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
    video: '<rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
  };
  const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

  // The left sidebar's two entries on every page (js/portal.js, and the console's rail): the clinician's own
  // patients, whose sessions are spoken into the microphone, and recordings of real speakers run through the pipeline.
  const DEMOS = [
    { id: 'live', label: 'Patients', href: 'live.html', icon: 'user', title: 'Your patients and their sessions, recorded from the microphone and labelled as they speak' },
    { id: 'recorded', label: 'AphasiaBank Demo', href: 'patients.html', icon: 'video', title: 'Recordings of people with aphasia, labelled by the pipeline' },
  ];
  const demoNav = (cur) => DEMOS.map((d) => `<a class="side-link${d.id === cur ? ' is-cur' : ''}" href="${d.href}"${d.id === cur ? ' aria-current="true"' : ''} title="${d.title}">${icon(d.icon)}<span>${d.label}</span></a>`).join('');

  // What a live session will use, from the server's /health (null: no live server behind this page).
  //   state: ready (Fusion writes the words) | loading | fallback (CrisperWhisper writes them) | none (demo data)
  function liveState(h) {
    if (!h || !h.ok) return { state: 'none', pipeline: null, text: 'Demo: no live server behind this page, so sessions replay written-out responses instead of recording.', detail: 'Start it on the GPU host: .venv/bin/python -m server' };
    const f = (h.pipelines || {}).fusion || 'off';
    const labels = h.llm_available ? `labels by ${h.llm}` : 'sound labels and rules only (the LLM is off)';
    if (f === 'ready') return { state: 'ready', pipeline: 'fusion', text: `Ready: words by Fusion, ${labels}.` };
    if (f === 'loading') return { state: 'loading', pipeline: 'crisper', text: 'Fusion is loading (under a minute). Until then the words come from CrisperWhisper.' };
    return { state: 'fallback', pipeline: 'crisper', text: `Ready: words by CrisperWhisper (Fusion is not running on this server), ${labels}.`, detail: f };
  }

  let toastTimer = 0;
  function toast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    el.classList.remove('is-out');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.classList.add('is-out'); setTimeout(() => { el.hidden = true; }, 220); }, 1800);
  }

  window.PPA_UI = { $, esc, f1, mmss, tclock, plural, date, minutes, param, icon, toast, demoNav, liveState };
})();
