import {
  LEGION_TECH_MAX_LEVEL,
  LEGION_TECH_RESET_TYPE_MAP,
  LEGION_TECH_TYPE_MAP,
} from "../HeroList.js";
import { buildSwapPlan, scorePair, solveAssignment } from "./lineupPolicy.js";
import {
  buildBundles,
  buildTemplates,
  collectStateMismatches,
  normalizeRoleInfo,
  normalizeTargetPreset,
  stableHash,
} from "./lineupSnapshot.js";

export const CLEANUP_STAGES = [
  "position",
  "artifact",
  "pearl",
  "quenchFace",
  "research",
  "weapon",
  "pet",
  "skin",
];

function action(stage, cmd, params, reason, meta = {}) {
  return { stage, cmd, params, reason, ...meta };
}

function numericArtifact(value) {
  const id = Number(value);
  return Number.isFinite(id) && id > 0 ? id : 0;
}

function normalizeRoleInput(input) {
  return input?.heroes &&
    Object.values(input.heroes).every((hero) => hero?.anchors)
    ? input
    : normalizeRoleInfo(input);
}

function normalizeTargetInput(input) {
  return input?.schemaVersion === 1 && input?.formation
    ? input
    : normalizeTargetPreset(input);
}

function sortedHeroEntries(target) {
  return Object.values(target.formation.heroes).sort(
    (a, b) =>
      Number(a.id) - Number(b.id) || String(a.id).localeCompare(String(b.id)),
  );
}

function currentOwners(role) {
  return Object.fromEntries(
    Object.keys(role.heroes).map((id) => [String(id), String(id)]),
  );
}

export function simulateSwaps(roleInput, swaps) {
  const role = normalizeRoleInput(structuredClone(roleInput));
  for (const swap of swaps) {
    const a = String(swap.heroId);
    const b = String(swap.targetHeroId);
    if (!role.heroes[a] || !role.heroes[b]) {
      throw new Error(`互换计划引用了不存在的英雄 ${a}/${b}`);
    }
    const oldA = role.heroes[a];
    const oldB = role.heroes[b];
    const slotA = oldA.battleTeamSlot;
    const slotB = oldB.battleTeamSlot;
    role.heroes[a] = oldB;
    role.heroes[b] = oldA;
    role.heroes[a].id = a;
    role.heroes[b].id = b;
    role.heroes[a].battleTeamSlot = slotB;
    role.heroes[b].battleTeamSlot = slotA;
    role.battleTeam = {};
    for (const hero of Object.values(role.heroes)) {
      if (hero.battleTeamSlot >= 0 && hero.battleTeamSlot <= 4) {
        role.battleTeam[hero.battleTeamSlot] = hero.id;
      }
    }
  }
  return role;
}

function applyPositionSimulation(slots, slot, wanted) {
  const existingSlot = Object.keys(slots).find((key) => slots[key] === wanted);
  const occupant = slots[slot];
  if (existingSlot != null) delete slots[existingSlot];
  else if (occupant && Object.values(slots).includes(occupant)) {
    // A bench hero entering an occupied slot depends on server-side swap
    // semantics. The executor re-reads after every position action, so this
    // preview deliberately keeps the model conservative.
  }
  slots[slot] = wanted;
  if (existingSlot != null && occupant) slots[existingSlot] = occupant;
}

