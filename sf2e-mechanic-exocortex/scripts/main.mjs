/**
 * SF2e Mechanic Exocortex: Foundry glue for the mechanic's turret.
 *
 * - The turret's weapon is a real weapon item on the mechanic (array, grade, installed upgrades), so the attack
 *   modifier, proficiency, feats and multiple attack penalty all come from the mechanic.
 * - The turret on the map is an ordinary system NPC linked to the mechanic by flags. The module keeps its level,
 *   AC, HP, Hardness, saves and darkvision in line with the mechanic.
 * - Turret Strikes are measured from the turret's token instead of the mechanic's.
 * No actor or item types are added, so disabling the module never breaks a world.
 */
import {
  ARRAYS, CONTROL_RANGE, DEPLOY_RANGE, HARDNESS_OPTION, MODS, MODULE_ID, STORED_REGEN,
  arrayOf, arrayUpdate, fireBlocker, isBroken, modByKey, modEffectSource, modifyBlocker, modifyRange, regainHP,
  turretActorUpdate, turretStats, turretWeaponSource, upgradesInstalled
} from "./logic.mjs";
import { esc, renderPanel } from "./render.mjs";

const fu = foundry.utils;
const { ApplicationV2, DialogV2 } = foundry.applications.api;
const SOCKET = `module.${MODULE_ID}`;

/* ------------------------------ lookups ------------------------------ */

export function isTurretWeapon(item) {
  return item?.type === "weapon" && !!(item.flags?.[MODULE_ID]?.turret || item.system?.traits?.otherTags?.includes("mechanic-turret"));
}

export function turretWeapon(mechanic) {
  return mechanic?.itemTypes?.weapon?.find(isTurretWeapon) ?? null;
}

export function turretActor(mechanic) {
  const id = mechanic?.flags?.[MODULE_ID]?.turretId;
  return id ? (game.actors.get(id) ?? null) : null;
}

export function mechanicOf(turret) {
  const id = turret?.flags?.[MODULE_ID]?.mechanicId;
  return id ? (game.actors.get(id) ?? null) : null;
}

const isTurretNPC = (actor) => !!actor?.flags?.[MODULE_ID]?.mechanicId;
const isLinkedMechanic = (actor) => !!actor?.flags?.[MODULE_ID]?.turretId;
const hasTurretFeature = (actor) => actor?.type === "character" && actor.itemTypes.feat.some((f) => f.slug === "turret");
const isActiveGM = () => game.user === game.users.activeGM;

/** The turret's token on a scene (the viewed scene by default). */
function turretToken(turret, scene = canvas?.scene) {
  if (!turret || !scene) return null;
  return scene.tokens.find((t) => t.actorId === turret.id) ?? null;
}

/** The mechanic's token on the same scene. */
function mechanicToken(mechanic, scene = canvas?.scene) {
  if (!mechanic || !scene) return null;
  return scene.tokens.find((t) => t.actorId === mechanic.id && t.actorLink) ?? scene.tokens.find((t) => t.actorId === mechanic.id) ?? null;
}

/** Distance in feet between two token documents, or null if either isn't drawn. */
function tokenDistance(a, b) {
  const ta = a?.object;
  const tb = b?.object;
  if (!ta || !tb) return null;
  if (typeof ta.distanceTo === "function") return ta.distanceTo(tb);
  return Math.round(canvas.grid.measurePath([ta.center, tb.center]).distance);
}

/** Level, Intelligence modifier and class DC of the mechanic. */
function mechanicNumbers(mechanic) {
  const level = mechanic.level ?? mechanic.system.details?.level?.value ?? 1;
  const intMod = mechanic.system.abilities?.int?.mod ?? 0;
  const classDC = mechanic.classDC?.dc?.value ?? mechanic.system.attributes?.classDC?.value ?? 10 + level + 2 + intMod;
  return { level, intMod, classDC };
}

function turretHP(turret) {
  const hp = turret?.system?.attributes?.hp ?? {};
  return { value: hp.value ?? 0, max: hp.max ?? 0 };
}

