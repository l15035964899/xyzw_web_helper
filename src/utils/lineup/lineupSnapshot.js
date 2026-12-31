import { extractAnchors } from "./lineupPolicy.js";

export const LINEUP_SCHEMA_VERSION = 1;
export const LINEUP_HERO_SLOTS = [1, 2, 3, 4, 5, 6];

const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function finiteInt(
  value,
  name,
  { min = 0, max = Number.MAX_SAFE_INTEGER } = {},
) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    throw new Error(`${name} 不是有效整数`);
  }
  return n;
}

function assertSafeJson(
  value,
  label = "数据",
  depth = 0,
  budget = { count: 0 },
) {
  if (depth > 18) throw new Error(`${label} 嵌套层级过深`);
  if (value == null || typeof value === "string" || typeof value === "boolean")
    return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`${label} 包含非有限数字`);
    return;
  }
  if (typeof value !== "object")
    throw new Error(`${label} 包含不支持的数据类型`);
  budget.count += 1;
  if (budget.count > 30_000) throw new Error(`${label} 数据量过大`);
  if (Array.isArray(value)) {
    for (const item of value) assertSafeJson(item, label, depth + 1, budget);
    return;
  }
  for (const [key, item] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key))
      throw new Error(`${label} 包含非法字段 ${key}`);
    assertSafeJson(item, label, depth + 1, budget);
  }
}

function cloneJson(value, label = "数据") {
  if (value == null) return value;
  assertSafeJson(value, label);
  return JSON.parse(JSON.stringify(value));
}

function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, canonicalValue(value[key])]),
  );
}

export function stableStringify(value) {
  return JSON.stringify(canonicalValue(value));
}

/** Deterministic browser-safe hash for fingerprints and plan hashes. */
export function stableHash(value, length = 64) {
  const text = typeof value === "string" ? value : stableStringify(value);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 0x01000193);
    h2 = Math.imul(h2 ^ (code + index), 0x85ebca6b);
    h3 = Math.imul(h3 ^ (code + (index << 2)), 0xc2b2ae35);
    h4 = Math.imul(h4 ^ (code + (index << 4)), 0x27d4eb2f);
  }
  const hex = [h1, h2, h3, h4]
    .map((valueItem) => (valueItem >>> 0).toString(16).padStart(8, "0"))
    .join("");
  return hex.repeat(Math.ceil(length / hex.length)).slice(0, length);
}

function asArrayEntries(value) {
  if (Array.isArray(value))
    return value.map((entry, index) => [String(index + 1), entry]);
  return isObject(value) ? Object.entries(value) : [];
}

function normalizedArtifactId(value) {
  const id = Number(value);
  return Number.isFinite(id) && id > 0 ? id : 0;
}

function normalizeArtifactInventory(items) {
  const result = {};
  const entries =
    items instanceof Map
      ? [...items.entries()]
      : isObject(items)
        ? Object.entries(items)
        : [];
  for (const [key, raw] of entries) {
    const data = isObject(raw) ? raw : null;
    const id = Number(data?.itemId ?? key);
    const quantity = Number(data ? data.quantity : raw);
    if (
      Number.isSafeInteger(id) &&
      id > 0 &&
      Number.isSafeInteger(quantity) &&
      quantity > 0
    ) {
      result[String(id)] = quantity;
    }
  }
  return result;
}

function normalizePearlSkillStorage(storage) {
  const result = {};
  const entries =
    storage instanceof Map
      ? [...storage.entries()]
      : isObject(storage)
        ? Object.entries(storage)
        : [];
  for (const [key, raw] of entries) {
    const data = isObject(raw) ? raw : null;
    const id = Number(data?.skillId ?? key);
    const quantity = Number(
      data ? (data.quantity ?? data.count ?? data.num) : raw,
    );
    if (
      Number.isSafeInteger(id) &&
      id > 0 &&
      Number.isSafeInteger(quantity) &&
      quantity > 0
    ) {
      result[String(id)] = quantity;
    }
  }
  return result;
}