/** Build a position correction sequence. Runtime execution uses firstOnly. */
export function createPositionPlan(
  roleInput,
  targetInput,
  { protectedHeroIds = [], firstOnly = false } = {},
) {
  const role = normalizeRoleInput(roleInput);
  const target = normalizeTargetInput(targetInput);
  const protectedSet = new Set([...protectedHeroIds].map(String));
  const targetTeam = target.formation.battleTeam;
  const desiredIds = new Set(Object.values(targetTeam).map(String));
  const targetIds = desiredIds;
  const slots = Object.fromEntries(
    Object.entries(role.battleTeam).map(([slot, id]) => [
      Number(slot),
      String(id),
    ]),
  );
  const actions = [];
  for (let slot = 0; slot <= 4; slot += 1) {
    const occupant = slots[slot];
    if (!occupant || desiredIds.has(occupant)) continue;
    if (protectedSet.has(occupant) && !targetIds.has(occupant)) {
      throw new Error(`调整站位需要移出受保护英雄 ${occupant}`);
    }
    actions.push(
      action(
        "position",
        "hero_gobackbattle",
        { slot },
        `将不在目标阵容中的英雄 ${occupant} 从槽位 ${slot} 下阵`,
        {
          expectedOccupant: occupant,
        },
      ),
    );
    delete slots[slot];
    if (firstOnly) return actions;
  }
  for (let slot = 0; slot <= 4; slot += 1) {
    const wanted = targetTeam[slot] == null ? null : String(targetTeam[slot]);
    if (!wanted) continue;
    if (slots[slot] === wanted) continue;
    actions.push(
      action(
        "position",
        "hero_gointobattle",
        { slot, heroId: Number(wanted) },
        `将英雄 ${wanted} 调整到目标槽位 ${slot}`,
        {
          expectedTeamId: wanted,
        },
      ),
    );
    applyPositionSimulation(slots, slot, wanted);
    if (firstOnly) return actions;
  }
  return actions;
}

function buildArtifactState(role) {
  const available = new Map(
    Object.entries(role.artifactInventory || {})
      .map(([id, quantity]) => [Number(id), Number(quantity) || 0])
      .filter(([id, quantity]) => id > 0 && quantity > 0),
  );
  const pearl = new Map();
  const state = {};
  for (const [id, hero] of Object.entries(role.heroes)) {
    const artifactId = numericArtifact(hero.artifactId);
    const pearlId = numericArtifact(hero.pearlId);
    state[id] = { artifactId, pearlId };
    if (pearlId) {
      if (pearl.has(pearlId)) {
        throw new Error(`当前角色重复装备同一枚鱼珠 ${pearlId}`);
      }
      pearl.set(pearlId, id);
    }
  }
  return { available, pearl, state };
}

function adjustCount(counts, id, delta) {
  if (!id) return;
  const next = Math.max(0, (counts.get(id) || 0) + delta);
  if (next > 0) counts.set(id, next);
  else counts.delete(id);
}

function releaseHero(state, heroId) {
  const item = state.state[heroId];
  adjustCount(state.available, item.artifactId, 1);
  if (state.pearl.get(item.pearlId) === heroId) {
    state.pearl.delete(item.pearlId);
  }
  item.artifactId = 0;
  item.pearlId = 0;
}

/**
 * Reconcile reusable fish-spirit types against their equipped and bag counts.
 * `artifactId` is a catalogue/type id: several distinct copies may be equipped
 * at once. Only the physical pearl referenced by `pearlId` remains exclusive.
 */