function glitchingValue(actor) {
  const c = actor?.itemTypes?.condition?.find((i) => i.slug === "glitching");
  return c ? (c.value ?? c.system?.value?.value ?? 1) : 0;
}

/** Does this roll target count for Bunker Buster? */
function targetHasHardness(actor) {
  if (!actor) return false;
  if ((actor.hardness ?? 0) > 0) return true;
  if (actor.type === "vehicle") return true;
  return !!actor.system?.traits?.value?.includes?.("object");
}

/* ------------------------------ GM requests (socket) ------------------------------ */

const handlers = {
  async createToken({ turretId, sceneId, x, y }) {
    const turret = game.actors.get(turretId);
    const scene = game.scenes.get(sceneId);
    if (!turret || !scene) return;
    if (turretToken(turret, scene)) return;
    const doc = await turret.getTokenDocument({ x, y, actorLink: true });
    await scene.createEmbeddedDocuments("Token", [doc.toObject()]);
  },
  async deleteTokens({ turretId, sceneId }) {
    const scenes = sceneId ? [game.scenes.get(sceneId)].filter(Boolean) : game.scenes.contents;
    for (const scene of scenes) {
      const ids = scene.tokens.filter((t) => t.actorId === turretId).map((t) => t.id);
      if (ids.length) await scene.deleteEmbeddedDocuments("Token", ids);
    }
  },
  async fullHeal({ mechanicId }) {
    const mechanic = game.actors.get(mechanicId);
    if (mechanic) await syncTurret(mechanic, { fullHeal: true });
  }
};

async function gmRequest(type, data) {
  if (game.user.isGM) return handlers[type](data);
  if (!game.users.activeGM) {
    ui.notifications.warn("A GM needs to be logged in to do that.");
    return;
  }
  game.socket.emit(SOCKET, { type, data });
}

/* ------------------------------ keeping the turret's stats current ------------------------------ */

const pendingSync = new Map();

function queueSync(mechanic) {
  if (!isActiveGM() || !turretActor(mechanic)) return;
  clearTimeout(pendingSync.get(mechanic.id));
  pendingSync.set(
    mechanic.id,
    setTimeout(() => {
      pendingSync.delete(mechanic.id);
      syncTurret(mechanic).catch((e) => console.error(`${MODULE_ID} | sync failed`, e));
    }, 300)
  );
}

export async function syncTurret(mechanic, { fullHeal = false } = {}) {
  const turret = turretActor(mechanic);
  if (!turret) return;
  const stats = turretStats(mechanicNumbers(mechanic));
  const changes = turretActorUpdate(turret._source, stats, { fullHeal });
  if (!fu.isEmpty(changes)) await turret.update(changes, { [MODULE_ID]: { sync: true } });
  await updateBroken(turret);
}

/** Add or remove the Broken condition to match the turret's HP. */
async function updateBroken(turret) {
  const { value, max } = turretHP(turret);
  if (!max) return;
  const broken = isBroken(value, max);
  const has = turret.hasCondition?.("broken");
  try {
    if (broken && !has) await turret.increaseCondition("broken");
    else if (!broken && has) await turret.decreaseCondition("broken", { forceRemove: true });
  } catch (e) {
    console.warn(`${MODULE_ID} | couldn't update the Broken condition`, e);
  }
}

/** At 0 HP the turret collapses and returns to the custom rig. */
async function collapse(turret) {
  await handlers.deleteTokens({ turretId: turret.id });
  const mechanic = mechanicOf(turret);
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: mechanic ?? turret }),
    content: `<p><strong>${esc(turret.name)}</strong> is reduced to 0 Hit Points, collapses and returns to the custom rig.</p>`
  });
}

/* ------------------------------ Strikes from the turret's square ------------------------------ */

/** While set, the mechanic's getActiveTokens returns the turret's token, so the system measures from it. */
let ORIGIN = null;

