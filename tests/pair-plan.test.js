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

test("3a and 3b have no errors", () => {
  for (const s of [A, B]) {
    const { errors, warnings } = StudyPlan.validateStudy(s);
    assert.deepEqual(errors, []);
    for (const w of warnings) assert.match(w, /placeholder|datapipe_id" is empty|no consent screen/);
  }
});

test("each participant: 30 trials, target on the left in exactly 15", () => {
  for (const s of [A, B]) {
    s.lists.forEach((_, li) => {
      const plan = StudyPlan.buildPlan(s, li, identity);
      assert.equal(plan.practice.length, 0);
      assert.equal(plan.main.length, 30);
      assert.equal(plan.main.filter((t) => t.left.role === "target").length, 15);
      for (const t of plan.main) assert.notEqual(t.left.role, t.right.role);
    });
  }
});

test("across the 2 lists, every pair is shown both ways round", () => {
  for (const s of [A, B]) {
    const sides = new Map();
    s.lists.forEach((_, li) => {
      for (const t of StudyPlan.buildPlan(s, li, identity).main) {
        sides.set(t.pair, (sides.get(t.pair) || []).concat(t.left.role));
      }
    });
    assert.equal(sides.size, 30);
    for (const [pair, roles] of sides) assert.deepEqual(roles.slice().sort(), ["other", "target"], pair);
  }
});

test("pair i on list k: target left when (i + k) is even", () => {
  const l0 = StudyPlan.buildPlan(A, 0, identity).main;
  const l1 = StudyPlan.buildPlan(A, 1, identity).main;
  assert.equal(l0[0].left.role, "target");
  assert.equal(l0[1].left.role, "other");
  assert.equal(l1[0].left.role, "other");
  assert.equal(l1[1].left.role, "target");
});

test("3a test files: target kyle_x_A, other kyle_(x+1)_B with no audio file; 30 -> 1", () => {
  const byPair = new Map(StudyPlan.buildPlan(A, 0, identity).main.map((t) => [t.pair, t]));
  const sides = (t) => ({ target: t.left.role === "target" ? t.left : t.right, other: t.left.role === "other" ? t.left : t.right });
  const t1 = sides(byPair.get("k_1"));
  assert.equal(file(t1.target.video), "kyle_1_A.mp4");
  assert.equal(file(t1.other.video), "kyle_2_B.mp4");
  assert.equal(t1.other.audio, null);
  const t30 = sides(byPair.get("k_30"));
  assert.equal(file(t30.other.video), "kyle_1_B.mp4");
});

test("3b test files: same video both sides, other audio = kyle_(x+1)_A; 30 -> 1", () => {
  const byPair = new Map(StudyPlan.buildPlan(B, 1, identity).main.map((t) => [t.pair, t]));
  for (const [x, next] of [[1, 2], [17, 18], [30, 1]]) {
    const t = byPair.get(`k_${x}`);
    const target = t.left.role === "target" ? t.left : t.right;
    const other = t.left.role === "other" ? t.left : t.right;
    assert.equal(file(target.video), `kyle_${x}_A.mp4`);
    assert.equal(target.audio, null);
    assert.equal(file(other.video), `kyle_${x}_A.mp4`);
    assert.equal(file(other.audio), `kyle_${next}_A.mp4`);
  }
});

test("shuffling changes the order but not the sides", () => {
  const plain = StudyPlan.buildPlan(B, 0, identity).main;
  const shuffled = StudyPlan.buildPlan(B, 0, reverse).main;
  assert.deepEqual(shuffled.map((t) => t.pair), plain.map((t) => t.pair).reverse());
  assert.deepEqual(shuffled.map((t) => t.position), Array.from({ length: 30 }, (_, i) => i + 1));
  const side = new Map(plain.map((t) => [t.pair, t.left.role]));
  for (const t of shuffled) assert.equal(t.left.role, side.get(t.pair));
});

test("allVideos lists each file once (3a: 60 videos; 3b: 30 videos, audio files already among them)", () => {
  assert.equal(StudyPlan.allVideos(A).length, 60);
  assert.equal(StudyPlan.allVideos(B).length, 30);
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
  assert.match(broken((s) => { delete s.pairs[3].other.video; }), /k_4: "other.video" is missing/);
  assert.match(broken((s) => { s.pairs[5].id = "k_1"; }), /used twice/);
  assert.match(broken((s) => { s.order = "shuffle_within_block"; }), /"order"/);
});
