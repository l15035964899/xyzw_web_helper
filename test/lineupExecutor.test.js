import assert from "node:assert/strict";
import test from "node:test";
import {
  LEGION_TECH_MAX_LEVEL,
  LEGION_TECH_RESET_TYPE_MAP,
} from "../src/utils/HeroList.js";
import {
  LineupExecutor,
  LineupRunStore,
} from "../src/utils/lineup/lineupExecutor.js";
import { createPearlSkillPlan } from "../src/utils/lineup/lineupPlanner.js";
import {
  buildRestoreTarget,
  collectStateMismatches,
  normalizeRoleInfo,
} from "../src/utils/lineup/lineupSnapshot.js";

function equipmentFor(mark, { face = 0, flipped = false } = {}) {
  const base = {};
  for (let part = 1; part <= 4; part += 1) {
    base[part] = {
      curQuenchId: 0,
      quenchTimes: part * 1000 + mark,
      quenchTimes2: part * 500 + mark,
      quenches: {
        1: { colorId: 6, attrId: part, attrNum: 100 + mark },
        2: { colorId: 4, attrId: 12, attrNum: 20 + part },
      },
      quenches2: {
        1: { colorId: 5, attrId: 20 + part, attrNum: 50 + mark },
      },
    };
  }
  base[1].curQuenchId = face;
  if (flipped) {
    for (let part = 1; part <= 4; part += 1) {
      const item = base[part];
      [item.quenchTimes, item.quenchTimes2] = [
        item.quenchTimes2,
        item.quenchTimes,
      ];
      [item.quenches, item.quenches2] = [item.quenches2, item.quenches];
      item.curQuenchId = face;
    }
  }
  return base;
}

function hero({
  id,
  mark,
  level = 6000,
  slot = -1,
  artifactId = -1,
  pearlId = 0,
  pearlSkillId = 0,
  skin = 11906,
  trumpId = 0,
  equipment,
}) {
  return {
    heroId: id,
    id,
    level,
    order: 19,
    power: 1000 + mark,
    battleTeamSlot: slot,
    artifactId,
    pearlId,
    pearlSkillId,
    trumpId,
    trumpId2: trumpId,
    transTrumpId: 0,
    curTrump: trumpId,
    useSkin: skin,
    appendSkill: [],
    equipment: equipment || equipmentFor(mark),
  };
}

function buildFixture() {
  // Target bundles A..E are identified by distinct red/orange equipment anchors.
  const symmetricB = equipmentFor(12);
  for (const item of Object.values(symmetricB)) {
    item.quenches2 = structuredClone(item.quenches);
  }
  const flippedB = structuredClone(symmetricB);
  for (const item of Object.values(flippedB)) {
    [item.quenchTimes, item.quenchTimes2] = [
      item.quenchTimes2,
      item.quenchTimes,
    ];
    [item.quenches, item.quenches2] = [item.quenches2, item.quenches];
    item.curQuenchId = 1;
  }
  const equipment = {
    A: equipmentFor(11),
    B: symmetricB,
    C: equipmentFor(13),
    D: equipmentFor(14),
    E: equipmentFor(15),
  };
  equipment.A = equipmentFor(11, { face: 0, flipped: false });
  const flippedA = equipmentFor(11, { face: 1, flipped: true });

  const targetHeroes = {
    108: hero({
      id: 108,
      mark: 11,
      slot: 1,
      equipment: equipment.A,
      artifactId: 1101,
      pearlId: 2101,
      pearlSkillId: 3101,
      skin: 11906,
      trumpId: 360,
    }),
    112: hero({
      id: 112,
      mark: 12,
      slot: 2,
      equipment: equipment.B,
      artifactId: 1102,
      pearlId: 2102,
      pearlSkillId: 3102,
      skin: 11906,
      trumpId: 420,
    }),
    113: hero({
      id: 113,
      mark: 13,
      slot: 3,
      equipment: equipment.C,
      artifactId: 1103,
      pearlId: 2103,
      pearlSkillId: 3103,
      skin: 11906,
      trumpId: 60,
    }),
    119: hero({
      id: 119,
      mark: 14,
      slot: 4,
      equipment: equipment.D,
      artifactId: 1104,
      pearlId: 2104,
      pearlSkillId: 3104,
      skin: 11906,
      trumpId: 120,
    }),
    120: hero({
      id: 120,
      mark: 15,
      slot: 0,
      equipment: equipment.E,
      artifactId: 1105,
      pearlId: 2105,
      pearlSkillId: 0,
      skin: 11906,
      trumpId: 180,
    }),
  };

  const currentHeroes = {
    // Filler identities currently holding target artifacts/pearls, as in the capture.
    108: hero({
      id: 108,
      mark: 31,
      level: 100,
      equipment: equipmentFor(31),
      artifactId: 1101,
      pearlId: 2101,
      pearlSkillId: 3991,
    }),
    112: hero({
      id: 112,
      mark: 32,
      level: 100,
      equipment: equipmentFor(32),
      artifactId: 1102,
      pearlId: 2102,
      pearlSkillId: 3992,
    }),
    120: hero({
      id: 120,
      mark: 33,
      level: 100,
      equipment: equipmentFor(33),
      artifactId: 1104,
      pearlId: 2104,
      pearlSkillId: 0,
    }),
    107: hero({
      id: 107,
      mark: 34,
      level: 100,
      equipment: equipmentFor(34),
      artifactId: 1105,
      pearlId: 2105,
      pearlSkillId: 3101,
    }),
    // Target bundles currently on donor identities.
    111: hero({
      id: 111,
      mark: 11,
      slot: 3,
      equipment: flippedA,
      artifactId: 2101,
      pearlId: 2201,
      pearlSkillId: 0,
      skin: 3001,
      trumpId: 360,
    }),
    105: hero({
      id: 105,
      mark: 12,
      slot: 2,
      equipment: flippedB,
      artifactId: 2102,
      pearlId: 2202,
      pearlSkillId: 0,
      trumpId: 420,
    }),
    113: hero({
      id: 113,
      mark: 13,
      slot: 1,
      equipment: equipment.C,
      artifactId: 1103,
      pearlId: 2103,
      pearlSkillId: 3103,
      trumpId: 60,
    }),
    106: hero({
      id: 106,
      mark: 14,
      slot: 4,
      equipment: equipment.D,
      artifactId: 2104,
      pearlId: 2204,
      pearlSkillId: 0,
      trumpId: 120,
    }),
    119: hero({
      id: 119,
      mark: 15,
      slot: 0,
      equipment: equipment.E,
      artifactId: 2105,
      pearlId: 2205,
      pearlSkillId: 0,
      trumpId: 180,
    }),
  };

  const role = {
    roleId: 9,
    power: 0,
    gold: 100000,
    diamond: 100,
    lordWeaponId: 9,
    lordWeapon: {
      8: { level: 136 },
      9: { level: 150 },
    },
    pet: { petUId: "514-jfs", petId: 604, petActiveSkillId: 0, petLevel: 0 },
    heroes: currentHeroes,
    battleTeam: {
      0: { heroId: 119 },
      1: { heroId: 113 },
      2: { heroId: 105 },
      3: { heroId: 111 },
      4: { heroId: 106 },
    },
    legionResearch: { 301: 3 },
    pearlMap: {
      2101: { skillId: 3991 },
      2102: { skillId: 3992 },
      2103: { skillId: 3103 },
      2104: { skillId: 0 },
      2105: { skillId: 3101 },
      2201: { skillId: 0 },
      2202: { skillId: 0 },
      2204: { skillId: 0 },
      2205: { skillId: 0 },
    },
    // The target needs two skills that are not mounted in the captured role;
    // they are separate copies waiting in the pearl inventory.
    pearlSkillStorage: { 3102: 1, 3104: 1 },
    enchantMap: {},
  };

  const target = {
    uid: "baseline",
    name: "基准目标",
    roleId: 9,
    formation: {
      roleId: 9,
      presetTeamId: 1,
      power: 0,
      lordWeaponId: 8,
      petUId: "532-1dL",
      petId: 503,
      petLevel: 0,
      toyLevel: 136,
      battleTeam: { 0: "120", 1: "108", 2: "112", 3: "113", 4: "119" },
      heroes: targetHeroes,
      legionResearch: { 401: 2, 402: 1 },
      enchantMap: {},
    },
  };
  return { role, target };
}