function patchCharacter() {
  const Cls = CONFIG.PF2E?.Actor?.documentClasses?.character;
  if (!Cls) {
    console.error(`${MODULE_ID} | character document class not found; turret Strikes will use the mechanic's token`);
    return;
  }
  const proto = Cls.prototype;
  const getActiveTokens = proto.getActiveTokens;
  proto.getActiveTokens = function (linked, document) {
    if (ORIGIN && ORIGIN.actorId === this.id) {
      return document ? [ORIGIN.token] : [ORIGIN.token.object].filter(Boolean);
    }
    return getActiveTokens.call(this, linked, document);
  };
  const prepareAttacks = proto.prepareAttacks;
  proto.prepareAttacks = function (...args) {
    const attacks = prepareAttacks.apply(this, args);
    try {
      for (const attack of attacks) if (isTurretWeapon(attack.item)) wrapTurretAttack(this, attack);
    } catch (e) {
      console.error(`${MODULE_ID} | couldn't wrap the turret Strike`, e);
    }
    return attacks;
  };
}

function wrapTurretAttack(actor, attack) {
  for (const variant of attack.variants ?? []) {
    const roll = variant.roll;
    variant.roll = (params = {}) => rollFromTurret(actor, roll, params, "attack");
  }
  if (attack.variants?.[0]) attack.roll = attack.attack = attack.variants[0].roll;
  for (const method of ["damage", "critical"]) {
    const fn = attack[method];
    if (typeof fn === "function") attack[method] = (params = {}) => rollFromTurret(actor, fn, params, "damage");
  }
  for (const alt of attack.altUsages ?? []) if (alt !== attack) wrapTurretAttack(actor, alt);
}

/**
 * Run a turret Strike or damage roll with the turret's token as the origin. The system picks the origin token
 * synchronously when the roll starts, so ORIGIN only needs to be set for that call.
 */
function rollFromTurret(mechanic, fn, params, kind) {
  if (params?.getFormula) return fn(params);
  const turret = turretActor(mechanic);
  if (!turret) return fn(params); // no linked turret NPC: roll from the mechanic as usual
  const token = turretToken(turret);

  if (kind === "attack") {
    const hp = turretHP(turret);
    const blocker = fireBlocker({
      deployed: !!token,
      broken: hp.max > 0 && isBroken(hp.value, hp.max),
      distance: token ? tokenDistance(mechanicToken(mechanic), token) : null
    });
    if (blocker) {
      ui.notifications.warn(blocker);
      return Promise.resolve(null);
    }
  } else {
    const target = params.target ?? game.user.targets.first();
    if (targetHasHardness(target?.actor)) {
      params.options = new Set([...(params.options ?? []), HARDNESS_OPTION]);
    }
  }

  if (!token) return fn(params);
  ORIGIN = { actorId: mechanic.id, token };
  try {
    return fn(params);
  } finally {
    ORIGIN = null;
  }
}

/* ------------------------------ actions ------------------------------ */

async function chat(mechanic, html) {
  return ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: mechanic }), content: html });
}

