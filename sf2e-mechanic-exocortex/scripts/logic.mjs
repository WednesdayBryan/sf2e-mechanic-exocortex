/**
 * SF2e Mechanic Exocortex: rules data and pure math (no Foundry calls), so the test page can check it.
 * Turret rules: Starfinder Tech Core pg. 38 (https://2e.aonsrd.com/classes/7-mechanic/exocortex).
 * Modify rules: Tech Core pg. 36 (https://2e.aonsrd.com/actions/546-modify).
 */

export const MODULE_ID = "sf2e-mechanic-exocortex";

/** Roll option the module adds to a turret damage roll when the target has Hardness or is an object (Bunker Buster). */
export const HARDNESS_OPTION = "sf2e-exocortex:target-hardness";

export const CONTROL_RANGE = 150; // feet: the mechanic must be this close to fire the turret
export const DEPLOY_RANGE = 30; // feet: Deploy Turret places it this far away at most
export const STORED_REGEN = 5; // HP regained at the end of the mechanic's turn while stored

export const AON = {
  exocortex: "https://2e.aonsrd.com/classes/7-mechanic/exocortex",
  modify: "https://2e.aonsrd.com/actions/546-modify"
};

/** The six turret arrays. */
export const ARRAYS = {
  chaingun: { label: "Chaingun", damageType: "piercing", range: 90, trait: "analog", group: "projectile" },
  disintegrator: { label: "Disintegrator", damageType: "acid", range: 60, trait: "tech", group: "corrosive" },
  "laser-beam": { label: "Laser Beam", damageType: "fire", range: 60, trait: "tech", group: "laser" },
  thunderclap: { label: "Thunderclap", damageType: "sonic", range: 60, trait: "tech", group: "sonic" },
  "volt-thrower": { label: "Volt Thrower", damageType: "electricity", range: 60, trait: "tech", group: "shock" },
  "zero-emitter": { label: "Zero Emitter", damageType: "cold", range: 60, trait: "tech", group: "cryo" }
};

export const GRADES = ["commercial", "tactical", "advanced", "superior", "elite", "ultimate", "paragon"];
export const UPGRADE_SLOTS = 2;
export const RANK_LABELS = ["Untrained", "Trained", "Expert", "Master", "Legendary"];

export function turretHardness(level) {
  return level >= 15 ? 20 : level >= 10 ? 15 : level >= 5 ? 10 : 5;
}

/** Fortitude and Reflex proficiency rank: trained, expert at 10th, master at 15th. */
export function turretSaveRank(level) {
  return level >= 15 ? 3 : level >= 10 ? 2 : 1;
}

export function turretSaveBonus(level, intMod) {
  return level + 2 * turretSaveRank(level) + intMod;
}

/** 10 HP plus (2 + Intelligence modifier) per level. */
export function turretMaxHP(level, intMod) {
  return Math.max(1, 10 + (2 + intMod) * level);
}

export function brokenThreshold(maxHP) {
  return Math.floor(maxHP / 2);
}

export function isBroken(hp, maxHP) {
  return hp <= brokenThreshold(maxHP);
}

/** All of the turret's numbers from the mechanic's level, Intelligence modifier and class DC. */
export function turretStats({ level, intMod, classDC }) {
  const hpMax = turretMaxHP(level, intMod);
  const save = turretSaveBonus(level, intMod);
  return {
    level,
    ac: classDC,
    hardness: turretHardness(level),
    hpMax,
    brokenThreshold: brokenThreshold(hpMax),
    saveRank: turretSaveRank(level),
    fortitude: save,
    reflex: save
  };
}

/**
 * The actor update that brings a turret NPC's source data in line with the stats.
 * Returns {} when nothing needs to change. A new link (or `fullHeal`) sets HP to the maximum;
 * otherwise current HP is only lowered if it is now above the maximum.
 */
export function turretActorUpdate(source, stats, { fullHeal = false } = {}) {
  const sys = source?.system ?? {};
  const changes = {};
  const set = (path, current, value) => {
    if (current !== value) changes[path] = value;
  };
  set("system.details.level.value", sys.details?.level?.value, stats.level);
  set("system.attributes.ac.value", sys.attributes?.ac?.value, stats.ac);
  set("system.attributes.hardness.value", sys.attributes?.hardness?.value, stats.hardness);
  set("system.attributes.hp.max", sys.attributes?.hp?.max, stats.hpMax);
  const hp = sys.attributes?.hp?.value ?? 0;
  const newHP = fullHeal ? stats.hpMax : Math.min(hp, stats.hpMax);
  set("system.attributes.hp.value", hp, newHP);
  set("system.saves.fortitude.value", sys.saves?.fortitude?.value, stats.fortitude);
  set("system.saves.reflex.value", sys.saves?.reflex?.value, stats.reflex);
  const senses = Array.isArray(sys.perception?.senses) ? sys.perception.senses : [];
  if (!senses.some((s) => s?.type === "darkvision")) {
    changes["system.perception.senses"] = [...senses, { type: "darkvision" }];
  }
  return changes;
}

/** HP after regaining `amount` while stored (never above the maximum). */
export function regainHP(current, max, amount = STORED_REGEN) {
  return Math.min(max, Math.max(0, current) + amount);
}

/** How far the mechanic can Modify the turret: within reach, 60 feet with Remote Mods, 150 feet at 15th level. */
export function modifyRange({ level, reach = 5, remoteMods = false }) {
  if (!remoteMods) return reach;
  return level >= 15 ? 150 : 60;
}

