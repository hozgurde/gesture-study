/*
 * Study 1: K. 39 utterances (1-30 and el1-el9), three versions of each video
 * (unguided / A / B).
 *
 * To make another study: copy this file to studies/<new_id>.js, set "id" to <new_id>
 * (it must match the file name), edit the rest, and set ACTIVE_STUDY in js/config.js
 * (or open the site with ?study=<new_id>). Then open check.html to check it.
 */
// File labels for el1-el6, whose files are named el<x>_M1/M2/M3 instead of _unguided/_A/_B.
// M1 = unguided, M2 = A, M3 = B (same order as "conditions" below).
const M_FILES = ["M1", "M2", "M3"];

registerStudy({
  // ---- Identity ------------------------------------------------------------------
  id: "study1_k",             // must match this file's name: studies/study1_k.js
  type: "video_rating",       // the trial screen: one video, one question, rating statements
  version: "k1-0.2",          // saved on every data row; bump it whenever you change anything

  // ---- Saving data and Prolific ----------------------------------------------------
  // DataPipe experiment ID (pipe.jspsych.org). In DataPipe, "Number of conditions" must equal
  // the number of lists below (3). "" = no DataPipe: the data is downloaded instead.
  datapipe_id: "yX60Fm6IHF4A",
  // FILL THIS IN FOR THE ACTUAL STUDY: the completion code from the study's completion path on
  // Prolific. While it is "", the data is still saved, but participants are not sent back to Prolific.
  prolific_completion_code: "",
  prolific_no_consent_code: "REPLACE_ME_NOCONSENT",

  // ---- Devices ---------------------------------------------------------------------
  allow_mobile: true,         // false = phones and small screens are turned away
  require_fullscreen: false,  // true = fullscreen is enforced on computers (phones can't do it)

  // ---- Videos ----------------------------------------------------------------------
  // Each video's URL = video_base_url + video_file, with {utterance} and {condition}
  // filled in, e.g. https://pub-....r2.dev/kyle/kyle_12_A.mp4
  // Replace REPLACE_ME with your bucket's public R2.dev URL (README, section 3).
  video_base_url: "https://pub-a6a8ec460eda40c099c355d82f39e3c8.r2.dev/kyle/",
  video_file: "kyle_{utterance}_{condition}.mp4",
  // A block or a single item can use its own "video_file" pattern, and its own
  // "file_conditions": the labels used in the file name for conditions 1, 2, 3
  // (see the "el" block below). The data always records the names in "conditions".

  // ---- Conditions and counterbalancing --------------------------------------------
  // Condition 1, 2, 3 (also the {condition} part of the file name).
  conditions: ["unguided", "A", "B"],

  // Each participant gets one list; DataPipe hands them out in turn (list 0, 1, 2, 0, ...).
  // Inside each block, the real (non-practice) utterances get slots 1, 2, 3, 1, 2, 3, ...
  // in number order (here: the utterance number mod 10, then mod 3, counting 1-3).
  // Slot k shows condition list[k]. E.g. on list (2, 3, 1): 11 -> A, 12 -> B, 13 -> unguided.
  lists: [
    [1, 2, 3],
    [2, 3, 1],
    [3, 1, 2],
  ],

  // Practice utterances, shown first and in this order, to show people what the study looks
  // like. Practice utterance k also shows condition list[k], so everyone sees each version once.
  // Saved with is_practice = true.
  practice: [10, 20, 30],

  // Order of the real trials:
  //   "shuffle_all"          random order for each participant, question types mixed
  //   "shuffle_within_block" blocks in the order below, utterances shuffled inside each block
  //   "fixed"                exactly as listed below
  order: "shuffle_all",

  // ---- Attention checks ----------------------------------------------------------------
  // "count" extra screens among the real trials (never in the first "not_in_first" of them).
  // Each repeats an earlier real clip (not the one just before), and an "Attention check" box
  // over the video says which scale point to pick for both statements (a different one each
  // time, never the middle one). Saved with task = "attention_check". Remove to turn off.
  attention_checks: { count: 3, not_in_first: 5 },

  // ---- Rating statements (the same under every video) --------------------------------
  // Saved as likert_<id>, coded 1 (first label) to 7 (last label).
  likert: {
    prompt: "Please state your level of agreement with the following statements.",
    scale: [
      "Strongly disagree",
      "Disagree",
      "Somewhat disagree",
      "Neither agree nor disagree",
      "Somewhat agree",
      "Agree",
      "Strongly agree",
    ],
    statements: [
      { id: "humanlike", text: "The character gestures like a real person." },
      { id: "fits_speech", text: "The character's movements fit the speech well." },
    ],
  },

  // ---- Utterances ------------------------------------------------------------------
  // A block's "question" and "answers" are used for every item in it, unless the item
  // has its own. Answers are shown in the order written.
  // Replace every TODO before launching: without ?debug=1 the study won't start while
  // any TODO is left (check.html lists them).
  blocks: [
    {
      id: "choice",
      items: [
        // Example from the Qualtrics mock-up (put it on the right utterance):
        //   { utterance: N, question: "What is sweet?", answers: ["Coffee", "Tea"] },
        { utterance: 1, question: "What is broken?", answers: ["Bike", "Car"] },
        { utterance: 2, question: "What he ended up buying?", answers: ["Shoe", "Hat"] },
        { utterance: 3, question: "Which one was disapointing?", answers: ["Book", "Movie"] },
        { utterance: 4, question: "Which shirt doesn't fit?", answers: ["Red", "Blue"] },
        { utterance: 5, question: "What he is great at?", answers: ["Piano", "Guitar"] },
        { utterance: 6, question: "What was not good?", answers: ["Pizza", "Pasta"] },
        { utterance: 7, question: "Which one didn't bloom?", answers: ["Roses", "Tulips"] },
        { utterance: 8, question: "Which one was crowded?", answers: ["Mountains", "Beach"] },
        { utterance: 9, question: "Who keeps him up?", answers: ["Dog", "Cat"] },
        { utterance: 10, question: "What is sweet?", answers: ["Coffee", "Tea"] }, // practice
      ],
    },
    {
      id: "similar_contrast",
      question: "This utterance is presenting:",
      answers: ["A pair of similar items", "A pair of contrasting items"],
      items: [
        { utterance: 11 },
        { utterance: 12 },
        { utterance: 13 },
        { utterance: 14 },
        { utterance: 15 },
        { utterance: 16 },
        { utterance: 17 },
        { utterance: 18 },
        { utterance: 19 },
        { utterance: 20 }, // practice
      ],
    },
    {
      id: "emphasis",
      question: "Which entities were emphasized in the clip?",
      items: [
        { utterance: 21, answers: ["Stores", "Food"] },
        { utterance: 22, answers: ["Cinema and Theater", "Movie and Play"] },
        { utterance: 23, answers: ["Bookstore and Library", "Books"] },
        { utterance: 24, answers: ["Bakery", "Bread"] },
        { utterance: 25, answers: ["Umbrella", "Restaurant"] },
        { utterance: 26, answers: ["Flowers", "Market"] },
        { utterance: 27, answers: ["Phone", "Cafe"] },
        { utterance: 28, answers: ["Jacket", "Party"] },
        { utterance: 29, answers: ["Keys", "Office"] },
        { utterance: 30, answers: ["Book Store", "Novel"] }, // practice
      ],
    },
    {
      // Same format as 1-9. Files: el1_M1.mp4 ... el6_M3.mp4, el7_unguided.mp4 ... el9_B.mp4
      // Slots inside this block: el1 el4 el7 -> 1, el2 el5 el8 -> 2, el3 el6 el9 -> 3.
      id: "choice_el",
      video_file: "{utterance}_{condition}.mp4",
      items: [
        { utterance: "el1", file_conditions: M_FILES, question: "What happened?", answers: ["Maria misunderstood Elaina", "Elaina misunderstood Maria"] },
        { utterance: "el2", file_conditions: M_FILES, question: "What happened?", answers: ["Cyclists ignored drivers", "Drivers ignored cyclists"] },
        { utterance: "el3", file_conditions: M_FILES, question: "What happened?", answers: ["Linguists criticizes psychologists", "Psychologists criticizes linguists"] },
        { utterance: "el4", file_conditions: M_FILES, question: "What happened?", answers: ["Maria misunderstood Elaina", "Elaina misunderstood Maria"] },
        { utterance: "el5", file_conditions: M_FILES, question: "What happened?", answers: ["Cyclists ignored drivers", "Drivers ignored cyclists"] },
        { utterance: "el6", file_conditions: M_FILES, question: "What happened?", answers: ["Linguists criticizes psychologists", "Psychologists criticizes linguists"] },
        { utterance: "el7", question: "What he ended up buying?", answers: ["Shoe", "Hat"] },
        { utterance: "el8", question: "What he is great at?", answers: ["Piano", "Guitar"]  },
        { utterance: "el9", question: "What he liked?", answers: ["Apple", "Orange"] },
      ],
    },
  ],

  // ---- Texts (HTML allowed) ---------------------------------------------------------
  texts: {
    consent: "", // empty = no consent screen
    instructions: [
      `<h2>Instructions</h2>
       <p>You will watch <b>39 short videos</b> of an animated character talking and gesturing.</p>
       <p>Under each video there is <b>one question</b> about your understanding of the clip.</p>

      <p> After this, you will be asked to rate how human-like and appropriate you found the animation by rating your agreement to the following statements: </p>
    <p><i>The character gestures like a real person.</i></p> <p><i>The character's movements fit the speech well.</i></p> 
    <p>You will rank them using seven-point scales ranging from Strongly Disagree to Strongly Agree. Pick the answer that best matches your impression.</p>
       <p>Please <b>turn your sound on</b>.</p>`,
       `<p>The <b>first three clips</b> are training videos to help you get familiar with the task and understand what type of questions you will be asked. Your responses to these three clips will not be used in the analysis. After the training clips, the main study will begin.</p>
       <p>Press <b>Play</b> to start each video. You can answer only after it has played to the end.
          After that you can watch it again if you like.</p>`,
    ],
    after_practice: `
      <h2>Practice finished</h2>
      <p>The real study starts now: <b>36 more videos</b>, in the same format.</p>`,
  },
});
