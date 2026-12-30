import assert from "node:assert/strict";
import test from "node:test";
import { createPreview } from "../render-backend/lib/lineupPlanner.js";
import {
  buildSwapPlan,
  compareAnchors,
  extractAnchors,
  solveAssignment,
} from "../render-backend/lib/lineupPolicy.js";
import { normalizeTargetPreset } from "../render-backend/lib/lineupSnapshot.js";
import { buildFullLineupPreset } from "../src/utils/lineupPreset.js";

function hero(id, redAnchor = null, times = [0, 0, 0, 0]) {
  const equipment = Object.fromEntries(
    [1, 2, 3, 4].map((part) => [
      String(part),
      {
        curQuenchId: 0,
        quenchTimes: times[part - 1],
        quenches: {},
        quenches2: {},
      },
    ]),
  );
  if (redAnchor) {
    const [part, slot, attrId, attrNum] = redAnchor;
    equipment[String(part)].quenches[slot] = { colorId: 6, attrId, attrNum };
  }
  return {
    heroId: Number(id),
    level: 6000,
    order: 19,
    artifactId: -1,
    pearlId: 0,
    pearlSkillId: 0,
    trumpId: 0,
    useSkin: 0,
    battleTeamSlot: -1,
    appendSkill: [],
    equipment,
  };
}

test("anchor extraction matches luoluo snapshot encoding", () => {
  const raw = hero("108", [1, 3, 6, 90], [11247, 0, 0, 0]);
  raw.equipment[1].quenches2[2] = { colorId: 5, attrId: 2, attrNum: 50 };
  assert.deepEqual(extractAnchors(raw), {
    times: [11247, 0, 0, 0],
    red: { "1-1-3": "6:90" },
    orange: { "1-2-2": "2:50" },
  });
});

test("comparator prioritises exact red anchors and reports time delta", () => {
  const target = {
    times: [1000, 1000, 1000, 1000],
    red: { "1-1-3": "6:90" },
    orange: {},
  };
  const exact = compareAnchors(target, structuredClone(target));
  assert.equal(exact.redHits, 1);
  assert.equal(exact.redSame, true);
  assert.equal(exact.timePenalty, 0);
  const weak = structuredClone(target);
  weak.red["1-1-3"] = "6:89";
  weak.times[1] = 1200;
  const partial = compareAnchors(target, weak);
  assert.equal(partial.redHits, 0);
  assert.equal(partial.redSame, false);
  assert.equal(partial.boundedPositiveDeltas > 0, true);
});

test("global assignment never reuses a bundle and emits the captured swap order", () => {
  const templates = {
    108: extractAnchors(hero("0", [1, 1, 6, 90])),
    112: extractAnchors(hero("0", [2, 1, 8, 80])),
    113: extractAnchors(hero("0", [3, 1, 9, 70])),
    119: extractAnchors(hero("0", [4, 1, 10, 60])),
    120: extractAnchors(hero("0", [1, 2, 11, 50])),
  };
  const bundles = Object.fromEntries(
    Object.entries(templates).map(([id, a]) => [id, a]),
  );
  const solved = solveAssignment({ templates, bundles });
  for (const [id, bundle] of Object.entries(solved.assignment))
    assert.equal(bundle, id);
  const currentOwners = {
    105: "105",
    106: "106",
    108: "108",
    111: "111",
    112: "112",
    113: "113",
    119: "119",
    120: "120",
  };
  const desired = {
    108: "111",
    112: "105",
    113: "113",
    119: "106",
    120: "119",
  };
  const plan = buildSwapPlan({ currentOwners, desiredAssignment: desired });
  assert.deepEqual(
    plan.swaps.map((s) => [s.heroId, s.targetHeroId]),
    [
      [108, 111],
      [112, 105],
      [119, 106],
      [120, 106],
    ],
  );
});

