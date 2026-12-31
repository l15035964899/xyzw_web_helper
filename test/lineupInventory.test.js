import assert from "node:assert/strict";
import test from "node:test";
import {
  createArtifactPlan,
  createPearlSkillPlan,
  createPreview,
} from "../src/utils/lineup/lineupPlanner.js";
import {
  buildRestoreTarget,
  collectStateMismatches,
  normalizeRoleInfo,
  normalizeTargetPreset,
} from "../src/utils/lineup/lineupSnapshot.js";

function equipment() {
  return Object.fromEntries(
    [1, 2, 3, 4].map((part) => [
      String(part),
      {
        curQuenchId: 0,
        quenchTimes: 0,
        quenchTimes2: 0,
        quenches: {},
        quenches2: {},
      },
    ]),
  );
}

function hero(id, { artifactId = -1, pearlId = 0, skillId = 0 } = {}) {
  return {
    heroId: id,
    id,
    level: 1,
    order: 0,
    artifactId,
    pearlId,
    pearlSkillId: skillId,
    trumpId: 0,
    useSkin: 0,
    battleTeamSlot: -1,
    appendSkill: [],
    equipment: equipment(),
  };
}

function role(heroes, { items = {}, pearlMap = {}, storage = {} } = {}) {
  return normalizeRoleInfo({
    roleId: 42,
    heroes: Object.fromEntries(
      heroes.map((item) => [String(item.heroId), item]),
    ),
    items,
    pearlMap,
    pearlSkillStorage: storage,
  });
}

function target(heroes) {
  return normalizeTargetPreset({
    schemaVersion: 1,
    name: "数量测试",
    roleId: 42,
    teamId: 1,
    formation: {
      roleId: 42,
      presetTeamId: 1,
      battleTeam: Object.fromEntries(
        heroes.map((item, index) => [index, item.id]),
      ),
      heroes: Object.fromEntries(heroes.map((item) => [item.id, item])),
      legionResearch: {},
      enchantMap: {},
    },
  });
}

test("target presets allow repeated fish-spirit types but keep physical pearls exclusive", () => {
  const repeated = target([
    hero("102", { artifactId: 13015, pearlId: 1, skillId: 1033007 }),
    hero("110", { artifactId: 13015, pearlId: 2, skillId: 1033007 }),
  ]);
  assert.equal(repeated.formation.heroes["102"].artifactId, 13015);
  assert.equal(repeated.formation.heroes["110"].artifactId, 13015);
  assert.throws(
    () =>
      target([
        hero("102", { artifactId: 13015, pearlId: 1 }),
        hero("110", { artifactId: 13025, pearlId: 1 }),
      ]),
    /重复使用同一枚鱼珠 1/,
  );
});

test("artifact plan loads two copies of one type from bag quantity", () => {
  const before = role([hero("102"), hero("110")], {
    items: { 13015: { itemId: 13015, quantity: 2 } },
  });
  const plan = createArtifactPlan(
    before,
    target([
      hero("102", { artifactId: 13015 }),
      hero("110", { artifactId: 13015 }),
    ]),
  );
  assert.deepEqual(
    plan.map((entry) => [entry.cmd, entry.params.heroId, entry.params.itemId]),
    [
      ["artifact_load", 102, 13015],
      ["artifact_load", 110, 13015],
    ],
  );
});

test("artifact plan keeps an existing holder and loads only the second copy", () => {
  const before = role([hero("102", { artifactId: 13015 }), hero("110")], {
    items: { 13015: { itemId: 13015, quantity: 1 } },
  });
  const plan = createArtifactPlan(
    before,
    target([
      hero("102", { artifactId: 13015 }),
      hero("110", { artifactId: 13015 }),
    ]),
  );
  assert.deepEqual(
    plan.map((entry) => [entry.cmd, entry.params.heroId]),
    [["artifact_load", 110]],
  );
});

test("artifact plan reports a real shortage before producing writes", () => {
  const before = role([hero("102", { artifactId: 13015 }), hero("110")]);
  assert.throws(
    () =>
      createArtifactPlan(
        before,
        target([
          hero("102", { artifactId: 13015 }),
          hero("110", { artifactId: 13015 }),
        ]),
      ),
    /鱼灵 13015 数量不足：目标需要 2 份，账号共有 1 份/,
  );
});

test("artifact plan reclaims an unprotected donor only when bag stock is short", () => {
  const before = role([
    hero("102", { artifactId: 13015 }),
    hero("110"),
    hero("200", { artifactId: 13015 }),
  ]);
  const desired = target([
    hero("102", { artifactId: 13015 }),
    hero("110", { artifactId: 13015 }),
  ]);
  const plan = createArtifactPlan(before, desired);
  assert.deepEqual(
    plan.map((entry) => [entry.cmd, entry.params.heroId]),
    [
      ["artifact_unload", 200],
      ["artifact_load", 110],
    ],
  );
  assert.throws(
    () => createArtifactPlan(before, desired, { protectedHeroIds: ["200"] }),
    /剩余副本受英雄 200 保护/,
  );
});

