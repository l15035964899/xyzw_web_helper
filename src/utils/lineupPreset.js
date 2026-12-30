function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** Browser-side mirror of the backend anchor encoder used in saved target presets. */
export function extractEquipmentAnchors(hero) {
  const equipment = hero?.equipment || {};
  const result = { times: [0, 0, 0, 0], red: {}, orange: {} };
  for (let part = 1; part <= 4; part += 1) {
    const item = equipment[String(part)] || equipment[part] || null;
    result.times[part - 1] = Number(item?.quenchTimes) || 0;
    for (const [field, face] of [
      ["quenches", 1],
      ["quenches2", 2],
    ]) {
      const entries = item?.[field];
      if (!entries || typeof entries !== "object") continue;
      for (const [slot, entry] of Object.entries(entries)) {
        if (!entry?.colorId || !entry?.attrId || !entry?.attrNum) continue;
        const key = `${part}-${face}-${slot}`;
        const value = `${entry.attrId}:${entry.attrNum}`;
        if (entry.colorId === 6) result.red[key] = value;
        else if (entry.colorId === 5) result.orange[key] = value;
      }
    }
  }
  return result;
}

/** Build the same schemaVersion=1 target shape exported by 萝萝阵容. */
export function buildFullLineupPreset({
  id,
  name,
  role,
  teamId,
  teamInfo,
  editingHeroes,
  weaponId,
}) {
  const heroes = {};
  const battleTeam = {};
  for (const slotHero of [...editingHeroes].sort(
    (left, right) => Number(left.position) - Number(right.position),
  )) {
    const heroId = String(slotHero.heroId);
    const raw = role?.heroes?.[heroId] || {};
    const slotInfo =
      teamInfo?.[slotHero.position] ||
      teamInfo?.[String(slotHero.position)] ||
      {};
    const equipment = {};
    for (let part = 1; part <= 4; part += 1) {
      equipment[part] = JSON.parse(
        JSON.stringify(
          raw.equipment?.[String(part)] ||
            raw.equipment?.[part] || {
              curQuenchId: 0,
              quenchTimes: 0,
              quenchTimes2: 0,
              quenches: {},
              quenches2: {},
            },
        ),
      );
    }
    const artifactId = Number(raw.artifactId ?? slotInfo.artifactId ?? -1);
    const pearlId = Number(raw.pearlId ?? slotInfo.pearlId) || 0;
    const pearlSkillId =
      Number(raw.pearlSkillId ?? role?.pearlMap?.[String(pearlId)]?.skillId) ||
      0;
    const trumpId = Number(raw.trumpId ?? raw.curTrump) || 0;
    heroes[heroId] = {
      id: heroId,
      level: Number(raw.level ?? slotInfo.level) || 0,
      order: Number(raw.order) || 0,
      artifactId,
      pearlId,
      pearlSkillId,
      trumpId,
      trumpId2: Number(raw.trumpId2) || 0,
      transTrumpId: Number(raw.transTrumpId) || 0,
      curTrump: Number(raw.curTrump ?? trumpId) || trumpId,
      useSkin: Number(raw.useSkin) || 0,
      equipment,
      equipmentAnchors: extractEquipmentAnchors({ equipment }),
      appendSkill: Array.isArray(raw.appendSkill)
        ? JSON.parse(JSON.stringify(raw.appendSkill))
        : [],
    };
    battleTeam[Number(slotHero.position)] = heroId;
  }
  const lordWeaponId = Number(role?.lordWeaponId ?? weaponId) || 0;
  const weaponData = isObject(role?.lordWeapon)
    ? role.lordWeapon[String(lordWeaponId)] || role.lordWeapon[lordWeaponId]
    : null;
  const pet = isObject(role?.pet) ? role.pet : {};
  return {
    schemaVersion: 1,
    uid: String(id),
    id: String(id),
    name: String(name),
    roleId: Number(role?.roleId) || 0,
    teamId: Number(teamId),
    savedAt: Date.now(),
    formation: {
      roleId: Number(role?.roleId) || 0,
      presetTeamId: Number(teamId),
      power: Number(role?.power) || 0,
      lordWeaponId,
      petUId: String(pet.petUId || ""),
      petId: Number(pet.petId) || 0,
      petLevel: Number(pet.petLevel ?? pet.level) || 0,
      toyLevel:
        Number(weaponData?.level ?? weaponData?.toyLevel ?? role?.toyLevel) ||
        0,
      battleTeam,
      heroes,
      legionResearch: JSON.parse(JSON.stringify(role?.legionResearch || {})),
      enchantMap: JSON.parse(JSON.stringify(role?.enchantMap || {})),
    },
  };
}
