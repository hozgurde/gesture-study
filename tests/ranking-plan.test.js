// Run from the repo root:  node --test
// Checks the "video_ranking" rules in js/study-plan.js against the real Study 2 config.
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
const S2 = loadStudy("study2_compare.js");
const identity = (a) => a.slice();
const reverse = (a) => a.slice().reverse();

test("study2_compare has no errors", () => {
  const { errors, warnings } = StudyPlan.validateStudy(S2);
  assert.deepEqual(errors, []);
  for (const w of warnings) assert.match(w, /placeholder|datapipe_id" is empty|no consent screen/);
});

test("20 settings per participant, each with its 3 versions, no practice", () => {
  S2.lists.forEach((_, li) => {
    const plan = StudyPlan.buildPlan(S2, li, identity);
    assert.equal(plan.practice.length, 0);
    assert.equal(plan.main.length, 20);
    for (const t of plan.main) {
      const g = S2.groups.find((x) => x.id === t.group);
      assert.deepEqual(t.versions.slice().sort(), g.versions.slice().sort());
      assert.deepEqual(t.srcs, t.versions.map((v) => `${S2.video_base_url}${t.setting}_${v}.mp4`));
    }
    assert.equal(new Set(plan.main.map((t) => t.group + "/" + t.setting)).size, 20);
  });
});

test("setting i on list k uses order (i + k) mod 3", () => {
  const plan = StudyPlan.buildPlan(S2, 1, identity); // fixed order = config order
  const dw = plan.main.filter((t) => t.group === "dw");
  assert.deepEqual(dw[0].versions, ["dw3", "dw5", "dw1"]); // i=0, k=1 -> [2,3,1]
  assert.deepEqual(dw[1].versions, ["dw5", "dw1", "dw3"]); // i=1, k=1 -> [3,1,2]
  assert.deepEqual(dw[2].versions, ["dw1", "dw3", "dw5"]); // i=2, k=1 -> [1,2,3]
});

test("across the 3 lists, every setting shows each version in each position exactly once", () => {
  const seen = new Map();
  S2.lists.forEach((_, li) => {
    for (const t of StudyPlan.buildPlan(S2, li, identity).main) {
      t.versions.forEach((v, pos) => {
        const key = `${t.group}/${t.setting}/${v}`;
        seen.set(key, (seen.get(key) || []).concat(pos));
      });
    }
  });
  assert.equal(seen.size, 60);
  for (const [key, positions] of seen) assert.deepEqual(positions.slice().sort(), [0, 1, 2], key);
});

test("within one participant, each version sits in each position 3 or 4 times (10 settings per group)", () => {
  const plan = StudyPlan.buildPlan(S2, 2, identity);
  for (const g of S2.groups) {
    for (const v of g.versions) {
      for (let pos = 0; pos < 3; pos++) {
        const c = plan.main.filter((t) => t.group === g.id && t.versions[pos] === v).length;
        assert.ok(c === 3 || c === 4, `${v} at position ${pos + 1}: ${c}`);
      }
    }
  }
});

test("shuffle_all shuffles the settings but not the positions", () => {
  const plain = StudyPlan.buildPlan(S2, 0, identity);
  const shuffled = StudyPlan.buildPlan(S2, 0, reverse);
  assert.deepEqual(shuffled.main.map((t) => t.group + t.setting), plain.main.map((t) => t.group + t.setting).reverse());
  assert.deepEqual(shuffled.main.map((t) => t.position), Array.from({ length: 20 }, (_, i) => i + 1));
  const byKey = new Map(plain.main.map((t) => [t.group + t.setting, t.versions.join()]));
  for (const t of shuffled.main) assert.equal(t.versions.join(), byKey.get(t.group + t.setting));
});

test("allVideos lists 60 files, including sophie_3 side files", () => {
  const urls = StudyPlan.allVideos(S2).map((v) => v.url.split("/").pop());
  assert.equal(urls.length, 60);
  assert.ok(urls.includes("sophie_3_side16.mp4") && urls.includes("wayne_5_dw5.mp4"));
});

test("validation catches broken ranking configs", () => {
  const broken = (change) => {
    const s = copy(S2);
    change(s);
    return StudyPlan.validateStudy(s).errors.join("\n");
  };
  assert.match(broken((s) => { s.video_file = "{setting}.mp4"; }), /\{version\}/);
  assert.match(broken((s) => { s.groups[1].versions = ["side1", "side4"]; }), /same number of versions/);
  assert.match(broken((s) => { s.groups[0].settings.push("kieks_7"); }), /appears twice/);
  assert.match(broken((s) => { s.lists[0] = [1, 1, 2]; }), /list 0/);
  assert.match(broken((s) => { s.rankings[1].id = "naturalness"; }), /used twice/);
  assert.match(broken((s) => { delete s.rankings[0].prompt; }), /"prompt" is missing/);
});