export function createArtifactPlan(
  roleInput,
  targetInput,
  { protectedHeroIds = [] } = {},
) {
  const role = normalizeRoleInput(roleInput);
  const target = normalizeTargetInput(targetInput);
  const state = buildArtifactState(role);
  const protectedSet = new Set([...protectedHeroIds].map(String));
  const targetHeroes = sortedHeroEntries(target);
  const targetIds = new Set(targetHeroes.map((hero) => String(hero.id)));
  const desired = targetHeroes.map((hero) => ({
    id: String(hero.id),
    artifactId: numericArtifact(hero.artifactId),
    pearlId: numericArtifact(hero.pearlId),
  }));
  const demand = new Map();
  const owned = new Map(state.available);
  for (const hero of Object.values(role.heroes)) {
    const artifactId = numericArtifact(hero.artifactId);
    if (artifactId) adjustCount(owned, artifactId, 1);
  }
  for (const item of desired) {
    if (!item.artifactId) continue;
    demand.set(item.artifactId, (demand.get(item.artifactId) || 0) + 1);
  }
  for (const [artifactId, needed] of demand) {
    const total = owned.get(artifactId) || 0;
    if (needed > total) {
      throw new Error(
        `鱼灵 ${artifactId} 数量不足：目标需要 ${needed} 份，账号共有 ${total} 份`,
      );
    }
  }
  const unload = new Set();
  const queueUnload = (heroId) => {
    const id = String(heroId);
    const item = state.state[id];
    if (!item) throw new Error(`鱼灵清理引用了不存在的英雄 ${id}`);
    if (!item.artifactId && !item.pearlId) return;
    if (protectedSet.has(id) && !targetIds.has(id)) {
      throw new Error(`鱼灵清理需要改动受保护英雄 ${id}`);
    }
    unload.add(id);
  };
  for (const item of desired) {
    const current = state.state[item.id];
    if (!current) throw new Error(`账号缺少目标英雄 ${item.id}`);
    if (
      current.artifactId === item.artifactId &&
      current.pearlId === item.pearlId
    )
      continue;
    if (current.artifactId || current.pearlId) queueUnload(item.id);
    if (item.pearlId) {
      const pearlHolder = state.pearl.get(item.pearlId);
      if (pearlHolder && pearlHolder !== item.id) queueUnload(pearlHolder);
    }
  }
  const actions = [];
  const orderedUnload = [...unload].sort((a, b) => Number(a) - Number(b));
  for (const heroId of orderedUnload) {
    const item = state.state[heroId];
    actions.push(
      action(
        "artifact",
        "artifact_unload",
        { heroId: Number(heroId) },
        `释放英雄 ${heroId} 当前的鱼灵 ${item.artifactId || "无"} / 鱼珠 ${item.pearlId || "无"}`,
      ),
    );
    releaseHero(state, heroId);
  }
  for (const item of desired) {
    const current = state.state[item.id];
    if (
      current.artifactId === item.artifactId &&
      current.pearlId === item.pearlId
    )
      continue;
    if (current.artifactId || current.pearlId) {
      throw new Error(`英雄 ${item.id} 的鱼灵卸下后仍未清空`);
    }
    if (!item.artifactId) {
      if (item.pearlId) throw new Error(`英雄 ${item.id} 的鱼珠缺少鱼灵载体`);
      continue;
    }
    if ((state.available.get(item.artifactId) || 0) < 1) {
      const donor = Object.entries(state.state)
        .filter(
          ([heroId, held]) =>
            heroId !== item.id &&
            held.artifactId === item.artifactId &&
            !targetIds.has(heroId),
        )
        .map(([heroId]) => heroId)
        .sort((a, b) => Number(a) - Number(b))
        .find((heroId) => !protectedSet.has(heroId));
      if (donor) {
        const held = state.state[donor];
        actions.push(
          action(
            "artifact",
            "artifact_unload",
            { heroId: Number(donor) },
            `从英雄 ${donor} 回收鱼灵 ${held.artifactId}${held.pearlId ? ` / 鱼珠 ${held.pearlId}` : ""}`,
          ),
        );
        releaseHero(state, donor);
      }
    }
    if ((state.available.get(item.artifactId) || 0) < 1) {
      const protectedHolder = Object.entries(state.state).find(
        ([heroId, held]) =>
          protectedSet.has(heroId) && held.artifactId === item.artifactId,
      );
      if (protectedHolder) {
        throw new Error(
          `鱼灵 ${item.artifactId} 的剩余副本受英雄 ${protectedHolder[0]} 保护，无法继续装配`,
        );
      }
      throw new Error(`鱼灵 ${item.artifactId} 的可用副本不足`);
    }
    if (item.pearlId && state.pearl.has(item.pearlId)) {
      throw new Error(
        `鱼珠 ${item.pearlId} 仍被英雄 ${state.pearl.get(item.pearlId)} 占用`,
      );
    }
    actions.push(
      action(
        "artifact",
        "artifact_load",
        {
          heroId: Number(item.id),
          itemId: item.artifactId,
          targetHeroId: -1,
          pearlId: item.pearlId,
        },
        `为英雄 ${item.id} 装配鱼灵 ${item.artifactId} 与鱼珠 ${item.pearlId || "无"}`,
      ),
    );
    adjustCount(state.available, item.artifactId, -1);
    current.artifactId = item.artifactId;
    current.pearlId = item.pearlId;
    if (item.pearlId) state.pearl.set(item.pearlId, item.id);
  }
  for (const item of desired) {
    const current = state.state[item.id];
    if (
      current.artifactId !== item.artifactId ||
      current.pearlId !== item.pearlId
    ) {
      throw new Error(`鱼灵计划未能让英雄 ${item.id} 达到目标`);
    }
  }
  return actions;
}