function buildRepeatedInventoryFixture() {
  const targetHeroes = {
    102: hero({
      id: 102,
      mark: 51,
      equipment: equipmentFor(51),
      artifactId: 13015,
      pearlId: 1,
      pearlSkillId: 1033007,
    }),
    110: hero({
      id: 110,
      mark: 52,
      equipment: equipmentFor(52),
      artifactId: 13015,
      pearlId: 2,
      pearlSkillId: 1033007,
    }),
  };
  const role = {
    roleId: 9,
    power: 0,
    lordWeaponId: 0,
    pet: { petUId: "", petId: 0, petActiveSkillId: 0, petLevel: 0 },
    heroes: {
      102: hero({
        id: 102,
        mark: 51,
        equipment: equipmentFor(51),
      }),
      110: hero({
        id: 110,
        mark: 52,
        equipment: equipmentFor(52),
      }),
    },
    battleTeam: {},
    items: {
      13015: { itemId: 13015, quantity: 2, ext: null },
    },
    pearlMap: {
      1: { skillId: 0 },
      2: { skillId: 0 },
    },
    pearlSkillStorage: { 1033007: 2 },
    legionResearch: {},
    enchantMap: {},
  };
  const target = {
    schemaVersion: 1,
    uid: "repeated-copies",
    name: "重复鱼灵与鱼珠",
    roleId: 9,
    teamId: 1,
    formation: {
      roleId: 9,
      presetTeamId: 1,
      power: 0,
      lordWeaponId: 0,
      petUId: "",
      petId: 0,
      petLevel: 0,
      toyLevel: 0,
      battleTeam: { 0: "102", 1: "110" },
      heroes: targetHeroes,
      legionResearch: {},
      enchantMap: {},
    },
  };
  return { role, target };
}

class FakeGameClient {
  constructor(role, { faults = [] } = {}) {
    const normalized = normalizeRoleInfo(role);
    this.state = structuredClone({
      ...normalized,
      lordWeaponId: role.lordWeaponId,
      lordWeapon: structuredClone(role.lordWeapon),
      pet: structuredClone(role.pet),
      pearlMap: structuredClone(role.pearlMap),
    });
    this.faults = faults.map((fault) => ({
      ...fault,
      remaining: fault.times ?? 1,
    }));
    this.calls = [];
    this.mutationCount = 0;
  }

  _syncSlots() {
    this.state.battleTeam = {};
    for (const hero of Object.values(this.state.heroes)) {
      if (
        Number.isInteger(hero.battleTeamSlot) &&
        hero.battleTeamSlot >= 0 &&
        hero.battleTeamSlot <= 4
      ) {
        this.state.battleTeam[hero.battleTeamSlot] = {
          heroId: Number(hero.id),
        };
      }
    }
  }

