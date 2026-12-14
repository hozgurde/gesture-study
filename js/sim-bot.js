/*
 * SimBot: a simulated participant that does the study in the real page, through the same
 * buttons, videos and radio buttons a person uses. The data it produces comes out of the real
 * plugins and the real data file, so it tests the whole pipeline (plan, counterbalancing,
 * attention checks, saving, merging, report).
 *
 * Started by js/experiment.js with ?bot=<profile> (only for runs that don't save online).
 * simulate.html runs many of them one after another.
 *
 *   ?bot=<profile>   attentive | random | straightliner | sloppy
 *   ?speed=8         video playback speed (videos are muted so a script may start them)
 *   ?think=1         multiplies the time the bot takes to answer each screen
 *
 * Supported screens: "video_rating" (Study 1) and "video_pair" (Study 3a/3b).
 *
 * Response model (made up, so the report can be checked against known values):
 *   attentive  likert = MEANS[statement][condition] + participant offset (sd 0.6)
 *              + utterance offset (-0.4..0.4) + noise (sd 1), rounded to 1..7;
 *              picks answer 0 with probability P_FIRST[condition] (the study design: A's
 *              gesture points to answer 0, B's to answer 1, unguided is the baseline);
 *              passes attention checks;
 *              watches 1 video in 10 again.
 *   sloppy     like attentive, but answers fast and gets checks 2 and 3 wrong.
 *   random     every answer uniform at random (also on checks).
 *   straightliner  always answer 0 and "Somewhat agree" (5) for every statement.
 *
 * video_pair (Study 3): the bot looks up which side is the target (a person can't; this is the
 * made-up "truth") and chooses target / equal / other with the chances in PAIR[category_name]:
 *   attentive  PAIR chances; passes attention checks
 *   sloppy     PAIR chances, answers fast, gets checks 2 and 3 wrong
 *   random     left / equal / right uniformly
 *   straightliner  always "equally well matched"
 */