/**
 * Move reusable pearl skills without treating a skill type as a unique object.
 * A physical pearl id stays exclusive, while every mounted skill plus
 * `pearlSkillStorage[skillId]` contributes to the available copy count.
 */
export function createPearlSkillPlan(
  roleInput,
  targetInput,
  { protectedHeroIds = [] } = {},
) {
  const role = normalizeRoleInput(roleInput);
  const target = normalizeTargetInput(targetInput);
  const protectedSet = new Set([...protectedHeroIds].map(String));
  const skills = Object.fromEntries(
    Object.entries(role.pearlMap).map(([id, data]) => [
      String(id),
      Number(data?.skillId) || 0,
    ]),
  );
  const storage = new Map(
    Object.entries(role.pearlSkillStorage || {})
      .map(([id, count]) => [Number(id), Number(count) || 0])
      .filter(([id, count]) => id > 0 && count > 0),
  );
  const locked = new Set();
  const actions = [];
  const targetPearls = [];
  if (target.internalRestore && target.formation.pearlSkills) {
    for (const [pearlId, wanted] of Object.entries(
      target.formation.pearlSkills,
    )) {
      targetPearls.push({
        pearlId: numericArtifact(pearlId),
        wanted: Number(wanted) || 0,
      });
    }
  } else {
    for (const hero of sortedHeroEntries(target)) {
      const pearlId = numericArtifact(hero.pearlId);
      const wanted = Number(hero.pearlSkillId) || 0;
      if (!pearlId) {
        if (wanted)
          throw new Error(`英雄 ${hero.id} 的目标鱼珠技能缺少鱼珠载体`);
        continue;
      }
      targetPearls.push({ pearlId, wanted });
    }
  }
  const demand = new Map();
  for (const { pearlId, wanted } of targetPearls) {
    if (pearlId && wanted > 0) {
      demand.set(wanted, (demand.get(wanted) || 0) + 1);
    }
  }
  const available = new Map(storage);
  for (const skillId of Object.values(skills)) {
    if (skillId > 0) adjustCount(available, skillId, 1);
  }
  for (const [skillId, needed] of demand) {
    const total = available.get(skillId) || 0;
    if (needed > total) {
      throw new Error(
        `鱼珠技能 ${skillId} 数量不足：目标需要 ${needed} 枚，账号共有 ${total} 枚`,
      );
    }
  }
  const targetPearlIds = new Set(
    targetPearls
      .map((item) => item.pearlId)
      .filter(Boolean)
      .map(String),
  );
  const pearlOwners = new Map();
  for (const hero of Object.values(role.heroes)) {
    const pearlId = numericArtifact(hero.pearlId);
    if (pearlId) pearlOwners.set(String(pearlId), String(hero.id));
  }
  for (const { pearlId, wanted } of targetPearls) {
    const key = String(pearlId);
    if ((Number(skills[key]) || 0) === wanted) locked.add(key);
  }
  for (const item of targetPearls.sort((a, b) => a.pearlId - b.pearlId)) {
    const { pearlId, wanted } = item;
    if (!pearlId) continue;
    const pearlKey = String(pearlId);
    if (!(pearlKey in skills)) skills[pearlKey] = 0;
    const current = skills[pearlKey] || 0;
    if (current === wanted || locked.has(pearlKey)) {
      locked.add(pearlKey);
      continue;
    }
    if (!wanted) {
      actions.push(
        action(
          "pearl",
          "pearl_unloadskill",
          { pearlId },
          `把鱼珠 ${pearlId} 的技能 ${current} 收回库存`,
        ),
      );
      skills[pearlKey] = 0;
      adjustCount(storage, current, 1);
      locked.add(pearlKey);
      continue;
    }
    if ((storage.get(wanted) || 0) > 0) {
      actions.push(
        action(
          "pearl",
          "pearl_replaceskill",
          { pearlId, skillId: wanted },
          `消耗一枚库存鱼珠，把鱼珠 ${pearlId} 的技能 ${current || "空"} 替换为 ${wanted}`,
          { targetSkill: wanted, returnedSkill: current },
        ),
      );
      adjustCount(storage, wanted, -1);
      adjustCount(storage, current, 1);
      skills[pearlKey] = wanted;
      locked.add(pearlKey);
      continue;
    }
    const holder = Object.keys(skills).find(
      (pid) => pid !== pearlKey && skills[pid] === wanted && !locked.has(pid),
    );
    if (!holder) {
      throw new Error(
        `鱼珠技能 ${wanted} 没有可用的库存或可交换副本，无法装配到鱼珠 ${pearlId}`,
      );
    }
    const ownerHero = pearlOwners.get(String(holder));
    if (
      ownerHero &&
      protectedSet.has(ownerHero) &&
      !targetPearlIds.has(String(holder))
    ) {
      throw new Error(
        `鱼珠技能交换需要改动受保护英雄 ${ownerHero} 的鱼珠 ${holder}`,
      );
    }
    actions.push(
      action(
        "pearl",
        "pearl_exchangeskill",
        { pearlId1: pearlId, pearlId2: Number(holder) },
        `将技能 ${wanted} 从鱼珠 ${holder} 交换到鱼珠 ${pearlId}`,
        { skillBefore: current, skillAtHolderBefore: wanted },
      ),
    );
    skills[holder] = current;
    skills[pearlKey] = wanted;
    locked.add(pearlKey);
  }
  for (const { pearlId, wanted } of targetPearls) {
    if (pearlId && (skills[String(pearlId)] || 0) !== wanted) {
      throw new Error(`鱼珠技能计划未能让鱼珠 ${pearlId} 达到目标 ${wanted}`);
    }
  }
  return actions;
}

