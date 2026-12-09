/*
 * jsPsychVideoPair: two videos side by side and a three-way question
 * ("left matches better / equal / right matches better"), jsPsych 8. Phones and computers.
 *
 * Each side is { role, video, audio }: role "target" or "other"; "audio" (optional) is a file
 * whose sound is used instead of the video's own sound (the video then plays muted, and the
 * audio is stopped when the video ends).
 *
 *   playback "together": one "Play both videos" button; both start at once; only the TARGET
 *     side is heard (the other side is always muted). Answers unlock when both have ended.
 *   playback "separate": a Play button under each video; only one can play at a time; each
 *     side is heard with its own sound. Answers unlock when both have been watched to the end.
 *
 * As in the other trial screens: no video controls (no pausing or skipping); interrupting a
 * first viewing (tab/app switch, window loses focus, the browser pauses or skips ahead) sends
 * that video back to the start; replay is allowed afterwards.
 *
 * Attention check (attention_text set): the text appears over both videos when the first video
 * played ("together": the left one) reaches attention_at of its length (at the latest when it
 * ends) and stays until Next.
 *
 * Data per trial
 *   left_role, right_role, left_video, left_audio, right_video, right_audio, answer
 *   (0 = left, 1 = equal, 2 = right), answer_label, preferred ("target" | "equal" | "other"),
 *   playback, rt (ms from unlock to Next), trial_duration, plays_left, plays_right,
 *   replays_left, replays_right (plays of that side after it was first watched to the end),
 *   replays (together: = replays_left, one press replays both; separate: left + right),
 *   interruptions, video_errors, plus everything in `meta`.
 *   Attention checks also: attention_expected (the answer, coded like "answer"),
 *   attention_passed, attention_at.
 */
