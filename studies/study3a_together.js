/*
 * Study 3a: "together". Two videos side by side, played at the same time with ONE soundtrack:
 * the target's. The other video is always muted. Participants say which character's motion
 * matches the speech better (left / equal / right).
 *
 * Test stimuli: target = kyle_x_A (its sound is heard), other = kyle_(x+1)_B (motion of the
 * next utterance, muted; 30 -> 1). Replace "pairs" with the real files for the actual study.
 *
 * Run it with ?study=study3a_together, or set ACTIVE_STUDY in js/config.js.
 */
const PAIRS_3A = [];
for (let x = 1; x <= 30; x++) {
  const next = (x % 30) + 1;
  PAIRS_3A.push({
    id: `k_${x}`,
    target: { video: `kyle_${x}_A.mp4` },     // sound comes from this one
    other: { video: `kyle_${next}_B.mp4` },   // always muted
  });
}

registerStudy({
  // ---- Identity ------------------------------------------------------------------
  id: "study3a_together",     // must match this file's name
  type: "video_pair",         // two videos side by side, three-way choice
  version: "pair-a-0.1",      // saved on every data row; bump it whenever you change anything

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
  video_base_url: "https://pub-a6a8ec460eda40c099c355d82f39e3c8.r2.dev/kyle/",
  // One entry per trial: { id, target: { video, audio? }, other: { video, audio? } }.
  // "audio" (optional) = a file whose sound is used instead of the video's own sound.
  pairs: PAIRS_3A,

  // ---- Left / right (balanced) -------------------------------------------------------
  // [1, 2] = target on the left, [2, 1] = target on the right. Participants get list 0, 1, 0, 1, ...
  // (DataPipe). Pair number i (counting from 0) on list k uses lists[(i + k) mod 2], so each
  // participant has the target on the left in half of the trials, and every 2 participants
  // see each pair both ways round.
  lists: [
    [1, 2],
    [2, 1],
  ],
  order: "shuffle_all",       // or "fixed"

  // ---- Question --------------------------------------------------------------------
  question: "Please indicate which character's motion best matches the speech, both in terms of rhythm and intonation and in terms of meaning.",
  answers: [
    "The character on the <b>left</b> matches better",
    "They are <b>equally well matched</b>",
    "The character on the <b>right</b> matches better",
  ],

  // ---- Texts (HTML allowed) ---------------------------------------------------------
  texts: {
    consent: `
      <h2>Consent</h2>
      <p><i>Replace this text with your IRB-approved consent form.</i></p>
      <p>In this study you will compare short videos of animated characters speaking.
         It takes about 15 minutes.</p>`,
    instructions: [
      `<h2>Instructions</h2>
       <p>On each screen you will see <b>two characters</b> side by side. You will hear one speech
          recording, played together with both of them.</p>
       <p>Please <b>turn your sound on</b>. Headphones work best.</p>`,
      `<h2>How it works</h2>
       <p>Press <b>Play both videos</b> and watch to the end. You can watch them again afterwards.</p>
       <p>Then say which character's motion matches the speech better, in rhythm and intonation
          and in meaning, or whether they match equally well.</p>
       <p>If you switch to another tab or app while the videos are playing, they start over.</p>`,
    ],
  },
});