export function createQuenchFacePlan(roleInput, targetInput) {
  const role = normalizeRoleInput(roleInput);
  const target = normalizeTargetInput(targetInput);
  const actions = [];
  for (const wanted of sortedHeroEntries(target)) {
    const currentHero = role.heroes[String(wanted.id)];
    if (!currentHero) throw new Error(`账号缺少目标英雄 ${wanted.id}`);
    for (let part = 1; part <= 4; part += 1) {
      const current =
        Number(currentHero.equipment?.[String(part)]?.curQuenchId) || 0;
      const desired = Number(wanted.equipment?.[part]?.curQuenchId) || 0;
      if (current === desired) continue;
      if (![0, 1].includes(current) || ![0, 1].includes(desired)) {
        throw new Error(
          `英雄 ${wanted.id} 装备 ${part} 的翻面状态不是可切换的 0/1`,
        );
      }
      actions.push(
        action(
          "quenchFace",
          "equipment_changequench",
          {
            heroId: Number(wanted.id),
            part,
          },
          `英雄 ${wanted.id} 装备 ${part} 从当前面 ${current} 切换到目标面 ${desired}`,
          {
            expectedFace: desired,
            previousFace: current,
          },
        ),
      );
    }
  }
  return actions;
}

/**
 * Reset types and learning types intentionally use different game maps.
 * Resets are only needed when current level exceeds target; learning fills gaps.
 */