  _syncPearlSkills() {
    for (const hero of Object.values(this.state.heroes)) {
      const pearlId = Number(hero.pearlId) || 0;
      hero.pearlSkillId = pearlId
        ? Number(this.state.pearlMap[String(pearlId)]?.skillId) || 0
        : 0;
    }
  }

  _matchFault(cmd, params) {
    return this.faults.find(
      (fault) =>
        fault.remaining > 0 &&
        fault.cmd === cmd &&
        (!fault.match || fault.match(params)),
    );
  }

  async sendWithPromise(cmd, params = {}) {
    const call = { cmd, params: structuredClone(params) };
    this.calls.push(call);
    if (cmd === "role_getroleinfo") {
      const fault = this._matchFault(cmd, params);
      if (fault) {
        fault.remaining -= 1;
        throw new Error(fault.message || "请求超时");
      }
      return { role: structuredClone(this.state) };
    }
    const fault = this._matchFault(cmd, params);
    if (fault?.mode === "before") {
      fault.remaining -= 1;
      throw new Error(fault.message || "请求超时");
    }
    const response = this._apply(cmd, params);
    this.mutationCount += 1;
    if (fault?.mode === "after") {
      fault.remaining -= 1;
      throw new Error(fault.message || "请求超时");
    }
    return response;
  }

  _apply(cmd, params) {
    const s = this.state;
    const changeCount = (field, id, delta) => {
      if (!id) return;
      const key = String(id);
      const counts = s[field] || (s[field] = {});
      const next = (Number(counts[key]) || 0) + delta;
      if (next < 0) throw new Error(`${field}.${key} 可用数量不足`);
      if (next > 0) counts[key] = next;
      else delete counts[key];
    };
    if (cmd === "hero_exchange") {
      const a = String(params.heroId);
      const b = String(params.targetHeroId);
      const oldA = s.heroes[a];
      const oldB = s.heroes[b];
      const slotA = oldA.battleTeamSlot;
      const slotB = oldB.battleTeamSlot;
      s.heroes[a] = oldB;
      s.heroes[b] = oldA;
      s.heroes[a].id = a;
      s.heroes[b].id = b;
      s.heroes[a].battleTeamSlot = slotB;
      s.heroes[b].battleTeamSlot = slotA;
      this._syncSlots();
      this._syncPearlSkills();
      return { role: structuredClone(s) };
    }
    if (cmd === "hero_gointobattle") {
      const slot = Number(params.slot);
      const wanted = s.heroes[String(params.heroId)];
      if (!wanted) throw new Error("英雄不存在");
      const oldSlot = wanted.battleTeamSlot;
      const occupant = Object.values(s.heroes).find(
        (hero) => hero.id !== wanted.id && hero.battleTeamSlot === slot,
      );
      if (occupant) {
        occupant.battleTeamSlot = oldSlot >= 0 ? oldSlot : -1;
      }
      wanted.battleTeamSlot = slot;
      this._syncSlots();
      return {};
    }
    if (cmd === "hero_gobackbattle") {
      const slot = Number(params.slot);
      const occupant = Object.values(s.heroes).find(
        (hero) => hero.battleTeamSlot === slot,
      );
      if (occupant) occupant.battleTeamSlot = -1;
      this._syncSlots();
      return {};
    }
    if (cmd === "hero_useskin") {
      s.heroes[String(params.heroId)].useSkin = Number(params.skinId);
      return { role: structuredClone(s) };
    }
    if (cmd === "artifact_unload") {
      const hero = s.heroes[String(params.heroId)];
      const artifactId =
        Number(hero.artifactId) > 0 ? Number(hero.artifactId) : 0;
      changeCount("artifactInventory", artifactId, 1);
      hero.artifactId = -1;
      hero.pearlId = 0;
      hero.pearlSkillId = 0;
      return {};
    }
    if (cmd === "artifact_load") {
      if (params.targetHeroId !== -1)
        throw new Error("artifact_load 缺少 targetHeroId:-1");
      const hero = s.heroes[String(params.heroId)];
      changeCount("artifactInventory", Number(params.itemId), -1);
      hero.artifactId = Number(params.itemId);
      hero.pearlId = Number(params.pearlId) || 0;
      hero.pearlSkillId = hero.pearlId
        ? Number(s.pearlMap[String(hero.pearlId)]?.skillId) || 0
        : 0;
      return {};
    }
    if (cmd === "pearl_replaceskill") {
      const key = String(params.pearlId);
      const retSkillId = Number(s.pearlMap[key]?.skillId) || 0;
      changeCount("pearlSkillStorage", Number(params.skillId), -1);
      changeCount("pearlSkillStorage", retSkillId, 1);
      s.pearlMap[key] = {
        ...(s.pearlMap[key] || {}),
        skillId: Number(params.skillId),
      };
      this._syncPearlSkills();
      return { retSkillId, pearlMap: structuredClone(s.pearlMap) };
    }
    if (cmd === "pearl_exchangeskill") {
      const a = String(params.pearlId1);
      const b = String(params.pearlId2);
      const skillA = Number(s.pearlMap[a]?.skillId) || 0;
      const skillB = Number(s.pearlMap[b]?.skillId) || 0;
      s.pearlMap[a] = { ...(s.pearlMap[a] || {}), skillId: skillB };
      s.pearlMap[b] = { ...(s.pearlMap[b] || {}), skillId: skillA };
      this._syncPearlSkills();
      return { pearlMap: structuredClone(s.pearlMap) };
    }
    if (cmd === "pearl_unloadskill") {
      const key = String(params.pearlId);
      const retSkillId = Number(s.pearlMap[key]?.skillId) || 0;
      s.pearlMap[key] = { ...(s.pearlMap[key] || {}), skillId: 0 };
      changeCount("pearlSkillStorage", retSkillId, 1);
      this._syncPearlSkills();
      return { retSkillId };
    }
    if (cmd === "equipment_changequench") {
      const item =
        s.heroes[String(params.heroId)].equipment[String(params.part)];
      item.curQuenchId = item.curQuenchId ? 0 : 1;
      [item.quenchTimes, item.quenchTimes2] = [
        item.quenchTimes2,
        item.quenchTimes,
      ];
      [item.quenches, item.quenches2] = [item.quenches2, item.quenches];
      return {};
    }
    if (cmd === "legion_resetresearch") {
      for (const id of LEGION_TECH_RESET_TYPE_MAP[Number(params.type)] || []) {
        delete s.legionResearch[String(id)];
      }
      return { role: structuredClone(s) };
    }
    if (cmd === "legion_research") {
      const key = String(params.researchId);
      const current = Number(s.legionResearch[key]) || 0;
      s.legionResearch[key] = params.isMax
        ? Number(LEGION_TECH_MAX_LEVEL[key]) || current
        : current + 1;
      return {
        role: structuredClone(s),
        researchId: Number(params.researchId),
      };
    }
    if (cmd === "lordweapon_changedefaultweapon") {
      s.lordWeaponId = Number(params.weaponId);
      return { role: structuredClone(s) };
    }
    if (cmd === "pet_load") {
      const uid = String(params.slotUId?.uId || "");
      s.pet = {
        petUId: uid,
        petId: uid === "532-1dL" ? 503 : uid === "514-jfs" ? 604 : 0,
        petActiveSkillId: 0,
        petLevel: 0,
      };
      return { role: structuredClone(s) };
    }
    throw new Error(`unexpected command ${cmd}`);
  }
}

