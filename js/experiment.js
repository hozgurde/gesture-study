/* Runs the study named in js/config.js (ACTIVE_STUDY), or the one given with ?study=<id>.
 * Each study is a file studies/<id>.js (see studies/study1_k.js); js/study-plan.js checks
 * it and works out each participant's trials.
 *
 * Flow: load + check the study -> device check -> list number (DataPipe rotation)
 *   -> [consent] -> instructions -> [fullscreen] -> practice -> real trials
 *   -> feedback -> save (DataPipe, or download) -> back to Prolific
 *
 * URL options (for testing):
 *   ?debug=1        data is downloaded at the end, TODOs are allowed, trial details are shown
 *   ?list=1         use list 1 (counting from 0) instead of asking DataPipe (also for top-ups)
 *   ?study=<id>     run studies/<id>.js instead of ACTIVE_STUDY
 *   ?videos=<url>   with debug=1 only: load the videos from another folder, e.g. raw_videos/k_30/
 *   ?bot=<profile>  a simulated participant does the study (js/sim-bot.js; simulate.html runs
 *                   many). Only for runs that don't save online: debug=1, or no DataPipe ID.
 */

const jsPsych = initJsPsych({
  show_progress_bar: true,
  auto_update_progress_bar: false,
  message_progress_bar: "Progress",
});

// Prolific adds PROLIFIC_PID etc. to the study link. The link already has "?study=...", so in
// case a second "?" is added instead of "&", every "?" is read as "&".
const URL_VARS = Object.fromEntries(new URLSearchParams(window.location.search.slice(1).replace(/\?/g, "&")));
const url = (k) => URL_VARS[k];
const DEBUG = url("debug") === "1";
const PID = url("PROLIFIC_PID") || "anon";
const PROLIFIC_STUDY_ID = url("STUDY_ID") || "none";
const SESSION_ID = url("SESSION_ID") || jsPsych.randomization.randomID(10);
// Study timing: page load -> save (study_duration_ms). Time per trial is each trial's trial_duration.
const STUDY_T0 = performance.now();
const STUDY_START = new Date().toISOString();

const DEFAULT_TEXTS = {
  instructions: [`<h2>Instructions</h2><p>Watch each video to the end, then answer the questions under it.</p>`],
  after_practice: `<h2>Practice finished</h2><p>The real study starts now.</p>`,
};