export function createResearchPlan(roleInput, targetInput) {
  const role = normalizeRoleInput(roleInput);
  const target = normalizeTargetInput(targetInput);
  const current = { ...role.legionResearch };
  const wanted = { ...target.formation.legionResearch };
  const knownLearnIds = new Set(
    Object.values(LEGION_TECH_TYPE_MAP)
      .flat()
      .map((id) => String(id)),
  );
  for (const id of Object.keys(wanted)) {
    if (!knownLearnIds.has(String(id))) {
      throw new Error(`目标军团科技包含未知 researchId ${id}`);
    }
  }
  const resetTypes = [];
  for (let type = 1; type <= 6; type += 1) {
    const ids = LEGION_TECH_RESET_TYPE_MAP[type] || [];
    const needsReset = ids.some(
      (id) =>
        (Number(current[String(id)]) || 0) > (Number(wanted[String(id)]) || 0),
    );
    if (needsReset) resetTypes.push(type);
  }
  const actions = [];
  const simulated = { ...current };
  for (const type of resetTypes) {
    actions.push(
      action(
        "research",
        "legion_resetresearch",
        {
          type,
          advanced: false,
        },
        `重置方向不匹配的军团科技类型 ${type}`,
      ),
    );
    for (const id of LEGION_TECH_RESET_TYPE_MAP[type] || []) {
      simulated[String(id)] = 0;
    }
  }
  for (let type = 1; type <= 6; type += 1) {
    const ids = [...(LEGION_TECH_TYPE_MAP[type] || [])]
      .map(Number)
      .sort((a, b) => a - b);
    for (const id of ids) {
      const level = Number(wanted[String(id)]) || 0;
      let have = Number(simulated[String(id)]) || 0;
      if (have > level) {
        throw new Error(
          `科技 ${id} 当前 ${have} 级高于目标 ${level} 级，但重置计划未覆盖`,
        );
      }
      if (have >= level) continue;
      const max = Number(LEGION_TECH_MAX_LEVEL[String(id)]) || 0;
      if (level >= max && max > 0) {
        actions.push(
          action(
            "research",
            "legion_research",
            {
              researchId: id,
              isMax: true,
            },
            `将科技 ${id} 直接学习到满级 ${max}`,
            {
              researchId: id,
              expectedLevel: max,
              isMax: true,
            },
          ),
        );
        have = max;
      } else {
        while (have < level) {
          have += 1;
          actions.push(
            action(
              "research",
              "legion_research",
              {
                researchId: id,
                isMax: false,
              },
              `学习科技 ${id} 到 ${have}/${level} 级`,
              {
                researchId: id,
                expectedLevel: have,
                isMax: false,
              },
            ),
          );
        }
      }
      simulated[String(id)] = have;
    }
  }
  return actions;
}

function buildGlobalActions(roleInput, targetInput) {
  const role = normalizeRoleInput(roleInput);
  const target = normalizeTargetInput(targetInput);
  const f = target.formation;
  const actions = [];
  if (role.lordWeaponId !== f.lordWeaponId) {
    actions.push(
      action(
        "weapon",
        "lordweapon_changedefaultweapon",
        {
          weaponId: f.lordWeaponId,
        },
        `主武器 ${role.lordWeaponId} → ${f.lordWeaponId}`,
        {
          expectedWeaponId: f.lordWeaponId,
        },
      ),
    );
  }
  if (role.pet.petUId !== f.petUId || role.pet.petId !== f.petId) {
    if (!f.petUId && role.pet.petUId) {
      throw new Error("当前版本没有验证清空宠物的写入协议，不能执行宠物卸载");
    }
    if (f.petUId && role.pet.petUId !== f.petUId) {
      actions.push(
        action(
          "pet",
          "pet_load",
          {
            slotUId: { slot: 1, uId: f.petUId },
          },
          `宠物 ${role.pet.petUId || "空"} → ${f.petUId}`,
          {
            expectedPetUId: f.petUId,
            expectedPetId: f.petId,
          },
        ),
      );
    }
  }
  for (const wanted of sortedHeroEntries(target)) {
    const currentHero = role.heroes[String(wanted.id)];
    if (!currentHero) throw new Error(`账号缺少目标英雄 ${wanted.id}`);
    const currentSkin = Number(currentHero.useSkin) || 0;
    const wantedSkin = Number(wanted.useSkin) || 0;
    if (currentSkin !== wantedSkin) {
      actions.push(
        action(
          "skin",
          "hero_useskin",
          {
            heroId: Number(wanted.id),
            skinId: wantedSkin,
          },
          `英雄 ${wanted.id} 皮肤 ${currentSkin} → ${wantedSkin}`,
          {
            expectedSkinId: wantedSkin,
          },
        ),
      );
    }
  }
  return actions;
}

