/*
 * jsPsychVideoRanking: several versions of the same clip, ranked on one or more criteria
 * (jsPsych 8). Laid out for phones and computers.
 *
 *   - Wide screens (>= 640px): the videos are in a row and play together; only the first one
 *     has sound (the versions share the same speech audio).
 *     Narrow screens: stacked, played one after another, each with sound.
 *   - The rankings are locked until every video has played to the end once. After that they
 *     can be watched again.
 *   - If the first viewing is interrupted (tab/app switch, window loses focus, the browser
 *     pauses or skips ahead), the videos go back to the start and have to be watched again.
 *   - Each ranking has a pool of videos and numbered slots (1 = best). Drag a video into a
 *     slot, or tap a video and then a slot. "Next" unlocks when every slot is filled.
 *   - Attention check (attention_text set): the text appears over the videos when the first
 *     video reaches attention_at of its length (at the latest when it ends) and stays until Next.
 *
 * Data per trial
 *   video1..videoN (the version at each position), <id>_rank1..N (the version at each rank),
 *   <id>_ranking (versions best to worst), playback ("together" or "one_by_one"),
 *   rt (ms from unlock to Next), trial_duration, plays, replays, interruptions,
 *   video_errors, srcs, plus everything in `meta`.
 *   Attention checks also: attention_expected (versions, best first, that every ranking must
 *   have), attention_passed, attention_at.
 */
