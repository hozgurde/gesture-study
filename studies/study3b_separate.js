/*
 * Study 3b: "separate". The same motion on both sides, with different audio. Each video has its
 * own Play button and only one can play at a time; the answers unlock once both have been
 * watched to the end. Participants say which character's motion matches the speech better.
 *
 * Stimuli: Kyle clips from Study 1 (10 utterances), in two categories: unguided (code 1) and
 * A, the guided version (code 2).
 *   target = kyle_<utterance>_<category>.mp4 with its own sound
 *   other  = the same video, muted, with the sound of kyle_<next utterance>_<category>.mp4
 *            (cut when the video ends)
 * "Next" follows UTTERANCES_3B below and wraps around (29 -> 1). 10 x 2 = 20 trials.
 * Every saved row has category (1/2) and category_name.
 *
 * Run it with ?study=study3b_separate, or set ACTIVE_STUDY in js/config.js.
 */
const UTTERANCES_3B = [1, 4, 7, 11, 14, 17, 21, 24, 27, 29];
const CATEGORIES_3B = [{ name: "unguided", code: 1 }, { name: "A", code: 2 }];
const PAIRS_3B = [];
for (const cat of CATEGORIES_3B) {
  UTTERANCES_3B.forEach((u, i) => {
    const next = UTTERANCES_3B[(i + 1) % UTTERANCES_3B.length];
    PAIRS_3B.push({
      id: `${cat.name}_${u}`,
      category: cat.code,
      category_name: cat.name,
      target: { video: `kyle_${u}_${cat.name}.mp4` },                                         // its own sound
      other: { video: `kyle_${u}_${cat.name}.mp4`, audio: `kyle_${next}_${cat.name}.mp4` },   // other sound
    });
  });
}

registerStudy({
  // ---- Identity ------------------------------------------------------------------
  id: "study3b_separate",     // must match this file's name
  type: "video_pair",
  version: "pair-b-0.2",      // saved on every data row; bump it whenever you change anything

  // ---- Saving data and Prolific ----------------------------------------------------
  // Create a NEW DataPipe experiment for this study with "Number of conditions" = 2.
  datapipe_id: "",
  prolific_completion_code: "REPLACE_ME",
  prolific_no_consent_code: "REPLACE_ME_NOCONSENT",

  allow_mobile: true,
  require_fullscreen: false,

  // "separate": a Play button per video, one at a time; answers unlock after both are watched.
  playback: "separate",

  // ---- Videos ------------------------------------------------------------------------
  video_base_url: "https://pub-a6a8ec460eda40c099c355d82f39e3c8.r2.dev/kyle/",
  // One entry per trial: { id, target: { video, audio? }, other: { video, audio? } }.
  // "audio" (optional) = a file whose sound is used instead of the video's own sound.
  pairs: PAIRS_3B,

  // [1, 2] = target on the left, [2, 1] = target on the right; pair i (counting from 0 inside
  // its category) on list k uses lists[(i + k) mod 2], so each participant has the target on the
  // left in 5 of the 10 trials of each category. DataPipe "Number of conditions" = 2.
  lists: [
    [1, 2],
    [2, 1],
  ],
  order: "shuffle_all",

  // ---- Attention checks ----------------------------------------------------------------
  // "count" extra screens among the real pairs (never in the first "not_in_first" of them).
  // Each repeats an earlier pair (same sides, not the one just before), and an "Attention check"
  // box over the videos says which answer to choose (left, equal and right once each, in random
  // order). The box follows the video played first. Saved with task = "attention_check".
  // Remove to turn off.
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
       <p>On each screen you will see <b>two characters</b> speaking and gesturing side by side, each with its own speech.</p>
       <p>Please <b>turn your sound on</b>.</p>`,
      `<h2>How it works</h2>
       <p>Press <b>Play</b> under each video and watch it to the end. Only one video plays at a time.
          You can watch them again afterwards.</p>
       <p>Then say which character's motion matches the speech better, in rhythm and intonation
          and in meaning, or whether they match equally well.</p>
       `,
    ],
  },
});