function canonicalEquipmentPart(part) {
  if (!isObject(part)) return null;
  const entries = [];
  for (const field of ["quenches", "quenches2"]) {
    for (const entry of Object.values(part[field] || {})) {
      if (entry != null) entries.push(stableStringify(entry));
    }
  }
  entries.sort();
  const times = [
    Number(part.quenchTimes) || 0,
    Number(part.quenchTimes2) || 0,
  ].sort((a, b) => a - b);
  return { times, entries };
}

function comparableEquipmentPart(part) {
  if (!isObject(part)) return null;
  const normalized = cloneJson(part, "heroes.equipment");
  normalized.curQuenchId = Number(normalized.curQuenchId) || 0;
  normalized.quenches = isObject(normalized.quenches)
    ? normalized.quenches
    : {};
  normalized.quenches2 = isObject(normalized.quenches2)
    ? normalized.quenches2
    : {};
  return normalized;
}

/**
 * Stable identity of a hero's trainable/equipment bundle.
 * It intentionally ignores artifact/pearl/skin, which cleanup may edit, and
 * treats the two reversible quench faces as an unordered pair.
 */
export function bundleCoreFingerprint(hero) {
  const equipment = {};
  for (let part = 1; part <= 4; part += 1) {
    const raw =
      hero?.equipment?.[String(part)] || hero?.equipment?.[part] || null;
    equipment[part] = canonicalEquipmentPart(raw);
  }
  const payload = {
    level: Number(hero?.level) || 0,
    order: Number(hero?.order) || 0,
    trumpId: Number(hero?.trumpId) || 0,
    trumpId2: Number(hero?.trumpId2) || 0,
    transTrumpId: Number(hero?.transTrumpId) || 0,
    equipment,
  };
  return stableHash(payload);
}

/** Full mutable-state fingerprint used only to disambiguate crash recovery. */
export function bundleFullFingerprint(hero) {
  const payload = {
    core: bundleCoreFingerprint(hero),
    artifactId: normalizedArtifactId(hero?.artifactId),
    pearlId: Number(hero?.pearlId) || 0,
    pearlSkillId: Number(hero?.pearlSkillId) || 0,
    useSkin: Number(hero?.useSkin) || 0,
    appendSkill: hero?.appendSkill || [],
  };
  return stableHash(payload);
}

function validateEquipment(raw, id, part) {
  if (!isObject(raw)) throw new Error(`英雄 ${id} 缺少装备部位 ${part}`);
  const equipment = cloneJson(raw, `英雄 ${id} 装备 ${part}`);
  const curQuenchId = finiteInt(
    equipment.curQuenchId ?? 0,
    `heroes.${id}.equipment.${part}.curQuenchId`,
    { min: 0, max: 1 },
  );
  for (const field of ["quenchTimes", "quenchTimes2"]) {
    if (equipment[field] != null) {
      equipment[field] = finiteInt(
        equipment[field],
        `heroes.${id}.equipment.${part}.${field}`,
        { max: 10_000_000 },
      );
    }
  }
  for (const field of ["quenches", "quenches2"]) {
    if (equipment[field] == null) equipment[field] = {};
    if (!isObject(equipment[field]) && !Array.isArray(equipment[field])) {
      throw new Error(`英雄 ${id} 装备 ${part} 的 ${field} 数据无效`);
    }
  }
  equipment.curQuenchId = curQuenchId;
  return equipment;
}