test("pearl plan uses two stored copies for two physical pearls", () => {
  const before = role(
    [hero("102", { pearlId: 1 }), hero("110", { pearlId: 2 })],
    {
      pearlMap: { 1: { skillId: 0 }, 2: { skillId: 0 } },
      storage: { 1033007: 2 },
    },
  );
  const plan = createPearlSkillPlan(
    before,
    target([
      hero("102", { artifactId: 13015, pearlId: 1, skillId: 1033007 }),
      hero("110", { artifactId: 13015, pearlId: 2, skillId: 1033007 }),
    ]),
  );
  assert.deepEqual(
    plan.map((entry) => [
      entry.cmd,
      entry.params.pearlId,
      entry.params.skillId,
    ]),
    [
      ["pearl_replaceskill", 1, 1033007],
      ["pearl_replaceskill", 2, 1033007],
    ],
  );
});

test("pearl plan counts mounted and stored copies but never invents a third", () => {
  const before = role(
    [hero("102", { pearlId: 1 }), hero("110", { pearlId: 2 })],
    {
      pearlMap: { 1: { skillId: 1033007 }, 2: { skillId: 0 } },
      storage: { 1033007: 1 },
    },
  );
  const desired = target([
    hero("102", { artifactId: 13015, pearlId: 1, skillId: 1033007 }),
    hero("110", { artifactId: 13015, pearlId: 2, skillId: 1033007 }),
  ]);
  const plan = createPearlSkillPlan(before, desired);
  assert.deepEqual(
    plan.map((entry) => [entry.cmd, entry.params.pearlId]),
    [["pearl_replaceskill", 2]],
  );

  before.pearlSkillStorage = {};
  assert.throws(
    () => createPearlSkillPlan(before, desired),
    /数量不足：目标需要 2 枚，账号共有 1 枚/,
  );
});

test("pearl replacement returns the displaced skill for the next target", () => {
  const wanted = 1033007;
  const displaced = 1033008;
  const before = role(
    [hero("102", { pearlId: 1 }), hero("110", { pearlId: 2 })],
    {
      pearlMap: {
        1: { skillId: displaced },
        2: { skillId: 0 },
      },
      storage: { [wanted]: 1 },
    },
  );
  const plan = createPearlSkillPlan(
    before,
    target([
      hero("102", { artifactId: 13015, pearlId: 1, skillId: wanted }),
      hero("110", { artifactId: 13015, pearlId: 2, skillId: displaced }),
    ]),
  );
  assert.deepEqual(
    plan.map((entry) => [entry.params.pearlId, entry.params.skillId]),
    [
      [1, wanted],
      [2, displaced],
    ],
  );
});

test("snapshot normalization and restore verification include both inventory ledgers", () => {
  const before = role(
    [hero("102", { artifactId: 13015, pearlId: 1, skillId: 1033007 })],
    {
      items: { 13015: { itemId: 13015, quantity: 8 } },
      pearlMap: { 1: { skillId: 1033007 } },
      storage: { 1033007: 1, 1033008: 0 },
    },
  );
  assert.deepEqual(before.artifactInventory, { 13015: 8 });
  assert.deepEqual(before.pearlSkillStorage, { 1033007: 1 });
  const restore = buildRestoreTarget(before);
  assert.deepEqual(restore.formation.artifactInventory, { 13015: 8 });
  assert.deepEqual(restore.formation.pearlSkillStorage, { 1033007: 1 });

  const changed = structuredClone(before);
  changed.artifactInventory[13015] = 7;
  changed.pearlSkillStorage[1033007] = 2;
  const fields = collectStateMismatches(changed, restore).map(
    (entry) => entry.field,
  );
  assert(fields.includes("artifactInventory.13015"));
  assert(fields.includes("pearlSkillStorage.1033007"));
});

test("preview hash changes when either inventory ledger changes", () => {
  const before = role([
    hero("102", { artifactId: 13015 }),
    hero("110", { artifactId: 13015 }),
  ]);
  const desired = target([
    hero("102", { artifactId: 13015 }),
    hero("110", { artifactId: 13015 }),
  ]);
  const initial = createPreview(before, desired).planHash;
  before.artifactInventory[13015] = 1;
  const artifactChanged = createPreview(before, desired).planHash;
  assert.notEqual(artifactChanged, initial);
  before.pearlSkillStorage[1033007] = 1;
  assert.notEqual(createPreview(before, desired).planHash, artifactChanged);
});
