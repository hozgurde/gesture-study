// Run from the repo root:  node --test
// Checks the "video_pair" rules in js/study-plan.js against the real Study 3a / 3b configs.
// 3a uses side-order lists ([1, 2] / [2, 1]); 3b uses trial lists ("<pair id>:L" / ":R").
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const StudyPlan = require("../js/study-plan.js");

const copy = (s) => JSON.parse(JSON.stringify(s));
function loadStudy(file) {
  let study;
  const code = fs.readFileSync(path.join(__dirname, "..", "studies", file), "utf8");
  vm.runInNewContext(code, { registerStudy: (s) => (study = s) }, { filename: file });
  return copy(study);
}
const A = loadStudy("study3a_together.js");
const B = loadStudy("study3b_separate.js");
const identity = (a) => a.slice();
const reverse = (a) => a.slice().reverse();
const file = (url) => (url ? url.split("/").pop() : null);
const SETTINGS = ["kieks_7", "lawrence_4", "lawrence_6", "nidal_3", "nidal_5",
                  "scott_4", "solomon_3", "sophie_3", "wayne_4", "wayne_5"];
const CATS = { unguided: 1, side16: 2 };
const sidesOf = (t) => ({ target: t.left.role === "target" ? t.left : t.right, other: t.left.role === "other" ? t.left : t.right });
// 3b: 9 settings (folders) x 56 utterances; each list = 27 pairs, 3 per setting
const SETTINGS_B = ["GT", "LSM_G", "LSM_UG", "refspace_G", "refspace_UG", "semtalk_G", "semtalk_UG", "signature_G", "signature_UG"];
const MISMATCH_B = [23, 22, 17, 29, 12, 28, 1, 4, 30, 27, 13, 11, 5, 16, 14, 15, 3, 19, 18, 2,
                    49, 26, 10, 33, 9, 20, 7, 6, 8, 25, 56, 51, 45, 53, 41, 37, 40, 42, 21, 50,
                    43, 47, 48, 38, 39, 54, 44, 35, 24, 52, 34, 36, 55, 46, 32, 31];
const GT_B = Array.from({ length: 26 }, (_, i) => 31 + i); // GT has 31..56 only
const mismatchB = (setting, n) => (setting === "GT" && n === 39 ? 49 : setting === "GT" && n === 49 ? 39 : MISMATCH_B[n - 1]);
const plansB = B.lists.map((_, li) => StudyPlan.buildPlan(B, li, identity));
const sideCounts = (plans) => {
  const m = new Map(B.pairs.map((p) => [p.id, { L: 0, R: 0 }]));
  plans.forEach((p) => p.main.forEach((t) => m.get(t.pair)[t.left.role === "target" ? "L" : "R"]++));
  return m;
};