/** Validate and normalize a luoluo-lineup preset export without trusting arbitrary fields. */
export function normalizeTargetPreset(input, selector = {}) {
  assertSafeJson(input, "目标预设");
  const bundle = Array.isArray(input?.presets) ? input : { presets: [input] };
  if (!Array.isArray(bundle.presets) || !bundle.presets.length) {
    throw new Error("目标预设文件不包含 presets");
  }
  let preset = bundle.presets[0];
  if (selector.name || selector.index !== undefined || selector.uid) {
    if (selector.uid) {
      preset = bundle.presets.find(
        (item) => String(item?.uid) === String(selector.uid),
      );
    } else if (selector.name) {
      preset = bundle.presets.find((item) => item?.name === selector.name);
    } else {
      preset = bundle.presets[Number(selector.index) || 0];
    }
    if (!isObject(preset)) throw new Error("未找到指定的目标预设");
  }
  if (!isObject(preset) || !isObject(preset.formation)) {
    throw new Error("目标预设缺少 formation");
  }
  const f = preset.formation;
  const roleId = finiteInt(f.roleId ?? preset.roleId, "roleId", { min: 1 });
  const teamId = finiteInt(
    f.presetTeamId ?? preset.teamId ?? 1,
    "presetTeamId",
    {
      min: 1,
      max: 6,
    },
  );
  const heroes = {};
  const positivePearls = new Set();
  const heroEntries = Array.isArray(f.heroes)
    ? f.heroes.map((hero) => [String(hero?.heroId ?? hero?.id ?? ""), hero])
    : asArrayEntries(f.heroes);
  if (!heroEntries.length) throw new Error("目标预设缺少 formation.heroes");
  for (const [rawId, hero] of heroEntries) {
    const id = String(finiteInt(rawId, "heroId", { min: 1 }));
    if (!isObject(hero)) throw new Error(`英雄 ${id} 数据无效`);
    const equipment = {};
    for (const part of [1, 2, 3, 4]) {
      const raw = hero.equipment?.[String(part)] ?? hero.equipment?.[part];
      equipment[part] = validateEquipment(raw, id, part);
    }
    const artifactId = finiteInt(
      hero.artifactId ?? -1,
      `heroes.${id}.artifactId`,
      {
        min: -1,
      },
    );
    const pearlId = finiteInt(hero.pearlId ?? 0, `heroes.${id}.pearlId`, {
      min: 0,
    });
    const pearlSkillId = finiteInt(
      hero.pearlSkillId ?? 0,
      `heroes.${id}.pearlSkillId`,
      { min: 0 },
    );
    if (pearlId > 0 && artifactId <= 0) {
      throw new Error(`英雄 ${id} 有鱼珠但缺少鱼灵`);
    }
    if (pearlSkillId > 0 && pearlId <= 0) {
      throw new Error(`英雄 ${id} 有鱼珠技能但缺少鱼珠`);
    }
    if (pearlId > 0 && positivePearls.has(pearlId)) {
      throw new Error(`目标预设重复使用同一枚鱼珠 ${pearlId}`);
    }
    if (pearlId > 0) positivePearls.add(pearlId);
    heroes[id] = {
      id,
      level: finiteInt(hero.level ?? 0, `heroes.${id}.level`, { max: 100_000 }),
      order: finiteInt(hero.order ?? 0, `heroes.${id}.order`, { max: 100_000 }),
      artifactId,
      pearlId,
      pearlSkillId,
      trumpId: finiteInt(hero.trumpId ?? 0, `heroes.${id}.trumpId`, { min: 0 }),
      trumpId2: finiteInt(hero.trumpId2 ?? 0, `heroes.${id}.trumpId2`, {
        min: 0,
      }),
      transTrumpId: finiteInt(
        hero.transTrumpId ?? 0,
        `heroes.${id}.transTrumpId`,
        { min: 0 },
      ),
      curTrump: finiteInt(
        hero.curTrump ?? hero.trumpId ?? 0,
        `heroes.${id}.curTrump`,
        {
          min: 0,
        },
      ),
      useSkin: finiteInt(hero.useSkin ?? 0, `heroes.${id}.useSkin`, { min: 0 }),
      equipment,
      // Always derive anchors from authoritative equipment data; never trust a
      // user-edited equipmentAnchors value from an uploaded JSON file.
      equipmentAnchors: extractAnchors({ equipment }),
      appendSkill: Array.isArray(hero.appendSkill)
        ? cloneJson(hero.appendSkill, `heroes.${id}.appendSkill`)
        : [],
    };
  }
  const activeIds = Object.keys(heroes);
  if (!activeIds.length || activeIds.length > 5) {
    throw new Error("目标预设必须包含 1 到 5 名出战英雄");
  }
  const battleTeam = {};
  for (let slot = 0; slot < 5; slot += 1) {
    const raw = f.battleTeam?.[slot] ?? f.battleTeam?.[String(slot)];
    const id = isObject(raw) ? raw.heroId : raw;
    if (id != null && Number(id) > 0) {
      const key = String(finiteInt(id, `battleTeam.${slot}`, { min: 1 }));
      if (!heroes[key])
        throw new Error(`battleTeam 槽位 ${slot} 不在预设英雄中`);
      battleTeam[slot] = key;
    }
  }
  if (Object.keys(battleTeam).length !== activeIds.length) {
    throw new Error("battleTeam 与预设英雄数量不一致");
  }
  if (new Set(Object.values(battleTeam)).size !== activeIds.length) {
    throw new Error("battleTeam 包含重复英雄");
  }
  if (activeIds.some((id) => !Object.values(battleTeam).includes(id))) {
    throw new Error("存在未分配到 battleTeam 的预设英雄");
  }
  const legionResearch = {};
  for (const [id, level] of Object.entries(f.legionResearch || {})) {
    const normalized = finiteInt(level, `legionResearch.${id}`, {
      max: 100_000,
    });
    if (normalized > 0 && /^\d+$/.test(id))
      legionResearch[String(Number(id))] = normalized;
  }
  const enchantMap = isObject(f.enchantMap)
    ? cloneJson(f.enchantMap, "enchantMap")
    : {};
  return {
    schemaVersion: LINEUP_SCHEMA_VERSION,
    name: String(preset.name || "未命名阵容"),
    uid: preset.uid ? String(preset.uid) : "",
    roleId,
    teamId,
    savedAt: Number(preset.savedAt) || 0,
    formation: {
      roleId,
      presetTeamId: teamId,
      power: Number(f.power) > 0 ? Math.trunc(Number(f.power)) : 0,
      lordWeaponId: finiteInt(f.lordWeaponId ?? 0, "lordWeaponId", { min: 0 }),
      petUId: String(f.petUId || "").slice(0, 128),
      petId: finiteInt(f.petId ?? 0, "petId", { min: 0 }),
      petLevel: finiteInt(f.petLevel ?? 0, "petLevel", { min: 0 }),
      toyLevel: finiteInt(f.toyLevel ?? 0, "toyLevel", { min: 0 }),
      battleTeam,
      heroes,
      legionResearch,
      enchantMap,
    },
  };
}