/** Wait for the user to click a grid square. Right-click or Escape cancels. */
function pickSquare(prompt) {
  return new Promise((resolve) => {
    ui.notifications.info(prompt);
    const finish = (result) => {
      canvas.stage.off("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      resolve(result);
    };
    const onDown = (event) => {
      if (event.button === 2) return finish(null);
      if (event.button !== 0) return;
      event.stopPropagation();
      const point = event.getLocalPosition(canvas.tokens);
      finish(canvas.grid.getTopLeftPoint(point));
    };
    const onKey = (event) => {
      if (event.key === "Escape") finish(null);
    };
    canvas.stage.on("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
  });
}

export async function deployOrRecall(mechanic) {
  const turret = turretActor(mechanic);
  if (!turret) return ui.notifications.warn("Link a turret NPC to this mechanic first.");
  const scene = canvas.scene;
  if (!scene) return ui.notifications.warn("Open a scene first.");
  const existing = turretToken(turret, scene);
  if (existing) {
    await gmRequest("deleteTokens", { turretId: turret.id, sceneId: scene.id });
    return chat(mechanic, `<p>Recalls <strong>${esc(turret.name)}</strong> into the custom rig.</p>`);
  }
  const mToken = mechanicToken(mechanic, scene);
  if (!mToken?.object) return ui.notifications.warn(`${mechanic.name} needs a token on this scene to deploy the turret.`);

  const topLeft = await pickSquare(`Click an unoccupied square within ${DEPLOY_RANGE} feet to deploy the turret (right-click or Escape cancels).`);
  if (!topLeft) return;
  const size = canvas.grid.size;
  const center = { x: topLeft.x + size / 2, y: topLeft.y + size / 2 };
  const distance = Math.round(canvas.grid.measurePath([mToken.object.center, center]).distance);
  if (distance > DEPLOY_RANGE) return ui.notifications.warn(`That square is ${distance} feet away; the turret deploys within ${DEPLOY_RANGE} feet.`);
  const occupied = canvas.tokens.placeables.some((t) => t.bounds?.contains(center.x, center.y));
  if (occupied) return ui.notifications.warn("That square is occupied.");

  await gmRequest("createToken", { turretId: turret.id, sceneId: scene.id, x: topLeft.x, y: topLeft.y });
  await chat(mechanic, `<p>Deploys <strong>${esc(turret.name)}</strong> ${distance} feet away and primes it to fire.</p>`);
}

export async function fire(mechanic, variantIndex = 0, event = null) {
  const weapon = turretWeapon(mechanic);
  const attack = mechanic.system.actions?.find((a) => a.item?.id === weapon?.id);
  if (!attack) return ui.notifications.warn("The turret weapon has no Strike on this sheet.");
  if (!game.user.targets.size) ui.notifications.info("No target selected: the Strike rolls without a target.");
  return attack.variants[variantIndex]?.roll({ event });
}

function modState(mechanic) {
  const turret = turretActor(mechanic);
  const { level } = mechanicNumbers(mechanic);
  const remoteMods = mechanic.itemTypes.feat.some((f) => f.slug === "remote-mods");
  const reach = mechanic.system.attributes?.reach?.manipulate ?? mechanic.system.attributes?.reach?.base ?? 5;
  const range = modifyRange({ level, reach, remoteMods });
  const tToken = turretToken(turret);
  const distance = tToken ? tokenDistance(mechanicToken(mechanic), tToken) : null;
  return { range, blocker: modifyBlocker({ deployed: !!tToken, distance, range }) };
}

async function chooseArray(current, title) {
  const options = Object.entries(ARRAYS)
    .map(([k, a]) => `<option value="${k}" ${k === current ? "selected" : ""}>${esc(a.label)} (1d8 ${a.damageType}, ${a.range} ft.)</option>`)
    .join("");
  return DialogV2.prompt({
    window: { title },
    content: `<label>Array <select name="array">${options}</select></label>`,
    ok: { label: "Choose", callback: (_e, button) => button.form.elements.array.value },
    rejectClose: false
  });
}

export async function applyMod(mechanic, key) {
  const mod = modByKey(key);
  const weapon = turretWeapon(mechanic);
  const turret = turretActor(mechanic);
  if (!mod || !weapon) return;
  const { blocker } = modState(mechanic);
  if (blocker) return ui.notifications.warn(blocker);

  if (key === "shift-array") {
    const choice = await chooseArray(arrayOf(weapon._source), "Shift Array");
    if (!choice) return;
    await weapon.update(arrayUpdate(choice));
    return chat(mechanic, `<p>Uses <strong>Modify (Shift Array)</strong>: the turret switches to ${esc(ARRAYS[choice].label)}.</p>`);
  }
  if (key === "troubleshoot") {
    if (!turret || !glitchingValue(turret)) return ui.notifications.info("The turret isn't glitching.");
    await turret.decreaseCondition("glitching");
    return chat(mechanic, `<p>Uses <strong>Modify (Troubleshoot)</strong>: the turret's glitching value drops by 1.</p>`);
  }

  const existing = mechanic.itemTypes.effect.filter((e) => e.flags?.[MODULE_ID]?.mod === key);
  if (existing.length) await mechanic.deleteEmbeddedDocuments("Item", existing.map((e) => e.id));
  const { intMod } = mechanicNumbers(mechanic);
  await mechanic.createEmbeddedDocuments("Item", [modEffectSource(mod, { weaponId: weapon.id, intMod })]);
  await chat(mechanic, `<p>Uses <strong>Modify (${esc(mod.label)})</strong> on the turret: ${esc(mod.summary)} Lasts until the end of the next turn.</p>`);
}

/** Install an upgrade (dropped item) in the turret's custom-rig slots. */
async function installUpgrade(mechanic, dropData) {
  const weapon = turretWeapon(mechanic);
  if (!weapon) return;
  const item = dropData?.uuid ? await fromUuid(dropData.uuid) : null;
  if (!item || !item.isOfType?.("physical")) return ui.notifications.warn("Drop an upgrade item.");
  if (upgradesInstalled(weapon._source.system.subitems) >= 2) return ui.notifications.warn("Both of the turret's upgrade slots are full.");
  if (!weapon.acceptsSubitem(item)) return ui.notifications.warn(`${item.name} can't be installed in the turret.`);
  let owned = item;
  if (item.actor !== mechanic) {
    const source = item.toObject();
    delete source._id;
    source.system.quantity = 1;
    [owned] = await mechanic.createEmbeddedDocuments("Item", [source]);
  }
  await weapon.attach(owned, { quantity: 1 });
}

/* ------------------------------ linking ------------------------------ */

export async function linkTurret(npc, mechanic, arrayKey = "chaingun") {
  const old = mechanicOf(npc);
  if (old && old !== mechanic) await old.unsetFlag(MODULE_ID, "turretId");
  const previous = turretActor(mechanic);
  if (previous && previous !== npc) await previous.unsetFlag(MODULE_ID, "mechanicId");

  const ownership = {};
  for (const [userId, level] of Object.entries(mechanic.ownership)) {
    if (userId !== "default" && level >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER) ownership[userId] = level;
  }
  await npc.update({
    [`flags.${MODULE_ID}.mechanicId`]: mechanic.id,
    "prototypeToken.actorLink": true,
    ownership: { ...npc.ownership, ...ownership }
  });
  // Tokens already on the map become linked, so their HP is the turret's HP.
  for (const scene of game.scenes) {
    const updates = scene.tokens.filter((t) => t.actorId === npc.id && !t.actorLink).map((t) => ({ _id: t.id, actorLink: true }));
    if (updates.length) await scene.updateEmbeddedDocuments("Token", updates);
  }
  await mechanic.setFlag(MODULE_ID, "turretId", npc.id);
  if (!turretWeapon(mechanic)) await mechanic.createEmbeddedDocuments("Item", [turretWeaponSource(arrayKey)]);
  await syncTurret(mechanic, { fullHeal: true });
  ui.notifications.info(`${npc.name} is now ${mechanic.name}'s turret.`);
}

export async function unlinkTurret(mechanic) {
  const turret = turretActor(mechanic);
  if (turret) await turret.unsetFlag(MODULE_ID, "mechanicId");
  await mechanic.unsetFlag(MODULE_ID, "turretId");
}

async function linkDialog(npc) {
  const characters = game.actors.filter((a) => a.type === "character");
  if (!characters.length) return ui.notifications.warn("There are no characters to link.");
  characters.sort((a, b) => Number(hasTurretFeature(b)) - Number(hasTurretFeature(a)) || a.name.localeCompare(b.name));
  const mechOptions = characters
    .map((a) => `<option value="${a.id}">${esc(a.name)}${hasTurretFeature(a) ? " (turret exocortex)" : ""}</option>`)
    .join("");
  const arrayOptions = Object.entries(ARRAYS).map(([k, a]) => `<option value="${k}">${esc(a.label)}</option>`).join("");
  const result = await DialogV2.prompt({
    window: { title: `Link ${npc.name} as a Mechanic's Turret` },
    content: `
      <p>The turret's level, AC, Hit Points, Hardness, saves and darkvision will follow the mechanic.</p>
      <label>Mechanic <select name="mechanic">${mechOptions}</select></label>
      <label>Starting array (if the mechanic has no turret weapon yet) <select name="array">${arrayOptions}</select></label>`,
    ok: {
      label: "Link",
      callback: (_e, button) => ({ mechanic: button.form.elements.mechanic.value, array: button.form.elements.array.value })
    },
    rejectClose: false
  });
  if (!result) return;
  await linkTurret(npc, game.actors.get(result.mechanic), result.array);
  openPanel(npc);
}

/* ------------------------------ turret panel ------------------------------ */

const openPanels = new Map();

class TurretPanel extends ApplicationV2 {
  constructor(mechanic, options = {}) {
    super({ id: `${MODULE_ID}-${mechanic.id}`, ...options });
    this.mechanic = mechanic;
  }

  static DEFAULT_OPTIONS = {
    classes: [MODULE_ID],
    window: { title: "Turret", icon: "fa-solid fa-gun", resizable: true },
    position: { width: 460, height: "auto" },
    actions: {
      fire: TurretPanel.#onFire,
      deploy: TurretPanel.#onDeploy,
      modify: TurretPanel.#onModify,
      endMod: TurretPanel.#onEndMod,
      openWeapon: TurretPanel.#onOpenWeapon,
      openTurret: TurretPanel.#onOpenTurret,
      removeUpgrade: TurretPanel.#onRemoveUpgrade,
      createWeapon: TurretPanel.#onCreateWeapon,
      sync: TurretPanel.#onSync,
      unlink: TurretPanel.#onUnlink
    }
  };

  get title() {
    return `${turretActor(this.mechanic)?.name ?? "Turret"}: ${this.mechanic.name}`;
  }

  buildView() {
    const mechanic = this.mechanic;
    const turret = turretActor(mechanic);
    const weapon = turretWeapon(mechanic);
    const numbers = mechanicNumbers(mechanic);
    const stats = turretStats(numbers);
    const hp = turretHP(turret);
    const tToken = turretToken(turret);
    const distance = tToken ? tokenDistance(mechanicToken(mechanic), tToken) : null;
    const broken = hp.max > 0 && isBroken(hp.value, hp.max);
    const attack = weapon ? mechanic.system.actions?.find((a) => a.item?.id === weapon.id) : null;
    const { range, blocker } = modState(mechanic);
    const activeEffects = mechanic.itemTypes.effect.filter((e) => e.flags?.[MODULE_ID]?.mod);
    const activeKeys = new Set(activeEffects.map((e) => e.flags[MODULE_ID].mod));
    return {
      mechanicName: mechanic.name,
      turretName: turret?.name ?? "Turret",
      turretImg: turret?.img ?? weapon?.img ?? "icons/svg/mystery-man.svg",
      isGM: game.user.isGM,
      canEdit: mechanic.isOwner,
      stats: { ...stats, hp: hp.value, hpMax: hp.max || stats.hpMax },
      broken,
      deployed: !!tToken,
      distance,
      glitching: glitchingValue(turret),
      hasWeapon: !!weapon,
      array: weapon ? arrayOf(weapon._source) : null,
      grade: weapon?.system.grade ?? "commercial",
      upgrades: weapon ? weapon.subitems.filter((s) => String(s.system.usage?.value ?? "").startsWith("installed")).map((s) => ({ id: s.id, name: s.name, img: s.img })) : [],
      strikes: (attack?.variants ?? []).map((v, index) => ({ index, label: v.label })),
      fireBlocker: fireBlocker({ deployed: !!tToken, broken, distance }),
      mods: MODS.map((m) => ({ ...m, active: activeKeys.has(m.key) })),
      modifyBlocker: blocker,
      modifyRange: range,
      activeMods: activeEffects.map((e) => ({ id: e.id, name: e.name }))
    };
  }

  async _renderHTML() {
    return renderPanel(this.buildView());
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const html = this.element;
    html.querySelector("select[name=array]")?.addEventListener("change", (event) => this.#setArray(event.target.value));
    html.querySelector("select[name=grade]")?.addEventListener("change", (event) => turretWeapon(this.mechanic)?.update({ "system.grade": event.target.value }));
    const drop = html.querySelector("[data-drop=upgrade]");
    if (drop && this.mechanic.isOwner) {
      drop.addEventListener("dragover", (event) => event.preventDefault());
      drop.addEventListener("drop", async (event) => {
        event.preventDefault();
        const TE = foundry.applications.ux?.TextEditor?.implementation ?? TextEditor;
        await installUpgrade(this.mechanic, TE.getDragEventData(event));
      });
    }
  }

  async #setArray(key) {
    const weapon = turretWeapon(this.mechanic);
    if (!weapon || !ARRAYS[key]) return;
    await weapon.update(arrayUpdate(key));
    await chat(this.mechanic, `<p>Spends 10 minutes adjusting the turret to the ${esc(ARRAYS[key].label)} array.</p>`);
  }

  _onClose(options) {
    super._onClose?.(options);
    openPanels.delete(this.mechanic.id);
  }

  static #onFire(event, target) {
    fire(this.mechanic, Number(target.dataset.variant) || 0, event);
  }
  static #onDeploy() {
    deployOrRecall(this.mechanic);
  }
  static #onModify(_event, target) {
    applyMod(this.mechanic, target.dataset.mod);
  }
  static #onEndMod(_event, target) {
    this.mechanic.items.get(target.dataset.id)?.delete();
  }
  static #onOpenWeapon() {
    turretWeapon(this.mechanic)?.sheet.render(true);
  }
  static #onOpenTurret() {
    turretActor(this.mechanic)?.sheet.render(true);
  }
  static #onRemoveUpgrade(_event, target) {
    turretWeapon(this.mechanic)?.subitems.get(target.dataset.id)?.detach();
  }
  static async #onCreateWeapon() {
    const array = await chooseArray("chaingun", "Turret Array");
    if (array) await this.mechanic.createEmbeddedDocuments("Item", [turretWeaponSource(array)]);
  }
  static #onSync() {
    syncTurret(this.mechanic);
  }
  static async #onUnlink() {
    const ok = await DialogV2.confirm({
      window: { title: "Unlink Turret" },
      content: `<p>Unlink ${esc(turretActor(this.mechanic)?.name ?? "the turret")} from ${esc(this.mechanic.name)}? The turret weapon stays on the mechanic's sheet.</p>`
    });
    if (!ok) return;
    await unlinkTurret(this.mechanic);
    this.close();
  }
}

