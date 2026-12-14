/*
 * simulate.html: runs simulated participants (js/sim-bot.js) through the real study page
 * (index.html?bot=<profile>) one at a time in an iframe, and saves each data file.
 * Lists rotate 0, 1, 2, ... over the runs, like DataPipe hands them out.
 * A study with a DataPipe ID is always run with debug=1, so nothing is sent to DataPipe.
 */
(function () {
  "use strict";
  const PROFILES = ["attentive", "random", "straightliner", "sloppy"];
  // A healthy run takes 1-2 minutes; much longer means the window was hidden (Chrome then
  // pauses videos and slows timers), so give up on that participant sooner.
  const TIMEOUT_MS = 5 * 60 * 1000;
  const BOT_TYPES = ["video_rating", "video_pair"];
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  let dir = null; // FileSystemDirectoryHandle, when a folder was chosen
  let serverSave = null; // true: tools/serve_sim.py saves the files; false: it isn't there
  let study = null;
  let stopRequested = false;

  function loadStudy(id) {
    return new Promise((resolve, reject) => {
      if (!/^[A-Za-z0-9_-]+$/.test(id)) return reject(new Error(`"${id}" is not a valid study id`));
      if (StudyPlan.getStudy(id)) return resolve(StudyPlan.getStudy(id));
      const s = document.createElement("script");
      s.src = `studies/${id}.js?v=${Date.now()}`;
      s.onload = () => (StudyPlan.getStudy(id) ? resolve(StudyPlan.getStudy(id)) : reject(new Error(`studies/${id}.js has no study "${id}"`)));
      s.onerror = () => reject(new Error(`could not load studies/${id}.js`));
      document.head.appendChild(s);
    });
  }

  async function showStudy() {
    const info = $("studyInfo");
    try {
      study = await loadStudy($("study").value.trim());
      const forced = !!study.datapipe_id;
      $("debug").disabled = forced;
      if (forced) $("debug").checked = true;
      info.innerHTML = `${esc(study.type)}, version <code>${esc(study.version)}</code>, ${study.lists.length} lists` +
        (forced ? `<br><span class="warn">Has a DataPipe ID: runs in debug mode (files get debug=true; use --include-debug in the report).</span>` : "") +
        (!BOT_TYPES.includes(study.type) ? `<br><span class="warn">The bot only does ${BOT_TYPES.join(" and ")} studies.</span>` : "");
    } catch (e) {
      study = null;
      info.innerHTML = `<span class="warn">${esc(e.message)}</span>`;
    }
  }

  async function save(filename, csv) {
    if (dir) {
      const fh = await dir.getFileHandle(filename, { create: true });
      const w = await fh.createWritable();
      await w.write(csv);
      await w.close();
      return;
    }
    if (serverSave !== false) {
      // tools/serve_sim.py saves straight into its folder (results/sim by default).
      try {
        const r = await fetch(`__sim_save?name=${encodeURIComponent(filename)}`, { method: "POST", body: csv });
        if (r.ok) { serverSave = true; return; }
        if (serverSave === true) throw new Error(`server answered ${r.status}`);
      } catch (e) {
        if (serverSave === true) throw e;
      }
      serverSave = false; // plain static server: download instead
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // One participant: resolves with { ok, detail } when the bot is done, fails, or times out.
  function runOne(src) {
    return new Promise((resolve) => {
      const frame = $("frame");
      let saved = false;
      const finish = (res) => {
        window.removeEventListener("message", onMsg);
        clearTimeout(timer);
        resolve(res);
      };
      const onMsg = async (ev) => {
        if (ev.origin !== window.location.origin || ev.source !== frame.contentWindow) return;
        const m = ev.data || {};
        if (m.type === "sim-data") {
          try {
            await save(m.filename, m.csv);
            saved = m.filename;
          } catch (e) {
            finish({ ok: false, detail: "could not save: " + e.message });
          }
        } else if (m.type === "sim-done") {
          finish(saved ? { ok: true, detail: saved } : { ok: false, detail: "finished without a data file" });
        } else if (m.type === "sim-error") {
          finish({ ok: false, detail: m.detail });
        }
      };
      const timer = setTimeout(() => finish({ ok: false, detail: "timed out" }), TIMEOUT_MS);
      window.addEventListener("message", onMsg);
      frame.src = src;
    });
  }

  function queue() {
    const items = [];
    for (const p of PROFILES) {
      const n = Math.max(0, parseInt($("n_" + p).value, 10) || 0);
      for (let i = 1; i <= n; i++) items.push(p);
    }
    // Mix the profiles so every list gets some of each.
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }

  async function run() {
    await showStudy();
    if (!study) return;
    if (!BOT_TYPES.includes(study.type)) {
      $("msg").innerHTML = `<span class="warn">The bot only does ${BOT_TYPES.join(" and ")} studies.</span>`;
      return;
    }
    const items = queue();
    if (!items.length) return;
    const batch = Math.random().toString(36).slice(2, 6);
    const debug = $("debug").checked || !!study.datapipe_id;
    const tbody = $("progress").querySelector("tbody");
    tbody.innerHTML = "";
    stopRequested = false;
    $("run").disabled = true;
    $("stopBtn").disabled = false;
    const counters = {};
    let ok = 0;

    for (let k = 0; k < items.length; k++) {
      if (stopRequested) break;
      const profile = items[k];
      counters[profile] = (counters[profile] || 0) + 1;
      const pid = `sim_${profile}_${String(counters[profile]).padStart(2, "0")}_${batch}`;
      const list = k % study.lists.length;
      const params = new URLSearchParams({
        study: study.id, bot: profile, list: String(list), PROLIFIC_PID: pid,
        speed: $("speed").value, think: $("think").value,
      });
      if (debug) params.set("debug", "1");
      const tr = document.createElement("tr");
      tr.innerHTML = `<td>${k + 1}</td><td>${esc(pid)}</td><td>${list}</td><td class="run">running…</td><td></td>`;
      tbody.appendChild(tr);
      const t0 = performance.now();
      const res = await runOne(`index.html?${params}`);
      const cell = tr.children[3];
      cell.className = res.ok ? "ok" : "err";
      cell.textContent = res.ok ? "saved " + res.detail : res.detail;
      tr.children[4].textContent = `${Math.round((performance.now() - t0) / 1000)} s`;
      if (res.ok) ok += 1;
    }
    $("frame").src = "about:blank";
    $("msg").textContent = `${ok} of ${items.length} participants saved` +
      (dir ? ` to folder "${dir.name}".` : serverSave ? " by tools/serve_sim.py (to its --out folder)." : " (downloaded).");
    $("run").disabled = false;
    $("stopBtn").disabled = true;
  }

  $("pick").addEventListener("click", async () => {
    if (!window.showDirectoryPicker) {
      $("folder").textContent = "this browser can't write to a folder: files are downloaded";
      return;
    }
    try {
      dir = await window.showDirectoryPicker({ mode: "readwrite" });
      $("folder").textContent = `saving to "${dir.name}"`;
    } catch (e) {
      /* cancelled */
    }
  });
  $("run").addEventListener("click", run);
  $("stopBtn").addEventListener("click", () => { stopRequested = true; $("stopBtn").disabled = true; });
  $("study").addEventListener("change", showStudy);
  const q = new URLSearchParams(location.search);
  if (q.get("study")) $("study").value = q.get("study");
  for (const p of PROFILES) if (q.get(p) !== null) $("n_" + p).value = q.get(p);
  showStudy();
})();