var SimBot = (function () {
  "use strict";

  const PROFILES = ["attentive", "random", "straightliner", "sloppy"];
  const MEANS = {
    humanlike: { unguided: 3.5, A: 5.2, B: 4.4 },
    fits_speech: { unguided: 3.8, A: 5.0, B: 4.8 },
  };
  const DEFAULT_MEAN = 4;
  const P_FIRST = { unguided: 0.5, A: 0.8, B: 0.25 }; // chance of answer 0
  // video_pair: chances of choosing the target / "equal" / the other side, per category
  const PAIR = {
    unguided: { target: 0.45, equal: 0.3, other: 0.25 },
    A: { target: 0.65, equal: 0.2, other: 0.15 },
  };
  const PAIR_DEFAULT = { target: 0.5, equal: 0.25, other: 0.25 };
  // ms from the questions unlocking to pressing Next (before ?think=)
  const THINK = { attentive: [2200, 5000], sloppy: [600, 1400], random: [900, 2000], straightliner: [500, 1000] };
  const COMMENTS = [
    "",
    "",
    "Nice study, the videos played fine.",
    'Some gestures looked <b>robotic</b> & a bit "stiff".',
    "Video 4 seemed shorter than the others?",
  ];

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);
  const randInt = (n) => Math.floor(Math.random() * n);
  const gauss = () => {
    let u = 0;
    while (u === 0) u = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
  };
  const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const log = (...a) => console.log("[sim-bot]", ...a);

  let cfg;
  let personOffset = 0;

  function report(type, detail) {
    if (window.parent !== window) window.parent.postMessage({ type, detail }, window.location.origin);
  }

  function stop(message) {
    throw new Error(message); // reported by loop()
  }

  // ---- choosing answers ---------------------------------------------------------------
  function likertFor(statement, trial, scaleLength) {
    const p = cfg.profile;
    if (p === "random") return 1 + randInt(scaleLength);
    if (p === "straightliner") return Math.min(5, scaleLength);
    const cond = trial.meta && trial.meta.condition;
    const m = (MEANS[statement] && MEANS[statement][cond]) || DEFAULT_MEAN;
    const uttOffset = ((hash(trial.meta && trial.meta.utterance) % 9) - 4) * 0.1;
    const v = Math.round(m + personOffset + uttOffset + gauss());
    return Math.max(1, Math.min(scaleLength, v));
  }

  function answerFor(trial, nAnswers) {
    const p = cfg.profile;
    if (p === "random") return randInt(nAnswers);
    if (p === "straightliner") return 0;
    const pf = P_FIRST[trial.meta && trial.meta.condition];
    if (pf === undefined) return randInt(nAnswers);
    return Math.random() < pf ? 0 : 1 + randInt(nAnswers - 1);
  }

  // Reads the attention check instruction like a person would: the quoted scale label.
  function attentionTarget(root, scale) {
    const el = root.querySelector("#vr-attention .att-text");
    const m = el && /"([^"]+)"/.exec(el.textContent);
    const i = m ? scale.indexOf(m[1]) : -1;
    return i >= 0 ? i + 1 : null;
  }

  // ---- screens ----------------------------------------------------------------------------
  const click = (el) => el && !el.disabled && el.click();
  const pick = (root, name, value) => click(root.querySelector(`input[name="${name}"][value="${value}"]`));

  // Press Play (again after an interruption or error) until the plugin unlocks the answers.
  async function watch(root, video, play, isDone) {
    const t0 = performance.now();
    while (!isDone()) {
      if (performance.now() - t0 > 180000) stop("a video did not finish playing within 3 minutes");
      if (!play.disabled && play.style.display !== "none") {
        video.muted = true;
        video.defaultPlaybackRate = cfg.speed;
        video.playbackRate = cfg.speed;
        click(play);
      }
      await sleep(150);
    }
  }

  async function ratingScreen(root) {
    const trial = cfg.jsPsych.getCurrentTrial() || {};
    const wrap = root.querySelector("#vr-wrap");
    const video = root.querySelector("#vr-video");
    const play = root.querySelector("#vr-play");
    await watch(root, video, play, () => !wrap.classList.contains("vr-locked"));

    // Sometimes watch it again (attentive participants only).
    if (cfg.profile === "attentive" && Math.random() < 0.1) {
      await sleep(300);
      click(play);
      await sleep(300);
      await watch(root, video, play, () => !play.disabled);
    }

    const L = trial.likert || cfg.study.likert;
    const nAnswers = (trial.answers || []).length || 2;
    pick(root, "vr-answer", answerFor(trial, nAnswers));

    const checkIndex = trial.meta && trial.meta.check_index;
    const target = checkIndex ? attentionTarget(root, L.scale) : null;
    for (const s of L.statements) {
      let v = likertFor(s.id, trial, L.scale.length);
      if (target !== null && cfg.profile === "attentive") v = target;
      if (target !== null && cfg.profile === "sloppy") {
        v = checkIndex === 1 ? target : ((target + 1 + randInt(L.scale.length - 2)) % L.scale.length) + 1;
      }
      pick(root, "vr-likert-" + s.id, v);
    }

    const [lo, hi] = THINK[cfg.profile];
    await sleep(rand(lo, hi) * cfg.think);
    const next = root.querySelector("#vr-next");
    if (next.disabled) stop("Next stayed disabled after answering (did the screen change?)");
    click(next);
  }

  // Pair screen ("separate": a Play button per side; "together": one button for both).
  async function pairScreen(root) {
    const trial = cfg.jsPsych.getCurrentTrial() || {};
    const wrap = root.querySelector("#vp-wrap");
    const media = () => [...root.querySelectorAll("#vp-wrap video, #vp-wrap audio")];
    const prep = () => media().forEach((m) => { m.muted = true; m.defaultPlaybackRate = cfg.speed; m.playbackRate = cfg.speed; });
    const both = root.querySelector("#vp-play-both");
    const t0 = performance.now();
    while (wrap.classList.contains("vr-locked")) {
      if (performance.now() - t0 > 180000) stop("the pair's videos did not finish playing within 3 minutes");
      prep();
      if (both) click(both);
      else {
        // play the first side not yet watched (a ✓ appears next to watched ones)
        for (const i of [0, 1]) {
          const b = root.querySelector(`#vp-play-${i}`);
          const watched = (root.querySelector(`#vp-check-${i}`) || {}).textContent;
          if (b && !b.disabled && !watched) { click(b); break; }
        }
      }
      await sleep(150);
    }

    const answers = trial.answers || cfg.study.answers;
    const plain = (h) => String(h).replace(/<[^>]*>/g, "").trim();
    let answer;
    const checkIndex = trial.meta && trial.meta.check_index;
    const att = root.querySelector("#vp-attention .att-text");
    const m = checkIndex && att && /"([^"]+)"/.exec(att.textContent);
    const target = m ? answers.map(plain).indexOf(m[1]) : -1;
    const p = cfg.profile;
    if (p === "random") answer = randInt(3);
    else if (p === "straightliner") answer = 1;
    else {
      const ch = PAIR[trial.meta && trial.meta.category_name] || PAIR_DEFAULT;
      const r = Math.random();
      const choice = r < ch.target ? "target" : r < ch.target + ch.equal ? "equal" : "other";
      const targetSide = trial.left && trial.left.role === "target" ? 0 : 2;
      answer = choice === "equal" ? 1 : choice === "target" ? targetSide : 2 - targetSide;
    }
    if (target >= 0 && (p === "attentive" || (p === "sloppy" && checkIndex === 1))) answer = target;
    else if (target >= 0 && p === "sloppy") answer = (target + 1 + randInt(2)) % 3;
    pick(root, "vp-answer", answer);

    const [lo, hi] = THINK[cfg.profile];
    await sleep(rand(lo, hi) * cfg.think);
    const next = root.querySelector("#vp-next");
    if (next.disabled) stop("Next stayed disabled after answering (did the screen change?)");
    click(next);
  }

  async function feedbackScreen(root) {
    const problems = cfg.profile === "random" && Math.random() < 0.5 ? "yes" : "no";
    pick(root, "playback_problems", problems);
    const comments = root.querySelector("#comments");
    if (comments) comments.value = COMMENTS[randInt(COMMENTS.length)];
    await sleep(400 * cfg.think);
    click(root.querySelector("#jspsych-survey-html-form-next"));
  }

  // ---- main loop: look at what is on screen and act on it ---------------------------------
  async function loop() {
    let last = null;
    for (;;) {
      await sleep(120);
      // Looked up each time: it only exists once jsPsych.run() has started.
      const root = cfg.jsPsych.getDisplayElement();
      if (!root) continue;
      // The same screen element is reused by jsPsych: act once per new screen content.
      const marker = root.firstElementChild;
      if (!marker || marker === last) continue;
      try {
        if (root.querySelector("#vr-wrap")) {
          last = marker;
          await ratingScreen(root);
        } else if (root.querySelector("#vp-wrap")) {
          last = marker;
          await pairScreen(root);
        } else if (root.querySelector("#jspsych-instructions-next")) {
          await sleep(300 * cfg.think);
          click(root.querySelector("#jspsych-instructions-next"));
          // instructions re-render their content each page: wait for the change
        } else if (root.querySelector("#jspsych-survey-html-form-next")) {
          last = marker;
          await feedbackScreen(root);
        } else if (root.querySelector("#jspsych-html-button-response-btngroup button")) {
          last = marker;
          await sleep(300 * cfg.think);
          const button = root.querySelector("#jspsych-html-button-response-btngroup button");
          const finish = button.textContent.trim() === "Finish";
          click(button);
          if (finish) {
            log("done");
            report("sim-done", cfg.profile);
            return;
          }
        }
      } catch (e) {
        console.error(e);
        report("sim-error", String(e && e.message ? e.message : e));
        return;
      }
    }
  }

  function start(options) {
    if (!PROFILES.includes(options.profile)) {
      throw new Error(`unknown bot profile "${options.profile}" (use ${PROFILES.join(", ")})`);
    }
    if (!["video_rating", "video_pair"].includes(options.study.type)) {
      throw new Error(`the bot only does video_rating and video_pair studies (this one is ${options.study.type})`);
    }
    cfg = options;
    personOffset = options.profile === "random" || options.profile === "straightliner" ? 0 : gauss() * 0.6;
    log(`profile ${cfg.profile}, speed ${cfg.speed}x, think x${cfg.think}`);
    loop();
  }

  return { start, PROFILES, MEANS, P_FIRST, PAIR };
})();
