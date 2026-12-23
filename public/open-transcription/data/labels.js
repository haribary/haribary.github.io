/* The label set: every label the pipeline can put on a word, with its clinical definition. One list for the
   semantic model's prompt (server/analysis/labels.py reads the JSON below, so keep it strict JSON), the console, the
   recordings page and the clip-labels viewer.

   Two branches, after the two levels of the lvPPA dysfluency simulation (lvsim src/prompts.py): "phon" is judged
   on the sounds of a word (L2, phoneme level: SUB, DEL, INS, REP, PRO, PAU), "sem" on the words and what they mean
   (L1, word level). On screen a label shows its plain name in its branch's colour, once over the whole stretch it
   covers ("revision" under a dropped try); the legend names the two branches. Hovering shows one line per label,
   filled from the record's fields with the label's `hover` template (js/label-view.js): {said} what was said,
   {target} the intended word, {next} the word after, {dur} seconds; a [bracketed] part is left out when a field in
   it is empty. code: the lvsim marker. chat: the AphasiaBank CHAT code, where there is one. Errors are scored;
   dysfluencies are shown muted and never scored. */
window.PPA_LABELS =
{
  "branches": {
    "phon": { "tag": "phn", "name": "Phonemic", "def": "Judged on the sounds of the word." },
    "sem": { "tag": "sem", "name": "Semantic", "def": "Judged on the words and what they mean." }
  },
  "labels": {
    "phonemic": { "branch": "phon", "kind": "error", "name": "Sound error", "code": "", "chat": "[* p:w] [* p:n]",
      "hover": "“{said}”[ for “{target}”]",
      "def": "Phonemic paraphasia: sounds of the intended word are substituted (SUB), left out (DEL) or added (INS), and at least half of them are kept (“pentil” for pencil)." },
    "neologism": { "branch": "phon", "kind": "error", "name": "Non-word", "code": "", "chat": "[* n:k] [* n:uk]",
      "hover": "“{said}”[ for “{target}”]",
      "def": "Neologism: a non-word that keeps less than half of the intended word’s sounds, or whose intended word can’t be told (“skivlet” for umbrella)." },
    "fragment": { "branch": "phon", "kind": "dysfluency", "name": "False start", "code": "REP", "chat": "&+",
      "hover": "“{said}”[ before “{next}”]",
      "def": "The start of a word cut off, often repeated before the whole word (“ca- cat”, “pe- pe- pencil”)." },
    "prolongation": { "branch": "phon", "kind": "dysfluency", "name": "Prolongation", "code": "PRO", "chat": "",
      "hover": "“{said}”",
      "def": "A sound inside a word held noticeably longer than usual (“sssun”)." },
    "pause": { "branch": "phon", "kind": "dysfluency", "name": "Pause", "code": "PAU", "chat": "(.)",
      "hover": "{dur} s {state}",
      "def": "A silent pause of 0.75 s or more between words, often before a word that is hard to retrieve." },

    "semantic": { "branch": "sem", "kind": "error", "name": "Wrong word", "code": "", "chat": "[* s:r] [* s:ur]",
      "hover": "“{said}”[ for “{target}”]",
      "def": "Semantic paraphasia: a real word in place of the intended one, usually related in meaning (“cat” for dog), including the wrong person or pronoun (“she” for he)." },
    "circumlocution": { "branch": "sem", "kind": "error", "name": "Circumlocution", "code": "", "chat": "",
      "hover": "“{said}”[ for “{target}”]",
      "def": "Describing a word instead of saying it (“the thing you sit in by the pool” for hammock)." },
    "vague": { "branch": "sem", "kind": "error", "name": "Empty word", "code": "", "chat": "",
      "hover": "“{said}”[ for “{target}”]",
      "def": "A placeholder in place of a specific word that won’t come (“the thing”, “that stuff”, “over there”)." },
    "perseveration": { "branch": "sem", "kind": "error", "name": "Perseveration", "code": "", "chat": "[* s:per]",
      "hover": "“{said}”[ for “{target}”], from earlier",
      "def": "A word or idea from an earlier item, or from much earlier in the response, wrongly reused in place of the intended word." },
    "omission": { "branch": "sem", "kind": "error", "name": "Omission", "code": "", "chat": "0word",
      "hover": "“{target}” not said",
      "def": "A word that should have been said is missing: a target word in repetition or reading, or a function word in connected speech." },
    "filler": { "branch": "sem", "kind": "dysfluency", "name": "Filler", "code": "", "chat": "&-uh",
      "hover": "“{said}”",
      "def": "“uh”, “um” or “er” while searching for a word." },
    "repetition": { "branch": "sem", "kind": "dysfluency", "name": "Repetition", "code": "", "chat": "[/]",
      "hover": "“{said}” said again",
      "def": "A whole word or phrase said again at once to re-anchor (“the the”, “on the on the”)." },
    "selfcorr": { "branch": "sem", "kind": "dysfluency", "name": "Revision", "code": "", "chat": "[//] [///]",
      "hover": "“{said}”[ → “{target}”]",
      "def": "An attempt the speaker abandons and replaces: a word corrected, or a phrase restarted or reformulated (“she was going, she went”)." },
    "abandoned": { "branch": "sem", "kind": "dysfluency", "name": "Abandoned", "code": "", "chat": "+...",
      "hover": "“{said}” left unfinished",
      "def": "A clause the speaker gives up on and never completes or replaces (“and then she was going to, anyway”)." },
    "meta": { "branch": "sem", "kind": "dysfluency", "name": "Comment", "code": "", "chat": "",
      "hover": "“{said}”",
      "def": "A comment on the task or on the speaker’s own difficulty (“what’s the word”, “I know it”)." }
  },
  "aliases": { "part_word_repetition": "fragment" }
}
;