/** Open the turret panel from a mechanic, a linked turret NPC, or (GM) an unlinked NPC. */
export function openPanel(actor) {
  if (!actor) return;
  const mechanic = isTurretNPC(actor) ? mechanicOf(actor) : actor.type === "character" ? actor : null;
  if (!mechanic) {
    if (actor.type === "npc" && game.user.isGM) return linkDialog(actor);
    return ui.notifications.warn("This actor isn't linked to a mechanic's turret.");
  }
  if (!turretActor(mechanic) && game.user.isGM && actor.type === "npc") return linkDialog(actor);
  let panel = openPanels.get(mechanic.id);
  if (!panel) {
    panel = new TurretPanel(mechanic);
    openPanels.set(mechanic.id, panel);
  }
  panel.render({ force: true });
  return panel;
}

const rerenderFor = fu.debounce((ids) => {
  for (const id of ids) openPanels.get(id)?.render();
  ids.clear();
}, 100);
const dirty = new Set();
function refresh(actor) {
  if (!actor) return;
  const mechanic = isTurretNPC(actor) ? mechanicOf(actor) : actor;
  if (mechanic && openPanels.has(mechanic.id)) {
    dirty.add(mechanic.id);
    rerenderFor(dirty);
  }
}
const refreshAll = () => {
  for (const id of openPanels.keys()) dirty.add(id);
  rerenderFor(dirty);
};

