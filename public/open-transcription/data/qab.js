/* Quick Aphasia Battery, Form 1 — items and rubrics.
   Sources: agent_health/QAB-scoresheets.pdf and agent_health/src/config/qab_items.py.
   Phones are space-separated IPA (General American) so the phonemic branch can align them. */
(() => {
  const RUBRIC = {
    pointing: [
      [4, 'Correct'],
      [3, 'Correct, but delayed >3 s, self-corrected, or repeated'],
      [1, 'Related foil'],
      [0, 'Unrelated foil, or no response within 6 s'],
    ],
    yesno: [
      [4, 'Correct'],
      [3, 'Correct, but delayed >3 s, self-corrected, or repeated'],
      [2, 'Idiosyncratic; unclear whether patient understands'],
      [1, 'Incorrect, but suggests partial comprehension'],
      [0, 'Incorrect, or no response within 6 s'],
    ],
    word: [
      [4, 'Correct'],
      [3, 'Correct, but delayed >3 s, self-corrected, or repeated'],
      [2, 'At least half of the phonemes correct, or apraxic error'],
      [1, 'Some relation to target'],
      [0, 'Unrelated, or no response within 6 s'],
    ],
    sentence: [
      [4, 'Correct (expanding the contraction is acceptable)'],
      [3, 'Correct, but delayed >3 s, self-corrected, or repeated'],
      [2, 'At least half of the words correct'],
      [1, 'Some relation to target; 2+ words'],
      [0, 'Unrelated, or no response within 6 s'],
    ],
  };

  // Connected-speech rating scales (QAB §2), 4 = normal … 0 = severe.
  const SCALES = [
    { id: 'rate', name: 'Speech rate' },
    { id: 'anomia', name: 'Anomia' },
    { id: 'empty', name: 'Empty speech' },
    { id: 'sem', name: 'Semantic paraphasias' },
    { id: 'phon', name: 'Phonemic paraphasias' },
    { id: 'selfcorr', name: 'Self-correction' },
  ];

  // The label set (data/labels.js): errors are LABELS, dysfluencies (shown muted, never scored) are NOTES.
  // A false start found by the phone model arrives as the dysfluency part_word_repetition (an alias).
  // chat: the one code the CHAT export writes (a phonemic error is written as its phones, so as a non-word).
  const SET = window.PPA_LABELS.labels;
  const EXPORT_CHAT = { phonemic: '[* p:n]', neologism: '[* n:uk]', semantic: '[* s:r]', perseveration: '[* s:per]',
    circumlocution: '[% circumlocution]', vague: '[% empty]', omission: '' };
  const LABELS = {};
  const NOTES = {};
  for (const [id, l] of Object.entries(SET)) {
    if (l.kind === 'error') LABELS[id] = { name: l.name, branch: l.branch, chat: EXPORT_CHAT[id] || '', def: l.def };
    else NOTES[id] = l.name;
  }
  NOTES.pause = 'Pause';

  const words = (s) => s; // marker for readability: sentence targets are stored verbatim

  const sections = [
    {
      id: 'connected', name: 'Connected speech', kind: 'connected',
      instruction: 'Present stimulus card 1.',
      items: [
        { id: 'cs_picture', letter: 'a', label: 'Picture description', prompt: 'What is happening here?',
          stimulus: 'Stimulus card 1', target: words('The boy is pushing the girl. The girl is chasing the boy.') },
      ],
    },
    {
      id: 'word_comp', name: 'Word comprehension', kind: 'pointing',
      instruction: 'Say “Show me the …”',
      items: [
        ['lion', 2, ['giraffe', 'horse']],
        ['drum', 2, ['violin', 'trombone']],
        ['violin', 2, ['drum', 'trombone']],
        ['giraffe', 2, ['lion', 'horse']],
        ['bone', 3, ['boat']],
        ['kite', 3, ['coat']],
        ['boot', 3, ['boat']],
        ['goat', 3, ['coat']],
      ].map(([t, card, related], i) => ({
        id: `wc_${t}`, letter: 'abcdefgh'[i], label: t, prompt: `Show me the ${t}.`, target: t,
        stimulus: `Stimulus card ${card}`, related,
        pictures: card === 2 ? ['giraffe', 'violin', 'lion', 'trombone', 'drum', 'horse']
                             : ['kite', 'boat', 'boot', 'coat', 'bone', 'goat'],
      })),
    },
    {
      id: 'sent_comp', name: 'Sentence comprehension', kind: 'yesno',
      instruction: 'Say “Answer yes or no …”',
      items: [
        ['sc_gender_self', 'Are you a [man/woman]?', 'yes'],
        ['sc_gender_examiner', 'Am I a [man/woman]?', 'no'],
        ['sc_axe_grass', 'Do you cut the grass with an axe?', 'no'],
        ['sc_babies_babysitters', 'Are babies watched by babysitters?', 'yes'],
        ['sc_door_key', 'Do you open your door with a key?', 'yes'],
        ['sc_about_to_leave', 'If you’re about to leave, have you left yet?', 'no'],
        ['sc_witnesses_police', 'Are witnesses questioned by police?', 'yes'],
        ['sc_used_to_smoke', 'If I tell you I used to smoke, do you think I smoke now?', 'no'],
        ['sc_doctors_patients', 'Are doctors treated by patients?', 'no'],
        ['sc_park_arrival', 'If I was at the park when you arrived, did I get there first?', 'yes'],
        ['sc_about_to_upstairs', 'If you’re about to go upstairs, are you still downstairs?', 'yes'],
        ['sc_cats_mice', 'Are cats chased by mice?', 'no'],
      ].map(([id, prompt, answer], i) => ({
        id, letter: 'abcdefghijkl'[i], label: prompt.replace(/\?$/, ''), prompt, target: answer,
      })),
    },
    {
      id: 'naming', name: 'Picture naming', kind: 'naming', rubric: 'word',
      instruction: 'Present stimulus card 5. Ask “What is this?”',
      items: [
        ['dog', 'd ɔ ɡ', ['puppy', 'doggy']],
        ['pencil', 'ˈp ɛ n s ə l', ['pen']],
        ['wheelchair', 'ˈw i l tʃ ɛ ɹ', []],
        ['octopus', 'ˈɑ k t ə p ʊ s', []],
        ['hammock', 'ˈh æ m ə k', []],
        ['escalator', 'ˈɛ s k ə l eɪ t ɚ', ['moving stairs']],
      ].map(([t, phones, alts], i) => ({
        id: `pn_${t}`, letter: 'abcdef'[i], label: t, prompt: 'What is this?', target: t, phones,
        alternatives: alts, stimulus: 'Stimulus card 5',
      })),
    },
    {
      id: 'repetition', name: 'Repetition', kind: 'repetition',
      instruction: 'Say “Repeat after me.”',
      items: [
        ['house', 'h aʊ s'],
        ['breakfast', 'ˈb ɹ ɛ k f ə s t'],
        ['catastrophe', 'k ə ˈt æ s t ɹ ə f i'],
        ['undetectable', 'ˌʌ n d ɪ ˈt ɛ k t ə b ə l'],
        ['The sun rises in the East.'],
        ['The ambitious journalist discovered where we’d be going.'],
      ].map(([t, phones], i) => ({
        id: `rep_${i}`, letter: 'abcdef'[i], label: t.replace(/\.$/, ''), prompt: t, target: t, phones,
        rubric: phones ? 'word' : 'sentence',
      })),
    },
    {
      id: 'reading', name: 'Reading aloud', kind: 'reading',
      instruction: 'Present stimulus card 6. Say “Read these words and sentences out loud.”',
      items: [
        ['tin', 't ɪ n'],
        ['dough', 'd oʊ'],
        ['proposition', 'ˌp ɹ ɑ p ə ˈz ɪ ʃ ə n'],
        ['inexperienced', 'ˌɪ n ɪ k ˈs p ɪ ɹ i ə n s t'],
        ['The baby cries in the night.'],
        ['The popular novelist realized why I’d been calling.'],
      ].map(([t, phones], i) => ({
        id: `ra_${i}`, letter: 'abcdef'[i], label: t.replace(/\.$/, ''), prompt: t, target: t, phones,
        rubric: phones ? 'word' : 'sentence', stimulus: 'Stimulus card 6',
      })),
    },
  ];

  sections.forEach((sec) => sec.items.forEach((it) => {
    it.rubric = it.rubric || sec.rubric || (sec.kind === 'pointing' ? 'pointing' : sec.kind === 'yesno' ? 'yesno' : null);
  }));

  const CONVERSATION = {
    section: { id: 'conversation', name: 'Free conversation', kind: 'connected' },
    topics: [
      { id: 'cv_trip', label: 'The best trip you ever took', prompt: 'Tell me about the best trip you ever took.' },
      { id: 'cv_job', label: 'Your first job', prompt: 'Tell me about your first job.' },
    ],
  };

  window.PPA_DATA = {
    BATTERY: { name: 'Quick Aphasia Battery', short: 'QAB', form: 'Form 1', sections },
    CONVERSATION, RUBRIC, SCALES, LABELS, NOTES,
    RULES: { window: 6, delayed: 3 }, // QAB: allow 6 s; correct after 3 s counts as delayed
  };
})();