/** Normalize the role object returned by role_getroleinfo. */
export function normalizeRoleInfo(response) {
  const role = response?.role || response?.rawData?.role || response;
  if (!isObject(role) || !isObject(role.heroes)) {
    throw new Error("role_getroleinfo 缺少 role.heroes");
  }
  const heroes = {};
  for (const [id, raw] of Object.entries(role.heroes)) {
    if (!isObject(raw)) continue;
    const equipment = isObject(raw.equipment)
      ? cloneJson(raw.equipment, `role.heroes.${id}.equipment`)
      : {};
    const hero = {
      id: String(id),
      level: Number(raw.level) || 0,
      order: Number(raw.order) || 0,
      power: Number(raw.power) || 0,
      artifactId: Number(raw.artifactId ?? -1),
      pearlId: Number(raw.pearlId) || 0,
      pearlSkillId: Number(raw.pearlSkillId) || 0,
      trumpId: Number(raw.trumpId) || 0,
      trumpId2: Number(raw.trumpId2) || 0,
      transTrumpId: Number(raw.transTrumpId) || 0,
      useSkin: Number(raw.useSkin) || 0,
      battleTeamSlot: -1,
      rawBattleTeamSlot: Number.isInteger(raw.battleTeamSlot)
        ? raw.battleTeamSlot
        : -1,
      equipment,
      appendSkill: Array.isArray(raw.appendSkill)
        ? cloneJson(raw.appendSkill, `role.heroes.${id}.appendSkill`)
        : [],
      anchors: extractAnchors({ equipment }),
    };
    hero.coreFingerprint = bundleCoreFingerprint(hero);
    hero.fullFingerprint = bundleFullFingerprint(hero);
    heroes[String(id)] = hero;
  }
  const battleTeam = {};
  for (const [slotRaw, raw] of Object.entries(role.battleTeam || {})) {
    const slot = Number(slotRaw);
    const id = isObject(raw) ? (raw.heroId ?? raw.id) : raw;
    if (Number.isInteger(slot) && slot >= 0 && slot <= 4 && Number(id) > 0) {
      const key = String(id);
      if (heroes[key]) {
        battleTeam[slot] = key;
        heroes[key].battleTeamSlot = slot;
      }
    }
  }
  if (!Object.keys(battleTeam).length) {
    for (const hero of Object.values(heroes)) {
      if (hero.rawBattleTeamSlot >= 0 && hero.rawBattleTeamSlot <= 4) {
        battleTeam[hero.rawBattleTeamSlot] = hero.id;
        hero.battleTeamSlot = hero.rawBattleTeamSlot;
      }
    }
  }
  for (const hero of Object.values(heroes)) delete hero.rawBattleTeamSlot;
  const petSource = isObject(role.pet)
    ? role.pet
    : isObject(role.petData)
      ? role.petData
      : {};
  const lordWeaponId = Number(role.lordWeaponId) || 0;
  const selectedWeapon =
    role.lordWeapon && isObject(role.lordWeapon)
      ? role.lordWeapon[String(lordWeaponId)] || role.lordWeapon[lordWeaponId]
      : null;
  const pearlMap = {};
  for (const [id, data] of Object.entries(role.pearlMap || {})) {
    if (!isObject(data)) continue;
    pearlMap[String(id)] = {
      ...cloneJson(data, `role.pearlMap.${id}`),
      skillId: Number(data.skillId) || 0,
    };
  }
  const legionResearch = {};
  for (const [id, level] of Object.entries(role.legionResearch || {})) {
    const value = Number(level) || 0;
    if (value > 0 && /^\d+$/.test(id))
      legionResearch[String(Number(id))] = value;
  }
  return {
    roleId: Number(role.roleId ?? role.uid) || 0,
    power: Number(role.power) || 0,
    gold: Number(role.gold) || 0,
    diamond: Number(role.diamond) || 0,
    lordWeaponId,
    toyLevel:
      Number(
        selectedWeapon?.level ?? selectedWeapon?.toyLevel ?? role.toyLevel,
      ) || 0,
    pet: {
      petUId: String(petSource.petUId ?? role.petUId ?? ""),
      petId: Number(petSource.petId ?? role.petId) || 0,
      petActiveSkillId:
        Number(petSource.petActiveSkillId ?? role.petActiveSkillId) || 0,
      petLevel: Number(petSource.petLevel ?? petSource.level ?? 0) || 0,
    },
    battleTeam,
    heroes,
    legionResearch,
    pearlMap,
    artifactInventory: normalizeArtifactInventory(
      role.artifactInventory ?? role.items,
    ),
    pearlSkillStorage: normalizePearlSkillStorage(role.pearlSkillStorage),
    enchantMap: isObject(role.enchantMap)
      ? cloneJson(role.enchantMap, "enchantMap")
      : {},
  };
}

