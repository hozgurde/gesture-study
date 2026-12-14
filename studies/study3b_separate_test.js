/*
 * Study 3b TEST: a short version of studies/study3b_separate.js for trying the study and the
 * data pipeline. 9 pairs (1 per setting) plus 3 attention checks = 12 screens.
 *
 * Same design as the real study (see that file), with 1 trial per setting instead of 3:
 * video_base_url + <setting>/<n>.mp4; GT only has 31..56; the other side is the same video,
 * muted, with the sound of <setting>/<MISMATCH[n]>.mp4 (GT 39 and 49 use each other's).
 *
 * No DataPipe ID: the data file is downloaded at the end of each run. Without ?list= the
 * study uses list 0.
 * Run it with ?study=study3b_separate_test, or with simulate.html.
 */
const SETTINGS_3B_TEST = ["GT", "LSM_G", "LSM_UG", "refspace_G", "refspace_UG",
                          "semtalk_G", "semtalk_UG", "signature_G", "signature_UG"];
const GT_UTTERANCES_3B_TEST = Array.from({ length: 26 }, (_, i) => 31 + i);
const MISMATCH_3B_TEST = [23, 22, 17, 29, 12, 28, 1, 4, 30, 27, 13, 11, 5, 16, 14, 15, 3, 19, 18, 2,
                          49, 26, 10, 33, 9, 20, 7, 6, 8, 25, 56, 51, 45, 53, 41, 37, 40, 42, 21, 50,
                          43, 47, 48, 38, 39, 54, 44, 35, 24, 52, 34, 36, 55, 46, 32, 31];
const GT_MISMATCH_3B_TEST = { 39: 49, 49: 39 };
const PAIRS_3B_TEST = [];
SETTINGS_3B_TEST.forEach((setting, si) => {
  const utts = setting === "GT" ? GT_UTTERANCES_3B_TEST : Array.from({ length: 56 }, (_, i) => i + 1);
  for (const n of utts) {
    const m = (setting === "GT" && GT_MISMATCH_3B_TEST[n]) || MISMATCH_3B_TEST[n - 1];
    PAIRS_3B_TEST.push({
      id: `${setting}_${n}`,
      category: si + 1,
      category_name: setting,
      target: { video: `${setting}/${n}.mp4` },
      other: { video: `${setting}/${n}.mp4`, audio: `${setting}/${m}.mp4` },
    });
  }
});
const LISTS_3B_TEST = [];
{
  const others = SETTINGS_3B_TEST.slice(1);
  const gt = new Map(GT_UTTERANCES_3B_TEST.map((n) => [n, { L: 0, R: 0, last: -1 }]));
  const shown = (n) => gt.get(n).L + gt.get(n).R;
  for (let k = 0; k < 112; k++) {
    const j = k % 56;
    const flip = Math.floor(k / 56);
    const list = others.map((setting, o) => `${setting}_${((j + 9 * o) % 56) + 1}:${(j + o + flip) % 2 === 0 ? "L" : "R"}`);
    const used = new Set(list.map((x) => Number(x.split(":")[0].split("_").pop())));
    const n = GT_UTTERANCES_3B_TEST.filter((u) => !used.has(u))
      .sort((a, b) => shown(a) - shown(b) || gt.get(a).last - gt.get(b).last)[0];
    const side = gt.get(n).L <= gt.get(n).R ? "L" : "R";
    gt.get(n)[side]++;
    gt.get(n).last = k;
    list.unshift(`GT_${n}:${side}`);
    LISTS_3B_TEST.push(list);
  }
}

registerStudy({
  id: "study3b_separate_test",
  type: "video_pair",
  version: "pair-b-test-0.3",

  datapipe_id: "", // no DataPipe: the data is downloaded
  prolific_completion_code: "TEST",
  prolific_no_consent_code: "TEST",

  allow_mobile: true,
  require_fullscreen: false,

  playback: "separate",

  video_base_url: "https://pub-a6a8ec460eda40c099c355d82f39e3c8.r2.dev/matching/",
  pairs: PAIRS_3B_TEST,

  lists: LISTS_3B_TEST,
  order: "shuffle_all",

  // 9 real pairs: start checks after the 3rd so the 3 checks are spread out.
  attention_checks: { count: 3, not_in_first: 3 },

  question: "Please indicate which character's motion best matches the speech, both in terms of rhythm and intonation and in terms of meaning.",
  answers: [
    "The character on the <b>left</b> matches better",
    "They are <b>equally well matched</b>",
    "The character on the <b>right</b> matches better",
  ],

  texts: {
    consent: "",
    instructions: [
      `<h2>Instructions (test version)</h2>
       <p>On each screen you will see <b>two characters</b> speaking and gesturing side by side, each with its own speech.</p>
       <p>There are <b>12 screens</b>.</p>
       <p>Please <b>turn your sound on</b>.</p>`,
      `<h2>How it works</h2>
       <p>Press <b>Play</b> under each video and watch it to the end. Only one video plays at a time.
          You can watch them again afterwards.</p>
       <p>Then say which character's motion matches the speech better, in rhythm and intonation
          and in meaning, or whether they match equally well.</p>`,
    ],
  },
});
