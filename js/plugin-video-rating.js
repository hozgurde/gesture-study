/*
 * jsPsychVideoRating: one video, one multiple-choice question and a set of
 * agree/disagree statements on one screen (jsPsych 8). Laid out for phones and computers.
 *
 *   - "Play" starts the video from the beginning. There are no video controls, so the video
 *     can't be paused, skipped or downloaded.
 *   - The question and statements are visible but locked until the video has played to the
 *     end once. After that it can be watched again (allow_replay).
 *   - If the first viewing is interrupted (tab/app switch, the window loses focus, or the
 *     browser pauses or skips ahead in the video), the video goes back to the start and has
 *     to be watched again.
 *   - "Next" unlocks once the question and every statement have an answer.
 *   - Attention check (attention_text set): the text appears over the video when the video
 *     reaches attention_at of its length (at the latest when it ends) and stays until Next.
 *
 * Data per trial
 *   answer (0-based index into answers), answer_label, likert_<id> (1 = first scale label),
 *   rt (ms from the answers unlocking to Next), trial_duration (ms), plays, replays,
 *   interruptions, video_errors, src, question, answers, plus everything in `meta`.
 *   Attention checks also: attention_expected (the scale value every statement must get),
 *   attention_passed, attention_at.
 */
var jsPsychVideoRating = (function (jspsych) {
  "use strict";

  const PT = jspsych.ParameterType;

  const info = {
    name: "video-rating",
    version: "0.1.0",
    parameters: {
      /** Video URL. If it was preloaded, the preloaded copy is used. */
      src: { type: PT.VIDEO, default: undefined },
      /** Small line above the video, e.g. "Practice 1 of 3". */
      header: { type: PT.HTML_STRING, default: "" },
      /** The multiple-choice question, and its answers in the order shown. */
      question: { type: PT.HTML_STRING, default: undefined },
      answers: { type: PT.STRING, array: true, default: undefined },
      /** { prompt, scale: [labels], statements: [{ id, text }] } */
      likert: { type: PT.OBJECT, default: undefined },
      /** Allow watching the video again after the first full viewing. */
      allow_replay: { type: PT.BOOL, default: true },
      next_label: { type: PT.STRING, default: "Next" },
      /** Shown above the video when set (debug mode). */
      debug_label: { type: PT.HTML_STRING, default: null },
      /** Attention check: HTML shown over the video (null = not a check). */
      attention_text: { type: PT.HTML_STRING, default: null },
      /** Scale value (1 = first label) every statement must get to pass. */
      attention_expected: { type: PT.INT, default: null },
      /** When the text appears, as a fraction of the video's length. */
      attention_at: { type: PT.FLOAT, default: 0.5 },
      /** Extra values copied into the trial data. */
      meta: { type: PT.OBJECT, default: {} },
    },
    data: {
      answer: { type: PT.INT },
      answer_label: { type: PT.STRING },
      rt: { type: PT.INT },
      trial_duration: { type: PT.INT },
      plays: { type: PT.INT },
      replays: { type: PT.INT },
      interruptions: { type: PT.INT },
      video_errors: { type: PT.INT },
      src: { type: PT.STRING },
      question: { type: PT.HTML_STRING },
      answers: { type: PT.STRING, array: true },
      attention_expected: { type: PT.INT },
      attention_passed: { type: PT.BOOL },
      attention_at: { type: PT.FLOAT },
    },
  };

  class VideoRatingPlugin {
    static info = info;

    constructor(jsPsych) {
      this.jsPsych = jsPsych;
    }

    trial(display_element, trial) {
      const api = this.jsPsych.pluginAPI;
      const L = trial.likert;
      const t0 = performance.now();
      let unlockTime = null;
      let plays = 0;
      let replays = 0;
      let interruptions = 0;
      let videoErrors = 0;
      let playing = false; // a viewing started with Play is in progress
      let viewed = false; // watched to the end at least once
      let lastTime = 0; // furthest point reached in the current viewing
      let finished = false;

      const option = (name, value, label, cls) => `
        <label class="vr-option ${cls || ""}">
          <input type="radio" name="${name}" value="${value}" disabled>
          <span class="vr-option-text">${label}</span>
        </label>`;

      display_element.innerHTML = `
        <div class="vr-wrap vr-locked" id="vr-wrap">
          ${trial.header ? `<div class="vr-header">${trial.header}</div>` : ""}
          ${trial.debug_label ? `<div class="vr-debug">${trial.debug_label}</div>` : ""}
          <div class="vr-video-box">
            <video id="vr-video" playsinline webkit-playsinline preload="auto"
                   disablepictureinpicture disableremoteplayback
                   controlslist="nodownload nofullscreen noplaybackrate noremoteplayback"></video>
            ${trial.attention_text ? `<div class="att-overlay" id="vr-attention"><div class="att-box">${trial.attention_text}</div></div>` : ""}
          </div>
          <div class="vr-controls">
            <button type="button" class="jspsych-btn vr-play" id="vr-play">&#9654; Play</button>
          </div>
          <div class="vr-status" id="vr-status" aria-live="polite">
            Press <b>Play</b>. The questions unlock when the video has played to the end.
          </div>

          <div class="vr-section" role="radiogroup" aria-labelledby="vr-question">
            <div class="vr-question" id="vr-question">${trial.question}</div>
            ${trial.answers.map((a, i) => option("vr-answer", i, a)).join("")}
          </div>

          <fieldset class="vr-section vr-likert" style="--vr-n:${L.scale.length}">
            ${L.prompt ? `<legend class="vr-likert-prompt">${L.prompt}</legend>` : ""}
            <div class="vr-likert-head" aria-hidden="true">
              <span></span>${L.scale.map((s) => `<span>${s}</span>`).join("")}
            </div>
            ${L.statements
              .map(
                (st, si) => `
              <div class="vr-likert-row" role="radiogroup" aria-labelledby="vr-st-${si}">
                <div class="vr-likert-statement" id="vr-st-${si}">${st.text}</div>
                ${L.scale.map((s, i) => option("vr-likert-" + st.id, i + 1, s, "vr-likert-cell")).join("")}
              </div>`
              )
              .join("")}
          </fieldset>

          <div class="vr-next-row">
            <span class="vr-hint" id="vr-hint"></span>
            <button type="button" class="jspsych-btn vr-next" id="vr-next" disabled>${trial.next_label} &rarr;</button>
          </div>
        </div>`;

      const $ = (sel) => display_element.querySelector(sel);
      const wrap = $("#vr-wrap");
      const video = $("#vr-video");
      const playBtn = $("#vr-play");
      const status = $("#vr-status");
      const hint = $("#vr-hint");
      const nextBtn = $("#vr-next");
      const att = $("#vr-attention"); // null unless this is an attention check
      const showAttention = () => { if (att) att.classList.add("att-show"); };
      const inputs = [...display_element.querySelectorAll('input[type="radio"]')];
      const likertNames = L.statements.map((s) => "vr-likert-" + s.id);

      window.scrollTo(0, 0); // on phones the previous trial left us at the bottom

      // Preloaded copy if there is one; otherwise the URL itself.
      const buffered = api.getVideoBuffer(trial.src);
      let usingBuffer = !!buffered;
      video.src = buffered || trial.src;
      video.addEventListener("contextmenu", (e) => e.preventDefault());

      const say = (html) => {
        status.innerHTML = html;
      };
      const checked = (name) => {
        const el = display_element.querySelector(`input[name="${name}"]:checked`);
        return el ? Number(el.value) : null;
      };
      const complete = () => checked("vr-answer") !== null && likertNames.every((n) => checked(n) !== null);

      const updateNext = () => {
        const ok = viewed && complete();
        nextBtn.disabled = !ok;
        hint.textContent = viewed && !ok ? "Please answer the question and every statement." : "";
      };

      const setPlayButton = () => {
        if (playing) {
          playBtn.disabled = true;
          playBtn.innerHTML = "Playing&hellip;";
        } else if (viewed && !trial.allow_replay) {
          playBtn.style.display = "none";
        } else {
          playBtn.disabled = false;
          playBtn.innerHTML = viewed ? "&#8635; Watch again" : "&#9654; Play";
        }
      };

      // Highlight the chosen option (no :has() so older phones work too).
      display_element.addEventListener("change", (e) => {
        const input = e.target;
        if (input && input.type === "radio") {
          display_element
            .querySelectorAll(`input[name="${input.name}"]`)
            .forEach((r) => r.closest(".vr-option").classList.toggle("vr-checked", r.checked));
        }
        updateNext();
      });

      const start = () => {
        if (playing || finished) return;
        if (video.error) {
          // A previous attempt failed: fetch the file again.
          usingBuffer = false;
          video.src = trial.src;
          video.load();
        }
        playing = true;
        plays += 1;
        if (viewed) replays += 1;
        lastTime = 0;
        setPlayButton();
        say(viewed ? "Playing again&hellip;" : "Playing&hellip; please watch to the end.");
        try {
          video.currentTime = 0;
        } catch (e) {
          /* not seekable yet; it starts at 0 anyway */
        }
        const p = video.play();
        if (p && typeof p.catch === "function") {
          p.catch((err) => {
            if (!playing) return; // stopped on purpose (interruption): already handled
            playing = false;
            setPlayButton();
            say("The video did not start. Please press <b>Play</b> again.");
            console.warn("video-rating: play() failed:", err);
          });
        }
      };

      // Any interruption resets the viewing: back to the start, Play again.
      const interrupt = () => {
        if (!playing) return;
        playing = false;
        interruptions += 1;
        video.pause();
        try {
          video.currentTime = 0;
        } catch (e) {
          /* ignore */
        }
        setPlayButton();
        say(
          viewed
            ? "Playback stopped."
            : "<b>Playback was interrupted.</b> Please watch the video again from the start."
        );
      };

      video.addEventListener("ended", () => {
        if (!playing) return;
        playing = false;
        showAttention(); // in case the video's length wasn't known while it played
        if (!viewed) {
          viewed = true;
          unlockTime = performance.now();
          inputs.forEach((i) => (i.disabled = false));
          wrap.classList.remove("vr-locked");
        }
        setPlayButton();
        say(trial.allow_replay ? "Please answer below. You can watch the video again if you like." : "Please answer below.");
        updateNext();
      });

      video.addEventListener("timeupdate", () => {
        if (playing && video.currentTime > lastTime) lastTime = video.currentTime;
        if (playing && video.duration > 0 && video.currentTime >= trial.attention_at * video.duration) showAttention();
      });
      // Our own seeks go back to 0. A jump forward (e.g. from a phone's lock-screen
      // controls) would skip part of the video.
      video.addEventListener("seeking", () => {
        if (playing && !viewed && video.currentTime > lastTime + 1.5) interrupt();
      });
      // Paused by something other than us (media keys, a phone call, Control Centre...).
      video.addEventListener("pause", () => {
        if (playing && !video.ended) interrupt();
      });

      video.addEventListener("error", () => {
        if (finished) return;
        if (usingBuffer) {
          // The preloaded copy didn't work in this browser: try the URL itself once.
          usingBuffer = false;
          const wasPlaying = playing;
          playing = false;
          video.src = trial.src;
          video.load();
          setPlayButton();
          if (wasPlaying) say("Loading the video again&hellip; please press <b>Play</b>.");
          return;
        }
        videoErrors += 1;
        playing = false;
        setPlayButton();
        say(
          `<span class="vr-error">This video could not be loaded. Please check your internet connection
           and press <b>Play</b> again. If it keeps failing, reload the page or contact the researcher.</span>`
        );
        console.error("video-rating: video failed to load:", trial.src);
      });

      const onVisibility = () => {
        if (document.hidden) interrupt();
      };
      const onFullscreen = () => {
        if (!document.fullscreenElement) interrupt();
      };
      document.addEventListener("visibilitychange", onVisibility);
      document.addEventListener("fullscreenchange", onFullscreen);
      window.addEventListener("blur", interrupt);
      window.addEventListener("pagehide", interrupt);

      playBtn.addEventListener("click", start);

      nextBtn.addEventListener("click", () => {
        if (finished || !viewed || !complete()) return;
        finished = true;
        const now = performance.now();
        document.removeEventListener("visibilitychange", onVisibility);
        document.removeEventListener("fullscreenchange", onFullscreen);
        window.removeEventListener("blur", interrupt);
        window.removeEventListener("pagehide", interrupt);
        playing = false;
        video.pause();
        video.removeAttribute("src");
        video.load();

        const answer = checked("vr-answer");
        const data = {
          ...trial.meta,
          src: trial.src,
          question: trial.question,
          answers: trial.answers,
          answer,
          answer_label: trial.answers[answer],
          rt: Math.round(now - unlockTime),
          trial_duration: Math.round(now - t0),
          plays,
          replays,
          interruptions,
          video_errors: videoErrors,
        };
        for (const s of L.statements) data["likert_" + s.id] = checked("vr-likert-" + s.id);
        if (trial.attention_text) {
          data.attention_expected = trial.attention_expected;
          data.attention_passed = L.statements.every((s) => data["likert_" + s.id] === trial.attention_expected);
          data.attention_at = Math.round(trial.attention_at * 100) / 100;
        }

        display_element.innerHTML = "";
        this.jsPsych.finishTrial(data);
      });
    }
  }

  return VideoRatingPlugin;
})(jsPsychModule);