// ---- Trial types --------------------------------------------------------------------
// One entry per kind of trial screen. A new kind adds an entry here (and its plugin);
// studies that use the existing kinds don't change.
// attention(study, target) -> { text, expected }: the instruction shown over the video on an
// attention check screen, and the expected answer coded as in that type's data.
const both = (n, things) => (n === 1 ? `the ${things.replace(/s$/, "")}` : n === 2 ? `BOTH ${things}` : `ALL ${things}`);
const TYPES = {
  video_rating: {
    preloadTrials: 10, // trials whose videos are downloaded per loading screen
    plan: (study, listIndex) => StudyPlan.buildPlan(study, listIndex, jsPsych.randomization.shuffle),
    attention: (study, target) => ({
      text: `Please select "${study.likert.scale[target.likert - 1]}" for ${both(study.likert.statements.length, "statements")} below.`,
      expected: target.likert,
    }),
    videos: (t) => [t.src],
    trial: (study, t, ctx) => ({
      type: jsPsychVideoRating,
      src: t.src,
      header: t.is_practice ? `Practice ${t.position} of ${ctx.nPractice}` : `Video ${t.position} of ${ctx.nMain}`,
      question: t.question,
      answers: t.answers,
      likert: study.likert,
      debug_label: DEBUG
        ? `utterance ${t.utterance} · ${t.condition} · slot ${t.slot} · list ${ctx.listIndex} ` +
          `(${ctx.list.join(",")}) · ${escapeHtml(t.src.split("/").pop())}`
        : null,
      meta: {
        task: "video_rating",
        is_practice: t.is_practice,
        position: t.position,
        utterance: t.utterance,
        block: t.block,
        condition: t.condition,
        slot: t.slot,
      },
    }),
  },
  video_ranking: {
    preloadTrials: 4, // 3 videos (~0.7 MB each) per trial
    plan: (study, listIndex) => StudyPlan.buildPlan(study, listIndex, jsPsych.randomization.shuffle),
    attention: (study, target) => ({
      text: `Rank the videos in this order in ${both(study.rankings.length, "rankings")}: ` +
        target.order.map((p, r) => `Rank ${r + 1} Video ${p + 1}`).join(", ") + ".",
      expected: target.order, // positions, best first (the plugin saves them as version names)
    }),
    videos: (t) => t.srcs,
    trial: (study, t, ctx) => ({
      type: jsPsychVideoRanking,
      srcs: t.srcs,
      versions: t.versions,
      rankings: study.rankings,
      header: `Set ${t.position} of ${ctx.nMain}`,
      debug_label: DEBUG
        ? `${t.group} · ${t.setting} · left to right: ${t.versions.join(", ")} · order ${t.rotation} · list ${ctx.listIndex}`
        : null,
      meta: {
        task: "video_ranking",
        is_practice: false,
        position: t.position,
        setting: t.setting,
        group: t.group,
        rotation: t.rotation,
      },
    }),
  },
  video_pair: {
    preloadTrials: 6, // 2-3 files (~0.2-0.7 MB each) per trial
    plan: (study, listIndex) => StudyPlan.buildPlan(study, listIndex, jsPsych.randomization.shuffle),
    attention: (study, target) => ({
      text: `Please choose "${study.answers[target.answer]}".`,
      expected: target.answer,
    }),
    videos: (t) => [...new Set([t.left.video, t.left.audio, t.right.video, t.right.audio].filter(Boolean))],
    trial: (study, t, ctx) => ({
      type: jsPsychVideoPair,
      left: t.left,
      right: t.right,
      playback: study.playback,
      question: study.question,
      answers: study.answers,
      header: `Pair ${t.position} of ${ctx.nMain}`,
      debug_label: DEBUG
        ? [t.left, t.right].map((s, i) => `${i ? "right" : "left"}: ${s.role} ${escapeHtml(s.video.split("/").pop())}` +
            (s.audio ? ` + sound of ${escapeHtml(s.audio.split("/").pop())}` : "")).join(" · ") +
          ` · ${t.category_name ? `category ${t.category} (${escapeHtml(t.category_name)}) · ` : ""}list ${ctx.listIndex}`
        : null,
      meta: {
        task: "video_pair",
        is_practice: false,
        position: t.position,
        pair: t.pair,
        category: t.category,
        category_name: t.category_name,
        rotation: t.rotation,
      },
    }),
  },
};

// ---- Helpers --------------------------------------------------------------------------
function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

function blockMessage(html) {
  document.body.innerHTML = `<div class="block-msg">${html}</div>`;
}

function fail(err) {
  console.error(err);
  blockMessage(`<p>Sorry, the study could not start (${escapeHtml(err.message)}).</p>
    <p>Please reload the page. If it happens again, please message the researcher.</p>`);
}

// The DataPipe plugin reports success: true when the request itself fails (no connection,
// or a non-JSON reply): it then returns an Error, which has no "error" field. Only a JSON
// reply without an "error" field counts as saved.
function uploadSucceeded(d) {
  const r = d && d.result;
  return !!(d && d.success && r && typeof r === "object" && !(r instanceof Error) && !r.error);
}

function prolificUrl(code) {
  return `https://app.prolific.com/submissions/complete?cc=${encodeURIComponent(code)}`;
}

function deviceKind() {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua))) return "tablet";
  if (/Mobi|iPhone|iPod/i.test(ua)) return "phone";
  if (/Android/i.test(ua)) return "tablet";
  return "desktop";
}

function isSmallOrTouch(minWidth) {
  return deviceKind() !== "desktop" || window.screen.width < minWidth;
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`could not load ${src.split("?")[0]}`));
    document.head.appendChild(s);
  });
}

async function loadStudy(name) {
  if (!/^[A-Za-z0-9_-]+$/.test(name || "")) throw new Error(`"${name}" is not a valid study name`);
  // The time stamp stops browsers from using an old cached copy of the config.
  await loadScript(`studies/${name}.js?v=${Date.now()}`);
  const study = StudyPlan.getStudy(name);
  if (!study) {
    throw new Error(`studies/${name}.js did not register a study with id "${name}" ` +
      `(check its "id", and the browser console for a typo)`);
  }
  return study;
}