/** Source data for the turret's weapon on the mechanic's sheet. */
export function turretWeaponSource(arrayKey, { name = "Turret", img } = {}) {
  const array = ARRAYS[arrayKey] ?? ARRAYS.chaingun;
  return {
    name,
    type: "weapon",
    img: img ?? "systems/sf2e/icons/equipment/weapons/teal-sci-fi-gun.webp",
    system: {
      slug: "mechanic-turret",
      category: "martial",
      group: array.group,
      baseItem: null,
      damage: { dice: 1, die: "d8", damageType: array.damageType },
      range: array.range,
      reload: { value: null },
      ammo: null,
      expend: null,
      grade: "commercial",
      traits: { value: [array.trait], rarity: "common", otherTags: ["mechanic-turret"] },
      usage: { value: "worngloves" },
      equipped: { carryType: "worn", inSlot: true, handsHeld: 0 },
      bulk: { value: 0 },
      price: { value: {} },
      quantity: 1,
      subitems: [],
      description: {
        value: `<p>Your mechanic's exocortex turret. Its upgrade slots are on your custom rig. See <a href="${AON.exocortex}">Exocortex</a>.</p>`
      }
    },
    flags: { [MODULE_ID]: { turret: true, array: arrayKey } }
  };
}

/** The weapon update that switches the turret to another array. */
export function arrayUpdate(arrayKey) {
  const array = ARRAYS[arrayKey];
  if (!array) return null;
  return {
    "system.group": array.group,
    "system.damage.damageType": array.damageType,
    "system.range": array.range,
    "system.traits.value": [array.trait],
    [`flags.${MODULE_ID}.array`]: arrayKey
  };
}

/** Which array a turret weapon uses (from the flag, else from its damage type). */
export function arrayOf(weaponSource) {
  const flagged = weaponSource?.flags?.[MODULE_ID]?.array;
  if (flagged && ARRAYS[flagged]) return flagged;
  const type = weaponSource?.system?.damage?.damageType;
  return Object.keys(ARRAYS).find((k) => ARRAYS[k].damageType === type) ?? "chaingun";
}

/**
 * The mods that can be applied to the turret. `weapon` mods come from Modify; `turret` mods from the Turret exocortex.
 * `rules(weaponId, intMod)` returns the rule elements for the effect placed on the mechanic.
 */
export const MODS = [
  {
    key: "bunker-buster",
    label: "Bunker Buster",
    source: "weapon",
    summary: "+5 damage to an object, structure, vehicle or creature with Hardness.",
    rules: (weaponId) => [
      { key: "FlatModifier", selector: `${weaponId}-damage`, value: 5, label: "Bunker Buster", predicate: [HARDNESS_OPTION] }
    ]
  },
  {
    key: "incapacitant",
    label: "Incapacitant",
    source: "weapon",
    summary: "The turret gains the nonlethal trait.",
    rules: (weaponId) => [
      { key: "AdjustStrike", mode: "add", property: "weapon-traits", value: "nonlethal", definition: [`item:id:${weaponId}`] }
    ]
  },
  {
    key: "long-range-propulsors",
    label: "Long-range Propulsors",
    source: "weapon",
    summary: "+30 feet to the turret's range increment.",
    rules: (weaponId) => [
      { key: "AdjustStrike", mode: "add", property: "range-increment", value: 30, definition: [`item:id:${weaponId}`] }
    ]
  },
  {
    key: "troubleshoot",
    label: "Troubleshoot",
    source: "weapon",
    summary: "Reduce the turret's glitching value by 1.",
    instant: true
  },
  {
    key: "pinpoint-shot",
    label: "Pinpoint Shot",
    source: "turret",
    summary: "Increase the turret's damage by your Intelligence modifier.",
    rules: (weaponId, intMod) => [
      { key: "FlatModifier", selector: `${weaponId}-damage`, value: intMod, label: "Pinpoint Shot" }
    ]
  },
  {
    key: "shift-array",
    label: "Shift Array",
    source: "turret",
    summary: "Change the turret's selected array.",
    instant: true
  }
];

export function modByKey(key) {
  return MODS.find((m) => m.key === key) ?? null;
}

/** Effect item placed on the mechanic for a lasting mod: it ends at the end of the mechanic's next turn. */
export function modEffectSource(mod, { weaponId, intMod, img }) {
  return {
    type: "effect",
    name: `Modify: ${mod.label}`,
    img: img ?? "systems/sf2e/icons/equipment/other/control-panel-handheld.webp",
    system: {
      slug: `exocortex-mod-${mod.key}`,
      description: { value: `<p>${mod.summary} Applied to the turret with <a href="${AON.modify}">Modify</a>; it lasts until the end of your next turn.</p>` },
      duration: { value: 1, unit: "rounds", expiry: "turn-end", sustained: false },
      tokenIcon: { show: true },
      rules: mod.rules(weaponId, intMod)
    },
    flags: { [MODULE_ID]: { mod: mod.key, weaponId } }
  };
}

/** Number of upgrade slots in use, from the weapon's subitems. */
export function upgradesInstalled(subitems) {
  return (subitems ?? []).filter((s) => String(s?.system?.usage?.value ?? "").startsWith("installed")).length;
}

/** Why the mechanic can't fire the turret right now, or null if it can. */
export function fireBlocker({ deployed, broken, distance }) {
  if (!deployed) return "Your turret isn't deployed. Use Deploy Turret first.";
  if (broken) return "Your turret is broken and can't Strike.";
  if (typeof distance === "number" && distance > CONTROL_RANGE) {
    return `You're ${distance} feet from your turret; you must be within ${CONTROL_RANGE} feet to fire it.`;
  }
  return null;
}

/** Why the mechanic can't Modify the turret right now, or null if it can. */
export function modifyBlocker({ deployed, distance, range }) {
  if (!deployed) return null; // stored in the custom rig: always within reach
  if (typeof distance === "number" && distance > range) {
    return `Your turret is ${distance} feet away; you can Modify it within ${range} feet.`;
  }
  return null;
}
