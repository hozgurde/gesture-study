// Run from the repo root:  node --test
// Checks the "video_pair" rules in js/study-plan.js against the real Study 3a / 3b configs.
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
const UTTERANCES_B = [1, 4, 7, 11, 14, 17, 21, 24, 27, 29]; // 3b: Kyle clips
const CATS_B = { unguided: 1, A: 2 };
const itemsOf = (s) => (s === B ? UTTERANCES_B : SETTINGS);
const catsOf = (s) => (s === B ? CATS_B : CATS);
const sidesOf = (t) => ({ target: t.left.role === "target" ? t.left : t.right, other: t.left.role === "other" ? t.left : t.right });

test("3a and 3b have no errors", () => {
  for (const s of [A, B]) {
    const { errors, warnings } = StudyPlan.validateStudy(s);
    assert.deepEqual(errors, []);
    for (const w of warnings) assert.match(w, /placeholder|datapipe_id" is empty|no consent screen/);
  }
});

test("20 trials: every item once per category, with category codes 1 = unguided, 2 = side16 (3a) / A (3b)", () => {
  for (const s of [A, B]) {
    const plan = StudyPlan.buildPlan(s, 0, identity);
    assert.equal(plan.practice.length, 0);
    assert.equal(plan.main.length, 20);
    for (const [name, code] of Object.entries(catsOf(s))) {
      const ts = plan.main.filter((t) => t.category_name === name);
      assert.equal(ts.length, 10, name);
      assert.ok(ts.every((t) => t.category === code), name);
      assert.deepEqual(ts.map((t) => t.pair).sort(), itemsOf(s).map((x) => `${name}_${x}`).sort());
    }
  }
});

test("each participant: target on the left in 5 of 10 trials of each category", () => {
  for (const s of [A, B]) {
    s.lists.forEach((_, li) => {
      const plan = StudyPlan.buildPlan(s, li, reverse);
      for (const name of Object.keys(catsOf(s))) {
        const ts = plan.main.filter((t) => t.category_name === name);
        assert.equal(ts.filter((t) => t.left.role === "target").length, 5, `${s.id} list ${li} ${name}`);
      }
    });
  }
});

test("across the 2 lists, every pair is shown both ways round", () => {
  for (const s of [A, B]) {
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

test("3b: same video both sides; other sound = next utterance, same category; wraps", () => {
  const byPair = new Map(StudyPlan.buildPlan(B, 1, identity).main.map((t) => [t.pair, t]));
  UTTERANCES_B.forEach((x, i) => {
    const next = UTTERANCES_B[(i + 1) % UTTERANCES_B.length];
    for (const cat of Object.keys(CATS_B)) {
      const { target, other } = sidesOf(byPair.get(`${cat}_${x}`));
      assert.equal(file(target.video), `kyle_${x}_${cat}.mp4`);
      assert.equal(target.audio, null);
      assert.equal(file(other.video), `kyle_${x}_${cat}.mp4`);
      assert.equal(file(other.audio), `kyle_${next}_${cat}.mp4`);
    }
  });
  assert.equal(file(sidesOf(byPair.get("unguided_29")).other.audio), "kyle_1_unguided.mp4");
});

test("shuffling changes the order but not the sides", () => {
  const plain = StudyPlan.buildPlan(B, 0, identity).main;
  const shuffled = StudyPlan.buildPlan(B, 0, reverse).main;
  assert.deepEqual(shuffled.map((t) => t.pair), plain.map((t) => t.pair).reverse());
  assert.deepEqual(shuffled.map((t) => t.position), Array.from({ length: 20 }, (_, i) => i + 1));
  const side = new Map(plain.map((t) => [t.pair, t.left.role]));
  for (const t of shuffled) assert.equal(t.left.role, side.get(t.pair));
});

test("allVideos lists each file once (20 files: 10 items x 2 categories)", () => {
  assert.equal(StudyPlan.allVideos(A).length, 20);
  assert.equal(StudyPlan.allVideos(B).length, 20);
});

test("validation catches broken pair configs", () => {
  const broken = (change) => {
    const s = copy(B);
    change(s);
    return StudyPlan.validateStudy(s).errors.join("\n");
  };
  assert.match(broken((s) => { s.playback = "both"; }), /"playback"/);
  assert.match(broken((s) => { s.answers = ["left", "right"]; }), /3 answers/);
  assert.match(broken((s) => { s.lists = [[1, 1]]; }), /list 0/);
  assert.match(broken((s) => { delete s.pairs[3].other.video; }), /unguided_11: "other.video" is missing/);
  assert.match(broken((s) => { s.pairs[5].id = "unguided_1"; }), /used twice/);
  assert.match(broken((s) => { s.order = "shuffle_within_block"; }), /"order"/);
  assert.match(broken((s) => { s.pairs[12].category = 1; }), /two different codes/);
  assert.match(broken((s) => { s.pairs[0].category = "1"; }), /whole number/);
});

test("odd number of pairs in a category gives a balance warning", () => {
  const s = copy(A);
  s.pairs = s.pairs.filter((p) => p.id !== "side16_wayne_5");
  assert.match(StudyPlan.validateStudy(s).warnings.join("\n"), /category side16: 9 pairs/);
});