function createExecutor(role, options = {}) {
  const client = new FakeGameClient(role, options);
  const runStore = new LineupRunStore({ dataStore: options.dataStore || null });
  const sleeps = [];
  const executor = new LineupExecutor({
    client,
    runStore,
    commandDelayMs: options.commandDelayMs ?? 0,
    researchDelayMs: options.researchDelayMs ?? 0,
    stageReadDelayMs: options.stageReadDelayMs ?? 0,
    rateLimitCooldownMs: options.rateLimitCooldownMs ?? 0,
    maxRateLimitCooldownMs: options.maxRateLimitCooldownMs ?? 60_000,
    rateLimitRetries: options.rateLimitRetries ?? 3,
    uncertaintyPollMs: 0,
    retries: options.retries ?? 3,
    sleepFn: async (ms) => {
      sleeps.push(ms);
    },
    logger: { warn() {} },
  });
  return { client, runStore, executor, sleeps };
}

async function previewAndExecute(fixture, options = {}) {
  const { client, executor, runStore, sleeps } = createExecutor(
    fixture.role,
    options,
  );
  const preview = await executor.preview({
    target: fixture.target,
    protectedHeroIds: options.protectedHeroIds || [],
  });
  const result = await executor.execute({
    tokenId: "token-1",
    target: fixture.target,
    protectedHeroIds: options.protectedHeroIds || [],
    planHash: preview.planHash,
    confirm: true,
  });
  return { preview, result, client, executor, runStore, sleeps };
}

test("preview reproduces captured swaps and includes full cleanup plan without writes", async () => {
  const fixture = buildFixture();
  const { client, executor } = createExecutor(fixture.role);
  const preview = await executor.preview({ target: fixture.target });
  assert.deepEqual(
    preview.swaps.map((swap) => [swap.heroId, swap.targetHeroId]),
    [
      [108, 111],
      [112, 105],
      [119, 106],
      [120, 106],
    ],
  );
  assert.equal(client.mutationCount, 0);
  assert.equal(preview.mode, "read_only");
  assert.ok(preview.actions.some((entry) => entry.cmd === "hero_gointobattle"));
  assert.ok(
    preview.actions.some(
      (entry) =>
        entry.cmd === "artifact_load" &&
        entry.params.heroId === 108 &&
        entry.params.targetHeroId === -1,
    ),
  );
  assert.ok(
    preview.actions.some((entry) => entry.cmd === "pearl_exchangeskill"),
  );
  assert.ok(
    preview.actions.some((entry) => entry.cmd === "pearl_replaceskill"),
  );
  assert.ok(preview.actions.some((entry) => entry.cmd === "pearl_unloadskill"));
  assert.ok(
    preview.actions.some(
      (entry) =>
        entry.cmd === "equipment_changequench" &&
        entry.params.heroId === 108 &&
        entry.params.part === 1,
    ),
  );
  assert.deepEqual(
    preview.actions
      .filter(
        (entry) =>
          entry.cmd === "equipment_changequench" && entry.params.heroId === 112,
      )
      .map((entry) => entry.params.part),
    [1, 2, 3, 4],
  );
  assert.ok(
    preview.actions.some(
      (entry) =>
        entry.cmd === "legion_resetresearch" && entry.params.type === 6,
    ),
  );
  assert.equal(
    preview.actions.filter((entry) => entry.cmd === "legion_research").length,
    3,
  );
  assert.ok(
    preview.actions.some(
      (entry) => entry.cmd === "lordweapon_changedefaultweapon",
    ),
  );
  assert.ok(preview.actions.some((entry) => entry.cmd === "pet_load"));
  assert.ok(
    preview.actions.some(
      (entry) => entry.cmd === "hero_useskin" && entry.params.heroId === 108,
    ),
  );
});

