// Run from the repo root:  node --test
// Checks the assignment rules in js/study-plan.js against the real Study 1 config.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const StudyPlan = require("../js/study-plan.js");

const copy = (s) => JSON.parse(JSON.stringify(s));

// The config runs in its own vm context; copy it into this one so its arrays have this
// context's Array prototype (deepStrictEqual compares prototypes).
function loadStudy(file) {
  let study;
  const code = fs.readFileSync(path.join(__dirname, "..", "studies", file), "utf8");
  vm.runInNewContext(code, { registerStudy: (s) => (study = s) }, { filename: file });
  return copy(study);
}

const K1 = loadStudy("study1_k.js");
const identity = (a) => a.slice();
const reverse = (a) => a.slice().reverse();
const NUM = [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 24, 25, 26, 27, 28, 29];
const EL = ["el1", "el2", "el3", "el4", "el5", "el6", "el7", "el8", "el9"];
const REAL = [...NUM, ...EL];
const byId = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
const sorted = (a) => a.slice().sort(byId);

// Study 1 with every TODO and placeholder replaced, to test "strict" validation.
function filledK1() {
  const s = copy(K1);
  s.prolific_completion_code = "C1TEST00";
  for (const b of s.blocks) {
    for (const it of b.items) {
      if (it.question) it.question = it.question.replace("TODO", "Q");
      if (it.answers) it.answers = it.answers.map((a) => a.replace("TODO", "A"));
    }
  }
  return s;
}

test("study1_k loads and has no errors (only TODO / placeholder / no-consent warnings)", () => {
  const { errors, warnings } = StudyPlan.validateStudy(K1);
  assert.deepEqual(errors, []);
  for (const w of warnings) assert.match(w, /TODO|placeholder|no consent screen/);
});

test("slot = utterance mod 10, then mod 3 (counted 1-3); el1..el9 cycle 1,2,3", () => {
  const slots = StudyPlan.slotTable(K1);
  assert.equal(slots.size, 36);
  EL.forEach((u, i) => assert.equal(slots.get(u), (i % 3) + 1, u));
  for (const u of NUM) assert.equal(slots.get(u), (((u % 10) - 1) % 3) + 1, `utterance ${u}`);
  // the examples from the study description
  assert.equal(slots.get(11), 1);
  assert.equal(slots.get(22), 2);
  assert.equal(slots.get(3), 3);
  assert.equal(slots.get(6), 3);
  assert.equal(slots.get(19), 3);
  for (const p of [10, 20, 30]) assert.equal(slots.has(p), false, `practice ${p} has no slot`);
});

test("every list: practice 10, 20, 30 shows list[1..3]; 36 real trials, 12 per condition", () => {
  K1.lists.forEach((list, li) => {
    const plan = StudyPlan.buildPlan(K1, li, identity);
    assert.deepEqual(plan.practice.map((t) => t.utterance), [10, 20, 30]);
    assert.deepEqual(plan.practice.map((t) => t.condition), list.map((c) => K1.conditions[c - 1]));
    assert.ok(plan.practice.every((t) => t.is_practice));
    assert.equal(plan.main.length, 36);
    assert.deepEqual(sorted(plan.main.map((t) => t.utterance)), sorted(REAL));
    const counts = {};
    for (const t of plan.main) counts[t.condition] = (counts[t.condition] || 0) + 1;
    assert.deepEqual(counts, { unguided: 12, A: 12, B: 12 });
    assert.ok(plan.main.every((t) => !t.is_practice));
  });
});

test("across the 3 lists, every real utterance is shown in every condition exactly once", () => {
  const seen = new Map(REAL.map((u) => [u, []]));
  K1.lists.forEach((_, li) => {
    for (const t of StudyPlan.buildPlan(K1, li, identity).main) seen.get(t.utterance).push(t.condition);
  });
  for (const [u, conds] of seen) assert.deepEqual(conds.slice().sort(), ["A", "B", "unguided"], `utterance ${u}`);
});

test("list (2,3,1): 11 -> A, 12 -> B, 13 -> unguided, with the right file names", () => {
  const li = K1.lists.findIndex((l) => l.join() === "2,3,1");
  const byU = new Map(StudyPlan.buildPlan(K1, li, identity).main.map((t) => [t.utterance, t]));
  assert.equal(byU.get(11).condition, "A");
  assert.equal(byU.get(12).condition, "B");
  assert.equal(byU.get(13).condition, "unguided");
  assert.equal(byU.get(11).src, K1.video_base_url + "kyle_11_A.mp4");
  assert.equal(byU.get(13).src, K1.video_base_url + "kyle_13_unguided.mp4");
});