export function buildTemplates(target) {
  return Object.fromEntries(
    Object.values(target.formation.heroes).map((hero) => [
      hero.id,
      {
        ...cloneJson(hero.equipmentAnchors),
        trumpId: hero.trumpId,
        artifactId: normalizedArtifactId(hero.artifactId),
        pearlId: hero.pearlId,
      },
    ]),
  );
}

export function buildBundles(role) {
  return Object.fromEntries(
    Object.values(role.heroes).map((hero) => [
      hero.id,
      {
        ...hero.anchors,
        trumpId: hero.trumpId,
        artifactId: normalizedArtifactId(hero.artifactId),
        pearlId: hero.pearlId,
      },
    ]),
  );
}

/** Build an internal exact-restore target containing every hero in the snapshot. */
export function buildRestoreTarget(roleInput, name = "运行前配置") {
  const role =
    roleInput?.heroes &&
    Object.values(roleInput.heroes).every((hero) => hero?.anchors)
      ? roleInput
      : normalizeRoleInfo(roleInput);
  const heroes = {};
  for (const hero of Object.values(role.heroes)) {
    heroes[hero.id] = {
      id: hero.id,
      level: hero.level,
      order: hero.order,
      artifactId: hero.artifactId,
      pearlId: hero.pearlId,
      pearlSkillId: hero.pearlSkillId,
      trumpId: hero.trumpId,
      trumpId2: hero.trumpId2,
      transTrumpId: hero.transTrumpId,
      curTrump: hero.trumpId,
      useSkin: hero.useSkin,
      equipment: cloneJson(hero.equipment),
      equipmentAnchors: cloneJson(hero.anchors),
      appendSkill: cloneJson(hero.appendSkill || []),
    };
  }
  const battleTeam = Object.fromEntries(
    Object.entries(role.battleTeam).map(([slot, id]) => [
      Number(slot),
      String(id),
    ]),
  );
  return {
    schemaVersion: LINEUP_SCHEMA_VERSION,
    name,
    uid: "",
    roleId: role.roleId,
    teamId: Object.keys(role.battleTeam).length
      ? Math.min(...Object.keys(role.battleTeam).map(Number)) + 1
      : 1,
    savedAt: Date.now(),
    internalRestore: true,
    formation: {
      roleId: role.roleId,
      presetTeamId: 1,
      power: role.power,
      lordWeaponId: role.lordWeaponId,
      petUId: role.pet.petUId,
      petId: role.pet.petId,
      petLevel: role.pet.petLevel,
      toyLevel: role.toyLevel,
      battleTeam,
      heroes,
      legionResearch: { ...role.legionResearch },
      pearlSkills: Object.fromEntries(
        Object.entries(role.pearlMap || {}).map(([id, data]) => [
          String(id),
          Number(data?.skillId) || 0,
        ]),
      ),
      artifactInventory: { ...(role.artifactInventory || {}) },
      pearlSkillStorage: { ...(role.pearlSkillStorage || {}) },
      enchantMap: cloneJson(role.enchantMap || {}),
    },
  };
}