// The list number is kept per participant, so a reload doesn't use up another rotation slot.
function rememberedList(key) {
  try {
    const v = localStorage.getItem(key);
    return v === null ? null : Number(v);
  } catch (e) {
    return null;
  }
}
function rememberList(key, k) {
  try {
    localStorage.setItem(key, String(k));
  } catch (e) {
    /* private mode etc.: not essential */
  }
}

async function getListIndex(study, saveOnline) {
  const n = study.lists.length;
  const forced = url("list");
  if (forced !== undefined) {
    const k = Number(forced);
    if (!Number.isInteger(k) || k < 0 || k >= n) throw new Error(`?list=${forced} is not a list number (0 to ${n - 1})`);
    return k;
  }
  if (!saveOnline) return 0;
  const key = `gesture-study:${study.id}:list:${PID}`;
  const saved = PID !== "anon" ? rememberedList(key) : null;
  if (Number.isInteger(saved) && saved >= 0 && saved < n) return saved;
  const c = await jsPsychPipe.getCondition(study.datapipe_id);
  if (typeof c !== "number") throw new Error("DataPipe condition assignment failed: " + JSON.stringify(c));
  const k = ((c % n) + n) % n;
  if (PID !== "anon") rememberList(key, k);
  return k;
}

// ---- Fullscreen guard (only for studies with require_fullscreen: true) ---------------
// If the participant leaves fullscreen during the task, cover the page until they go back.
let inTask = false;
let fullscreenExits = 0;
function setupFullscreenGuard() {
  const overlay = document.createElement("div");
  overlay.id = "fs-overlay";
  overlay.innerHTML = `<div><p>This study must be done in full screen.</p>
    <button class="jspsych-btn" id="fs-return">Return to full screen</button></div>`;
  document.body.appendChild(overlay);
  document.getElementById("fs-return").addEventListener("click", () => {
    document.documentElement.requestFullscreen().catch(() => {});
  });
  document.addEventListener("fullscreenchange", () => {
    const isFs = !!document.fullscreenElement;
    if (!isFs && inTask) fullscreenExits += 1;
    overlay.style.display = !isFs && inTask && !DEBUG ? "flex" : "none";
  });
}