/** Compute cleanup actions only; swaps are planned separately by createPreview. */
export function createCleanupPlan(
  roleInput,
  targetInput,
  { protectedHeroIds = [], stages = CLEANUP_STAGES } = {},
) {
  const role = normalizeRoleInput(roleInput);
  const target = normalizeTargetInput(targetInput);
  if (Number(role.roleId) !== Number(target.roleId)) {
    throw new Error(
      `账号角色 ${role.roleId} 与预设角色 ${target.roleId} 不一致`,
    );
  }
  const allowed = new Set(stages);
  const actions = [];
  const warnings = [];
  for (const [id, wanted] of Object.entries(target.formation.heroes)) {
    const donor = role.heroes[id];
    if (donor && wanted.trumpId && donor.trumpId !== wanted.trumpId) {
      warnings.push(
        `英雄 ${id} 的 trumpId 当前为 ${donor.trumpId}，目标为 ${wanted.trumpId}；该字段没有直接写命令，将在最终验收中核对。`,
      );
    }
  }
  if (allowed.has("position")) {
    actions.push(...createPositionPlan(role, target, { protectedHeroIds }));
  }
  if (allowed.has("artifact")) {
    actions.push(...createArtifactPlan(role, target, { protectedHeroIds }));
  }
  if (allowed.has("pearl")) {
    actions.push(...createPearlSkillPlan(role, target, { protectedHeroIds }));
  }
  if (allowed.has("quenchFace"))
    actions.push(...createQuenchFacePlan(role, target));
  if (allowed.has("research"))
    actions.push(...createResearchPlan(role, target));
  if (allowed.has("weapon") || allowed.has("pet") || allowed.has("skin")) {
    actions.push(
      ...buildGlobalActions(role, target).filter((entry) =>
        allowed.has(entry.stage),
      ),
    );
  }
  const rank = Object.fromEntries(
    CLEANUP_STAGES.map((stage, index) => [stage, index]),
  );
  actions.sort((a, b) => (rank[a.stage] ?? 99) - (rank[b.stage] ?? 99));
  return { actions, warnings };
}

function previewHash(role, target, assignment, actions) {
  return stableHash(
    {
      roleId: role.roleId,
      power: role.power,
      lordWeaponId: role.lordWeaponId,
      toyLevel: role.toyLevel,
      pet: role.pet,
      battleTeam: role.battleTeam,
      legionResearch: role.legionResearch,
      pearlMap: role.pearlMap,
      pearlSkillStorage: role.pearlSkillStorage,
      artifactInventory: role.artifactInventory,
      enchantMap: role.enchantMap,
      roleHeroes: Object.fromEntries(
        Object.values(role.heroes).map((hero) => [
          hero.id,
          {
            fingerprint: hero.coreFingerprint,
            artifactId: hero.artifactId,
            pearlId: hero.pearlId,
          },
        ]),
      ),
      targetName: target.name,
      target,
      assignment,
      actions,
    },
    24,
  );
}

