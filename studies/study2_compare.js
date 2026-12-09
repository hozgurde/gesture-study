/*
 * Study 2: compare. 20 settings, each with 3 versions of the same clip (same speech audio).
 * The three are shown together and ranked twice: naturalness and form quality.
 *
 * Run it with ?study=study2_compare, or set ACTIVE_STUDY in js/config.js.
 */
registerStudy({
  // ---- Identity ------------------------------------------------------------------
  id: "study2_compare",       // must match this file's name: studies/study2_compare.js
  type: "video_ranking",      // the trial screen: 3 videos side by side, drag-to-rank boards
  version: "compare-0.1",     // saved on every data row; bump it whenever you change anything

  // ---- Saving data and Prolific ----------------------------------------------------
  // Create a NEW DataPipe experiment for this study, with "Number of conditions" = 3
  // (the number of lists below), and put its ID here. "" = data is downloaded instead.
  datapipe_id: "",
  prolific_completion_code: "REPLACE_ME",
  prolific_no_consent_code: "REPLACE_ME_NOCONSENT",

  // ---- Devices ---------------------------------------------------------------------
  // Computers: the 3 videos are in a row and play together (sound from the first one).
  // Phones (narrower than 640px): they are stacked and play one after another.
  allow_mobile: true,
  require_fullscreen: false,

  // ---- Videos ----------------------------------------------------------------------
  // URL = video_base_url + video_file, with {setting} and {version} filled in,
  // e.g. .../compare/kieks_7_dw1.mp4
  video_base_url: "https://pub-a6a8ec460eda40c099c355d82f39e3c8.r2.dev/compare/",
  video_file: "{setting}_{version}.mp4",

  // Settings, in groups that share the same 3 versions.
  groups: [
    {
      id: "dw",
      versions: ["dw1", "dw3", "dw5"],
      settings: ["kieks_7", "lawrence_4", "lawrence_6", "nidal_3", "nidal_5",
                 "scott_4", "solomon_3", "sophie_3", "wayne_4", "wayne_5"],
    },
    {
      id: "side",
      versions: ["side1", "side4", "side16"],
      settings: ["kieks_7", "lawrence_4", "lawrence_6", "nidal_3", "nidal_5",
                 "scott_4", "solomon_3", "sophie_3", "wayne_4", "wayne_5"],
    },
  ],

  // ---- Left-to-right positions (balanced) -----------------------------------------
  // Each list is an order of the 3 versions: [2, 3, 1] = position 1 shows version 2,
  // position 2 version 3, position 3 version 1. Participants get list 0, 1, 2 in turn
  // (DataPipe). Setting number i (counting from 0 inside its group) on list k uses
  // order lists[(i + k) mod 3], so every 3 participants see each setting in all 3 orders.
  lists: [
    [1, 2, 3],
    [2, 3, 1],
    [3, 1, 2],
  ],

  // Order of the 20 settings: "shuffle_all" (random per participant, dw and side mixed),
  // "shuffle_within_block" (dw group first, then side, each shuffled), or "fixed".
  order: "shuffle_all",

  // ---- Attention checks ----------------------------------------------------------------
  // "count" extra screens among the real sets (never in the first "not_in_first" of them).
  // Each repeats an earlier set (same left-to-right order, not the one just before), and an
  // "Attention check" box over the videos gives the order to use in both rankings (a different
  // one each time, never Video 1, 2, 3). Saved with task = "attention_check". Remove to turn off.
  attention_checks: { count: 3, not_in_first: 5 },

  // ---- Rankings (rank 1 = best) -----------------------------------------------------
  // Saved as <id>_rank1, <id>_rank2, <id>_rank3 (the version at each rank).
  rankings: [
    {
      id: "naturalness",
      title: "Naturalness",
      prompt: "Drag the videos into order: most natural movement at the top.",
    },
    {
      id: "form",
      title: "Form quality",
      prompt: "Drag the videos into order: best body form (?) at the top.",
    },
  ],

  // ---- Texts (HTML allowed) ---------------------------------------------------------
  texts: {
    consent: "", // empty = no consent screen
    instructions: [
      `<h2>Instructions</h2>
       <p>You will see <b>20 sets</b> of <b>3 videos</b> of an animated characters talking and gesturing. All those clips share the same speech, only the motions differ.</p>
       <p>Please <b>turn your sound on</b>.</p>`,
      `<h2>How it works</h2>
       <p>Press <b>Play</b> and watch the videos to the end. On a mobile they play one after another.
          You can watch them again afterwards.</p>
       <p>Then rank the videos twice: by <b>naturalness</b> and by <b>form quality</b>.
          Drag each video into a rank (1 = best), or tap a video and then a rank.</p>`,
    ],
  },
});