test("pearl plan restores duplicate snapshot skills without stealing a settled pearl", () => {
  const fixture = buildFixture();
  const before = normalizeRoleInfo({ role: fixture.role });
  before.pearlMap = {
    1: { skillId: 1033012 },
    2: { skillId: 0 },
    6: { skillId: 1033018 },
    7: { skillId: 1033008 },
    8: { skillId: 1033011 },
    9: { skillId: 0 },
    10: { skillId: 1033015 },
    11: { skillId: 1033008 },
  };
  before.pearlSkillStorage = { 1033008: 1, 1033018: 1 };
  const target = buildRestoreTarget(before, "运行前配置");
  const current = structuredClone(before);
  current.pearlMap = {
    1: { skillId: 1033012 },
    2: { skillId: 1033008 },
    6: { skillId: 1033010 },
    7: { skillId: 0 },
    8: { skillId: 1033011 },
    9: { skillId: 1033016 },
    10: { skillId: 1033015 },
    11: { skillId: 1033018 },
  };
  const actions = createPearlSkillPlan(current, target);
  const simulated = Object.fromEntries(
    Object.entries(current.pearlMap).map(([id, data]) => [
      String(id),
      Number(data.skillId) || 0,
    ]),
  );
  for (const entry of actions) {
    if (entry.cmd === "pearl_unloadskill") {
      simulated[String(entry.params.pearlId)] = 0;
    } else if (entry.cmd === "pearl_replaceskill") {
      simulated[String(entry.params.pearlId)] = Number(entry.params.skillId);
    } else if (entry.cmd === "pearl_exchangeskill") {
      const a = String(entry.params.pearlId1);
      const b = String(entry.params.pearlId2);
      [simulated[a], simulated[b]] = [simulated[b], simulated[a]];
    }
  }
  for (const [pearlId, wanted] of Object.entries(
    target.formation.pearlSkills,
  )) {
    assert.equal(simulated[pearlId], wanted, `鱼珠 ${pearlId} 未恢复`);
  }
  assert.ok(
    actions.some(
      (entry) =>
        entry.cmd === "pearl_replaceskill" &&
        Number(entry.params.pearlId) === 11,
    ),
  );
});

test("internal restore verifies pearlMap skills and ignores stale derived appendSkill metadata", () => {
  const fixture = buildFixture();
  const before = normalizeRoleInfo({ role: fixture.role });
  before.heroes[120].pearlId = 2105;
  before.heroes[120].pearlSkillId = 0;
  before.heroes[120].appendSkill = [
    {
      skillId: 1033008,
      level: 1,
      active: true,
      affiliated: 11225,
    },
  ];
  before.pearlMap[2105].skillId = 1033008;
  const target = buildRestoreTarget(before, "运行前配置");
  const current = structuredClone(before);
  current.heroes[120].appendSkill = [];
  assert.deepEqual(collectStateMismatches(current, target), []);

  current.pearlMap[2105].skillId = 0;
  assert.ok(
    collectStateMismatches(current, target).some(
      (item) => item.field === "pearlMap.2105.skillId",
    ),
  );
});

test("final verification accepts server panel power differing from the saved preset display power", () => {
  const fixture = buildFixture();
  const role = normalizeRoleInfo({ role: fixture.role });
  const target = buildRestoreTarget(role, "运行前配置");
  target.formation.power = role.power + 12345;
  assert.deepEqual(collectStateMismatches(role, target), []);
});

test("equipment comparison treats null and missing second-quench maps as an empty object", () => {
  const fixture = buildFixture();
  const role = normalizeRoleInfo({ role: fixture.role });
  role.heroes[108].equipment[2].quenches2 = null;
  delete role.heroes[112].equipment[3].quenches2;
  const target = buildRestoreTarget(role, "运行前配置");
  target.formation.heroes[108].equipment[2].quenches2 = {};
  target.formation.heroes[112].equipment[3].quenches2 = {};
  assert.deepEqual(collectStateMismatches(role, target), []);
});

test("executor converges to the full target and manual recovery restores the exact baseline", async () => {
  const fixture = buildFixture();
  const { result, client, executor } = await previewAndExecute(fixture);
  assert.equal(result.status, "completed");
  assert.equal(result.verification.ok, true);
  const normalized = normalizeRoleInfo({ role: client.state });
  assert.deepEqual(Object.fromEntries(Object.entries(normalized.battleTeam)), {
    0: "120",
    1: "108",
    2: "112",
    3: "113",
    4: "119",
  });
  assert.equal(normalized.heroes[108].artifactId, 1101);
  assert.equal(normalized.heroes[108].pearlId, 2101);
  assert.equal(normalized.heroes[108].equipment[1].curQuenchId, 0);
  assert.equal(normalized.heroes[108].useSkin, 11906);
  assert.equal(normalized.lordWeaponId, 8);
  assert.equal(normalized.toyLevel, 136);
  assert.equal(normalized.pet.petUId, "532-1dL");
  assert.deepEqual(normalized.legionResearch, { 401: 2, 402: 1 });
  assert.equal(normalized.pearlMap[2101].skillId, 3101);
  assert.equal(normalized.pearlMap[2105].skillId, 0);

  const recovered = await executor.recover(result.id);
  assert.equal(recovered.status, "recovered");
  assert.equal(recovered.rollback.ok, true);
  const after = normalizeRoleInfo({ role: client.state });
  const original = normalizeRoleInfo({ role: fixture.role });
  assert.deepEqual(after.battleTeam, original.battleTeam);
  for (const heroId of Object.keys(original.heroes)) {
    assert.equal(
      after.heroes[heroId].artifactId,
      original.heroes[heroId].artifactId,
    );
    assert.equal(after.heroes[heroId].pearlId, original.heroes[heroId].pearlId);
    assert.equal(after.heroes[heroId].useSkin, original.heroes[heroId].useSkin);
    assert.equal(
      after.heroes[heroId].equipment[1].curQuenchId,
      original.heroes[heroId].equipment[1].curQuenchId,
    );
  }
  assert.equal(after.lordWeaponId, 9);
  assert.equal(after.toyLevel, 150);
  assert.equal(after.pet.petUId, "514-jfs");
  assert.deepEqual(after.legionResearch, { 301: 3 });
});