/* ------------------------------ hooks ------------------------------ */

function sheetButtonWanted(actor) {
  if (!actor) return false;
  return isTurretNPC(actor) || isLinkedMechanic(actor) || hasTurretFeature(actor) || !!turretWeapon(actor);
}

Hooks.once("setup", patchCharacter);

Hooks.once("init", () => {
  game.modules.get(MODULE_ID).api = { openPanel, linkTurret, unlinkTurret, syncTurret, deployOrRecall, fire, applyMod };
});

Hooks.once("ready", () => {
  game.socket.on(SOCKET, async ({ type, data } = {}) => {
    if (!isActiveGM() || !handlers[type]) return;
    try {
      await handlers[type](data);
    } catch (e) {
      console.error(`${MODULE_ID} | ${type} failed`, e);
    }
  });
});

// Sheet header buttons (ApplicationV1 and ApplicationV2 sheets).
Hooks.on("getActorSheetHeaderButtons", (sheet, buttons) => {
  if (!sheetButtonWanted(sheet.actor)) return;
  buttons.unshift({ label: "Turret", class: `${MODULE_ID}-open`, icon: "fa-solid fa-gun", onclick: () => openPanel(sheet.actor) });
});
Hooks.on("getHeaderControlsApplicationV2", (app, controls) => {
  const actor = app.document instanceof Actor ? app.document : app.actor;
  if (!(actor instanceof Actor) || !sheetButtonWanted(actor)) return;
  controls.unshift({ icon: "fa-solid fa-gun", label: "Turret", action: `${MODULE_ID}-open`, onClick: () => openPanel(actor) });
});