test("3a and 3b have no errors", () => {
  for (const s of [A, B]) {
    const { errors, warnings } = StudyPlan.validateStudy(s);
    assert.deepEqual(errors, []);
    // 3b: GT pairs are shown 12 or 13 times, and those shown 13 times can't be 50/50 left/right
    for (const w of warnings) assert.match(w, /placeholder|datapipe_id" is empty|no consent screen|category GT: .* 12 to 13 times|off by up to 1\): GT_/);
  }
});

test("3a, 20 trials: every item once per category, with category codes 1 = unguided, 2 = side16", () => {
  for (const s of [A]) {
    const plan = StudyPlan.buildPlan(s, 0, identity);
    assert.equal(plan.practice.length, 0);
    assert.equal(plan.main.length, 20);
    for (const [name, code] of Object.entries(CATS)) {
      const ts = plan.main.filter((t) => t.category_name === name);
      assert.equal(ts.length, 10, name);
      assert.ok(ts.every((t) => t.category === code), name);
      assert.deepEqual(ts.map((t) => t.pair).sort(), SETTINGS.map((x) => `${name}_${x}`).sort());
    }
  }
});

test("3a, each participant: target on the left in 5 of 10 trials of each category", () => {
  for (const s of [A]) {
    s.lists.forEach((_, li) => {
      const plan = StudyPlan.buildPlan(s, li, reverse);
      for (const name of Object.keys(CATS)) {
        const ts = plan.main.filter((t) => t.category_name === name);
        assert.equal(ts.filter((t) => t.left.role === "target").length, 5, `${s.id} list ${li} ${name}`);
      }
    });
  }
});

test("3a, across the 2 lists, every pair is shown both ways round", () => {
  for (const s of [A]) {
    const sides = new Map();
    s.lists.forEach((_, li) => {
      for (const t of StudyPlan.buildPlan(s, li, identity).main) sides.set(t.pair, (sides.get(t.pair) || []).concat(t.left.role));
    });
    assert.equal(sides.size, 20);
    for (const [pair, roles] of sides) assert.deepEqual(roles.slice().sort(), ["other", "target"], pair);
  }
});

test("3a: target <setting>_<cat>, other = next setting, same category, muted (no audio file); wraps", () => {
  const byPair = new Map(StudyPlan.buildPlan(A, 0, identity).main.map((t) => [t.pair, t]));
  SETTINGS.forEach((x, i) => {
    const next = SETTINGS[(i + 1) % SETTINGS.length];
    for (const cat of Object.keys(CATS)) {
      const { target, other } = sidesOf(byPair.get(`${cat}_${x}`));
      assert.equal(file(target.video), `${x}_${cat}.mp4`);
      assert.equal(file(other.video), `${next}_${cat}.mp4`);
      assert.equal(target.audio, null);
      assert.equal(other.audio, null);
    }
  });
  assert.equal(file(sidesOf(byPair.get("side16_wayne_5")).other.video), "kieks_7_side16.mp4");
  assert.ok(A.video_base_url.endsWith("/compare/"));
});

test("3b: 474 pairs (GT 31-56); 112 lists of 27 different utterances, 3 per setting; category = setting", () => {
  assert.equal(B.pairs.length, 8 * 56 + 26);
  assert.deepEqual(B.pairs.filter((p) => p.category_name === "GT").map((p) => p.id), GT_B.map((n) => `GT_${n}`));
  assert.equal(B.lists.length, 112);
  const leftCounts = [];
  plansB.forEach((plan, li) => {
    assert.equal(plan.main.length, 27, `list ${li}`);
    const utts = plan.main.map((t) => t.pair.slice(t.category_name.length + 1));
    assert.equal(new Set(utts).size, 27, `list ${li}: an utterance repeats`);
    SETTINGS_B.forEach((name, i) => {
      const ts = plan.main.filter((t) => t.category_name === name);
      assert.equal(ts.length, 3, `list ${li} ${name}`);
      assert.ok(ts.every((t) => t.category === i + 1 && t.pair.startsWith(`${name}_`)));
    });
    leftCounts.push(plan.main.filter((t) => t.left.role === "target").length);
  });
  assert.ok(leftCounts.every((x) => x >= 12 && x <= 14), String(leftCounts));
  assert.ok(leftCounts.filter((x) => x === 12).length <= 4);
});

test("3b non-GT: every pair 3 times in lists 0-55 and 3 times in 56-111 (sides swapped): 3 left + 3 right", () => {
  const nonGT = (m) => [...m].filter(([id]) => !id.startsWith("GT_"));
  for (const half of [plansB.slice(0, 56), plansB.slice(56)]) {
    for (const [id, c] of nonGT(sideCounts(half))) assert.equal(c.L + c.R, 3, id);
  }
  for (const [id, c] of nonGT(sideCounts(plansB))) assert.deepEqual(c, { L: 3, R: 3 }, id);
  for (let li = 0; li < 56; li++) {
    const side = new Map(plansB[li].main.filter((t) => t.category_name !== "GT").map((t) => [t.pair, t.left.role]));
    for (const t of plansB[li + 56].main) if (side.has(t.pair)) assert.notEqual(t.left.role, side.get(t.pair));
  }
  // per setting, within lists 0-55 and over all 112: target left half of the time
  for (const plans of [plansB.slice(0, 56), plansB]) {
    for (const name of SETTINGS_B.slice(1)) {
      const ts = plans.flatMap((p) => p.main.filter((t) => t.category_name === name));
      assert.equal(ts.filter((t) => t.left.role === "target").length * 2, ts.length, name);
    }
  }
});

test("3b GT: after any number of lists, GT pairs differ by at most 1 in times shown; sides within 1", () => {
  const m = new Map(GT_B.map((n) => [`GT_${n}`, 0]));
  plansB.forEach((p, li) => {
    p.main.filter((t) => t.category_name === "GT").forEach((t) => m.set(t.pair, m.get(t.pair) + 1));
    const v = [...m.values()];
    assert.ok(Math.max(...v) - Math.min(...v) <= 1, `after list ${li}`);
  });
  for (const [id, c] of sideCounts(plansB)) if (id.startsWith("GT_")) assert.ok(Math.abs(c.L - c.R) <= 1 && c.L + c.R >= 12, id);
});

test("3b: same video both sides; other sound = MISMATCH[n] from the same folder; GT 39 <-> 49", () => {
  const byPair = new Map(plansB.flatMap((p) => p.main).map((t) => [t.pair, t]));
  assert.equal(byPair.size, 474);
  for (const name of SETTINGS_B) {
    for (const n of name === "GT" ? GT_B : MISMATCH_B.map((_, i) => i + 1)) {
      const { target, other } = sidesOf(byPair.get(`${name}_${n}`));
      assert.equal(target.video, `${B.video_base_url}${name}/${n}.mp4`);
      assert.equal(target.audio, null);
      assert.equal(other.video, `${B.video_base_url}${name}/${n}.mp4`);
      assert.equal(other.audio, `${B.video_base_url}${name}/${mismatchB(name, n)}.mp4`);
      if (name === "GT") assert.ok(mismatchB(name, n) >= 31, `GT_${n} uses a sound GT does not have`);
      assert.notEqual(mismatchB(name, n), n);
    }
  }
  assert.equal(sidesOf(byPair.get("GT_39")).other.audio, `${B.video_base_url}GT/49.mp4`);
  assert.equal(sidesOf(byPair.get("LSM_G_39")).other.audio, `${B.video_base_url}LSM_G/21.mp4`);
  assert.ok(B.video_base_url.endsWith("/matching/"));
  assert.deepEqual([...MISMATCH_B].sort((a, b) => a - b), Array.from({ length: 56 }, (_, i) => i + 1));
});

test("3b test version: 9 pairs per list, one per setting, no errors", () => {
  const T = loadStudy("study3b_separate_test.js");
  assert.deepEqual(StudyPlan.validateStudy(T).errors, []);
  assert.equal(T.pairs.length, 474);
  T.lists.forEach((_, li) => {
    const plan = StudyPlan.buildPlan(T, li, identity);
    assert.deepEqual(plan.main.map((t) => t.category_name), SETTINGS_B);
    const gt = plan.main[0].pair;
    assert.ok(Number(gt.split("_")[1]) >= 31, gt);
    assert.equal(new Set(plan.main.map((t) => t.pair.split("_").pop())).size, 9);
  });
});

test("shuffling changes the order but not the sides", () => {
  for (const s of [A, B]) {
    const plain = StudyPlan.buildPlan(s, 0, identity).main;
    const shuffled = StudyPlan.buildPlan(s, 0, reverse).main;
    assert.deepEqual(shuffled.map((t) => t.pair), plain.map((t) => t.pair).reverse());
    assert.deepEqual(shuffled.map((t) => t.position), Array.from({ length: plain.length }, (_, i) => i + 1));
    const side = new Map(plain.map((t) => [t.pair, t.left.role]));
    for (const t of shuffled) assert.equal(t.left.role, side.get(t.pair));
  }
});

test("allVideos lists each file once (3a: 20 files; 3b: 8 folders x 56 + GT 26)", () => {
  assert.equal(StudyPlan.allVideos(A).length, 20);
  assert.equal(StudyPlan.allVideos(B).length, 474);
});

test("validation catches broken pair configs", () => {
  const broken = (change, base = A) => {
    const s = copy(base);
    change(s);
    return StudyPlan.validateStudy(s).errors.join("\n");
  };
  assert.match(broken((s) => { s.playback = "both"; }), /"playback"/);
  assert.match(broken((s) => { s.answers = ["left", "right"]; }), /3 answers/);
  assert.match(broken((s) => { s.lists = [[1, 1]]; }), /list 0/);
  assert.match(broken((s) => { delete s.pairs[3].other.video; }), /unguided_nidal_3: "other.video" is missing/);
  assert.match(broken((s) => { s.pairs[5].id = "unguided_kieks_7"; }), /used twice/);
  assert.match(broken((s) => { s.lists[3][0] = "GT_1"; }, B), /list 3: "GT_1" must be/);
  assert.match(broken((s) => { s.lists[3][0] = "GT_99:L"; }, B), /list 3: pair "GT_99" is not in "pairs"/);
  assert.match(broken((s) => { s.lists[3][1] = s.lists[3][0]; }, B), /list 3 has pair .* twice/);
  assert.match(broken((s) => { s.lists[3] = [1, 2]; }, B), /list 3 must list trials/);
  assert.match(broken((s) => { s.order = "shuffle_within_block"; }), /"order"/);
  assert.match(broken((s) => { s.pairs[12].category = 1; }), /two different codes/);
  assert.match(broken((s) => { s.pairs[0].category = "1"; }), /whole number/);
});

test("unbalanced trial lists give warnings", () => {
  const s = copy(B);
  s.lists[0] = s.lists[0].map((x) => x.replace(/:R$/, ":L"));
  assert.match(StudyPlan.validateStudy(s).warnings.join("\n"), /do not have the target on each side equally often/);
  s.lists.pop();
  assert.match(StudyPlan.validateStudy(s).warnings.join("\n"), /category LSM_G: .* 5 to 6 times/);
});

test("odd number of pairs in a category gives a balance warning", () => {
  const s = copy(A);
  s.pairs = s.pairs.filter((p) => p.id !== "side16_wayne_5");
  assert.match(StudyPlan.validateStudy(s).warnings.join("\n"), /category side16: 9 pairs/);
});
