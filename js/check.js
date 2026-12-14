/* Study checker (check.html). Open it from the same site as the study:
 *   check.html                     the study in js/config.js (ACTIVE_STUDY)
 *   check.html?study=<id>          another study
 *   check.html?videos=<folder>/    check videos in another folder (e.g. raw_videos/k_30/)
 * Shows config problems, which video each list shows for every utterance, and whether every
 * video can be loaded and played from this page.
 */
(async function () {
  "use strict";
  const params = new URLSearchParams(location.search);
  const name = params.get("study") || CONFIG.ACTIVE_STUDY;
  const app = document.getElementById("app");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const add = (html) => app.insertAdjacentHTML("beforeend", html);
  const box = (cls, title, items) =>
    `<div class="box ${cls}"><b>${title}</b>${items && items.length ? `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : ""}</div>`;

  app.innerHTML = `<h1>Study checker: <code>${esc(name)}</code></h1>`;

  // ---- 1. Load the config ------------------------------------------------------------
  let study;
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(name || "")) throw new Error(`"${name}" is not a valid study name`);
    await new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = `studies/${name}.js?v=${Date.now()}`;
      s.onload = resolve;
      s.onerror = () => reject(new Error(`could not load studies/${name}.js`));
      document.head.appendChild(s);
    });
    study = StudyPlan.getStudy(name);
    if (!study) throw new Error(`studies/${name}.js did not register a study with id "${name}" (check its "id", and the browser console for a typo)`);
  } catch (err) {
    add(box("bad", `✗ ${esc(err.message)}`));
    return;
  }

  let videosOverride = params.get("videos");
  if (videosOverride) {
    if (!videosOverride.endsWith("/")) videosOverride += "/";
    study = { ...study, video_base_url: videosOverride };
  }

  // ---- 2. Validate --------------------------------------------------------------------
  const loose = StudyPlan.validateStudy(study, { strict: false });
  const strict = StudyPlan.validateStudy(study, { strict: true });
  if (loose.errors.length) {
    add(box("bad", "✗ The config has errors. The study won't start until they are fixed:", loose.errors));
    if (loose.warnings.length) add(box("warn", "Warnings:", loose.warnings));
    return;
  }
  add(strict.errors.length
    ? box("warn", "Runs in debug mode (?debug=1), but not ready to launch:", strict.errors)
    : box("ok", "✓ No config errors: the study can run without ?debug=1."));
  const otherWarnings = loose.warnings.filter((w) => !/TODO/.test(w));
  if (otherWarnings.length) add(box("warn", "Warnings:", otherWarnings));

  const condIndex = (c) => study.type === "video_ranking"
    ? Math.max(0, ...study.groups.map((g) => g.versions.indexOf(c)))
    : study.type === "video_pair" ? (/^target/.test(c) ? 0 : 1)
    : study.conditions.indexOf(c);
  const condClass = (c) => `cond c${condIndex(c) % 6}`;

  if (study.type === "video_ranking") {
    // ---- 3+4 (ranking). Summary and who sees which order --------------------------------
    const L = study.lists.length;
    add(`<h2>Settings</h2><table class="kv">
      <tr><th>Config file</th><td><code>studies/${esc(name)}.js</code> (version <code>${esc(study.version)}</code>, type <code>${esc(study.type)}</code>)</td></tr>
      <tr><th>Videos</th><td><code>${esc(study.video_base_url)}${esc(study.video_file)}</code>${videosOverride ? " <span class='small'>(folder from ?videos=)</span>" : ""}</td></tr>
      <tr><th>Groups</th><td>${study.groups.map((g) => `<b>${esc(g.id)}</b>: ${g.versions.map((v) => `<span class="${condClass(v)}">${esc(v)}</span>`).join(" ")} (${g.settings.length} settings)`).join("<br>")}</td></tr>
      <tr><th>Position orders (lists)</th><td>${study.lists.map((l, i) => `list ${i}: (${l.join(", ")})`).join("<br>")}
        <div class="small">Setting i (counting from 0 in its group) on list k uses order (i + k) mod ${L}.</div></td></tr>
      <tr><th>Order of settings</th><td><code>${esc(study.order || "fixed")}</code></td></tr>
      <tr><th>Rankings</th><td>${study.rankings.map((r) => `<b>${esc(r.title)}</b> (<code>${esc(r.id)}</code>): ${esc(r.prompt)}`).join("<br>")}</td></tr>
      <tr><th>DataPipe</th><td>${study.datapipe_id
        ? `<code>${esc(study.datapipe_id)}</code>: its "Number of conditions" must be <b>${L}</b>`
        : "none: data is downloaded on the participant's computer"}</td></tr>
      <tr><th>Devices</th><td>${study.allow_mobile ? "phones, tablets and computers" : "computers only"}; videos play together on wide screens, one after another on phones</td></tr>
    </table>`);

    const plans = study.lists.map((_, li) => StudyPlan.buildPlan(study, li, (a) => a.slice()));
    const key = (t) => t.group + "/" + t.setting;
    const lookup = plans.map((p) => new Map(p.main.map((t) => [key(t), t])));
    const rows = plans[0].main.map((t) => `<tr><td>${esc(t.group)}</td><td>${esc(t.setting)}</td>
      ${lookup.map((m) => `<td>${m.get(key(t)).versions.map((v) => `<span class="${condClass(v)}">${esc(v)}</span>`).join(" ")}</td>`).join("")}</tr>`);
    add(`<h2>Left-to-right order of each set, per list</h2>
      <p class="note">Participants see the sets in a random order (if "order" is shuffle_all); the positions below don't change.</p>
      <div class="scroll"><table><tr><th>Group</th><th>Setting</th>
        ${study.lists.map((l, i) => `<th>List ${i}<br><span class="small">(starts with ${l.join(",")})</span></th>`).join("")}</tr>
        ${rows.join("")}</table></div>`);

    // within one participant: how often each version sits in each position
    const within = plans.map((p, li) => study.groups.map((g) => {
      const cells = g.versions.map((v) => {
        const c = [0, 1, 2].slice(0, g.versions.length).map((pos) => p.main.filter((t) => t.group === g.id && t.versions[pos] === v).length);
        return `<span class="${condClass(v)}">${esc(v)}</span> ${c.join("/")}`;
      });
      return `<tr><td>List ${li}</td><td>${esc(g.id)}</td><td>${cells.join(" &nbsp; ")}</td></tr>`;
    }).join(""));
    add(`<table><tr><th>List</th><th>Group</th><th>Times in position 1/2/3, per participant</th></tr>${within.join("")}</table>`);

    const uneven = [];
    for (const t of plans[0].main) {
      for (const v of t.versions) {
        const counts = t.versions.map(() => 0);
        lookup.forEach((m) => counts[m.get(key(t)).versions.indexOf(v)]++);
        if (new Set(counts).size !== 1) uneven.push(`${key(t)} ${v}`);
      }
    }
    add(uneven.length
      ? box("warn", `Not every version is in every position equally often across the lists: ${uneven.slice(0, 10).join(", ")}`)
      : box("ok", `✓ Across the ${L} lists, every set shows each version in each position equally often. Recruit in multiples of ${L}.`));
  } else if (study.type === "video_pair") {
    // ---- 3+4 (pair). Summary and which side the target is on -----------------------------
    const L = study.lists.length;
    const f = (url) => (url ? esc(url.split("/").slice(-2).join("/")) : "");
    const trialLists = typeof study.lists[0][0] === "string";
    add(`<h2>Settings</h2><table class="kv">
      <tr><th>Config file</th><td><code>studies/${esc(name)}.js</code> (version <code>${esc(study.version)}</code>, type <code>${esc(study.type)}</code>)</td></tr>
      <tr><th>Playback</th><td><code>${esc(study.playback)}</code>: ${study.playback === "together"
        ? "both videos at once, only the target is heard"
        : "a Play button per video, one at a time, each with its own sound"}</td></tr>
      <tr><th>Videos</th><td><code>${esc(study.video_base_url)}</code>${videosOverride ? " <span class='small'>(folder from ?videos=)</span>" : ""}; ${study.pairs.length} pairs</td></tr>
      <tr><th>Sides (lists)</th><td>${trialLists
        ? `${L} trial lists of ${[...new Set(study.lists.map((l) => l.length))].join(" / ")} pairs each (see below)`
        : `${study.lists.map((l, i) => `list ${i}: ${l[0] === 1 ? "target left" : "target right"} first`).join("<br>")}
        <div class="small">Pair i (counting from 0) on list k uses list (i + k) mod ${L}.</div>`}</td></tr>
      <tr><th>Order of pairs</th><td><code>${esc(study.order || "fixed")}</code></td></tr>
      <tr><th>Question</th><td>${study.question}<div class="small">${study.answers.join(" / ")}</div></td></tr>
      <tr><th>DataPipe</th><td>${study.datapipe_id
        ? `<code>${esc(study.datapipe_id)}</code>: its "Number of conditions" must be <b>${L}</b>`
        : "none: data is downloaded on the participant's computer"}</td></tr>
    </table>`);

    const plans = study.lists.map((_, li) => StudyPlan.buildPlan(study, li, (a) => a.slice()));
    const lookup = plans.map((p) => new Map(p.main.map((t) => [t.pair, t])));
    const sideText = (s) => `${f(s.video)}${s.audio ? ` <span class="small">+ sound of ${f(s.audio)}</span>` : ""}`;
    if (trialLists) {
      // per pair: how often it is shown across the lists, and on which side
      const count = new Map(study.pairs.map((p) => [p.id, { L: 0, R: 0 }]));
      plans.forEach((p) => p.main.forEach((t) => count.get(t.pair)[t.left.role === "target" ? "L" : "R"]++));
      const cats = [...new Set(study.pairs.map((p) => p.category_name || ""))];
      const prows = study.pairs.map((p) => {
        const c = count.get(p.id);
        return `<tr><td>${esc(p.id)}</td><td>${p.category_name ? `${esc(p.category)} (${esc(p.category_name)})` : ""}</td>
          <td>${f(study.video_base_url + p.target.video)}${p.target.audio ? ` <span class="small">+ sound of ${f(study.video_base_url + p.target.audio)}</span>` : ""}</td>
          <td>${f(study.video_base_url + p.other.video)}${p.other.audio ? ` <span class="small">+ sound of ${f(study.video_base_url + p.other.audio)}</span>` : ""}</td>
          <td>${c.L + c.R}</td><td>${c.L}</td><td>${c.R}</td></tr>`;
      });
      add(`<h2>Pairs, and how often each is shown across the ${L} lists</h2>
        <div class="scroll"><table><tr><th>Pair</th><th>Category</th><th>Target</th><th>Other</th><th>Lists</th><th>Target left</th><th>Target right</th></tr>${prows.join("")}</table></div>`);
      const sideCount = (ts) => `${ts.filter((t) => t.left.role === "target").length}L/${ts.filter((t) => t.right.role === "target").length}R`;
      const perList = plans.map((p, li) => `<tr><td>List ${li}</td><td>${p.main.length}</td>
        <td>${sideCount(p.main)}</td><td>${cats.map((c) => `${c ? `${esc(c)}: ` : ""}${p.main.filter((t) => (t.category_name || "") === c).length}`).join(", ")}</td>
        <td class="small">${p.main.map((t) => esc(t.pair)).join(", ")}</td></tr>`);
      add(`<h2>Each list</h2><div class="scroll"><table><tr><th>List</th><th>Pairs</th><th>Target side</th><th>Pairs per category</th><th>Pairs</th></tr>${perList.join("")}</table></div>`);
      const catRows = cats.map((c) => {
        const ps = study.pairs.filter((p) => (p.category_name || "") === c).map((p) => count.get(p.id));
        const tot = ps.map((x) => x.L + x.R);
        const diff = Math.max(...ps.map((x) => Math.abs(x.L - x.R)));
        const ok = Math.min(...tot) === Math.max(...tot) && Math.min(...tot) > 0 && diff === 0;
        return `<tr><td>${esc(c)}</td><td>${ps.length}</td><td>${Math.min(...tot) === Math.max(...tot) ? Math.min(...tot) : `${Math.min(...tot)} to ${Math.max(...tot)}`}</td>
          <td>${diff === 0 ? "always equal" : `off by up to ${diff}`}</td><td>${ok ? "✓" : "≈"}</td></tr>`;
      });
      add(`<h2>Balance per category, across all ${L} lists</h2>
        <table><tr><th>Category</th><th>Pairs</th><th>Times each pair is shown</th><th>Target left vs right, per pair</th><th></th></tr>${catRows.join("")}</table>
        <p class="note">Recruit in multiples of ${L} for this balance. ≈ = as close as the numbers allow (see the study config).</p>`);
    } else {
    const rows = plans[0].main.map((t) => {
      const target = t.left.role === "target" ? t.left : t.right;
      const other = t.left.role === "other" ? t.left : t.right;
      return `<tr><td>${esc(t.pair)}</td><td>${t.category_name ? `${esc(t.category)} (${esc(t.category_name)})` : ""}</td><td>${sideText(target)}</td><td>${sideText(other)}</td>
        ${lookup.map((m) => `<td>${m.get(t.pair).left.role === "target" ? "left" : "right"}</td>`).join("")}</tr>`;
    });
    add(`<h2>Pairs and where the target is</h2>
      <p class="note">${study.playback === "together" ? "Only the target's sound is played; the other video is muted." : "Each video is played with its own sound (or the listed sound file)."}</p>
      <div class="scroll"><table><tr><th>Pair</th><th>Category</th><th>Target</th><th>Other</th>
        ${study.lists.map((_, i) => `<th>Target side, list ${i}</th>`).join("")}</tr>${rows.join("")}</table></div>`);

    const cats = [...new Set(plans[0].main.map((t) => t.category_name || ""))];
    const sideCount = (ts) => `${ts.filter((t) => t.left.role === "target").length} left / ${ts.filter((t) => t.right.role === "target").length} right`;
    const perList = plans.map((p, li) => `<tr><td>List ${li}</td><td>${p.main.length}</td>
      <td>${cats.map((c) => `${c ? `${esc(c)}: ` : ""}${sideCount(p.main.filter((t) => (t.category_name || "") === c))}`).join("<br>")}</td></tr>`);
    add(`<table><tr><th>List</th><th>Pairs</th><th>Target side, per participant</th></tr>${perList.join("")}</table>`);
    const uneven = plans[0].main.filter((t) => {
      const lefts = lookup.filter((m) => m.get(t.pair).left.role === "target").length;
      return lefts * 2 !== L;
    }).map((t) => t.pair);
    add(uneven.length
      ? box("warn", `Pairs not shown on each side equally often across the lists: ${uneven.join(", ")}`)
      : box("ok", `✓ Across the ${L} lists, every pair has the target on each side equally often. Recruit in multiples of ${L}.`));
    }
  } else {
  // ---- 3. Summary ---------------------------------------------------------------------
  const n = study.conditions.length;
  add(`<h2>Settings</h2><table class="kv">
    <tr><th>Config file</th><td><code>studies/${esc(name)}.js</code> (version <code>${esc(study.version)}</code>, type <code>${esc(study.type)}</code>)</td></tr>
    <tr><th>Videos</th><td><code>${esc(study.video_base_url)}${esc(study.video_file)}</code>${videosOverride ? " <span class='small'>(folder from ?videos=)</span>" : ""}</td></tr>
    <tr><th>Conditions</th><td>${study.conditions.map((c, i) => `${i + 1} = <span class="${condClass(c)}">${esc(c)}</span>`).join(" ")}</td></tr>
    <tr><th>Lists</th><td>${study.lists.map((l, i) => `list ${i}: (${l.join(", ")})`).join("<br>")}</td></tr>
    <tr><th>Practice</th><td>${(study.practice || []).join(", ") || "none"}</td></tr>
    <tr><th>Order of real trials</th><td><code>${esc(study.order || "fixed")}</code></td></tr>
    <tr><th>DataPipe</th><td>${study.datapipe_id
      ? `<code>${esc(study.datapipe_id)}</code>: its "Number of conditions" must be <b>${study.lists.length}</b>`
      : "none: data is downloaded on the participant's computer"}</td></tr>
    <tr><th>Devices</th><td>${study.allow_mobile ? "phones, tablets and computers" : "computers only"}${study.require_fullscreen ? "; fullscreen enforced" : "; no fullscreen"}</td></tr>
  </table>`);

  // ---- 4. Assignment table -------------------------------------------------------------
  const identity = (a) => a.slice();
  const plans = study.lists.map((_, li) => StudyPlan.buildPlan(study, li, identity));
  const lookup = plans.map((p) => new Map([...p.practice, ...p.main].map((t) => [t.utterance, t])));
  const practiceSet = new Set(study.practice || []);
  const rows = [];
  for (const block of study.blocks) {
    for (const item of block.items) {
      const u = item.utterance;
      const t0 = lookup[0].get(u);
      const isPractice = practiceSet.has(u);
      const cells = lookup.map((m) => {
        const t = m.get(u);
        return `<td><span class="${condClass(t.condition)}" title="${esc(t.src)}">${esc(t.condition)}</span></td>`;
      });
      rows.push(`<tr class="${isPractice ? "practice" : ""}">
        <td>${u}</td><td>${esc(block.id)}</td>
        <td>${isPractice ? `practice ${(study.practice.indexOf(u)) + 1}` : `slot ${t0.slot}`}</td>
        <td>${t0.question}<div class="small">${t0.answers.map(esc).join(" / ")}</div></td>
        ${cells.join("")}</tr>`);
    }
  }
  add(`<h2>Which video each list shows</h2>
    <p class="note">Hover over a condition to see the file. Practice items are shown first, in the order of "practice";
      the real trials are then ordered as set by "order".</p>
    <div class="scroll"><table>
      <tr><th>Utt.</th><th>Block</th><th>Slot</th><th>Question / answers</th>
        ${study.lists.map((l, i) => `<th>List ${i}<br><span class="small">(${l.join(",")})</span></th>`).join("")}</tr>
      ${rows.join("")}
    </table></div>`);

  // Balance checks
  const perList = plans.map((p, li) => {
    const counts = Object.fromEntries(study.conditions.map((c) => [c, 0]));
    p.main.forEach((t) => counts[t.condition]++);
    const prac = p.practice.map((t) => `${t.utterance} → ${t.condition}`).join(", ");
    return `<tr><td>List ${li} (${study.lists[li].join(",")})</td><td>${p.main.length}</td>
      <td>${study.conditions.map((c) => `<span class="${condClass(c)}">${esc(c)}</span> ${counts[c]}`).join(" &nbsp; ")}</td>
      <td>${esc(prac) || "none"}</td></tr>`;
  });
  add(`<table><tr><th>List</th><th>Real trials</th><th>Per condition</th><th>Practice</th></tr>${perList.join("")}</table>`);

  const uneven = [];
  for (const t of plans[0].main) {
    const counts = Object.fromEntries(study.conditions.map((c) => [c, 0]));
    lookup.forEach((m) => counts[m.get(t.utterance).condition]++);
    if (new Set(Object.values(counts)).size !== 1) uneven.push(t.utterance);
  }
  add(uneven.length
    ? box("warn", `Utterances not shown equally often in each condition across the lists: ${uneven.join(", ")}`)
    : box("ok", `✓ Across the ${study.lists.length} lists, every real utterance is shown equally often in each of the ${n} conditions. Recruit in multiples of ${study.lists.length}.`));

  }

  // ---- 5. Video check ------------------------------------------------------------------
  const vids = StudyPlan.allVideos(study);
  add(`<h2>Videos</h2>
    <p class="note">Each file is requested from this page (like the study does when it preloads) and opened in a
      video player. Run this from the site participants will use (GitHub Pages) and from <code>http://localhost:8000</code>.</p>
    <p id="vsummary">Checking 0 of ${vids.length}…</p>
    <div class="scroll"><table id="vtable"><tr><th>Item</th><th>Version</th><th>File</th><th>Result</th><th>Type</th><th>Size</th><th>Length</th></tr>
      ${vids.map((v, i) => `<tr id="v${i}"><td>${v.utterance}</td><td><span class="${condClass(v.condition)}">${esc(v.condition)}</span></td>
        <td><a href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.url.split("/").slice(-2).join("/"))}</a></td>
        <td class="small">waiting…</td><td></td><td></td><td></td></tr>`).join("")}
    </table></div>`);
  add(`<h2>Try it</h2><ul>${study.lists.map((l, i) => {
    const extra = videosOverride ? `&videos=${encodeURIComponent(videosOverride)}` : "";
    const label = typeof l[0] === "string" ? `${l.length} pairs` : l.join(",");
    return `<li><a href="index.html?debug=1&study=${encodeURIComponent(name)}&list=${i}${extra}">Run list ${i} (${label}) in debug mode</a></li>`;
  }).join("")}</ul>`);

  function probe(url) {
    return new Promise((resolve) => {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.muted = true;
      let done = false;
      const finish = (r) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        v.removeAttribute("src");
        v.load();
        resolve(r);
      };
      const timer = setTimeout(() => finish({ ok: false, error: "timed out" }), 20000);
      v.addEventListener("loadedmetadata", () => finish({ ok: true, duration: v.duration }));
      v.addEventListener("error", () => finish({ ok: false, error: v.error ? `media error ${v.error.code}` : "error" }));
      v.src = url;
    });
  }

  async function check(url) {
    const r = { http: null, type: null, size: null, fetched: false, fetchError: null };
    try {
      const res = await fetch(url, { method: "HEAD", cache: "no-store" });
      r.http = res.status;
      r.type = res.headers.get("content-type");
      const len = res.headers.get("content-length");
      r.size = len ? Number(len) : null;
      r.fetched = res.ok;
    } catch (err) {
      r.fetchError = err.message || String(err);
    }
    const m = await probe(url);
    let level, text;
    if (r.fetched && m.ok && /video\/mp4/i.test(r.type || "")) [level, text] = ["ok", "✓ OK"];
    else if (r.fetched && m.ok) [level, text] = ["warn", `Plays, but is served as "${r.type}". Use video/mp4 (some phones refuse other types).`];
    else if (r.http !== null && !r.fetched) [level, text] = ["bad", `✗ HTTP ${r.http}${r.http === 404 ? ": file not found" : ""}`];
    else if (r.fetched && !m.ok) [level, text] = ["bad", `✗ The file is there, but this browser can't play it (${m.error}). Check the codec (H.264 + AAC).`];
    else if (m.ok) [level, text] = ["warn", `Plays, but can't be preloaded from this page: add ${location.origin} to the bucket's CORS policy.`];
    else [level, text] = ["bad", `✗ Can't be loaded (${m.error}): missing file, wrong URL, or blocked.`];
    return { ...r, level, text, duration: m.ok ? m.duration : null };
  }

  const counts = { ok: 0, warn: 0, bad: 0 };
  let next = 0;
  let finished = 0;
  async function worker() {
    while (next < vids.length) {
      const i = next++;
      const res = await check(vids[i].url);
      counts[res.level]++;
      finished++;
      const cells = document.getElementById("v" + i).children;
      cells[3].className = res.level;
      cells[3].textContent = res.text;
      cells[4].textContent = res.type || "";
      cells[5].textContent = res.size ? `${Math.round(res.size / 1024)} KB` : "";
      cells[6].textContent = res.duration ? `${res.duration.toFixed(1)} s` : "";
      document.getElementById("vsummary").innerHTML =
        `${finished === vids.length ? "Done" : "Checking"}: ${finished} of ${vids.length}: ` +
        `<span class="ok">${counts.ok} OK</span>, <span class="warn">${counts.warn} warnings</span>, ` +
        `<span class="bad">${counts.bad} failed</span>`;
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  if (counts.bad === vids.length) {
    document.getElementById("vsummary").insertAdjacentHTML("afterend", box("bad", "Every video failed. Usually one of:", [
      `the files aren't uploaded yet, or not in the folder that video_base_url points to (${study.video_base_url})`,
      "the bucket isn't public: in Cloudflare, R2 → your bucket → Settings → Public access must be allowed " +
        "(open one video link above: \"This bucket cannot be viewed\" means it is not)",
      "the file names don't match video_file (" + study.video_file + ")",
    ]));
  }
})();