test("executor equips duplicate fish spirits and pearl copies, then restores both inventories", async () => {
  const fixture = buildRepeatedInventoryFixture();
  const original = normalizeRoleInfo({ role: fixture.role });
  assert.deepEqual(original.artifactInventory, { 13015: 2 });
  assert.deepEqual(original.pearlSkillStorage, { 1033007: 2 });

  const { result, client, executor } = await previewAndExecute(fixture);
  assert.equal(result.status, "completed");
  assert.equal(result.verification.ok, true);
  const completed = normalizeRoleInfo({ role: client.state });
  assert.equal(completed.heroes[102].artifactId, 13015);
  assert.equal(completed.heroes[110].artifactId, 13015);
  assert.equal(completed.heroes[102].pearlId, 1);
  assert.equal(completed.heroes[110].pearlId, 2);
  assert.equal(completed.pearlMap[1].skillId, 1033007);
  assert.equal(completed.pearlMap[2].skillId, 1033007);
  assert.equal(completed.artifactInventory[13015] || 0, 0);
  assert.equal(completed.pearlSkillStorage[1033007] || 0, 0);
  assert.equal(
    client.calls.filter(
      (call) => call.cmd === "artifact_load" && call.params.itemId === 13015,
    ).length,
    2,
  );
  assert.equal(
    client.calls.filter(
      (call) =>
        call.cmd === "pearl_replaceskill" && call.params.skillId === 1033007,
    ).length,
    2,
  );

  const recovered = await executor.recover(result.id);
  assert.equal(recovered.status, "recovered");
  assert.equal(recovered.rollback.ok, true);
  const restored = normalizeRoleInfo({ role: client.state });
  assert.deepEqual(restored.artifactInventory, { 13015: 2 });
  assert.deepEqual(restored.pearlSkillStorage, { 1033007: 2 });
  assert.equal(restored.heroes[102].artifactId, -1);
  assert.equal(restored.heroes[110].artifactId, -1);
  assert.equal(restored.pearlMap[1].skillId, 0);
  assert.equal(restored.pearlMap[2].skillId, 0);
  assert.deepEqual(
    collectStateMismatches(restored, buildRestoreTarget(original)),
    [],
  );
});

test("uncertain non-idempotent writes read back instead of blindly resending", async () => {
  const fixture = buildFixture();
  const faults = [
    {
      cmd: "hero_exchange",
      match: (params) =>
        String(params.heroId) === "108" &&
        String(params.targetHeroId) === "111",
      mode: "after",
      message: "请求超时: hero_exchange",
      times: 1,
    },
    {
      cmd: "hero_exchange",
      match: (params) =>
        String(params.heroId) === "112" &&
        String(params.targetHeroId) === "105",
      mode: "after",
      message: "请求超时: hero_exchange",
      times: 1,
    },
    {
      cmd: "equipment_changequench",
      match: (params) =>
        Number(params.heroId) === 108 && Number(params.part) === 1,
      mode: "after",
      message: "请求超时: equipment_changequench",
      times: 1,
    },
    {
      cmd: "legion_research",
      match: (params) => Number(params.researchId) === 401,
      mode: "after",
      message: "请求超时: legion_research",
      times: 1,
    },
  ];
  const { result, client } = await previewAndExecute(fixture, { faults });
  assert.equal(result.status, "completed");
  assert.equal(
    client.calls.filter(
      (call) =>
        call.cmd === "hero_exchange" &&
        String(call.params.heroId) === "108" &&
        String(call.params.targetHeroId) === "111",
    ).length,
    1,
  );
  assert.equal(
    client.calls.filter(
      (call) =>
        call.cmd === "hero_exchange" &&
        String(call.params.heroId) === "112" &&
        String(call.params.targetHeroId) === "105",
    ).length,
    1,
  );
  assert.equal(
    client.calls.filter(
      (call) =>
        call.cmd === "equipment_changequench" &&
        call.params.heroId === 108 &&
        call.params.part === 1,
    ).length,
    1,
  );
  const research401 = client.calls.filter(
    (call) => call.cmd === "legion_research" && call.params.researchId === 401,
  );
  assert.equal(research401.length, 2);
});

test("failed multi-step execution automatically restores the original account", async () => {
  const fixture = buildFixture();
  const { executor, client } = createExecutor(fixture.role, {
    faults: [
      {
        cmd: "hero_exchange",
        match: (params) =>
          String(params.heroId) === "112" &&
          String(params.targetHeroId) === "105",
        mode: "before",
        message: "业务拒绝",
        times: 10,
      },
    ],
  });
  const preview = await executor.preview({ target: fixture.target });
  await assert.rejects(
    () =>
      executor.execute({
        tokenId: "token-1",
        target: fixture.target,
        planHash: preview.planHash,
        confirm: true,
      }),
    /已恢复到运行前状态/,
  );
  const original = normalizeRoleInfo({ role: fixture.role });
  const restored = normalizeRoleInfo({ role: client.state });
  assert.deepEqual(restored.battleTeam, original.battleTeam);
  for (const heroId of Object.keys(original.heroes)) {
    assert.equal(
      restored.heroes[heroId].artifactId,
      original.heroes[heroId].artifactId,
    );
    assert.equal(
      restored.heroes[heroId].pearlId,
      original.heroes[heroId].pearlId,
    );
    assert.equal(
      restored.heroes[heroId].equipment[1].curQuenchId,
      original.heroes[heroId].equipment[1].curQuenchId,
    );
  }
});

