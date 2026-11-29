/*
 * Study 3b: "separate". The same motion on both sides, with different audio. Each video has its
 * own Play button and only one can play at a time; the answers unlock once both have been
 * watched to the end. Participants say which character's motion matches the speech better.
 *
 * Test stimuli: target = kyle_x_A with its own sound; other = the same kyle_x_A video, muted,
 * with the sound of kyle_(x+1)_A (30 -> 1). The other audio is cut when the video ends.
 * Replace "pairs" with the real files for the actual study.
 *
 * Run it with ?study=study3b_separate, or set ACTIVE_STUDY in js/config.js.
 */
const PAIRS_3B = [];
for (let x = 1; x <= 30; x++) {
  const next = (x % 30) + 1;
  PAIRS_3B.push({
    id: `k_${x}`,
    target: { video: `kyle_${x}_A.mp4` },                              // its own sound
    other: { video: `kyle_${x}_A.mp4`, audio: `kyle_${next}_A.mp4` },  // same motion, other sound
  });
}

registerStudy({
  // ---- Identity ------------------------------------------------------------------
  id: "study3b_separate",     // must match this file's name
  type: "video_pair",
  version: "pair-b-0.1",      // saved on every data row; bump it whenever you change anything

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

  // [1, 2] = target on the left, [2, 1] = target on the right; pair i on list k uses
  // lists[(i + k) mod 2]. DataPipe "Number of conditions" = 2.
  lists: [
    [1, 2],
    [2, 1],
  ],
  order: "shuffle_all",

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
         It takes about 20 minutes.</p>`,
    instructions: [
      `<h2>Instructions</h2>
       <p>On each screen you will see <b>two videos</b> side by side, each with its own speech.</p>
       <p>Please <b>turn your sound on</b>. Headphones work best.</p>`,
      `<h2>How it works</h2>
       <p>Press <b>Play</b> under each video and watch it to the end. Only one video plays at a time.
          You can watch them again afterwards.</p>
       <p>Then say which character's motion matches its speech better, in rhythm and intonation
          and in meaning, or whether they match equally well.</p>
       <p>If you switch to another tab or app while a video is playing, it starts over.</p>`,
    ],
  },
});