/** Static preview. No I/O and no writes. */
export function createPreview(
  roleInput,
  targetInput,
  { protectedHeroIds = [], weights = {} } = {},
) {
  const role = normalizeRoleInput(roleInput);
  const target = normalizeTargetInput(targetInput);
  if (Number(role.roleId) !== Number(target.roleId)) {
    throw new Error(
      `账号角色 ${role.roleId} 与预设角色 ${target.roleId} 不一致`,
    );
  }
  const protectedSet = new Set([...protectedHeroIds].map(String));
  for (const id of protectedSet) {
    if (!role.heroes[id]) throw new Error(`受保护英雄 ${id} 不在当前角色中`);
  }
  const templates = buildTemplates(target);
  const allBundles = buildBundles(role);
  const fixed = {};
  const movableTemplates = {};
  for (const [identity, template] of Object.entries(templates)) {
    if (protectedSet.has(identity)) fixed[identity] = identity;
    else movableTemplates[identity] = template;
  }
  const movableBundles = Object.fromEntries(
    Object.entries(allBundles).filter(([id]) => !protectedSet.has(id)),
  );
  if (
    Object.keys(movableTemplates).length > Object.keys(movableBundles).length
  ) {
    throw new Error("可用培养包不足");
  }
  const solved = Object.keys(movableTemplates).length
    ? solveAssignment({
        templates: movableTemplates,
        bundles: movableBundles,
        weights,
      })
    : { total: 0, tieBreaker: 0, assignment: {}, pairScores: {} };
  const assignment = { ...fixed, ...solved.assignment };
  const plan = buildSwapPlan({
    currentOwners: currentOwners(role),
    desiredAssignment: assignment,
  });
  const afterSwaps = simulateSwaps(role, plan.swaps);
  const cleanup = createCleanupPlan(afterSwaps, target, {
    protectedHeroIds: protectedSet,
  });
  const swapActions = plan.swaps.map((swap) =>
    action(
      "swap",
      "hero_exchange",
      {
        heroId: String(swap.heroId),
        targetHeroId: Number(swap.targetHeroId),
      },
      `将培养包 ${swap.movesBundle} 分配给英雄 ${swap.heroId}，置换出 ${swap.displacedBundle}`,
      swap,
    ),
  );
  const actions = [...swapActions, ...cleanup.actions];
  const counts = actions.reduce((acc, item) => {
    acc[item.stage] = (acc[item.stage] || 0) + 1;
    return acc;
  }, {});
  const pairScores = {
    ...Object.fromEntries(
      Object.keys(fixed).map((id) => [
        id,
        scorePair(templates[id], allBundles[id], weights),
      ]),
    ),
    ...solved.pairScores,
  };
  const warnings = [...cleanup.warnings];
  if (role.power !== target.formation.power && target.formation.power > 0) {
    warnings.push(
      `目标预设面板战力 ${target.formation.power} 与当前 ${role.power} 不同，以锚点对齐为目标并接受服务器最终战力回读。`,
    );
  }
  const owners = plan.finalOwners;
  return {
    schemaVersion: 1,
    mode: "read_only",
    roleId: role.roleId,
    targetName: target.name,
    teamId: target.teamId,
    current: {
      power: role.power,
      lordWeaponId: role.lordWeaponId,
      toyLevel: role.toyLevel,
      pet: role.pet,
      battleTeam: role.battleTeam,
    },
    target: {
      power: target.formation.power,
      lordWeaponId: target.formation.lordWeaponId,
      toyLevel: target.formation.toyLevel,
      petUId: target.formation.petUId,
      battleTeam: target.formation.battleTeam,
    },
    assignment,
    owners,
    score: {
      total: Number(
        (
          solved.total +
          Object.keys(fixed).reduce(
            (sum, id) =>
              sum + scorePair(templates[id], allBundles[id], weights).total,
            0,
          )
        ).toFixed(6),
      ),
      tieBreaker:
        solved.tieBreaker +
        Object.keys(fixed).reduce(
          (sum, id) =>
            sum + scorePair(templates[id], allBundles[id], weights).tieBreaker,
          0,
        ),
      pairScores,
    },
    swaps: plan.swaps,
    actions,
    counts,
    protectedHeroIds: [...protectedSet],
    warnings,
    planHash: previewHash(role, target, assignment, actions),
  };
}

export function finalVerification(roleInput, targetInput) {
  const role = normalizeRoleInput(roleInput);
  const target = normalizeTargetInput(targetInput);
  const mismatches = collectStateMismatches(role, target);
  return { ok: mismatches.length === 0, mismatches };
}
