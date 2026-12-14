/*
 * Study 1 TEST: a short version of studies/study1_k.js for trying the study and the data
 * pipeline. 3 practice clips, 10 real utterances, 3 attention checks (16 screens in all).
 *
 * The real utterances cover every block of Study 1 and both file-name patterns
 * (el1 uses el1_M1/M2/M3.mp4, el7 uses el7_unguided/A/B.mp4).
 * 10 is not a multiple of 3, so each participant sees the conditions 4 / 4 / 2 times
 * (check.html warns about it): fine for a test, not for the real study.
 *
 * No DataPipe ID: the data file is downloaded at the end of each run.
 * Run it with ?study=study1_k_test (add &debug=1 to see trial details), or with
 * simulate.html to run simulated participants through it.
 */
const M_FILES_TEST = ["M1", "M2", "M3"];

registerStudy({
  id: "study1_k_test",
  type: "video_rating",
  version: "k1-test-0.1",

  datapipe_id: "", // no DataPipe: the data is downloaded
  prolific_completion_code: "TEST",
  prolific_no_consent_code: "TEST",

  allow_mobile: true,
  require_fullscreen: false,

  video_base_url: "https://pub-a6a8ec460eda40c099c355d82f39e3c8.r2.dev/kyle/",
  video_file: "kyle_{utterance}_{condition}.mp4",

  conditions: ["unguided", "A", "B"],
  lists: [
    [1, 2, 3],
    [2, 3, 1],
    [3, 1, 2],
  ],
  practice: [10, 20, 30],
  order: "shuffle_all",

  // 10 real trials: start checks after the 3rd so the 3 checks are spread out.
  attention_checks: { count: 3, not_in_first: 3 },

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

  blocks: [
    {
      id: "choice",
      items: [
        { utterance: 1, question: "What is broken?", answers: ["Bike", "Car"] },
        { utterance: 2, question: "What he ended up buying?", answers: ["Shoe", "Hat"] },
        { utterance: 3, question: "Which one was disapointing?", answers: ["Book", "Movie"] },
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
        { utterance: 20 }, // practice
      ],
    },
    {
      id: "emphasis",
      question: "Which entities were emphasized in the clip?",
      items: [
        { utterance: 21, answers: ["Stores", "Food"] },
        { utterance: 22, answers: ["Cinema and Theater", "Movie and Play"] },
        { utterance: 30, answers: ["Book Store", "Novel"] }, // practice
      ],
    },
    {
      id: "choice_el",
      video_file: "{utterance}_{condition}.mp4",
      items: [
        { utterance: "el1", file_conditions: M_FILES_TEST, question: "What happened?", answers: ["Maria misunderstood Elaina", "Elaina misunderstood Maria"] },
        { utterance: "el7", question: "What he ended up buying?", answers: ["Shoe", "Hat"] },
      ],
    },
  ],

  texts: {
    consent: "",
    instructions: [
      `<h2>Instructions (test version)</h2>
       <p>You will watch <b>10 short videos</b> of an animated character talking and gesturing.</p>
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
      <p>The real study starts now: <b>13 more videos</b>, in the same format.</p>`,
  },
});