test("el files: el1-el6 use M1/M2/M3, el7-el9 use unguided/A/B; data keeps the condition names", () => {
  const li = K1.lists.findIndex((l) => l.join() === "2,3,1");
  const byU = new Map(StudyPlan.buildPlan(K1, li, identity).main.map((t) => [t.utterance, t]));
  const base = K1.video_base_url;
  assert.equal(byU.get("el1").condition, "A");
  assert.equal(byU.get("el1").src, base + "el1_M2.mp4");
  assert.equal(byU.get("el2").src, base + "el2_M3.mp4");
  assert.equal(byU.get("el3").condition, "unguided");
  assert.equal(byU.get("el3").src, base + "el3_M1.mp4");
  assert.equal(byU.get("el7").src, base + "el7_A.mp4");
  assert.equal(byU.get("el9").src, base + "el9_unguided.mp4");
  const urls = StudyPlan.allVideos(K1).map((v) => v.url.slice(base.length)).filter((f) => f.startsWith("el"));
  assert.equal(urls.length, 27);
  assert.ok(urls.includes("el6_M3.mp4") && urls.includes("el8_B.mp4") && !urls.includes("el1_A.mp4"));
});

test("questions: block defaults and per-item values", () => {
  const all = StudyPlan.buildPlan(K1, 0, identity);
  const byU = new Map([...all.practice, ...all.main].map((t) => [t.utterance, t]));
  assert.equal(byU.get(14).question, "This utterance is presenting:");
  assert.deepEqual(byU.get(14).answers, ["A pair of similar items", "A pair of contrasting items"]);
  assert.equal(byU.get(25).question, "Which entities were emphasized in the clip?");
  assert.deepEqual(byU.get(25).answers, ["Umbrella", "Restaurant"]);
  assert.equal(byU.get(3).question, "Which one was disapointing?");
  assert.equal(byU.get("el4").question, K1.blocks[3].items[3].question);
});

test("order: shuffle_all shuffles only the real trials; positions are 1..n", () => {
  const plain = StudyPlan.buildPlan(K1, 1, identity);
  const shuffled = StudyPlan.buildPlan(K1, 1, reverse);
  assert.deepEqual(shuffled.practice, plain.practice);
  assert.deepEqual(shuffled.main.map((t) => t.utterance), plain.main.map((t) => t.utterance).reverse());
  assert.deepEqual(shuffled.main.map((t) => t.position), Array.from({ length: 36 }, (_, i) => i + 1));
  // shuffling never changes which condition an utterance gets
  const cond = new Map(plain.main.map((t) => [t.utterance, t.condition]));
  for (const t of shuffled.main) assert.equal(t.condition, cond.get(t.utterance));
});

test("order: fixed keeps the config order; shuffle_within_block keeps blocks together", () => {
  const fixed = StudyPlan.buildPlan({ ...copy(K1), order: "fixed" }, 0, reverse);
  assert.deepEqual(fixed.main.map((t) => t.utterance), REAL);
  // el block shuffled on its own, after the numbered blocks
  const within = StudyPlan.buildPlan({ ...copy(K1), order: "shuffle_within_block" }, 0, reverse);
  assert.deepEqual(within.main.map((t) => t.utterance),
    [9, 8, 7, 6, 5, 4, 3, 2, 1, 19, 18, 17, 16, 15, 14, 13, 12, 11, 29, 28, 27, 26, 25, 24, 23, 22, 21, ...EL.slice().reverse()]);
});

test("strict validation (no ?debug=1) refuses TODOs; a filled-in config passes", () => {
  const withTodo = filledK1();
  withTodo.blocks[0].items[2].question = "TODO question";
  const strict = StudyPlan.validateStudy(withTodo, { strict: true });
  assert.equal(strict.errors.length, 1);
  assert.match(strict.errors[0], /TODO for utterance\(s\) 3/);
  assert.deepEqual(StudyPlan.validateStudy(withTodo).errors, []); // debug mode: only a warning
  assert.deepEqual(StudyPlan.validateStudy(filledK1(), { strict: true }).errors, []);
});

test("a placeholder completion code stops a real run, not a test run", () => {
  const s = { ...filledK1(), prolific_completion_code: "REPLACE_ME" };
  assert.match(StudyPlan.validateStudy(s, { strict: true }).errors.join("\n"), /prolific_completion_code.*placeholder/);
  assert.deepEqual(StudyPlan.validateStudy(s).errors, []); // ?debug=1: only a warning
  assert.deepEqual(StudyPlan.validateStudy({ ...s, datapipe_id: "" }, { strict: true }).errors, []); // no DataPipe: no redirect
});

