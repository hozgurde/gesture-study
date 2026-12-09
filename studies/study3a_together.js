/*
 * Study 3a: "together". Two videos side by side, played at the same time with ONE soundtrack:
 * the target's. The other video is always muted. Participants say which character's motion
 * matches the speech better (left / equal / right).
 *
 * Stimuli: the 10 settings of Study 2, in two categories: unguided (code 1) and side16 (code 2).
 * Both sides of a trial are always from the same category:
 *   target = <setting>_<category>.mp4 (its sound is heard)
 *   other  = <next setting>_<category>.mp4 (motion of the next setting, muted)
 * "Next" follows SETTINGS below and wraps around (wayne_5 -> kieks_7). 10 x 2 = 20 trials.
 * Every saved row has category (1/2) and category_name.
 *
 * Run it with ?study=study3a_together, or set ACTIVE_STUDY in js/config.js.
 */
const SETTINGS_3A = ["kieks_7", "lawrence_4", "lawrence_6", "nidal_3", "nidal_5",
                     "scott_4", "solomon_3", "sophie_3", "wayne_4", "wayne_5"];
const CATEGORIES_3A = [{ name: "unguided", code: 1 }, { name: "side16", code: 2 }];
const PAIRS_3A = [];
for (const cat of CATEGORIES_3A) {
  SETTINGS_3A.forEach((s, i) => {
    const next = SETTINGS_3A[(i + 1) % SETTINGS_3A.length];
    PAIRS_3A.push({
      id: `${cat.name}_${s}`,
      category: cat.code,
      category_name: cat.name,
      target: { video: `${s}_${cat.name}.mp4` },     // sound comes from this one
      other: { video: `${next}_${cat.name}.mp4` },   // always muted
    });
  });
}

registerStudy({
  // ---- Identity ------------------------------------------------------------------
  id: "study3a_together",     // must match this file's name
  type: "video_pair",         // two videos side by side, three-way choice
  version: "pair-a-0.2",      // saved on every data row; bump it whenever you change anything

  // ---- Saving data and Prolific ----------------------------------------------------
  // Create a NEW DataPipe experiment for this study with "Number of conditions" = 2
  // (the number of lists below). "" = data is downloaded instead.
  datapipe_id: "",
  prolific_completion_code: "REPLACE_ME",
  prolific_no_consent_code: "REPLACE_ME_NOCONSENT",

  allow_mobile: true,
  require_fullscreen: false,

  // ---- Playback ----------------------------------------------------------------------
  // "together": one Play button, both videos at once, sound from the target only.
  // "separate": a Play button per video, one at a time (see study3b_separate.js).
  playback: "together",

  // ---- Videos ------------------------------------------------------------------------
  video_base_url: "https://pub-a6a8ec460eda40c099c355d82f39e3c8.r2.dev/compare/",
  // One entry per trial: { id, target: { video, audio? }, other: { video, audio? } }.
  // "audio" (optional) = a file whose sound is used instead of the video's own sound.
  pairs: PAIRS_3A,

  // ---- Left / right (balanced) -------------------------------------------------------
  // [1, 2] = target on the left, [2, 1] = target on the right. Participants get list 0, 1, 0, 1, ...
  // (DataPipe). Pair number i (counting from 0 inside its category) on list k uses
  // lists[(i + k) mod 2], so each participant has the target on the left in 5 of the 10 trials
  // of each category, and every 2 participants see each pair both ways round.
  lists: [
    [1, 2],
    [2, 1],
  ],
  order: "shuffle_all",       // or "fixed"

  // ---- Attention checks ----------------------------------------------------------------
  // "count" extra screens among the real pairs (never in the first "not_in_first" of them).
  // Each repeats an earlier pair (same sides, not the one just before), and an "Attention check"
  // box over the videos says which answer to choose (left, equal and right once each, in random
  // order). Saved with task = "attention_check". Remove to turn off.
  attention_checks: { count: 3, not_in_first: 5 },

  // ---- Question --------------------------------------------------------------------
  question: "Please indicate which character's motion best matches the speech, both in terms of rhythm and intonation and in terms of meaning.",
  answers: [
    "The character on the <b>left</b> matches better",
    "They are <b>equally well matched</b>",
    "The character on the <b>right</b> matches better",
  ],

  // ---- Texts (HTML allowed) ---------------------------------------------------------
  texts: {
    consent: "", // empty = no consent screen
    instructions: [
      `<h2>Instructions</h2>
       <p>On each screen you will see <b>two characters</b> speaking and gesturing side by side. You will hear one speech
          recording, played together with both of them.</p>
       <p>Please <b>turn your sound on</b>.</p>`,
      `<h2>How it works</h2>
       <p>Press <b>Play both videos</b> and watch to the end. You can watch them again afterwards.</p>
       <p>Then say which character's motion matches the speech better, in rhythm and intonation
          and in meaning, or whether they match equally well.</p>
       `,
    ],
  },
});