// ---- Study ------------------------------------------------------------------------------
async function main() {
  let study;
  try {
    study = await loadStudy(url("study") || CONFIG.ACTIVE_STUDY);
  } catch (err) {
    return fail(err);
  }

  const { errors, warnings } = StudyPlan.validateStudy(study, { strict: !DEBUG });
  warnings.forEach((w) => console.warn(`[${study.id}] ${w}`));
  if (errors.length) {
    console.error(`[${study.id}] config errors:`, errors);
    blockMessage(`<p>The study configuration has problems, so the study can't start:</p>
      <ul style="text-align:left">${errors.map((e) => `<li>${escapeHtml(e)}</li>`).join("")}</ul>
      <p>If you are a participant, please message the researcher.</p>`);
    return;
  }

  if (DEBUG && url("videos")) {
    let base = url("videos");
    if (!base.endsWith("/")) base += "/";
    study = { ...study, video_base_url: base };
  }

  if (!study.allow_mobile && !DEBUG && isSmallOrTouch(study.min_screen_width || 1000)) {
    blockMessage(`<p>This study needs a desktop or laptop computer with a large screen.</p>
      <p>Please return the study on Prolific. Sorry for the inconvenience.</p>`);
    return;
  }

  const SAVE_ONLINE = !DEBUG && !!study.datapipe_id;
  // Simulated participant: never for a run that saves to DataPipe.
  const BOT = url("bot");
  const IN_FRAME = window.parent !== window;
  if (BOT) {
    if (SAVE_ONLINE) return fail(new Error("?bot= only works when the data is not saved online (add debug=1)"));
    try {
      await loadScript("js/sim-bot.js");
      SimBot.start({ profile: BOT, study, jsPsych, speed: Number(url("speed")) || 8, think: Number(url("think")) || 1 });
    } catch (err) {
      return fail(err);
    }
  }
  let listIndex;
  try {
    listIndex = await getListIndex(study, SAVE_ONLINE);
  } catch (err) {
    return fail(err);
  }
  const list = study.lists[listIndex];
  const type = TYPES[study.type];
  // With "attention_checks", check screens are added among the real trials (plan.main).
  const plan = StudyPlan.addAttentionChecks(study, type.plan(study, listIndex), jsPsych.randomization.shuffle);
  const ctx ={ listIndex, list, nPractice: plan.practice.length, nMain: plan.main.length };

  jsPsych.data.addProperties({
    prolific_pid: PID,
    study_id: PROLIFIC_STUDY_ID,
    session_id: SESSION_ID,
    study_config: study.id,
    study_version: study.version,
    list_index: listIndex,
    list: list.join(","),
    device: deviceKind(),
    debug: DEBUG,
    ...(BOT ? { simulated: BOT } : {}),
  });

  const texts = { ...DEFAULT_TEXTS, ...(study.texts || {}) };
  const total = plan.practice.length + plan.main.length;
  let done = 0;
  const countProgress = () => {
    done += 1;
    jsPsych.progressBar.progress = done / total;
  };
  const timeline = [];

  // --- Consent (skipped when texts.consent is empty or missing) -----------------------------
  if (StudyPlan.hasConsent(study)) timeline.push({
    type: jsPsychHtmlButtonResponse,
    stimulus: `<div class="text-page">${texts.consent}</div>`,
    choices: ["I agree", "I do not agree"],
    data: { task: "consent" },
    on_finish: (d) => {
      if (d.response === 1) {
        jsPsych.abortExperiment(`<p>You chose not to take part.${SAVE_ONLINE ? " Redirecting you to Prolific…" : ""}</p>`);
        if (SAVE_ONLINE) {
          setTimeout(() => { window.location.href = prolificUrl(study.prolific_no_consent_code); }, 1500);
        }
      }
    },
  });

  // --- Instructions ------------------------------------------------------------------------
  timeline.push({
    type: jsPsychInstructions,
    pages: texts.instructions.map((p) => `<div class="text-page">${p}</div>`),
    show_clickable_nav: true,
    button_label_previous: "Back",
    button_label_next: "Next",
    data: { task: "instructions" },
  });

  if (study.require_fullscreen) {
    setupFullscreenGuard();
    timeline.push({
      type: jsPsychFullscreen,
      fullscreen_mode: true,
      message: `<p>The study will now switch to full screen.</p>`,
      button_label: "Enter full screen",
      on_finish: () => { inTask = true; },
    });
  }

  // --- Trials --------------------------------------------------------------------------------
  const preload = (trials) => ({
    type: jsPsychPreload,
    video: trials.flatMap(type.videos),
    message: "<p>Loading videos…</p>",
    max_load_time: 60000,
    continue_after_error: true, // the trial then loads the video itself, and says so if that fails too
    data: { task: "preload" },
  });
  const trialNode = (t) => {
    const node = { ...type.trial(study, t, ctx), on_finish: countProgress };
    if (!t.check) return node;
    // Attention check: a repeat of an earlier trial, with an instruction over the video that
    // appears at a random point between 25% and 75% of the first video played.
    const a = type.attention(study, t.check.target);
    return {
      ...node,
      attention_text: `<div class="att-title">Attention check</div><div class="att-text">${a.text}</div>`,
      attention_expected: a.expected,
      attention_at: 0.25 + 0.5 * Math.random(),
      meta: { ...node.meta, task: "attention_check", check_index: t.check.index, repeat_of: t.check.repeat_of },
    };
  };

  if (plan.practice.length) {
    timeline.push(preload(plan.practice));
    plan.practice.forEach((t) => timeline.push(trialNode(t)));
    timeline.push({
      type: jsPsychHtmlButtonResponse,
      stimulus: `<div class="text-page">${texts.after_practice}</div>`,
      choices: ["Start"],
      data: { task: "after_practice" },
    });
  }
  for (let i = 0; i < plan.main.length; i += type.preloadTrials) {
    const chunk = plan.main.slice(i, i + type.preloadTrials);
    timeline.push(preload(chunk.filter((t) => !t.check))); // a check repeats videos already loaded
    chunk.forEach((t) => timeline.push(trialNode(t)));
  }

  // --- End-of-study questions --------------------------------------------------------------
  if (study.require_fullscreen) {
    timeline.push({
      type: jsPsychFullscreen,
      fullscreen_mode: false,
      delay_after: 0,
      on_start: () => { inTask = false; },
    });
  }
  timeline.push({
    type: jsPsychSurveyHtmlForm,
    preamble: "<h3>Almost done</h3>",
    html: `<div class="text-page" style="text-align:left">
      <p>Did any video fail to play or stutter?<br>
        <label><input type="radio" name="playback_problems" value="no" required> No</label>
        <label><input type="radio" name="playback_problems" value="yes"> Yes</label></p>
      <p><label for="comments">Any comments? (optional)</label><br>
        <textarea id="comments" name="comments" rows="4"></textarea></p>
    </div>`,
    button_label: "Continue",
    data: { task: "feedback" },
  });

  // --- Save ------------------------------------------------------------------------------------
  const filename = `${study.version}_list${listIndex}_${PID}_${SESSION_ID}.csv`;
  const addSummary = () =>
    jsPsych.data.addProperties({
      fullscreen_exits: fullscreenExits,
      study_start: STUDY_START,
      study_duration_ms: Math.round(performance.now() - STUDY_T0),
      user_agent: navigator.userAgent,
      screen: `${window.screen.width}x${window.screen.height}`,
    });
  let saveFailed = false;

  if (SAVE_ONLINE) {
    timeline.push({
      type: jsPsychPipe,
      action: "save",
      experiment_id: study.datapipe_id,
      filename,
      data_string: () => { addSummary(); return jsPsych.data.get().csv(); },
      on_finish: (d) => {
        // If the upload failed, the participant downloads the file and sends it to you.
        if (!uploadSucceeded(d)) {
          console.error("DataPipe save failed:", d.result);
          d.success = false;
          jsPsych.data.get().localSave("csv", filename);
          saveFailed = true;
        }
      },
    });
    timeline.push({
      conditional_function: () => saveFailed,
      timeline: [{
        type: jsPsychHtmlButtonResponse,
        stimulus: `<div class="text-page"><p><b>Your data could not be uploaded automatically.</b></p>
          <p>A file named <code>${escapeHtml(filename)}</code> was downloaded. Please send it to the researcher
             through Prolific's messaging. You will still be paid.</p></div>`,
        choices: ["Continue"],
      }],
    });
  } else {
    timeline.push({
      type: jsPsychHtmlButtonResponse,
      stimulus: `<div class="text-page"><p><b>Test mode:</b> ${DEBUG ? "?debug=1 is set" : "this study has no DataPipe ID"},
        so the data is downloaded as <code>${escapeHtml(filename)}</code>.</p></div>`,
      choices: ["Download data"],
      on_finish: () => {
        addSummary();
        // A simulated participant run by simulate.html hands the file to that page instead.
        if (BOT && IN_FRAME) window.parent.postMessage({ type: "sim-data", filename, csv: jsPsych.data.get().csv() }, window.location.origin);
        else jsPsych.data.get().localSave("csv", filename);
      },
    });
  }

  timeline.push({
    type: jsPsychHtmlButtonResponse,
    stimulus: SAVE_ONLINE
      ? (study.prolific_completion_code
        ? `<p>Thank you! Your responses have been saved.</p><p>Press the button to go back to Prolific and finish.</p>`
        : `<p>Thank you! That's the end of the study.</p>`)
      : `<p>Thank you! That's the end of the study (test mode: no redirect to Prolific).</p>`,
    choices: [SAVE_ONLINE && study.prolific_completion_code ? "Back to Prolific" : "Finish"],
    on_finish: () => {
      if (SAVE_ONLINE && study.prolific_completion_code) window.location.href = prolificUrl(study.prolific_completion_code);
    },
  });

  await jsPsych.run(timeline);
}

main();