// Actor directory: link any NPC as a mechanic's turret (GM).
Hooks.on("getActorContextOptions", (_app, options) => {
  options.push({
    name: "Link as Mechanic Turret",
    icon: `<i class="fa-solid fa-gun"></i>`,
    condition: (li) => game.user.isGM && game.actors.get(li.dataset?.entryId ?? li[0]?.dataset?.entryId)?.type === "npc",
    callback: (li) => linkDialog(game.actors.get(li.dataset?.entryId ?? li[0]?.dataset?.entryId))
  });
});

// Token HUD button on the turret and the mechanic.
Hooks.on("renderTokenHUD", (hud, html) => {
  const actor = hud.object?.actor;
  if (!isTurretNPC(actor) && !isLinkedMechanic(actor)) return;
  const root = html instanceof HTMLElement ? html : html[0];
  const col = root?.querySelector(".col.right");
  if (!col) return;
  const button = document.createElement("button");
  button.type = "button";
  button.classList.add("control-icon");
  button.dataset.tooltip = "Turret";
  button.innerHTML = `<i class="fa-solid fa-gun"></i>`;
  button.addEventListener("click", () => openPanel(actor));
  col.append(button);
});

Hooks.on("updateActor", (actor, changes, options) => {
  refresh(actor);
  if (isLinkedMechanic(actor) && !options?.[MODULE_ID]?.sync) queueSync(actor);
  if (isTurretNPC(actor) && isActiveGM() && fu.hasProperty(changes, "system.attributes.hp")) {
    updateBroken(actor);
    if (actor.system.attributes.hp.value <= 0 && game.scenes.some((s) => turretToken(actor, s))) collapse(actor);
  }
});
for (const hook of ["createItem", "updateItem", "deleteItem"]) {
  Hooks.on(hook, (item) => {
    const actor = item.parent;
    if (!(actor instanceof Actor)) return;
    refresh(actor);
    if (isLinkedMechanic(actor) && item.type !== "effect" && item.type !== "condition") queueSync(actor);
  });
}
for (const hook of ["createToken", "deleteToken", "updateToken", "targetToken", "canvasReady"]) Hooks.on(hook, refreshAll);

// The stored turret regains 5 HP at the end of the mechanic's turn.
Hooks.on("updateCombat", async (combat, changes) => {
  if (!isActiveGM() || !("turn" in changes || "round" in changes)) return;
  const previous = combat.combatants.get(combat.previous?.combatantId);
  const mechanic = previous?.actor;
  const turret = turretActor(mechanic);
  if (!turret || turretToken(turret, combat.scene ?? canvas.scene)) return;
  const { value, max } = turretHP(turret);
  if (!max || value >= max) return;
  const hp = regainHP(value, max, STORED_REGEN);
  await turret.update({ "system.attributes.hp.value": hp });
  await chat(mechanic, `<p><strong>${esc(turret.name)}</strong> regains ${hp - value} Hit Points in the custom rig (${hp}/${max}).</p>`);
});

// Daily preparations restore the turret to full Hit Points.
Hooks.on("pf2e.restForTheNight", (actor) => {
  if (isLinkedMechanic(actor)) gmRequest("fullHeal", { mechanicId: actor.id });
});

export { CONTROL_RANGE };