var jsPsychVideoPair = (function (jspsych) {
  "use strict";

  const PT = jspsych.ParameterType;

  const info = {
    name: "video-pair",
    version: "0.1.0",
    parameters: {
      /** { role, video, audio } for each side. */
      left: { type: PT.OBJECT, default: undefined },
      right: { type: PT.OBJECT, default: undefined },
      /** "together" or "separate". */
      playback: { type: PT.STRING, default: "together" },
      question: { type: PT.HTML_STRING, default: undefined },
      answers: { type: PT.STRING, array: true, default: undefined },
      header: { type: PT.HTML_STRING, default: "" },
      allow_replay: { type: PT.BOOL, default: true },
      next_label: { type: PT.STRING, default: "Next" },
      debug_label: { type: PT.HTML_STRING, default: null },
      /** Attention check: HTML shown over the videos (null = not a check). */
      attention_text: { type: PT.HTML_STRING, default: null },
      /** The answer (0 = left, 1 = equal, 2 = right) needed to pass. */
      attention_expected: { type: PT.INT, default: null },
      /** When the text appears, as a fraction of the first played video's length. */
      attention_at: { type: PT.FLOAT, default: 0.5 },
      meta: { type: PT.OBJECT, default: {} },
    },
    data: {
      answer: { type: PT.INT },
      answer_label: { type: PT.STRING },
      preferred: { type: PT.STRING },
      rt: { type: PT.INT },
      trial_duration: { type: PT.INT },
      plays_left: { type: PT.INT },
      plays_right: { type: PT.INT },
      replays: { type: PT.INT },
      replays_left: { type: PT.INT },
      replays_right: { type: PT.INT },
      interruptions: { type: PT.INT },
      video_errors: { type: PT.INT },
      attention_expected: { type: PT.INT },
      attention_passed: { type: PT.BOOL },
      attention_at: { type: PT.FLOAT },
    },
  };

  const SIDE_NAMES = ["left", "right"];

  class VideoPairPlugin {
    static info = info;

    constructor(jsPsych) {
      this.jsPsych = jsPsych;
    }

    trial(display_element, trial) {
      const api = this.jsPsych.pluginAPI;
      const together = trial.playback === "together";
      const sides = [trial.left, trial.right];
      const t0 = performance.now();
      let unlockTime = null;
      let interruptions = 0;
      let videoErrors = 0;
      let finished = false;
      let viewed = false; // answers unlocked
      let playing = null; // together: "both"; separate: 0 or 1; null = nothing playing
      const plays = [0, 0];
      const replays = [0, 0]; // plays of a side after it was first watched to the end
      const watched = [false, false];
      const ended = [false, false];
      const lastTime = [0, 0];

      display_element.innerHTML = `
        <div class="vp-wrap vr-locked vp-${together ? "together" : "separate"}" id="vp-wrap">
          ${trial.header ? `<div class="vr-header">${trial.header}</div>` : ""}
          ${trial.debug_label ? `<div class="vr-debug">${trial.debug_label}</div>` : ""}
          <div class="vp-videos">
            ${sides
              .map(
                (s, i) => `
              <div class="vp-cell" id="vp-cell-${i}">
                <video id="vp-video-${i}" playsinline webkit-playsinline preload="auto"
                       disablepictureinpicture disableremoteplayback
                       controlslist="nodownload nofullscreen noplaybackrate noremoteplayback"></video>
                ${s.audio ? `<audio id="vp-audio-${i}" preload="auto"></audio>` : ""}
                ${together ? "" : `
                <div class="vp-side-controls">
                  <button type="button" class="jspsych-btn vp-play" id="vp-play-${i}">&#9654; Play ${SIDE_NAMES[i]}</button>
                  <span class="vp-check" id="vp-check-${i}"></span>
                </div>`}
              </div>`
              )
              .join("")}
            ${trial.attention_text ? `<div class="att-overlay" id="vp-attention"><div class="att-box">${trial.attention_text}</div></div>` : ""}
          </div>
          ${together ? `<div class="vr-controls"><button type="button" class="jspsych-btn vr-play" id="vp-play-both">&#9654; Play both videos</button></div>` : ""}
          <div class="vr-status" id="vp-status" aria-live="polite">
            ${together
              ? "Press <b>Play both videos</b>. The answers unlock when both have played to the end."
              : "Press <b>Play</b> under each video. Only one plays at a time. The answers unlock when you have watched both to the end."}
          </div>
          <div class="vr-section" role="radiogroup" aria-labelledby="vp-question">
            <div class="vr-question" id="vp-question">${trial.question}</div>
            ${trial.answers
              .map(
                (a, i) => `
              <label class="vr-option">
                <input type="radio" name="vp-answer" value="${i}" disabled>
                <span class="vr-option-text">${a}</span>
              </label>`
              )
              .join("")}
          </div>
          <div class="vr-next-row">
            <span class="vr-hint" id="vp-hint"></span>
            <button type="button" class="jspsych-btn vr-next" id="vp-next" disabled>${trial.next_label} &rarr;</button>
          </div>
        </div>`;

      const $ = (sel) => display_element.querySelector(sel);
      const wrap = $("#vp-wrap");
      const status = $("#vp-status");
      const hint = $("#vp-hint");
      const nextBtn = $("#vp-next");
      const inputs = [...display_element.querySelectorAll('input[name="vp-answer"]')];
      const videos = [0, 1].map((i) => $(`#vp-video-${i}`));
      const audios = [0, 1].map((i) => $(`#vp-audio-${i}`)); // null when the side has no audio file
      const cells = [0, 1].map((i) => $(`#vp-cell-${i}`));
      const playBoth = $("#vp-play-both");
      const playBtns = [0, 1].map((i) => $(`#vp-play-${i}`));
      const checks = [0, 1].map((i) => $(`#vp-check-${i}`));
      const att = $("#vp-attention"); // null unless this is an attention check
      const showAttention = () => { if (att) att.classList.add("att-show"); };
      let attSide = together ? 0 : null; // the video the attention text follows: the first one played
      window.scrollTo(0, 0);

      // Sources: preloaded copy if there is one, else the URL itself (retried once on error).
      const usingBuffer = new Map();
      const setSrc = (el, url) => {
        const b = api.getVideoBuffer(url);
        usingBuffer.set(el, !!b);
        el.src = b || url;
      };
      sides.forEach((s, i) => {
        setSrc(videos[i], s.video);
        if (audios[i]) setSrc(audios[i], s.audio);
        videos[i].addEventListener("contextmenu", (e) => e.preventDefault());
      });

      // Who is heard. together: only the target side. separate: each side with its own sound.
      const heard = (i) => (together ? sides[i].role === "target" : true);
      sides.forEach((s, i) => {
        videos[i].muted = !heard(i) || !!audios[i];
        if (audios[i]) audios[i].muted = !heard(i);
      });

      const say = (html) => { status.innerHTML = html; };
      const highlight = () =>
        cells.forEach((c, i) => c.classList.toggle("rk-active", playing === "both" || playing === i));
      const checked = () => {
        const el = display_element.querySelector('input[name="vp-answer"]:checked');
        return el ? Number(el.value) : null;
      };
      const updateNext = () => {
        const ok = viewed && checked() !== null;
        nextBtn.disabled = !ok;
        hint.textContent = viewed && !ok ? "Please choose an answer." : "";
      };
      const updateButtons = () => {
        if (together) {
          if (playing !== null) { playBoth.disabled = true; playBoth.innerHTML = "Playing&hellip;"; }
          else if (viewed && !trial.allow_replay) playBoth.style.display = "none";
          else { playBoth.disabled = false; playBoth.innerHTML = viewed ? "&#8635; Watch again" : "&#9654; Play both videos"; }
        } else {
          playBtns.forEach((b, i) => {
            if (playing === i) { b.disabled = true; b.innerHTML = "Playing&hellip;"; }
            else {
              b.disabled = playing !== null || (watched[i] && !trial.allow_replay);
              b.innerHTML = watched[i] ? `&#8635; Watch ${SIDE_NAMES[i]} again` : `&#9654; Play ${SIDE_NAMES[i]}`;
            }
          });
          checks.forEach((c, i) => { c.textContent = watched[i] ? "✓ watched" : ""; });
        }
        highlight();
      };

      const stopSide = (i) => {
        [videos[i], audios[i]].forEach((el) => {
          if (!el) return;
          el.pause();
          try { el.currentTime = 0; } catch (e) { /* ignore */ }
        });
      };
      const startMedia = (i) => {
        const els = [videos[i]];
        if (audios[i] && heard(i)) els.push(audios[i]);
        els.forEach((el) => {
          if (el.error) { el.src = el === videos[i] ? sides[i].video : sides[i].audio; el.load(); }
          try { el.currentTime = 0; } catch (e) { /* ignore */ }
          const p = el.play();
          if (p && typeof p.catch === "function") {
            p.catch((err) => {
              if (playing === null) return; // stopped on purpose
              stopAll();
              say("The video did not start. Please press <b>Play</b> again.");
              console.warn("video-pair: play() failed:", err);
            });
          }
        });
      };
      const stopAll = () => {
        playing = null;
        stopSide(0);
        stopSide(1);
        updateButtons();
      };

      const unlockIfReady = () => {
        const ready = together ? ended[0] && ended[1] : watched[0] && watched[1];
        if (ready && !viewed) {
          showAttention(); // at the latest when the answers unlock
          viewed = true;
          unlockTime = performance.now();
          inputs.forEach((x) => (x.disabled = false));
          wrap.classList.remove("vr-locked");
        }
      };

      const start = (which) => {
        if (playing !== null || finished) return;
        if (together) {
          playing = "both";
          ended[0] = ended[1] = false;
          lastTime[0] = lastTime[1] = 0;
          plays[0] += 1;
          plays[1] += 1;
          if (viewed) { replays[0] += 1; replays[1] += 1; }
          say(viewed ? "Playing again&hellip;" : "Playing&hellip; please watch to the end.");
          updateButtons();
          startMedia(0);
          startMedia(1);
        } else {
          playing = which;
          if (attSide === null) attSide = which;
          lastTime[which] = 0;
          plays[which] += 1;
          if (watched[which]) replays[which] += 1;
          say(`Playing the ${SIDE_NAMES[which]} video&hellip;`);
          updateButtons();
          startMedia(which);
        }
      };

      const interrupt = () => {
        if (playing === null) return;
        interruptions += 1;
        const firstViewing = together ? !viewed : !watched[playing];
        stopAll();
        say(firstViewing
          ? "<b>Playback was interrupted.</b> Please watch the video again from the start."
          : "Playback stopped.");
      };

      const isPlayingSide = (i) => playing === "both" || playing === i;

      videos.forEach((v, i) => {
        v.addEventListener("ended", () => {
          if (!isPlayingSide(i)) return;
          if (audios[i]) { audios[i].pause(); } // the swapped audio stops with its video
          if (i === attSide) showAttention();
          if (together) {
            ended[i] = true;
            if (ended[0] && ended[1]) {
              playing = null;
              unlockIfReady();
              say("Please choose an answer below. You can watch the videos again if you like.");
              updateButtons();
              updateNext();
            }
          } else {
            watched[i] = true;
            playing = null;
            unlockIfReady();
            say(viewed
              ? "Please choose an answer below. You can watch the videos again if you like."
              : `Now play the ${SIDE_NAMES[1 - i]} video.`);
            updateButtons();
            updateNext();
          }
        });
        v.addEventListener("timeupdate", () => {
          if (isPlayingSide(i) && v.currentTime > lastTime[i]) lastTime[i] = v.currentTime;
          if (i === attSide && isPlayingSide(i) && v.duration > 0 && v.currentTime >= trial.attention_at * v.duration) showAttention();
        });
        v.addEventListener("seeking", () => {
          const first = together ? !viewed : !watched[i];
          if (isPlayingSide(i) && first && v.currentTime > lastTime[i] + 1.5) interrupt();
        });
        v.addEventListener("pause", () => {
          if (isPlayingSide(i) && !v.ended) interrupt();
        });
      });

      const onError = (el, url, label) => () => {
        if (finished) return;
        if (usingBuffer.get(el)) {
          usingBuffer.set(el, false);
          if (playing !== null) interrupt();
          el.src = url;
          el.load();
          return;
        }
        videoErrors += 1;
        if (playing !== null) interrupt();
        say(`<span class="vr-error">The ${label} could not be loaded. Please check your internet connection and
             press <b>Play</b> again. If it keeps failing, reload the page or contact the researcher.</span>`);
        console.error("video-pair: failed to load:", url);
      };
      sides.forEach((s, i) => {
        videos[i].addEventListener("error", onError(videos[i], s.video, `${SIDE_NAMES[i]} video`));
        if (audios[i]) audios[i].addEventListener("error", onError(audios[i], s.audio, `${SIDE_NAMES[i]} sound`));
      });

      const onVisibility = () => { if (document.hidden) interrupt(); };
      const onFullscreen = () => { if (!document.fullscreenElement) interrupt(); };
      document.addEventListener("visibilitychange", onVisibility);
      document.addEventListener("fullscreenchange", onFullscreen);
      window.addEventListener("blur", interrupt);
      window.addEventListener("pagehide", interrupt);

      if (together) playBoth.addEventListener("click", () => start("both"));
      else playBtns.forEach((b, i) => b.addEventListener("click", () => start(i)));

      display_element.addEventListener("change", (e) => {
        if (e.target && e.target.name === "vp-answer") {
          inputs.forEach((r) => r.closest(".vr-option").classList.toggle("vr-checked", r.checked));
        }
        updateNext();
      });

      nextBtn.addEventListener("click", () => {
        const answer = checked();
        if (finished || !viewed || answer === null) return;
        finished = true;
        const now = performance.now();
        document.removeEventListener("visibilitychange", onVisibility);
        document.removeEventListener("fullscreenchange", onFullscreen);
        window.removeEventListener("blur", interrupt);
        window.removeEventListener("pagehide", interrupt);
        playing = null;
        [...videos, ...audios].forEach((el) => { if (el) { el.pause(); el.removeAttribute("src"); el.load(); } });

        const preferred = answer === 1 ? "equal" : sides[answer === 0 ? 0 : 1].role;
        const data = {
          ...trial.meta,
          playback: trial.playback,
          left_role: sides[0].role,
          right_role: sides[1].role,
          left_video: sides[0].video,
          left_audio: sides[0].audio || "",
          right_video: sides[1].video,
          right_audio: sides[1].audio || "",
          answer,
          answer_label: trial.answers[answer],
          preferred,
          rt: Math.round(now - unlockTime),
          trial_duration: Math.round(now - t0),
          plays_left: plays[0],
          plays_right: plays[1],
          replays: together ? replays[0] : replays[0] + replays[1],
          replays_left: replays[0],
          replays_right: replays[1],
          interruptions,
          video_errors: videoErrors,
        };
        if (trial.attention_text) {
          data.attention_expected = trial.attention_expected;
          data.attention_passed = answer === trial.attention_expected;
          data.attention_at = Math.round(trial.attention_at * 100) / 100;
        }
        display_element.innerHTML = "";
        this.jsPsych.finishTrial(data);
      });

      updateButtons();
    }
  }

  return VideoPairPlugin;
})(jsPsychModule);
