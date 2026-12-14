/*
 * Study 3b: "separate". The same motion on both sides, with different audio. Each video has its
 * own Play button and only one can play at a time; the answers unlock once both have been
 * watched to the end. Participants say which character's motion matches the speech better.
 *
 * Stimuli: video_base_url + <setting>/<n>.mp4, one folder per setting (SETTINGS_3B). Each
 * setting is a category of its own (category = 1..9, category_name = the folder name).
 * GT only has n = 31..56; the other settings have n = 1..56.
 *   target = <setting>/<n>.mp4 with its own sound
 *   other  = the same video, muted, with the sound of <setting>/<MISMATCH_3B[n]>.mp4
 *            (same setting; cut when the video ends). In GT, 39 and 49 use each other's sound
 *            (their MISMATCH_3B partners, 21 and 24, are not in GT).
 * 8 x 56 + 26 = 474 pairs; pair id = <setting>_<n> (e.g. LSM_G_23, GT_40).
 *
 * Each participant sees 27 of them: 3 per setting, 27 different utterances. 112 lists
 * (DataPipe "Number of conditions" = 112). On list k (j = k mod 56):
 *   - the 8 non-GT settings: the o-th trial (o = 0..23) is utterance j + 9*o (counting from 0,
 *     wrapping at 56) in setting o mod 8. Every 56 lists, each of these 448 pairs is shown
 *     exactly 3 times; lists 56-111 repeat lists 0-55 with the sides swapped, so after 112
 *     each has been shown 6 times, 3 with the target on each side.
 *   - GT: the 3 GT utterances shown least so far that are not already in the list. Across the
 *     lists, GT pairs never differ by more than 1 in how often they have been shown (12 or 13
 *     times after 112 lists, so about twice as often as a non-GT pair), and each GT pair has
 *     the target on each side equally often, give or take 1.
 *   - each participant has the target on the left in 13 or 14 of 27 trials (12 in 4 lists).
 * The order of the 27 trials is random per participant.
 *
 * Run it with ?study=study3b_separate, or set ACTIVE_STUDY in js/config.js.
 */
const SETTINGS_3B = ["GT", "LSM_G", "LSM_UG", "refspace_G", "refspace_UG",
                     "semtalk_G", "semtalk_UG", "signature_G", "signature_UG"];
const N_UTT_3B = 56;
const GT_UTTERANCES_3B = Array.from({ length: 26 }, (_, i) => 31 + i); // GT has 31..56 only
// MISMATCH_3B[n - 1] = the utterance whose sound is played with video n on the "other" side.
const MISMATCH_3B = [23, 22, 17, 29, 12, 28, 1, 4, 30, 27, 13, 11, 5, 16, 14, 15, 3, 19, 18, 2,
                     49, 26, 10, 33, 9, 20, 7, 6, 8, 25, 56, 51, 45, 53, 41, 37, 40, 42, 21, 50,
                     43, 47, 48, 38, 39, 54, 44, 35, 24, 52, 34, 36, 55, 46, 32, 31];
const GT_MISMATCH_3B = { 39: 49, 49: 39 }; // GT exceptions to MISMATCH_3B
const PER_SETTING_3B = 3;   // trials per setting per participant
const STEP_3B = 9;          // non-GT: a participant sees every 9th utterance (wrapping)
const N_LISTS_3B = 112;

const utterancesOf3B = (setting) => (setting === "GT" ? GT_UTTERANCES_3B : Array.from({ length: N_UTT_3B }, (_, i) => i + 1));
const mismatchOf3B = (setting, n) => (setting === "GT" && GT_MISMATCH_3B[n]) || MISMATCH_3B[n - 1];

const PAIRS_3B = [];
SETTINGS_3B.forEach((setting, si) => {
  for (const n of utterancesOf3B(setting)) {
    PAIRS_3B.push({
      id: `${setting}_${n}`,
      category: si + 1,
      category_name: setting,
      target: { video: `${setting}/${n}.mp4` },                                              // its own sound
      other: { video: `${setting}/${n}.mp4`, audio: `${setting}/${mismatchOf3B(setting, n)}.mp4` }, // other sound
    });
  }
});

const LISTS_3B = [];
{
  const others = SETTINGS_3B.filter((s) => s !== "GT");
  const gt = new Map(GT_UTTERANCES_3B.map((n) => [n, { L: 0, R: 0, last: -1 }]));
  const shown = (n) => gt.get(n).L + gt.get(n).R;
  for (let k = 0; k < N_LISTS_3B; k++) {
    const j = k % N_UTT_3B;
    const flip = Math.floor(k / N_UTT_3B);
    const list = [];
    const used = new Set();
    for (let o = 0; o < others.length * PER_SETTING_3B; o++) {
      const t = Math.floor(o / others.length);
      const n = ((j + STEP_3B * o) % N_UTT_3B) + 1;
      used.add(n);
      list.push(`${others[o % others.length]}_${n}:${(j + o + t + flip) % 2 === 0 ? "L" : "R"}`);
    }
    // GT: least shown first, then least recently shown, then lowest number
    const picks = GT_UTTERANCES_3B.filter((n) => !used.has(n))
      .sort((a, b) => shown(a) - shown(b) || gt.get(a).last - gt.get(b).last)
      .slice(0, PER_SETTING_3B);
    // side: the one this pair has had less; a tie goes to the side this list's GT trials have less
    const pref = picks.map((n) => (gt.get(n).L < gt.get(n).R ? "L" : gt.get(n).R < gt.get(n).L ? "R" : null));
    let nL = pref.filter((x) => x === "L").length;
    let nR = pref.filter((x) => x === "R").length;
    picks.forEach((n, i) => {
      let side = pref[i];
      if (!side) { side = nL <= nR ? "L" : "R"; if (side === "L") nL++; else nR++; }
      gt.get(n)[side]++;
      gt.get(n).last = k;
      list.push(`GT_${n}:${side}`);
    });
    LISTS_3B.push(list);
  }
}

registerStudy({
  // ---- Identity ------------------------------------------------------------------
  id: "study3b_separate",     // must match this file's name
  type: "video_pair",
  version: "pair-b-0.4",      // saved on every data row; bump it whenever you change anything

  // ---- Saving data and Prolific ----------------------------------------------------
  // Create a NEW DataPipe experiment for this study with "Number of conditions" = 112.
  datapipe_id: "",
  prolific_completion_code: "REPLACE_ME",
  prolific_no_consent_code: "REPLACE_ME_NOCONSENT",

  allow_mobile: true,
  require_fullscreen: false,

  // "separate": a Play button per video, one at a time; answers unlock after both are watched.
  playback: "separate",

  // ---- Videos ------------------------------------------------------------------------
  video_base_url: "https://pub-a6a8ec460eda40c099c355d82f39e3c8.r2.dev/matching/",
  // One entry per pair: { id, target: { video, audio? }, other: { video, audio? } }.
  // "audio" (optional) = a file whose sound is used instead of the video's own sound.
  pairs: PAIRS_3B,

  // One trial list per DataPipe condition: "<pair id>:L" = target on the left, ":R" = right.
  lists: LISTS_3B,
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