var jsPsychVideoRanking = (function (jspsych) {
  "use strict";

  const PT = jspsych.ParameterType;

  const info = {
    name: "video-ranking",
    version: "0.1.0",
    parameters: {
      /** Video URLs, in left-to-right order. */
      srcs: { type: PT.VIDEO, array: true, default: undefined },
      /** Version names saved in the data for each position (same order as srcs). */
      versions: { type: PT.STRING, array: true, default: undefined },
      /** Labels shown to participants; default "Video 1", "Video 2", ... */
      labels: { type: PT.STRING, array: true, default: [] },
      /** [{ id, title, prompt }] */
      rankings: { type: PT.OBJECT, default: undefined },
      header: { type: PT.HTML_STRING, default: "" },
      /** "auto" (together on wide screens, one by one on narrow), "together" or "one_by_one". */
      playback: { type: PT.STRING, default: "auto" },
      allow_replay: { type: PT.BOOL, default: true },
      next_label: { type: PT.STRING, default: "Next" },
      debug_label: { type: PT.HTML_STRING, default: null },
      /** Attention check: HTML shown over the videos (null = not a check). */
      attention_text: { type: PT.HTML_STRING, default: null },
      /** Positions (0 = first video), best first, that every ranking must have to pass. */
      attention_expected: { type: PT.INT, array: true, default: null },
      /** When the text appears, as a fraction of the first video's length. */
      attention_at: { type: PT.FLOAT, default: 0.5 },
      meta: { type: PT.OBJECT, default: {} },
    },
    data: {
      playback: { type: PT.STRING },
      rt: { type: PT.INT },
      trial_duration: { type: PT.INT },
      plays: { type: PT.INT },
      replays: { type: PT.INT },
      interruptions: { type: PT.INT },
      video_errors: { type: PT.INT },
      srcs: { type: PT.STRING, array: true },
      attention_expected: { type: PT.STRING, array: true },
      attention_passed: { type: PT.BOOL },
      attention_at: { type: PT.FLOAT },
    },
  };

  class VideoRankingPlugin {
    static info = info;

    constructor(jsPsych) {
      this.jsPsych = jsPsych;
    }

    trial(display_element, trial) {
      const api = this.jsPsych.pluginAPI;
      const n = trial.srcs.length;
      const labels = trial.labels.length ? trial.labels : trial.srcs.map((_, i) => `Video ${i + 1}`);
      const mode =
        trial.playback === "auto"
          ? window.matchMedia("(min-width: 640px)").matches ? "together" : "one_by_one"
          : trial.playback;
      const t0 = performance.now();
      let unlockTime = null;
      let plays = 0;
      let replays = 0;
      let interruptions = 0;
      let videoErrors = 0;
      let playing = false;
      let viewed = false;
      let current = 0; // one_by_one: the video now playing
      let finished = false;
      const ended = new Array(n).fill(false);
      const lastTime = new Array(n).fill(0);
      const usingBuffer = new Array(n).fill(false);

      // ranking state: for each ranking, slot -> video index (or null)
      const boards = trial.rankings.map((r) => ({ id: r.id, slots: new Array(n).fill(null) }));

      const chip = (v) => `<div class="rk-chip" data-v="${v}" tabindex="0" role="button">${labels[v]}</div>`;
      display_element.innerHTML = `
        <div class="rk-wrap rk-locked rk-${mode}" id="rk-wrap">
          ${trial.header ? `<div class="vr-header">${trial.header}</div>` : ""}
          ${trial.debug_label ? `<div class="vr-debug">${trial.debug_label}</div>` : ""}
          <div class="rk-videos" style="--rk-n:${n}">
            ${trial.srcs
              .map(
                (_, i) => `
              <div class="rk-cell" id="rk-cell-${i}">
                <video id="rk-video-${i}" playsinline webkit-playsinline preload="auto"
                       disablepictureinpicture disableremoteplayback
                       controlslist="nodownload nofullscreen noplaybackrate noremoteplayback"></video>
                <div class="rk-label">${labels[i]}</div>
              </div>`
              )
              .join("")}
            ${trial.attention_text ? `<div class="att-overlay" id="rk-attention"><div class="att-box">${trial.attention_text}</div></div>` : ""}
          </div>
          <div class="vr-controls">
            <button type="button" class="jspsych-btn vr-play" id="rk-play">&#9654; Play</button>
          </div>
          <div class="vr-status" id="rk-status" aria-live="polite">
            Press <b>Play</b>. ${mode === "together" ? "The videos play together." : "The videos play one after another."}
            The rankings unlock when they have played to the end.
          </div>
          <div class="rk-boards">
          ${trial.rankings
            .map(
              (r, bi) => `
            <section class="rk-board" data-b="${bi}">
              <div class="rk-title">${r.title}</div>
              <div class="rk-prompt">${r.prompt}</div>
              <div class="rk-cols">
                <div class="rk-pool" data-b="${bi}">${labels.map((_, v) => chip(v)).join("")}</div>
                <div class="rk-slots">
                  ${labels
                    .map(
                      (_, s) => `
                    <div class="rk-slot" data-b="${bi}" data-s="${s}" tabindex="0" role="button">
                      <span class="rk-slot-label">Rank ${s + 1}${s === 0 ? " (best)" : ""}</span>
                    </div>`
                    )
                    .join("")}
                </div>
              </div>
            </section>`
            )
            .join("")}
          </div>
          <div class="vr-next-row">
            <span class="vr-hint" id="rk-hint"></span>
            <button type="button" class="jspsych-btn vr-next" id="rk-next" disabled>${trial.next_label} &rarr;</button>
          </div>
        </div>`;

      const $ = (sel) => display_element.querySelector(sel);
      const wrap = $("#rk-wrap");
      const videos = trial.srcs.map((_, i) => $(`#rk-video-${i}`));
      const cells = trial.srcs.map((_, i) => $(`#rk-cell-${i}`));
      const playBtn = $("#rk-play");
      const status = $("#rk-status");
      const hint = $("#rk-hint");
      const nextBtn = $("#rk-next");
      const att = $("#rk-attention"); // null unless this is an attention check
      const showAttention = () => { if (att) att.classList.add("att-show"); };
      window.scrollTo(0, 0);

      videos.forEach((v, i) => {
        const buffered = api.getVideoBuffer(trial.srcs[i]);
        usingBuffer[i] = !!buffered;
        v.src = buffered || trial.srcs[i];
        // Together: only the first video has sound (the versions share the same audio).
        v.muted = mode === "together" && i > 0;
        v.addEventListener("contextmenu", (e) => e.preventDefault());
      });

      const say = (html) => { status.innerHTML = html; };
      const highlight = (which) => cells.forEach((c, i) => c.classList.toggle("rk-active", which === "all" || which === i));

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

      const complete = () => boards.every((b) => b.slots.every((v) => v !== null));
      const updateNext = () => {
        const ok = viewed && complete();
        nextBtn.disabled = !ok;
        hint.textContent = viewed && !ok ? "Please put every video into a rank, in each ranking." : "";
      };

      // ---- playback ------------------------------------------------------------------
      const resetAll = () => {
        videos.forEach((v) => {
          v.pause();
          try { v.currentTime = 0; } catch (e) { /* ignore */ }
        });
      };

      const playOne = (i) => {
        const p = videos[i].play();
        if (p && typeof p.catch === "function") {
          p.catch((err) => {
            if (!playing) return;
            playing = false;
            resetAll();
            highlight(null);
            setPlayButton();
            say("The videos did not start. Please press <b>Play</b> again.");
            console.warn("video-ranking: play() failed:", err);
          });
        }
      };

      const start = () => {
        if (playing || finished) return;
        videos.forEach((v, i) => {
          if (v.error) { usingBuffer[i] = false; v.src = trial.srcs[i]; v.load(); }
        });
        playing = true;
        plays += 1;
        if (viewed) replays += 1;
        ended.fill(false);
        lastTime.fill(0);
        resetAll();
        setPlayButton();
        if (mode === "together") {
          say(viewed ? "Playing again&hellip;" : "Playing&hellip; please watch to the end.");
          highlight("all");
          videos.forEach((_, i) => playOne(i));
        } else {
          current = 0;
          say(`Playing ${labels[0]}&hellip;`);
          highlight(0);
          playOne(0);
        }
      };

      const interrupt = () => {
        if (!playing) return;
        playing = false;
        interruptions += 1;
        resetAll();
        highlight(null);
        setPlayButton();
        say(viewed ? "Playback stopped." : "<b>Playback was interrupted.</b> Please watch the videos again from the start.");
      };

      const doneViewing = () => {
        playing = false;
        showAttention(); // in case the first video's length wasn't known while it played
        highlight(null);
        if (!viewed) {
          viewed = true;
          unlockTime = performance.now();
          wrap.classList.remove("rk-locked");
        }
        setPlayButton();
        say(trial.allow_replay ? "Please rank the videos below. You can watch them again if you like." : "Please rank the videos below.");
        updateNext();
      };

      videos.forEach((v, i) => {
        v.addEventListener("ended", () => {
          if (!playing) return;
          ended[i] = true;
          if (i === 0) showAttention();
          if (mode === "together") {
            if (ended.every(Boolean)) doneViewing();
          } else if (i < n - 1) {
            current = i + 1;
            say(`Playing ${labels[current]}&hellip;`);
            highlight(current);
            playOne(current);
          } else {
            doneViewing();
          }
        });
        v.addEventListener("timeupdate", () => {
          if (playing && v.currentTime > lastTime[i]) lastTime[i] = v.currentTime;
          // the first video plays first in both modes: the attention text follows it
          if (i === 0 && playing && v.duration > 0 && v.currentTime >= trial.attention_at * v.duration) showAttention();
        });
        v.addEventListener("seeking", () => {
          if (playing && !viewed && v.currentTime > lastTime[i] + 1.5) interrupt();
        });
        v.addEventListener("pause", () => {
          if (!playing || v.ended) return;
          if (mode === "one_by_one" && i !== current) return; // not the one playing
          interrupt();
        });
        v.addEventListener("error", () => {
          if (finished) return;
          if (usingBuffer[i]) {
            usingBuffer[i] = false;
            const wasPlaying = playing;
            if (wasPlaying) interrupt();
            v.src = trial.srcs[i];
            v.load();
            if (wasPlaying) say("Loading the videos again&hellip; please press <b>Play</b>.");
            return;
          }
          videoErrors += 1;
          if (playing) interrupt();
          say(`<span class="vr-error">${labels[i]} could not be loaded. Please check your internet connection
               and press <b>Play</b> again. If it keeps failing, reload the page or contact the researcher.</span>`);
          console.error("video-ranking: video failed to load:", trial.srcs[i]);
        });
      });

      const onVisibility = () => { if (document.hidden) interrupt(); };
      const onFullscreen = () => { if (!document.fullscreenElement) interrupt(); };
      document.addEventListener("visibilitychange", onVisibility);
      document.addEventListener("fullscreenchange", onFullscreen);
      window.addEventListener("blur", interrupt);
      window.addEventListener("pagehide", interrupt);
      playBtn.addEventListener("click", start);

      // ---- ranking boards --------------------------------------------------------------
      const boardEls = [...display_element.querySelectorAll(".rk-board")];
      let selected = null; // { b, v } chosen by tapping

      const render = (b) => {
        const el = boardEls[b];
        const pool = el.querySelector(".rk-pool");
        const slotEls = [...el.querySelectorAll(".rk-slot")];
        const chips = [...el.querySelectorAll(".rk-chip")];
        const placed = new Set(boards[b].slots.filter((v) => v !== null));
        chips.forEach((c) => {
          const v = Number(c.dataset.v);
          const s = boards[b].slots.indexOf(v);
          (s >= 0 ? slotEls[s] : pool).appendChild(c);
          c.classList.toggle("rk-selected", !!selected && selected.b === b && selected.v === v);
        });
        slotEls.forEach((s, i) => s.classList.toggle("rk-filled", boards[b].slots[i] !== null));
        el.classList.toggle("rk-done", placed.size === n);
        updateNext();
      };

      // Put video v of board b into slot s (or back into the pool when s is null).
      const place = (b, v, s) => {
        const slots = boards[b].slots;
        const from = slots.indexOf(v);
        if (s === null) {
          if (from >= 0) slots[from] = null;
        } else {
          const occupant = slots[s];
          if (from >= 0) slots[from] = occupant; // swap (or empty the old slot)
          slots[s] = v;
        }
        selected = null;
        render(b);
      };

      const targetAt = (x, y, b) => {
        const el = document.elementFromPoint(x, y);
        const t = el && el.closest(".rk-slot, .rk-pool");
        return t && Number(t.dataset.b) === b ? t : null;
      };

      const dropOn = (b, v, t) => place(b, v, t.classList.contains("rk-slot") ? Number(t.dataset.s) : null);

      // Drag with the mouse or a finger; a short tap selects instead.
      boardEls.forEach((el, b) => {
        el.addEventListener("pointerdown", (e) => {
          const c = e.target.closest(".rk-chip");
          if (!c || !viewed) return;
          e.preventDefault();
          const v = Number(c.dataset.v);
          const x0 = e.clientX;
          const y0 = e.clientY;
          let ghost = null;
          let over = null;
          const move = (ev) => {
            if (!ghost && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
            if (!ghost) {
              ghost = c.cloneNode(true);
              ghost.classList.add("rk-ghost");
              ghost.style.width = c.getBoundingClientRect().width + "px";
              document.body.appendChild(ghost);
              c.classList.add("rk-dragging");
            }
            ghost.style.left = ev.clientX + "px";
            ghost.style.top = ev.clientY + "px";
            const t = targetAt(ev.clientX, ev.clientY, b);
            if (over !== t) {
              if (over) over.classList.remove("rk-over");
              if (t) t.classList.add("rk-over");
              over = t;
            }
          };
          const up = (ev) => {
            document.removeEventListener("pointermove", move);
            document.removeEventListener("pointerup", up);
            document.removeEventListener("pointercancel", up);
            if (over) over.classList.remove("rk-over");
            c.classList.remove("rk-dragging");
            if (ghost) {
              ghost.remove();
              const t = ev.type === "pointerup" ? targetAt(ev.clientX, ev.clientY, b) : null;
              if (t) dropOn(b, v, t);
            } else {
              // tap: select / unselect
              selected = selected && selected.b === b && selected.v === v ? null : { b, v };
              render(b);
            }
          };
          document.addEventListener("pointermove", move);
          document.addEventListener("pointerup", up);
          document.addEventListener("pointercancel", up);
        });
        // tap a slot or the pool after selecting a video
        el.addEventListener("click", (e) => {
          if (!viewed || !selected || selected.b !== b) return;
          if (e.target.closest(".rk-chip")) return;
          const t = e.target.closest(".rk-slot, .rk-pool");
          if (t) dropOn(b, selected.v, t);
        });
        // keyboard: Enter/Space selects a video, then a slot
        el.addEventListener("keydown", (e) => {
          if (!viewed || (e.key !== "Enter" && e.key !== " ")) return;
          const c = e.target.closest(".rk-chip");
          const t = e.target.closest(".rk-slot, .rk-pool");
          if (c) {
            e.preventDefault();
            const v = Number(c.dataset.v);
            selected = selected && selected.v === v && selected.b === b ? null : { b, v };
            render(b);
          } else if (t && selected && selected.b === b) {
            e.preventDefault();
            dropOn(b, selected.v, t);
          }
        });
      });

      // ---- finish ------------------------------------------------------------------------
      nextBtn.addEventListener("click", () => {
        if (finished || !viewed || !complete()) return;
        finished = true;
        const now = performance.now();
        document.removeEventListener("visibilitychange", onVisibility);
        document.removeEventListener("fullscreenchange", onFullscreen);
        window.removeEventListener("blur", interrupt);
        window.removeEventListener("pagehide", interrupt);
        playing = false;
        videos.forEach((v) => { v.pause(); v.removeAttribute("src"); v.load(); });

        const data = {
          ...trial.meta,
          playback: mode,
          srcs: trial.srcs,
          rt: Math.round(now - unlockTime),
          trial_duration: Math.round(now - t0),
          plays,
          replays,
          interruptions,
          video_errors: videoErrors,
        };
        trial.versions.forEach((ver, i) => { data[`video${i + 1}`] = ver; });
        boards.forEach((bd) => {
          const order = bd.slots.map((v) => trial.versions[v]);
          order.forEach((ver, r) => { data[`${bd.id}_rank${r + 1}`] = ver; });
          data[`${bd.id}_ranking`] = order;
        });
        if (trial.attention_text) {
          const want = trial.attention_expected;
          data.attention_expected = want.map((p) => trial.versions[p]);
          data.attention_passed = boards.every((bd) => bd.slots.every((v, r) => v === want[r]));
          data.attention_at = Math.round(trial.attention_at * 100) / 100;
        }
        display_element.innerHTML = "";
        this.jsPsych.finishTrial(data);
      });
    }
  }

  return VideoRankingPlugin;
})(jsPsychModule);