test("validation catches broken configs", () => {
  const broken = (change) => {
    const s = filledK1();
    change(s);
    return StudyPlan.validateStudy(s).errors.join("\n");
  };
  assert.match(broken((s) => { s.lists[1] = [1, 1, 3]; }), /list 1/);
  assert.match(broken((s) => { s.lists[0] = [1, 2]; }), /list 0/);
  assert.match(broken((s) => { s.blocks[1].items.push({ utterance: 5 }); }), /utterance 5 appears more than once/);
  assert.match(broken((s) => { s.practice = [10, 20, 31]; }), /practice utterance 31/);
  assert.match(broken((s) => { s.blocks[0].items[0].answers = ["only one"]; }), /utterance 1: needs at least 2 answers/);
  assert.match(broken((s) => { delete s.blocks[2].question; }), /utterance 21: no question/);
  assert.match(broken((s) => { s.video_file = "kyle_{utterance}.mp4"; }), /\{condition\}/);
  assert.match(broken((s) => { s.likert.statements[0].id = "has space"; }), /likert statement 1/);
  assert.match(broken((s) => { s.likert.statements[1].id = "humanlike"; }), /used twice/);
  assert.match(broken((s) => { s.type = "pairwise"; }), /"type"/);
  assert.match(broken((s) => { s.order = "random"; }), /"order"/);
  assert.match(broken((s) => { s.conditions = ["A", "A", "B"]; }), /"conditions"/);
  assert.match(broken((s) => { s.blocks[3].items[0].file_conditions = ["M1", "M2"]; }), /utterance el1: "file_conditions"/);
  assert.match(broken((s) => { s.blocks[3].video_file = "{utterance}.mp4"; }), /block choice_el: "video_file"/);
  assert.match(broken((s) => { s.blocks[3].items[0].utterance = "el 1"; }), /whole number or a name/);
});

test("empty or missing texts.consent = no consent screen, and no 'no consent' code needed", () => {
  const withConsent = (consent) => {
    const s = filledK1();
    if (consent === undefined) delete s.texts.consent;
    else s.texts.consent = consent;
    return s;
  };
  for (const c of [undefined, "", "   "]) {
    const s = withConsent(c);
    assert.equal(StudyPlan.hasConsent(s), false, JSON.stringify(c));
    delete s.prolific_no_consent_code;
    const { errors, warnings } = StudyPlan.validateStudy(s);
    assert.deepEqual(errors, [], JSON.stringify(c));
    assert.match(warnings.join("\n"), /no consent screen/);
    assert.doesNotMatch(warnings.join("\n"), /prolific_no_consent_code/);
  }
  const noTexts = filledK1();
  delete noTexts.texts;
  assert.equal(StudyPlan.hasConsent(noTexts), false);

  // with consent text: the screen is shown and the "no consent" code is required again
  const s = withConsent("<h2>Consent</h2><p>IRB text</p>");
  assert.equal(StudyPlan.hasConsent(s), true);
  assert.doesNotMatch(StudyPlan.validateStudy(s).warnings.join("\n"), /no consent screen/);
  delete s.prolific_no_consent_code;
  assert.match(StudyPlan.validateStudy(s).errors.join("\n"), /"prolific_no_consent_code" is missing/);

  assert.match(StudyPlan.validateStudy(withConsent(5)).errors.join("\n"), /"texts.consent" must be text/);
});

test("unbalanced lists and blocks give warnings", () => {
  const s = filledK1();
  s.lists = [[1, 2, 3], [1, 3, 2], [2, 1, 3]];
  assert.match(StudyPlan.validateStudy(s).warnings.join("\n"), /slot 1 does not get every condition equally often/);
  const t = filledK1();
  t.blocks[0].items.pop(); // block 1 now has 9 items; practice 10 is gone
  t.practice = [20, 30];
  t.blocks[0].items.pop(); // 8 real utterances: not a multiple of 3
  assert.match(StudyPlan.validateStudy(t).warnings.join("\n"), /block choice has 8 real utterances/);
});

test("allVideos lists every utterance x condition (117 for Study 1)", () => {
  const vids = StudyPlan.allVideos(K1);
  assert.equal(vids.length, 117);
  assert.equal(new Set(vids.map((v) => v.url)).size, 117);
  assert.ok(vids.some((v) => v.url.endsWith("/kyle_30_unguided.mp4")));
});