test("mid-research failure resets learned 4xx technology and restores the original 3xx technology", async () => {
  const fixture = buildFixture();
  const { executor, client } = createExecutor(fixture.role, {
    faults: [
      {
        cmd: "legion_research",
        match: (params) => Number(params.researchId) === 402,
        mode: "before",
        message: "业务拒绝: 科技学习失败",
        times: 10,
      },
    ],
  });
  const preview = await executor.preview({ target: fixture.target });
  await assert.rejects(
    () =>
      executor.execute({
        tokenId: "token-1",
        target: fixture.target,
        planHash: preview.planHash,
        confirm: true,
      }),
    /已恢复到运行前状态/,
  );
  const restored = normalizeRoleInfo({ role: client.state });
  assert.deepEqual(restored.legionResearch, { 301: 3 });
  assert.deepEqual(
    restored.battleTeam,
    normalizeRoleInfo({ role: fixture.role }).battleTeam,
  );
  assert(
    client.calls.some(
      (call) =>
        call.cmd === "legion_resetresearch" &&
        call.params.type === 5 &&
        call.params.advanced === false,
    ),
  );
});

test("late pet failure rolls back swaps, artifacts, skills, faces and technology", async () => {
  const fixture = buildFixture();
  const { executor, client } = createExecutor(fixture.role, {
    faults: [
      {
        cmd: "pet_load",
        mode: "before",
        message: "业务拒绝: 宠物不可用",
        times: 10,
      },
    ],
  });
  const preview = await executor.preview({ target: fixture.target });
  await assert.rejects(
    () =>
      executor.execute({
        tokenId: "token-1",
        target: fixture.target,
        planHash: preview.planHash,
        confirm: true,
      }),
    /已恢复到运行前状态/,
  );
  const original = normalizeRoleInfo({ role: fixture.role });
  const restored = normalizeRoleInfo({ role: client.state });
  assert.deepEqual(restored.battleTeam, original.battleTeam);
  assert.equal(
    restored.heroes[108].artifactId,
    original.heroes[108].artifactId,
  );
  assert.equal(restored.heroes[108].pearlId, original.heroes[108].pearlId);
  assert.equal(restored.heroes[108].useSkin, original.heroes[108].useSkin);
  assert.equal(
    restored.heroes[111].equipment[1].curQuenchId,
    original.heroes[111].equipment[1].curQuenchId,
  );
  assert.equal(
    restored.pearlMap[2101].skillId,
    original.pearlMap[2101].skillId,
  );
  assert.equal(
    restored.pearlMap[2105].skillId,
    original.pearlMap[2105].skillId,
  );
  assert.deepEqual(restored.legionResearch, original.legionResearch);
  assert.equal(restored.pet.petUId, original.pet.petUId);
  assert.equal(restored.lordWeaponId, original.lordWeaponId);
});

test("durable run store survives process recreation and can resume recovery", async () => {
  const fixture = buildFixture();
  const backing = new Map();
  const adapter = {
    async listLineupRuns() {
      return Object.fromEntries(
        [...backing.entries()].map(([id, value]) => [
          id,
          structuredClone(value),
        ]),
      );
    },
    async getLineupRun(id) {
      return backing.has(id) ? structuredClone(backing.get(id)) : null;
    },
    async saveLineupRun(run) {
      backing.set(run.id, structuredClone(run));
      return structuredClone(run);
    },
    async deleteLineupRun(id) {
      return backing.delete(id);
    },
  };
  const first = createExecutor(fixture.role, { dataStore: adapter });
  const preview = await first.executor.preview({ target: fixture.target });
  const result = await first.executor.execute({
    tokenId: "token-1",
    target: fixture.target,
    planHash: preview.planHash,
    confirm: true,
  });
  assert.ok(backing.size >= 1);
  // New executor/store simulates a process restart against the same account state.
  const clientAfterRestart = new FakeGameClient(first.client.state);
  const storeAfterRestart = new LineupRunStore({ dataStore: adapter });
  const executorAfterRestart = new LineupExecutor({
    client: clientAfterRestart,
    runStore: storeAfterRestart,
    commandDelayMs: 0,
    researchDelayMs: 0,
    stageReadDelayMs: 0,
    rateLimitCooldownMs: 0,
    uncertaintyPollMs: 0,
    sleepFn: async () => {},
    logger: { warn() {} },
  });
  const recovered = await executorAfterRestart.recover(result.id);
  assert.equal(recovered.status, "recovered");
  const original = normalizeRoleInfo({ role: fixture.role });
  const restored = normalizeRoleInfo({ role: clientAfterRestart.state });
  assert.deepEqual(restored.battleTeam, original.battleTeam);
  assert.equal(
    restored.heroes[108].artifactId,
    original.heroes[108].artifactId,
  );
  assert.equal(restored.lordWeaponId, original.lordWeaponId);
  assert.deepEqual(restored.legionResearch, original.legionResearch);
});