test("planner produces a read-only full plan", () => {
  const role = {
    roleId: 9,
    power: 100,
    gold: 1,
    diamond: 1,
    lordWeaponId: 8,
    lordWeapon: { 8: { level: 136 } },
    pet: { petId: 604, petUId: "p1", petActiveSkillId: 1 },
    battleTeam: { 0: { heroId: 108 } },
    heroes: {
      108: hero("108", [1, 1, 6, 90], [1000, 0, 0, 0]),
      111: hero("111", [1, 1, 6, 90], [1000, 0, 0, 0]),
    },
    legionResearch: { 401: 1 },
    pearlMap: {},
    pearlSkillStorage: {},
    enchantMap: {},
  };
  role.heroes[108].battleTeamSlot = 0;
  for (const h of Object.values(role.heroes)) {
    h.heroId = Number(h.heroId);
  }
  const target = {
    schemaVersion: 1,
    name: "target",
    roleId: 9,
    formation: {
      roleId: 9,
      power: 100,
      lordWeaponId: 8,
      petUId: "p1",
      petId: 604,
      battleTeam: { 0: "108" },
      heroes: {
        108: {
          id: "108",
          level: 6000,
          order: 19,
          artifactId: -1,
          pearlId: 0,
          pearlSkillId: 0,
          trumpId: 0,
          useSkin: 0,
          equipment: structuredClone(role.heroes[108].equipment),
          equipmentAnchors: extractAnchors(role.heroes[108]),
          appendSkill: [],
        },
      },
      legionResearch: { 401: 1 },
      enchantMap: {},
    },
  };
  const preview = createPreview(role, target, {});
  assert.equal(preview.mode, "read_only");
  assert.equal(preview.assignment[108], "108");
  assert.equal(
    preview.actions.some((a) => a.cmd === "hero_exchange"),
    false,
  );
});

test("NAS saved lineup can be exported as a complete luoluo target preset", () => {
  const role = {
    roleId: 9,
    power: 100,
    lordWeaponId: 8,
    lordWeapon: { 8: { level: 136 } },
    pet: { petUId: "532-1dL", petId: 503, petLevel: 0 },
    heroes: {
      108: {
        heroId: 108,
        level: 6000,
        order: 19,
        artifactId: 1101,
        pearlId: 2101,
        pearlSkillId: 3101,
        trumpId: 360,
        useSkin: 11906,
        equipment: hero("108", [1, 1, 6, 90], [11247, 0, 0, 0]).equipment,
        appendSkill: [],
      },
    },
    pearlMap: { 2101: { skillId: 3101 } },
    legionResearch: { 401: 2 },
    enchantMap: {},
  };
  const preset = buildFullLineupPreset({
    id: "saved-1",
    name: "保存的完整预设",
    role,
    teamId: 2,
    teamInfo: { 0: { heroId: 108 } },
    editingHeroes: [{ position: 0, heroId: 108 }],
    weaponId: 8,
  });
  const normalized = normalizeTargetPreset({ presets: [preset] });
  assert.equal(normalized.name, "保存的完整预设");
  assert.equal(normalized.teamId, 2);
  assert.deepEqual(normalized.formation.battleTeam, { 0: "108" });
  assert.deepEqual(normalized.formation.heroes["108"].equipmentAnchors.red, {
    "1-1-1": "6:90",
  });
  assert.equal(normalized.formation.heroes["108"].pearlSkillId, 3101);
});

test("target preset allows multiple heroes to carry the same pearl skill", () => {
  const first = hero("108");
  const second = hero("112");
  Object.assign(first, {
    artifactId: 1101,
    pearlId: 101,
    pearlSkillId: 1033008,
  });
  Object.assign(second, {
    artifactId: 1102,
    pearlId: 102,
    pearlSkillId: 1033008,
  });
  const normalized = normalizeTargetPreset({
    schemaVersion: 1,
    name: "重复鱼珠技能",
    roleId: 9,
    teamId: 1,
    formation: {
      roleId: 9,
      presetTeamId: 1,
      power: 0,
      lordWeaponId: 8,
      petUId: "",
      petId: 0,
      petLevel: 0,
      toyLevel: 0,
      battleTeam: { 0: "108", 1: "112" },
      heroes: { 108: first, 112: second },
      legionResearch: {},
      enchantMap: {},
    },
  });
  assert.equal(normalized.formation.heroes["108"].pearlSkillId, 1033008);
  assert.equal(normalized.formation.heroes["112"].pearlSkillId, 1033008);
});
