/*
 * Study configs and trial planning. Pure logic: no page, no jsPsych.
 * Loaded by the study page (index.html), the checker (check.html) and the tests (node --test).
 *
 *   registerStudy(config)                   called by each studies/<id>.js file
 *   StudyPlan.getStudy(id)                  a registered config
 *   StudyPlan.validateStudy(study, {strict}) -> { errors: [...], warnings: [...] }
 *   StudyPlan.hasConsent(study)             false when texts.consent is empty or missing:
 *                                           the study then has no consent screen
 *   StudyPlan.buildPlan(study, listIndex, shuffle) -> { practice: [...], main: [...] }
 *   StudyPlan.addAttentionChecks(study, plan, shuffle) -> the plan with check screens added
 *                                           (only when the study has "attention_checks")
 *   StudyPlan.slotTable(study)              Map: real utterance -> slot (1..number of conditions)
 *   StudyPlan.videoUrl(study, utterance, condition)   condition = a name from study.conditions
 *   StudyPlan.allVideos(study)              every video: { utterance, condition, url }
 *                                           (for video_ranking: utterance = setting, condition = version)
 *
 * Assignment rule (type "video_rating"):
 * Utterance ids are whole numbers (12) or names (el3). Inside a block they are sorted
 * naturally (el2 before el10).
 *
 * Video files: video_base_url + video_file, with {utterance} and {condition} filled in.
 * A block or an item may set its own "video_file", and "file_conditions": the labels used in
 * the file name for conditions 1..n (e.g. ["M1", "M2", "M3"]). The data always records the
 * name from study.conditions.
 *
 *   - Inside each block, the real (non-practice) utterances are put in id order and get
 *     slots 1, 2, ..., n, 1, 2, ... (n = number of conditions).
 *   - A participant on list L (e.g. [2, 3, 1]) sees an utterance in slot k as condition L[k].
 *   - The k-th practice utterance also shows condition L[k] (cycling if there are more than n).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.StudyPlan = api;
    root.registerStudy = api.registerStudy;
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const STUDIES = {};
  const TYPES = ["video_rating", "video_ranking", "video_pair"];
  const ORDERS = ["fixed", "shuffle_within_block", "shuffle_all"];
  const NAME_RE = /^[A-Za-z0-9_-]+$/;        // study and block ids (used in file names)
  const COLUMN_RE = /^[A-Za-z][A-Za-z0-9_]*$/; // Likert statement ids (become data columns)

  function registerStudy(study) {
    if (!study || typeof study.id !== "string" || study.id === "") {
      throw new Error("registerStudy: the study config needs an \"id\".");
    }
    STUDIES[study.id] = study;
    return study;
  }

  function getStudy(id) {
    return Object.prototype.hasOwnProperty.call(STUDIES, id) ? STUDIES[id] : undefined;
  }

  // ---- small helpers ---------------------------------------------------------
  const isText = (s) => typeof s === "string" && s.trim() !== "";
  // No consent text ("", only spaces, or no texts.consent at all) = no consent screen.
  const hasConsent = (study) => isText(study && study.texts ? study.texts.consent : undefined);
  const fill = (pattern, key, value) => pattern.split("{" + key + "}").join(String(value));

  const byId = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
  const isId = (u) => (Number.isInteger(u) && u >= 0) || (typeof u === "string" && NAME_RE.test(u));

  // File for one entry (see entries()) and condition index (0-based).
  function fileUrl(study, e, ci) {
    const pattern = e.item.video_file || e.block.video_file || study.video_file;
    const labels = e.item.file_conditions || e.block.file_conditions || study.conditions;
    return study.video_base_url + fill(fill(pattern, "utterance", e.utterance), "condition", labels[ci]);
  }

  function videoUrl(study, utterance, condition) {
    const e = entries(study).find((x) => x.utterance === utterance);
    if (!e) throw new Error(`no utterance ${utterance}`);
    return fileUrl(study, e, study.conditions.indexOf(condition));
  }

  // Every item with its block and its resolved question/answers, in config order.
  function entries(study) {
    const out = [];
    for (const block of study.blocks || []) {
      for (const item of block.items || []) {
        out.push({
          block,
          item,
          utterance: item.utterance,
          question: item.question !== undefined ? item.question : block.question,
          answers: item.answers !== undefined ? item.answers : block.answers,
        });
      }
    }
    return out;
  }

  // Per block: the real (non-practice) entries in utterance-number order, with their slot.
  function slottedBlocks(study) {
    const n = study.conditions.length;
    const practice = new Set(study.practice || []);
    const all = entries(study);
    return (study.blocks || []).map((block) =>
      all
        .filter((e) => e.block === block && !practice.has(e.utterance))
        .sort((a, b) => byId(a.utterance, b.utterance))
        .map((e, i) => ({ ...e, slot: (i % n) + 1 }))
    );
  }

  function slotTable(study) {
    const table = new Map();
    for (const block of slottedBlocks(study)) for (const e of block) table.set(e.utterance, e.slot);
    return table;
  }

  function allRatingVideos(study) {
    const out = [];
    for (const e of entries(study)) {
      study.conditions.forEach((condition, ci) => {
        out.push({ utterance: e.utterance, condition, url: fileUrl(study, e, ci) });
      });
    }
    return out;
  }

  // ---- the participant's trials -------------------------------------------------
  function makeTrial(study, e, slot, list, isPractice, position) {
    const ci = list[slot - 1] - 1;
    return {
      utterance: e.utterance,
      block: e.block.id,
      slot,
      condition: study.conditions[ci],
      src: fileUrl(study, e, ci),
      question: e.question,
      answers: e.answers.slice(),
      is_practice: isPractice,
      position,
    };
  }

  /**
   * listIndex: which entry of study.lists this participant gets (0-based).
   * shuffle(array) -> shuffled copy (jsPsych.randomization.shuffle in the browser).
   */
  function buildRatingPlan(study, listIndex, shuffle) {
    const list = study.lists[listIndex];
    if (!list) throw new Error(`list ${listIndex} does not exist (the study has ${study.lists.length} lists)`);
    const n = study.conditions.length;
    const byUtterance = new Map(entries(study).map((e) => [e.utterance, e]));

    const practice = (study.practice || []).map((u, k) =>
      makeTrial(study, byUtterance.get(u), (k % n) + 1, list, true, k + 1)
    );

    const blocks = slottedBlocks(study);
    const order = study.order || "fixed";
    let real;
    if (order === "shuffle_all") {
      real = shuffle(blocks.flat());
    } else if (order === "shuffle_within_block") {
      real = blocks.map((b) => shuffle(b.slice())).flat();
    } else {
      // "fixed": blocks in config order, items as listed in the config
      const rank = (e) => e.block.items.indexOf(e.item);
      real = blocks.map((b) => b.slice().sort((x, y) => rank(x) - rank(y))).flat();
    }
    const main = real.map((e, i) => makeTrial(study, e, e.slot, list, false, i + 1));
    return { practice, main };
  }

  // ---- type "video_ranking": versions of a setting side by side, ranked -------------
  // Every setting of every group, with its group and its index inside the group.
  function settingEntries(study) {
    const out = [];
    for (const group of study.groups || []) {
      (group.settings || []).forEach((setting, i) => out.push({ group, setting, index: i }));
    }
    return out;
  }

  function rankingUrl(study, setting, version) {
    return study.video_base_url + fill(fill(study.video_file, "setting", setting), "version", version);
  }

  function allRankingVideos(study) {
    const out = [];
    for (const e of settingEntries(study)) {
      for (const v of e.group.versions) {
        out.push({ utterance: e.setting, condition: v, url: rankingUrl(study, e.setting, v), group: e.group.id });
      }
    }
    return out;
  }

  // Setting i (inside its group) on list k shows its versions in order lists[(i + k) mod L].
  function buildRankingPlan(study, listIndex, shuffle) {
    const L = study.lists.length;
    if (!study.lists[listIndex]) throw new Error(`list ${listIndex} does not exist (the study has ${L} lists)`);
    const byGroup = (study.groups || []).map((g) => settingEntries(study).filter((e) => e.group === g));
    const order = study.order || "fixed";
    let items;
    if (order === "shuffle_all") items = shuffle(byGroup.flat());
    else if (order === "shuffle_within_block") items = byGroup.map((g) => shuffle(g.slice())).flat();
    else items = byGroup.flat();
    const main = items.map((e, pos) => {
      const rotation = (e.index + listIndex) % L;
      const versions = study.lists[rotation].map((vi) => e.group.versions[vi - 1]);
      return {
        setting: e.setting,
        group: e.group.id,
        rotation,
        versions,
        srcs: versions.map((v) => rankingUrl(study, e.setting, v)),
        is_practice: false,
        position: pos + 1,
      };
    });
    return { practice: [], main };
  }

  function validateRanking(study, errors, warnings, strict) {
    const err = (m) => errors.push(m);
    const warn = (m) => warnings.push(m);
    if (!isText(study.video_file)) err(`"video_file" is missing`);
    else {
      if (!study.video_file.includes("{setting}")) err(`"video_file" must contain {setting}`);
      if (!study.video_file.includes("{version}")) err(`"video_file" must contain {version}`);
    }
    let n = 0;
    if (!Array.isArray(study.groups) || study.groups.length === 0) err(`"groups" must be a non-empty list`);
    else {
      const gids = new Set();
      study.groups.forEach((g, gi) => {
        const gname = g && isText(g.id) ? g.id : `#${gi + 1}`;
        if (!g || !isText(g.id) || !NAME_RE.test(g.id)) err(`group ${gi + 1}: "id" must use only letters, digits, _ or -`);
        else if (gids.has(g.id)) err(`group id "${g.id}" is used twice`);
        else gids.add(g.id);
        const vs = g && g.versions;
        if (!Array.isArray(vs) || vs.length < 2 || !vs.every((v) => NAME_RE.test(v || "")) || new Set(vs).size !== vs.length) {
          err(`group ${gname}: "versions" must list at least 2 different names (letters, digits, _ or -)`);
        } else if (n === 0) n = vs.length;
        else if (vs.length !== n) err(`group ${gname}: every group needs the same number of versions (${n})`);
        if (!g || !Array.isArray(g.settings) || g.settings.length === 0) {
          err(`group ${gname}: "settings" must be a non-empty list`);
          return;
        }
        const seen = new Set();
        g.settings.forEach((st) => {
          if (!NAME_RE.test(st || "")) err(`group ${gname}: setting ${JSON.stringify(st)} must use only letters, digits, _ or -`);
          if (seen.has(st)) err(`group ${gname}: setting ${st} appears twice`);
          seen.add(st);
        });
      });
    }
    let listsOk = Array.isArray(study.lists) && study.lists.length > 0;
    if (!listsOk) err(`"lists" must be a non-empty list of orders, e.g. [[1, 2, 3], [2, 3, 1], [3, 1, 2]]`);
    else if (n > 0) {
      study.lists.forEach((Lst, i) => {
        const sorted = Array.isArray(Lst) ? Lst.slice().sort((a, b) => a - b) : null;
        if (!(sorted && sorted.length === n && sorted.every((v, j) => v === j + 1))) {
          listsOk = false;
          err(`list ${i} (${JSON.stringify(Lst)}) must contain each of 1..${n} exactly once`);
        }
      });
      if (listsOk) {
        for (let pos = 0; pos < n; pos++) {
          const counts = new Array(n).fill(0);
          study.lists.forEach((Lst) => counts[Lst[pos] - 1]++);
          if (new Set(counts).size !== 1) warn(`position ${pos + 1} does not get every version equally often across the lists`);
        }
      }
    }
    if (study.order !== undefined && !ORDERS.includes(study.order)) err(`"order" must be one of ${ORDERS.join(", ")} (got ${JSON.stringify(study.order)})`);
    if (!Array.isArray(study.rankings) || study.rankings.length === 0) err(`"rankings" needs at least 1 ranking`);
    else {
      const ids = new Set();
      const todo = [];
      study.rankings.forEach((r, i) => {
        if (!r || !COLUMN_RE.test(r.id || "")) err(`ranking ${i + 1}: "id" must start with a letter and use only letters, digits or _`);
        else if (ids.has(r.id)) err(`ranking id "${r.id}" is used twice`);
        else ids.add(r.id);
        if (!r || !isText(r.title)) err(`ranking ${i + 1}: "title" is missing`);
        if (!r || !isText(r.prompt)) err(`ranking ${i + 1}: "prompt" is missing`);
        if (r && [r.title, r.prompt].some((x) => typeof x === "string" && x.includes("TODO"))) todo.push(r.id);
      });
      if (todo.length) {
        const m = `ranking text still contains TODO (${todo.join(", ")})`;
        if (strict) err(m + " (the study only runs with TODOs in debug mode)");
        else warn(m);
      }
    }
  }

  function validateRating(study, errors, warnings, strict) {
    const err = (m) => errors.push(m);
    const warn = (m) => warnings.push(m);
    if (!isText(study.video_file)) err(`"video_file" is missing`);
    else {
      if (!study.video_file.includes("{utterance}")) err(`"video_file" must contain {utterance}`);
      if (!study.video_file.includes("{condition}")) err(`"video_file" must contain {condition}`);
    }

    // conditions and lists
    const conds = study.conditions;
    const condsOk = Array.isArray(conds) && conds.length > 0 && conds.every(isText) && new Set(conds).size === conds.length;
    if (!condsOk) err(`"conditions" must be a list of different names, e.g. ["unguided", "A", "B"]`);
    const n = condsOk ? conds.length : 0;
    let listsOk = Array.isArray(study.lists) && study.lists.length > 0;
    if (!listsOk) err(`"lists" must be a non-empty list of lists, e.g. [[1, 2, 3], [2, 3, 1], [3, 1, 2]]`);
    if (listsOk && condsOk) {
      study.lists.forEach((L, i) => {
        const sorted = Array.isArray(L) ? L.slice().sort((a, b) => a - b) : null;
        const ok = sorted && sorted.length === n && sorted.every((v, j) => v === j + 1);
        if (!ok) {
          listsOk = false;
          err(`list ${i} (${JSON.stringify(L)}) must contain each of 1..${n} exactly once`);
        }
      });
      if (listsOk) {
        // Balance: every slot should show every condition equally often across the lists.
        for (let slot = 0; slot < n; slot++) {
          const counts = new Array(n).fill(0);
          study.lists.forEach((L) => counts[L[slot] - 1]++);
          if (new Set(counts).size !== 1) {
            warn(`slot ${slot + 1} does not get every condition equally often across the lists, so utterances won't be seen equally often in each condition`);
          }
        }
      }
    }

    // order
    if (study.order !== undefined && !ORDERS.includes(study.order)) err(`"order" must be one of ${ORDERS.join(", ")} (got ${JSON.stringify(study.order)})`);

    // likert
    const L = study.likert;
    if (!L || typeof L !== "object") err(`"likert" is missing`);
    else {
      if (!Array.isArray(L.scale) || L.scale.length < 2 || !L.scale.every(isText)) err(`"likert.scale" needs at least 2 labels`);
      if (!Array.isArray(L.statements) || L.statements.length === 0) err(`"likert.statements" needs at least 1 statement`);
      else {
        const ids = new Set();
        L.statements.forEach((s, i) => {
          if (!s || !COLUMN_RE.test(s.id || "")) err(`likert statement ${i + 1}: "id" must start with a letter and use only letters, digits or _ (got ${JSON.stringify(s && s.id)})`);
          else if (ids.has(s.id)) err(`likert statement id "${s.id}" is used twice`);
          else ids.add(s.id);
          if (!s || !isText(s.text)) err(`likert statement ${i + 1}: "text" is missing`);
        });
      }
    }

    // per-block / per-item file name overrides
    function checkFiles(obj, where) {
      if (obj.video_file !== undefined) {
        if (!isText(obj.video_file) || !obj.video_file.includes("{utterance}") || !obj.video_file.includes("{condition}")) {
          err(`${where}: "video_file" must contain {utterance} and {condition}`);
        }
      }
      if (obj.file_conditions !== undefined) {
        const fc = obj.file_conditions;
        if (!Array.isArray(fc) || fc.length !== n || !fc.every(isText)) {
          err(`${where}: "file_conditions" must list ${n} file labels, one per condition (e.g. ["M1", "M2", "M3"])`);
        }
      }
    }

    // blocks and items
    const todo = [];
    const hasTodo = (s) => typeof s === "string" && s.includes("TODO");
    if (!Array.isArray(study.blocks) || study.blocks.length === 0) err(`"blocks" must be a non-empty list`);
    else {
      const blockIds = new Set();
      const seen = new Set();
      study.blocks.forEach((b, bi) => {
        const bname = b && isText(b.id) ? b.id : `#${bi + 1}`;
        if (!b || !isText(b.id) || !NAME_RE.test(b.id)) err(`block ${bi + 1}: "id" must use only letters, digits, _ or -`);
        else if (blockIds.has(b.id)) err(`block id "${b.id}" is used twice`);
        else blockIds.add(b.id);
        if (b) checkFiles(b, `block ${bname}`);
        if (!b || !Array.isArray(b.items) || b.items.length === 0) {
          err(`block ${bname}: "items" must be a non-empty list`);
          return;
        }
        b.items.forEach((item, ii) => {
          const u = item && item.utterance;
          if (!isId(u)) {
            err(`block ${bname}, item ${ii + 1}: "utterance" must be a whole number or a name like el3 (got ${JSON.stringify(u)})`);
            return;
          }
          checkFiles(item, `utterance ${u}`);
          if (seen.has(u)) err(`utterance ${u} appears more than once`);
          seen.add(u);
          const q = item.question !== undefined ? item.question : b.question;
          const a = item.answers !== undefined ? item.answers : b.answers;
          if (!isText(q)) err(`utterance ${u}: no question (give the item or its block a "question")`);
          if (!Array.isArray(a) || a.length < 2 || !a.every(isText)) err(`utterance ${u}: needs at least 2 answers (on the item or its block)`);
          if (hasTodo(q) || (Array.isArray(a) && a.some(hasTodo))) todo.push(u);
        });
      });

      // practice
      if (study.practice !== undefined && !Array.isArray(study.practice)) err(`"practice" must be a list of utterance numbers ([] for none)`);
      else {
        const p = study.practice || [];
        p.forEach((u) => { if (!seen.has(u)) err(`practice utterance ${u} is not in any block`); });
        if (new Set(p).size !== p.length) err(`"practice" lists an utterance twice`);
      }

      if (n > 0 && errors.length === 0) {
        slottedBlocks(study).forEach((b, bi) => {
          if (b.length % n !== 0) warn(`block ${study.blocks[bi].id} has ${b.length} real utterances, not a multiple of ${n}, so a participant won't see each condition equally often in it`);
        });
      }
    }
    if (todo.length) {
      const m = `questions or answers still contain TODO for utterance(s) ${todo.join(", ")}`;
      if (strict) err(m + " (the study only runs with TODOs in debug mode)");
      else warn(m);
    }
  }


  // ---- type "video_pair": two videos side by side, "which matches the speech better" --------
  // Each pair has a "target" and an "other" side: { video, audio? }. "audio" = a file whose
  // sound replaces the video's own sound (the video then plays muted).
  const PAIR_ROLES = ["target", "other"];

  function pairUrl(study, file) {
    return file ? study.video_base_url + file : null;
  }

  function allPairVideos(study) {
    const out = [];
    const seen = new Set();
    for (const p of study.pairs || []) {
      for (const role of PAIR_ROLES) {
        for (const kind of ["video", "audio"]) {
          const f = p[role] && p[role][kind];
          if (!f || seen.has(f)) continue;
          seen.add(f);
          out.push({ utterance: p.id, condition: `${role} ${kind}`, url: pairUrl(study, f) });
        }
      }
    }
    return out;
  }

  // A video_pair study's "lists" take one of two forms (all lists the same form):
  //
  //   Side orders: [1, 2] or [2, 1]. Every participant sees every pair. Pairs may belong to a
  //   category ({ category: 1, category_name: "unguided" }). Pair number i (counting from 0
  //   inside its category, in config order) on list k shows its sides in order
  //   lists[(i + k) mod L], where 1 = target and 2 = other. Counting inside the category keeps
  //   left/right balanced within each category.
  //
  //   Trial lists: the pairs this list's participants see, each written "<pair id>:L" (target
  //   on the left) or "<pair id>:R" (target on the right), e.g. ["GT_1:L", "LSM_G_3:R", ...].
  //   Use this when there are too many pairs for one person; the study config builds the
  //   lists so that pairs and sides are balanced across lists.
  const pairCategory = (p) => (p.category_name !== undefined ? String(p.category_name) : p.category !== undefined ? String(p.category) : "");
  const TRIAL_RE = /^([A-Za-z0-9_-]+):([LR])$/;
  const isTrialList = (Lst) => Array.isArray(Lst) && Lst.length > 0 && typeof Lst[0] === "string";
  function buildPairPlan(study, listIndex, shuffle) {
    const L = study.lists.length;
    const list = study.lists[listIndex];
    if (!list) throw new Error(`list ${listIndex} does not exist (the study has ${L} lists)`);
    let entries;
    if (isTrialList(list)) {
      const byId = new Map((study.pairs || []).map((p) => [p.id, p]));
      entries = list.map((s) => {
        const m = TRIAL_RE.exec(s);
        if (!m || !byId.has(m[1])) throw new Error(`list ${listIndex}: "${s}" is not "<pair id>:L" or "<pair id>:R" for a pair in "pairs"`);
        return { p: byId.get(m[1]), rotation: m[2], roles: m[2] === "L" ? ["target", "other"] : ["other", "target"] };
      });
    } else {
      const counters = new Map();
      entries = (study.pairs || []).map((p) => {
        const c = pairCategory(p);
        const i = counters.get(c) || 0;
        counters.set(c, i + 1);
        const rotation = (i + listIndex) % L;
        return { p, rotation, roles: study.lists[rotation].map((r) => PAIR_ROLES[r - 1]) };
      });
    }
    const items = (study.order || "fixed") === "fixed" ? entries : shuffle(entries);
    const main = items.map(({ p, rotation, roles }, pos) => {
      const side = (role) => ({
        role,
        video: pairUrl(study, p[role].video),
        audio: pairUrl(study, p[role].audio),
      });
      return {
        pair: p.id,
        category: p.category !== undefined ? p.category : "",
        category_name: p.category_name !== undefined ? p.category_name : "",
        rotation,
        left: side(roles[0]),
        right: side(roles[1]),
        is_practice: false,
        position: pos + 1,
      };
    });
    return { practice: [], main };
  }

  function validatePair(study, errors, warnings, strict) {
    const err = (m) => errors.push(m);
    const warn = (m) => warnings.push(m);
    if (!["together", "separate"].includes(study.playback)) err(`"playback" must be "together" or "separate" (got ${JSON.stringify(study.playback)})`);
    if (!isText(study.question)) err(`"question" is missing`);
    if (!Array.isArray(study.answers) || study.answers.length !== 3 || !study.answers.every(isText)) {
      err(`"answers" must list 3 answers: left better, equal, right better`);
    }
    const todo = [study.question].concat(study.answers || []).some((s) => typeof s === "string" && s.includes("TODO"));
    if (todo) {
      const m = `the question or answers still contain TODO`;
      if (strict) err(m + " (the study only runs with TODOs in debug mode)");
      else warn(m);
    }
    let listsOk = Array.isArray(study.lists) && study.lists.length > 0;
    const trialLists = listsOk && study.lists.some(isTrialList);
    if (!listsOk) err(`"lists" must be a non-empty list of side orders, e.g. [[1, 2], [2, 1]]`);
    else if (trialLists) {
      study.lists.forEach((Lst, i) => {
        if (!isTrialList(Lst)) { listsOk = false; err(`list ${i} must list trials ("<pair id>:L" / "<pair id>:R") like the other lists`); return; }
        const seen = new Set();
        for (const s of Lst) {
          const m = typeof s === "string" && TRIAL_RE.exec(s);
          if (!m) { listsOk = false; err(`list ${i}: ${JSON.stringify(s)} must be "<pair id>:L" or "<pair id>:R"`); continue; }
          if (seen.has(m[1])) { listsOk = false; err(`list ${i} has pair "${m[1]}" twice`); }
          seen.add(m[1]);
        }
      });
      if (listsOk && new Set(study.lists.map((Lst) => Lst.length)).size !== 1) warn(`the lists do not all have the same number of trials`);
    } else {
      study.lists.forEach((Lst, i) => {
        const ok = Array.isArray(Lst) && Lst.length === 2 && Lst.slice().sort().join() === "1,2";
        if (!ok) { listsOk = false; err(`list ${i} (${JSON.stringify(Lst)}) must be [1, 2] or [2, 1]`); }
      });
      if (listsOk) {
        const left = study.lists.filter((Lst) => Lst[0] === 1).length;
        if (left * 2 !== study.lists.length) warn(`the target is not on the left in exactly half of the lists`);
      }
    }
    if (study.order !== undefined && !["fixed", "shuffle_all"].includes(study.order)) err(`"order" must be "fixed" or "shuffle_all" for video_pair`);
    if (!Array.isArray(study.pairs) || study.pairs.length === 0) { err(`"pairs" must be a non-empty list`); return; }
    const ids = new Set();
    const codeOf = new Map();
    study.pairs.forEach((p, i) => {
      const name = p && isText(p.id) ? p.id : `#${i + 1}`;
      if (p && p.category !== undefined && !Number.isInteger(p.category)) err(`pair ${name}: "category" must be a whole number`);
      if (p && p.category_name !== undefined && !isText(p.category_name)) err(`pair ${name}: "category_name" must be text`);
      if (p && p.category_name !== undefined && p.category !== undefined) {
        const prev = codeOf.get(p.category_name);
        if (prev !== undefined && prev !== p.category) err(`category "${p.category_name}" has two different codes (${prev} and ${p.category})`);
        codeOf.set(p.category_name, p.category);
      }
      if (!p || !isText(p.id) || !NAME_RE.test(p.id)) err(`pair ${i + 1}: "id" must use only letters, digits, _ or -`);
      else if (ids.has(p.id)) err(`pair id "${p.id}" is used twice`);
      else ids.add(p.id);
      for (const role of PAIR_ROLES) {
        const s = p && p[role];
        if (!s || !isText(s.video)) err(`pair ${name}: "${role}.video" is missing`);
        if (s && s.audio !== undefined && !isText(s.audio)) err(`pair ${name}: "${role}.audio" must be a file name`);
      }
    });
    if (listsOk && trialLists) {
      // every listed pair exists; every pair shown equally often, half of the time on each side
      const shown = new Map(study.pairs.filter((p) => p && ids.has(p.id)).map((p) => [p.id, { L: 0, R: 0 }]));
      study.lists.forEach((Lst, i) => {
        for (const s of Lst) {
          const [, id, side] = TRIAL_RE.exec(s);
          if (!shown.has(id)) { err(`list ${i}: pair "${id}" is not in "pairs"`); continue; }
          shown.get(id)[side]++;
        }
      });
      const never = [...shown].filter(([, c]) => c.L + c.R === 0).map(([id]) => id);
      if (never.length) warn(`${never.length} pairs are in no list: ${never.slice(0, 10).join(", ")}${never.length > 10 ? ", …" : ""}`);
      // within a category, every pair should be shown equally often (categories may differ)
      const catOf = new Map(study.pairs.filter((p) => p && shown.has(p.id)).map((p) => [p.id, pairCategory(p)]));
      const range = new Map();
      for (const [id, c] of shown) {
        const r = range.get(catOf.get(id)) || [Infinity, -Infinity];
        range.set(catOf.get(id), [Math.min(r[0], c.L + c.R), Math.max(r[1], c.L + c.R)]);
      }
      for (const [cat, [lo, hi]] of range) {
        if (lo !== hi) warn(`${cat ? `category ${cat}: ` : ""}across the ${study.lists.length} lists, pairs are shown ${lo} to ${hi} times, not all equally often`);
      }
      const sided = [...shown].filter(([, c]) => c.L !== c.R).map(([id]) => id);
      const maxDiff = Math.max(0, ...[...shown.values()].map((c) => Math.abs(c.L - c.R)));
      if (sided.length) warn(`${sided.length} pairs do not have the target on each side equally often across the lists (off by up to ${maxDiff}): ${sided.slice(0, 10).join(", ")}${sided.length > 10 ? ", …" : ""}`);
    } else if (listsOk) {
      const perCat = new Map();
      study.pairs.forEach((p) => { if (p) perCat.set(pairCategory(p), (perCat.get(pairCategory(p)) || 0) + 1); });
      for (const [c, n] of perCat) {
        if (n % study.lists.length !== 0) {
          warn(`${c ? `category ${c}: ` : ""}${n} pairs is not a multiple of ${study.lists.length}, so a participant won't have the target on each side equally often`);
        }
      }
    }
  }

  // ---- dispatch by type ---------------------------------------------------------
  function buildPlan(study, listIndex, shuffle) {
    if (study.type === "video_ranking") return buildRankingPlan(study, listIndex, shuffle);
    if (study.type === "video_pair") return buildPairPlan(study, listIndex, shuffle);
    return buildRatingPlan(study, listIndex, shuffle);
  }

  function allVideos(study) {
    if (study.type === "video_ranking") return allRankingVideos(study);
    if (study.type === "video_pair") return allPairVideos(study);
    return allRatingVideos(study);
  }

  // ---- attention checks ------------------------------------------------------------
  // study.attention_checks = { count, not_in_first } adds `count` check screens to the real
  // trials. Each check repeats a real trial shown earlier (same version and left/right order),
  // never the one just before it, and never one another check already repeated. Checks are
  // never among the first `not_in_first` real trials: the real trials after those are split into
  // `count` equal parts, and one check goes at a random spot in each part.
  // Each check asks for a different answer ("target"), chosen at random from:
  //   video_rating   a scale point for every statement ({ likert: 1-based }), never the middle
  //                  of an odd scale ("Neither agree nor disagree")
  //   video_ranking  an order of the videos for every ranking ({ order: [positions, best first] }),
  //                  never Video 1, 2, 3, ...
  //   video_pair     an answer ({ answer: 0 left, 1 equal, 2 right })
  // Positions are renumbered so "position" is the number shown on screen, checks included.
  const range = (lo, hi) => Array.from({ length: Math.max(0, hi - lo) }, (_, i) => lo + i);

  function permutations(items) {
    if (items.length <= 1) return [items.slice()];
    const out = [];
    items.forEach((x, i) => {
      for (const rest of permutations(items.filter((_, j) => j !== i))) out.push([x, ...rest]);
    });
    return out;
  }

  function checkTargets(study) {
    if (study.type === "video_ranking") {
      const n = study.groups[0].versions.length;
      return permutations(range(0, n))
        .filter((p) => p.some((v, i) => v !== i))
        .map((order) => ({ order }));
    }
    if (study.type === "video_pair") return study.answers.map((_, answer) => ({ answer }));
    const L = study.likert.scale.length;
    const middle = L % 2 === 1 ? (L + 1) / 2 : null;
    return range(1, L + 1).filter((v) => v !== middle).map((likert) => ({ likert }));
  }

  function addAttentionChecks(study, plan, shuffle) {
    const cfg = study.attention_checks;
    if (!cfg) return plan;
    const real = plan.main;
    const n = real.length;
    const count = cfg.count;
    const skip = cfg.not_in_first;
    const pick = (arr) => shuffle(arr.slice())[0];

    // before[k]: index (0-based) of the real trial that check k is shown just before
    const before = range(0, count).map((k) =>
      pick(range(skip + Math.floor(((n - skip) * k) / count), skip + Math.floor(((n - skip) * (k + 1)) / count)))
    );
    const options = shuffle(checkTargets(study));
    const used = new Set();
    const checks = before.map((b, k) => {
      const repeat = pick(range(0, b - 1).filter((i) => !used.has(i))); // not b - 1: the one just before
      used.add(repeat);
      return { before: b, repeat, target: options[k % options.length] };
    });

    // Screen numbers: real trial i is preceded by i real trials and the checks placed before it.
    const realPos = real.map((_, i) => i + 1 + checks.filter((c) => c.before <= i).length);
    const main = [];
    let next = 0;
    real.forEach((t, i) => {
      while (next < checks.length && checks[next].before === i) {
        const c = checks[next];
        main.push({
          ...real[c.repeat],
          position: c.before + next + 1,
          check: { index: next + 1, repeat_of: realPos[c.repeat], target: c.target },
        });
        next += 1;
      }
      main.push({ ...t, position: realPos[i] });
    });
    return { ...plan, main };
  }

  function validateChecks(study, errors, warnings) {
    const ac = study.attention_checks;
    if (ac === undefined) return;
    if (!ac || typeof ac !== "object") {
      errors.push(`"attention_checks" must look like { count: 3, not_in_first: 5 }`);
      return;
    }
    const countOk = Number.isInteger(ac.count) && ac.count >= 1;
    const skipOk = Number.isInteger(ac.not_in_first) && ac.not_in_first >= 2;
    if (!countOk) errors.push(`"attention_checks.count" must be a whole number, at least 1`);
    if (!skipOk) errors.push(`"attention_checks.not_in_first" must be a whole number, at least 2 (a check repeats an earlier trial, never the one just before)`);
    if (!countOk || !skipOk) return;
    let n;
    let targets;
    try {
      n = buildPlan(study, 0, (a) => a.slice()).main.length;
      targets = checkTargets(study).length;
    } catch (e) {
      return; // the rest of the config is broken; those errors are reported already
    }
    if (n - ac.not_in_first < ac.count) {
      errors.push(`"attention_checks": after the first ${ac.not_in_first} of the ${n} real trials, ${Math.max(0, n - ac.not_in_first)} are left: fewer than ${ac.count} checks`);
    }
    if (targets < ac.count) {
      warnings.push(`"attention_checks": only ${targets} different answers can be asked for, so ${ac.count} checks repeat some of them`);
    }
  }

  // ---- validation ---------------------------------------------------------------
  function validateStudy(study, options) {
    const strict = !!(options && options.strict);
    const errors = [];
    const warnings = [];
    const err = (m) => errors.push(m);
    const warn = (m) => warnings.push(m);

    if (!study || typeof study !== "object") return { errors: ["the study config is missing"], warnings };

    // identity
    if (!isText(study.id) || !NAME_RE.test(study.id)) err(`"id" must use only letters, digits, _ or - (got ${JSON.stringify(study.id)})`);
    if (!TYPES.includes(study.type)) err(`"type" must be one of ${TYPES.join(", ")} (got ${JSON.stringify(study.type)})`);
    if (!isText(study.version)) err(`"version" is missing`);

    // saving / Prolific
    if (study.datapipe_id !== undefined && typeof study.datapipe_id !== "string") err(`"datapipe_id" must be text ("" = no DataPipe)`);
    else if (!study.datapipe_id) warn(`"datapipe_id" is empty: data is downloaded on the participant's device instead of being saved to your Drive (fine for testing, not for a real run)`);
    const consent = hasConsent(study);
    // the "no consent" code is only used when someone declines on the consent screen
    for (const k of consent ? ["prolific_completion_code", "prolific_no_consent_code"] : ["prolific_completion_code"]) {
      if (typeof study[k] !== "string") err(`"${k}" is missing`);
      else if (!study[k]) warn(`"${k}" is empty: participants are not sent back to Prolific (fill it in for the actual study)`);
      // A real run (strict, saving to DataPipe) would send everyone to Prolific with this code.
      else if (/REPLACE_ME/.test(study[k]) && strict && study.datapipe_id) err(`"${k}" is still a placeholder (${study[k]}): paste the code from the study's completion path on Prolific`);
      else if (/REPLACE_ME/.test(study[k])) warn(`"${k}" is still a placeholder (${study[k]})`);
    }

    // videos
    if (typeof study.video_base_url !== "string") err(`"video_base_url" is missing`);
    else if (/REPLACE_ME/.test(study.video_base_url)) warn(`"video_base_url" is still a placeholder (${study.video_base_url}): put your R2 bucket's public URL there`);
    else if (study.video_base_url !== "" && !study.video_base_url.endsWith("/")) warn(`"video_base_url" does not end with "/" (${study.video_base_url})`);
    if (study.type === "video_ranking") validateRanking(study, errors, warnings, strict);
    else if (study.type === "video_rating") validateRating(study, errors, warnings, strict);
    else if (study.type === "video_pair") validatePair(study, errors, warnings, strict);
    if (TYPES.includes(study.type) && errors.length === 0) validateChecks(study, errors, warnings);

    // texts (optional; the study page has defaults)
    const t = study.texts;
    if (t !== undefined) {
      if (typeof t !== "object" || t === null) err(`"texts" must be an object`);
      else {
        if (t.consent !== undefined && typeof t.consent !== "string") err(`"texts.consent" must be text ("" = no consent screen)`);
        if (t.after_practice !== undefined && !isText(t.after_practice)) err(`"texts.after_practice" must be text`);
        if (t.instructions !== undefined && (!Array.isArray(t.instructions) || !t.instructions.every(isText))) err(`"texts.instructions" must be a list of pages (text)`);
      }
    }

    if (!consent) warn(`no consent screen: "texts.consent" is empty or missing, so participants are not asked for consent`);

    // devices
    if (study.require_fullscreen && study.allow_mobile) warn(`"require_fullscreen" can't be enforced on phones (iPhone Safari has no page fullscreen)`);

    return { errors, warnings };
  }

  return {
    registerStudy,
    getStudy,
    validateStudy,
    hasConsent,
    buildPlan,
    addAttentionChecks,
    slotTable,
    videoUrl,
    allVideos,
    TYPES,
    ORDERS,
  };
});