test("successful writes verify at stage boundaries instead of after every command", async () => {
  const fixture = buildFixture();
  const { result, client } = await previewAndExecute(fixture, {
    stageReadDelayMs: 800,
  });
  assert.equal(result.status, "completed");
  // Skip the preview read and execute's initial snapshot read.
  const calls = client.calls.slice(2);
  const firstSwap = calls.findIndex((call) => call.cmd === "hero_exchange");
  assert.ok(firstSwap >= 0);
  assert.deepEqual(
    calls.slice(firstSwap, firstSwap + 4).map((call) => call.cmd),
    Array.from({ length: 4 }, () => "hero_exchange"),
  );
  assert.equal(calls[firstSwap + 4].cmd, "role_getroleinfo");

  const firstPosition = calls.findIndex((call) =>
    ["hero_gobackbattle", "hero_gointobattle"].includes(call.cmd),
  );
  assert.ok(firstPosition >= 0);
  let positionEnd = firstPosition;
  while (
    ["hero_gobackbattle", "hero_gointobattle"].includes(calls[positionEnd]?.cmd)
  ) {
    positionEnd += 1;
  }
  assert.ok(positionEnd - firstPosition >= 1);
  assert.equal(calls[positionEnd].cmd, "role_getroleinfo");

  const firstArtifact = calls.findIndex((call) =>
    ["artifact_unload", "artifact_load"].includes(call.cmd),
  );
  assert.ok(firstArtifact >= 0);
  let artifactEnd = firstArtifact;
  while (
    ["artifact_unload", "artifact_load"].includes(calls[artifactEnd]?.cmd)
  ) {
    artifactEnd += 1;
  }
  assert.ok(artifactEnd - firstArtifact >= 2);
  assert.equal(calls[artifactEnd].cmd, "role_getroleinfo");

  const roleReads = client.calls.filter(
    (call) => call.cmd === "role_getroleinfo",
  ).length;
  assert.ok(
    roleReads <= 14,
    `全流程角色读回应保持在阶段级，实际 ${roleReads} 次`,
  );
});

test("200400 on a role read waits for cooldown before retrying", async () => {
  const fixture = buildFixture();
  const { executor, sleeps } = createExecutor(fixture.role, {
    rateLimitCooldownMs: 1000,
    faults: [
      {
        cmd: "role_getroleinfo",
        mode: "before",
        message: "[200400] 操作太快",
        times: 1,
      },
    ],
  });
  const preview = await executor.preview({ target: fixture.target });
  assert.equal(preview.mode, "read_only");
  assert.deepEqual(sleeps, [1000]);
});

test("200400 on a write cools down, reads back, then retries the rejected command", async () => {
  const fixture = buildFixture();
  const { result, client, sleeps } = await previewAndExecute(fixture, {
    rateLimitCooldownMs: 1000,
    faults: [
      {
        cmd: "hero_exchange",
        match: (params) =>
          String(params.heroId) === "108" &&
          String(params.targetHeroId) === "111",
        mode: "before",
        message: "[200400] 操作太快",
        times: 1,
      },
    ],
  });
  assert.equal(result.status, "completed");
  assert.equal(result.runs.rollback, null);
  assert.equal(
    client.calls.filter(
      (call) =>
        call.cmd === "hero_exchange" &&
        String(call.params.heroId) === "108" &&
        String(call.params.targetHeroId) === "111",
    ).length,
    2,
  );
  assert.ok(sleeps.includes(1000));
});

test("200400 during rollback read waits instead of failing recovery", async () => {
  const fixture = buildFixture();
  const { result, client, executor, sleeps } = await previewAndExecute(
    fixture,
    { rateLimitCooldownMs: 1000 },
  );
  client.faults.push({
    cmd: "role_getroleinfo",
    mode: "before",
    message: "[200400] 操作太快",
    remaining: 1,
  });
  const before = sleeps.length;
  const recovered = await executor.recover(result.id);
  assert.equal(recovered.status, "recovered");
  assert.equal(recovered.rollback.ok, true);
  assert.equal(recovered.finalVerification.mismatches.length, 0);
  assert.ok(sleeps.slice(before).includes(1000));
});

test("automatic rollback still restores the account after repeated 200400 retries are exhausted", async () => {
  const fixture = buildFixture();
  const { executor, client, sleeps } = createExecutor(fixture.role, {
    rateLimitCooldownMs: 1000,
    rateLimitRetries: 1,
    faults: [
      {
        cmd: "legion_resetresearch",
        mode: "before",
        message: "[200400] 操作太快",
        times: 2,
      },
    ],
  });
  const preview = await executor.preview({ target: fixture.target });
  await assert.rejects(
    () =>
      executor.execute({
        tokenId: "token-1",
        target: fixture.target,
        planHash: preview.planHash,
        confirm: true,
      }),
    /已恢复到运行前状态/,
  );
  const restored = normalizeRoleInfo({ role: client.state });
  const original = normalizeRoleInfo({ role: fixture.role });
  assert.deepEqual(restored.battleTeam, original.battleTeam);
  assert.deepEqual(restored.legionResearch, original.legionResearch);
  assert.equal(
    restored.heroes[108].artifactId,
    original.heroes[108].artifactId,
  );
  assert.ok(sleeps.includes(1000));
  assert.ok(sleeps.includes(2000));
});

test("stale preview hash is rejected before any mutation", async () => {
  const fixture = buildFixture();
  const { client, executor } = createExecutor(fixture.role);
  await assert.rejects(
    () =>
      executor.execute({
        tokenId: "token-1",
        target: fixture.target,
        planHash: "stale",
        confirm: true,
      }),
    /旧预览已失效/,
  );
  assert.equal(client.mutationCount, 0);
});

test("default lineup pacing uses the verified half-delay configuration", () => {
  const fixture = buildFixture();
  const executor = new LineupExecutor({
    client: new FakeGameClient(fixture.role),
    runStore: new LineupRunStore(),
    logger: { warn() {} },
  });
  assert.equal(executor.commandDelayMs, 160);
  assert.equal(executor.researchDelayMs, 90);
  assert.equal(executor.stageReadDelayMs, 600);
});