/** Independent final state comparison. */
export function collectStateMismatches(roleInput, targetInput) {
  const role =
    roleInput?.heroes &&
    Object.values(roleInput.heroes).every((hero) => hero?.anchors)
      ? roleInput
      : normalizeRoleInfo(roleInput);
  const target =
    targetInput?.schemaVersion === 1 && targetInput?.formation
      ? targetInput
      : normalizeTargetPreset(targetInput);
  const f = target.formation;
  const mismatches = [];
  if (Number(role.roleId) !== Number(f.roleId)) {
    mismatches.push({
      field: "roleId",
      actual: role.roleId,
      expected: f.roleId,
    });
  }
  const targetSlots = new Set(Object.keys(f.battleTeam));
  for (const [slot, id] of Object.entries(f.battleTeam)) {
    if (role.battleTeam[slot] !== id) {
      mismatches.push({
        field: `battleTeam.${slot}`,
        actual: role.battleTeam[slot] || null,
        expected: id,
      });
    }
  }
  for (const [slot, id] of Object.entries(role.battleTeam)) {
    if (!targetSlots.has(slot) && id) {
      mismatches.push({
        field: `battleTeam.extra.${slot}`,
        actual: id,
        expected: null,
      });
    }
  }
  if (role.lordWeaponId !== f.lordWeaponId) {
    mismatches.push({
      field: "lordWeaponId",
      actual: role.lordWeaponId,
      expected: f.lordWeaponId,
    });
  }
  if (f.toyLevel > 0 && role.toyLevel !== f.toyLevel) {
    mismatches.push({
      field: "toyLevel",
      actual: role.toyLevel,
      expected: f.toyLevel,
    });
  }
  if (
    role.pet.petUId !== f.petUId ||
    role.pet.petId !== f.petId ||
    (f.petLevel > 0 && role.pet.petLevel !== f.petLevel)
  ) {
    mismatches.push({
      field: "pet",
      actual: role.pet,
      expected: {
        petUId: f.petUId,
        petId: f.petId,
        petLevel: f.petLevel,
      },
    });
  }
  for (const [id, wanted] of Object.entries(f.heroes)) {
    const got = role.heroes[id];
    if (!got) {
      mismatches.push({
        field: `heroes.${id}`,
        actual: null,
        expected: "present",
      });
      continue;
    }
    for (const field of ["level", "order", "trumpId", "useSkin"]) {
      if (Number(got[field]) !== Number(wanted[field])) {
        mismatches.push({
          field: `heroes.${id}.${field}`,
          actual: got[field],
          expected: wanted[field],
        });
      }
    }
    if (target.internalRestore) {
      for (const field of ["trumpId2", "transTrumpId"]) {
        if (Number(got[field]) !== Number(wanted[field])) {
          mismatches.push({
            field: `heroes.${id}.${field}`,
            actual: got[field],
            expected: wanted[field],
          });
        }
      }
    }
    if (
      normalizedArtifactId(got.artifactId) !==
      normalizedArtifactId(wanted.artifactId)
    ) {
      mismatches.push({
        field: `heroes.${id}.artifactId`,
        actual: got.artifactId,
        expected: wanted.artifactId,
      });
    }
    for (const field of ["pearlId"]) {
      if (Number(got[field]) !== Number(wanted[field])) {
        mismatches.push({
          field: `heroes.${id}.${field}`,
          actual: got[field],
          expected: wanted[field],
        });
      }
    }
    const actualPearlSkill =
      Number(wanted.pearlId) > 0
        ? Number(role.pearlMap[String(wanted.pearlId)]?.skillId) || 0
        : 0;
    const expectedPearlSkill =
      target.internalRestore &&
      f.pearlSkills &&
      Object.hasOwn(f.pearlSkills, String(wanted.pearlId))
        ? Number(f.pearlSkills[String(wanted.pearlId)]) || 0
        : Number(wanted.pearlSkillId) || 0;
    if (actualPearlSkill !== expectedPearlSkill) {
      mismatches.push({
        field: `pearlMap.${wanted.pearlId}.skillId`,
        actual: actualPearlSkill,
        expected: expectedPearlSkill,
      });
    }
    for (let part = 1; part <= 4; part += 1) {
      const actualEquipment =
        got.equipment?.[String(part)] ?? got.equipment?.[part];
      const expectedEquipment = wanted.equipment?.[part];
      if (
        stableStringify(comparableEquipmentPart(actualEquipment)) !==
        stableStringify(comparableEquipmentPart(expectedEquipment))
      ) {
        mismatches.push({
          field: `heroes.${id}.equipment.${part}`,
          actual: actualEquipment,
          expected: expectedEquipment,
        });
      }
    }
  }
  if (target.internalRestore && f.pearlSkills) {
    for (const [pearlId, wanted] of Object.entries(f.pearlSkills)) {
      const actual = Number(role.pearlMap[String(pearlId)]?.skillId) || 0;
      if (actual !== (Number(wanted) || 0)) {
        mismatches.push({
          field: `pearlMap.${pearlId}.skillId`,
          actual,
          expected: Number(wanted) || 0,
        });
      }
    }
  }
  if (target.internalRestore) {
    for (const [field, actualMap, expectedMap] of [
      ["artifactInventory", role.artifactInventory, f.artifactInventory],
      ["pearlSkillStorage", role.pearlSkillStorage, f.pearlSkillStorage],
    ]) {
      const ids = new Set([
        ...Object.keys(actualMap || {}),
        ...Object.keys(expectedMap || {}),
      ]);
      for (const id of [...ids].sort(
        (left, right) => Number(left) - Number(right),
      )) {
        const actual = Number(actualMap?.[id]) || 0;
        const expected = Number(expectedMap?.[id]) || 0;
        if (actual !== expected) {
          mismatches.push({ field: `${field}.${id}`, actual, expected });
        }
      }
    }
  }
  const researchIds = new Set([
    ...Object.keys(f.legionResearch),
    ...Object.keys(role.legionResearch),
  ]);
  for (const id of researchIds) {
    const actual = Number(role.legionResearch[id]) || 0;
    const expected = Number(f.legionResearch[id]) || 0;
    if (actual !== expected) {
      mismatches.push({
        field: `legionResearch.${id}`,
        actual,
        expected,
      });
    }
  }
  if (
    Object.keys(f.enchantMap || {}).length > 0 &&
    stableStringify(role.enchantMap || {}) !== stableStringify(f.enchantMap)
  ) {
    mismatches.push({
      field: "enchantMap",
      actual: role.enchantMap,
      expected: f.enchantMap,
    });
  }
  return mismatches;
}

export function redactRoleForLog(role) {
  return {
    roleId: role.roleId,
    power: role.power,
    lordWeaponId: role.lordWeaponId,
    toyLevel: role.toyLevel,
    pet: { ...role.pet },
    battleTeam: { ...role.battleTeam },
    heroIds: Object.keys(role.heroes),
    legionResearch: { ...role.legionResearch },
  };
}
