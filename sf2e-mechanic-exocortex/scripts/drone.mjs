/**
 * SF2e Mechanic Exocortex: the drone exocortex (Tech Core pg. 37; robot companions pg. 72-74).
 *
 * - The drone is the GM's own NPC, linked to the mechanic (flags: `droneOf` on the NPC, `droneId` on the mechanic).
 *   Its build (chassis, size, burly/deft, customizations) lives in the NPC's flag `drone`.
 * - The module writes the companion statistics (level, attributes, AC, HP, saves, Perception, skills, size, Speeds,
 *   senses, robot traits, immunities, electricity weakness) and keeps one NPC attack per chassis Strike.
 *   Advancement follows the mechanic's Tactical, Advanced and Superior Drone feats.
 * - At 0 Hit Points the drone starts an emergency reboot: immune to damage for 1 minute, then 1 Hit Point.
 * - Mods are effects on the drone that end at the end of the mechanic's next turn.
 */
import {
  CHASSIS, DRONE_CONTROL_RANGE, DRONE_MODS, MODULE_ID,
  droneActorUpdate, droneModByKey, droneModEffectSource, droneStage, droneStats, droneStrikeMatches, droneStrikeSource,
  expectedCustomizations, modifyRange, rebootEffectSource
} from "./logic.mjs";
import { chat, isActiveGM, mechanicNumbers, mechanicToken, ownersOf, tokenDistance } from "./common.mjs";
import { esc, renderDronePanel } from "./render.mjs";

const fu = foundry.utils;
const { ApplicationV2, DialogV2 } = foundry.applications.api;

/* ------------------------------ lookups ------------------------------ */

export const hasDroneFeature = (actor) => actor?.type === "character" && actor.itemTypes.feat.some((f) => f.slug === "drone");
export const isDroneNPC = (actor) => !!actor?.flags?.[MODULE_ID]?.droneOf;
export const isDroneMechanic = (actor) => !!actor?.flags?.[MODULE_ID]?.droneId;

export function droneActor(mechanic) {
  const id = mechanic?.flags?.[MODULE_ID]?.droneId;
  return id ? (game.actors.get(id) ?? null) : null;
}

export function droneMechanic(drone) {
  const id = drone?.flags?.[MODULE_ID]?.droneOf;
  return id ? (game.actors.get(id) ?? null) : null;
}

function droneConfig(drone) {
  return { chassis: "agile", size: null, advancedKind: "burly", growSize: false, customizations: [], specializations: [], ...(drone?.flags?.[MODULE_ID]?.drone ?? {}) };
}

function stageFeats(mechanic) {
  const feats = mechanic.itemTypes.feat;
  return {
    tactical: feats.some((f) => f.slug === "tactical-drone"),
    advanced: feats.some((f) => f.slug === "advanced-drone"),
    superiorCount: feats.filter((f) => f.slug === "superior-drone").length
  };
}

function extraCustomizations(mechanic) {
  const count = (slug) => mechanic.itemTypes.feat.filter((f) => f.slug === slug).length;
  return {
    commercial: count("commercial-customization"),
    tactical: count("tactical-customization"),
    advanced: count("advanced-customization"),
    superior: count("superior-customization")
  };
}

const droneModEffects = (drone) => drone?.itemTypes?.effect?.filter((e) => e.flags?.[MODULE_ID]?.droneMod) ?? [];
const rebootEffect = (drone) => drone?.itemTypes?.effect?.find((e) => e.flags?.[MODULE_ID]?.droneReboot) ?? null;

function activeStrikeMods(drone) {
  const keys = new Set(droneModEffects(drone).map((e) => e.flags[MODULE_ID].droneMod));
  return { incapacitant: keys.has("incapacitant"), longRange: keys.has("long-range-propulsors") };
}

export function computeDroneStats(mechanic, drone) {
  const { level } = mechanicNumbers(mechanic);
  return droneStats({ level, stage: droneStage(stageFeats(mechanic)), config: droneConfig(drone), mods: activeStrikeMods(drone) });
}

function droneTokenOn(drone, scene = canvas?.scene) {
  return scene?.tokens.find((t) => t.actorId === drone?.id) ?? null;
}

function glitchingValue(actor) {
  const c = actor?.itemTypes?.condition?.find((i) => i.slug === "glitching");
  return c ? (c.value ?? c.system?.value?.value ?? 1) : 0;
}

/* ------------------------------ keeping the drone current (GM) ------------------------------ */

const pending = new Map();

export function queueDroneSync(mechanic) {
  if (!isActiveGM() || !droneActor(mechanic)) return;
  clearTimeout(pending.get(mechanic.id));
  pending.set(
    mechanic.id,
    setTimeout(() => {
      pending.delete(mechanic.id);
      syncDrone(mechanic).catch((e) => console.error(`${MODULE_ID} | drone sync failed`, e));
    }, 300)
  );
}

export async function syncDrone(mechanic, { fullHeal = false } = {}) {
  const drone = droneActor(mechanic);
  if (!drone) return;
  const stats = computeDroneStats(mechanic, drone);
  const changes = droneActorUpdate(drone._source, stats, { fullHeal });
  if (!fu.isEmpty(changes)) await drone.update(changes, { [MODULE_ID]: { sync: true } });

  // One NPC attack per chassis Strike; the module's own attacks are flagged, anything else is left alone.
  const mine = drone.itemTypes.melee.filter((i) => i.flags?.[MODULE_ID]?.droneStrike);
  const updates = [];
  const creates = [];
  for (const strike of stats.strikes) {
    const item = mine.find((i) => i.flags[MODULE_ID].droneStrike === strike.key);
    if (!item) creates.push(droneStrikeSource(strike));
    else if (!droneStrikeMatches(item._source, strike)) updates.push({ _id: item.id, ...droneStrikeSource(strike) });
  }
  const deletes = mine.filter((i) => !stats.strikes.some((s) => s.key === i.flags[MODULE_ID].droneStrike)).map((i) => i.id);
  const opts = { [MODULE_ID]: { sync: true } };
  if (deletes.length) await drone.deleteEmbeddedDocuments("Item", deletes, opts);
  if (updates.length) await drone.updateEmbeddedDocuments("Item", updates, opts);
  if (creates.length) await drone.createEmbeddedDocuments("Item", creates, opts);
}

/* ------------------------------ reboot ------------------------------ */

async function startReboot(drone) {
  if (rebootEffect(drone)) return;
  await drone.createEmbeddedDocuments("Item", [rebootEffectSource()]);
  const mechanic = droneMechanic(drone);
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: mechanic ?? drone }),
    content: `<p><strong>${esc(drone.name)}</strong> collapses at 0 Hit Points and begins an emergency reboot. It's immune to damage and can't act for 1 minute.</p>`
  });
}

async function finishReboot(drone) {
  const effect = rebootEffect(drone);
  if (effect) await effect.delete(); // deleteItem hook restores 1 HP
  else if ((drone.system.attributes.hp?.value ?? 0) <= 0) await drone.update({ "system.attributes.hp.value": 1 });
}

/* ------------------------------ actions ------------------------------ */

function modState(mechanic) {
  const drone = droneActor(mechanic);
  const { level } = mechanicNumbers(mechanic);
  const remoteMods = mechanic.itemTypes.feat.some((f) => f.slug === "remote-mods");
  const range = modifyRange({ level, reach: 5, remoteMods });
  const dToken = droneTokenOn(drone);
  const mToken = mechanicToken(mechanic);
  const distance = dToken && mToken ? tokenDistance(mToken, dToken) : null;
  let blocker = null;
  if (!dToken) blocker = "The drone isn't on this scene.";
  else if (typeof distance === "number" && distance > range) blocker = `The drone is ${distance} feet away; you can Modify it within ${range} feet.`;
  return { range, distance, blocker, deployed: !!dToken };
}

export async function commandDrone(mechanic, cost) {
  const drone = droneActor(mechanic);
  if (!drone) return;
  if (rebootEffect(drone)) return ui.notifications.warn(`${drone.name} is rebooting and can't act.`);
  const { distance } = modState(mechanic);
  if (typeof distance === "number" && distance > DRONE_CONTROL_RANGE) return ui.notifications.warn(`${drone.name} is beyond ${DRONE_CONTROL_RANGE} feet and can't act.`);
  const actions = cost >= 2 ? 3 : 2;
  const glyph = cost >= 2 ? "2" : "1";
  await chat(mechanic, `<p><span class="action-glyph">${glyph}</span> <strong>Command</strong> ${esc(drone.name)}: it can use ${actions} actions this turn.</p>`);
}

export async function repairDrone(mechanic) {
  const drone = droneActor(mechanic);
  if (!drone) return;
  const quick = mechanic.itemTypes.feat.some((f) => f.slug === "quick-repair");
  const effect = rebootEffect(drone);
  if (effect) await effect.delete();
  const max = drone.system.attributes.hp?.max ?? 0;
  await drone.update({ "system.attributes.hp.value": max });
  await chat(mechanic, `<p>Spends ${quick ? "10 minutes" : "1 hour"} repairing <strong>${esc(drone.name)}</strong>, restoring it to ${max} Hit Points.</p>`);
}

export async function applyDroneMod(mechanic, key) {
  const mod = droneModByKey(key);
  const drone = droneActor(mechanic);
  if (!mod || !drone) return;
  const { blocker } = modState(mechanic);
  if (blocker) return ui.notifications.warn(blocker);

  if (key === "troubleshoot") {
    if (!glitchingValue(drone)) return ui.notifications.info(`${drone.name} isn't glitching.`);
    await drone.decreaseCondition("glitching");
    return chat(mechanic, `<p>Uses <strong>Modify (Troubleshoot)</strong>: ${esc(drone.name)}'s glitching value drops by 1.</p>`);
  }
  const same = droneModEffects(drone).filter((e) => e.flags[MODULE_ID].droneMod === key);
  if (same.length) await drone.deleteEmbeddedDocuments("Item", same.map((e) => e.id));
  const { level, intMod } = mechanicNumbers(mechanic);
  const stats = computeDroneStats(mechanic, drone);
  await drone.createEmbeddedDocuments("Item", [droneModEffectSource(mod, { level, intMod, dice: stats.dice })]);
  await chat(mechanic, `<p>Uses <strong>Modify (${esc(mod.label)})</strong> on ${esc(drone.name)}: ${esc(mod.summary)} Lasts until the end of the next turn.</p>`);
}

async function setConfig(drone, changes) {
  const update = {};
  for (const [k, v] of Object.entries(changes)) update[`flags.${MODULE_ID}.drone.${k}`] = v;
  await drone.update(update);
}

/* ------------------------------ linking ------------------------------ */

export async function linkDrone(npc, mechanic, chassis = "agile") {
  const old = droneMechanic(npc);
  if (old && old !== mechanic) await old.unsetFlag(MODULE_ID, "droneId");
  const previous = droneActor(mechanic);
  if (previous && previous !== npc) await previous.unsetFlag(MODULE_ID, "droneOf");
  await npc.update({
    [`flags.${MODULE_ID}.droneOf`]: mechanic.id,
    [`flags.${MODULE_ID}.drone`]: { ...droneConfig(npc), chassis },
    "prototypeToken.actorLink": true,
    ownership: { ...npc.ownership, ...ownersOf(mechanic) }
  });
  for (const scene of game.scenes) {
    const updates = scene.tokens.filter((t) => t.actorId === npc.id && !t.actorLink).map((t) => ({ _id: t.id, actorLink: true }));
    if (updates.length) await scene.updateEmbeddedDocuments("Token", updates);
  }
  await mechanic.setFlag(MODULE_ID, "droneId", npc.id);
  await syncDrone(mechanic, { fullHeal: true });
  ui.notifications.info(`${npc.name} is now ${mechanic.name}'s drone.`);
}

export async function unlinkDrone(mechanic) {
  const drone = droneActor(mechanic);
  if (drone) await drone.unsetFlag(MODULE_ID, "droneOf");
  await mechanic.unsetFlag(MODULE_ID, "droneId");
}

export async function linkDroneDialog(npc) {
  const characters = game.actors.filter((a) => a.type === "character");
  if (!characters.length) return ui.notifications.warn("There are no characters to link.");
  characters.sort((a, b) => Number(hasDroneFeature(b)) - Number(hasDroneFeature(a)) || a.name.localeCompare(b.name));
  const mechOptions = characters.map((a) => `<option value="${a.id}">${esc(a.name)}${hasDroneFeature(a) ? " (drone exocortex)" : ""}</option>`).join("");
  const chassisOptions = Object.entries(CHASSIS).map(([k, c]) => `<option value="${k}">${esc(c.label)}</option>`).join("");
  const result = await DialogV2.prompt({
    window: { title: `Link ${npc.name} as a Mechanic's Drone` },
    content: `
      <p>The module will write the drone's companion statistics (level, attributes, AC, Hit Points, saves, Perception, skills, size, Speeds, Strikes) from its chassis and the mechanic's level and drone feats.</p>
      <label>Mechanic <select name="mechanic">${mechOptions}</select></label>
      <label>Chassis <select name="chassis">${chassisOptions}</select></label>`,
    ok: { label: "Link", callback: (_e, button) => ({ mechanic: button.form.elements.mechanic.value, chassis: button.form.elements.chassis.value }) },
    rejectClose: false
  });
  if (!result) return;
  const mechanic = game.actors.get(result.mechanic);
  await linkDrone(npc, mechanic, result.chassis);
  openDronePanel(mechanic);
}

/* ------------------------------ drone panel ------------------------------ */

export const openDronePanels = new Map();

class DronePanel extends ApplicationV2 {
  constructor(mechanic, options = {}) {
    super({ id: `${MODULE_ID}-drone-${mechanic.id}`, ...options });
    this.mechanic = mechanic;
  }

  static DEFAULT_OPTIONS = {
    classes: [MODULE_ID],
    window: { title: "Drone", icon: "fa-solid fa-robot", resizable: true },
    position: { width: 500, height: "auto" },
    actions: {
      command: DronePanel.#act((m, t) => commandDrone(m, Number(t.dataset.cost) || 1)),
      repair: DronePanel.#act((m) => repairDrone(m)),
      finishReboot: DronePanel.#act((m) => finishReboot(droneActor(m))),
      modifyDrone: DronePanel.#act((m, t) => applyDroneMod(m, t.dataset.mod)),
      endMod: DronePanel.#act((m, t) => droneActor(m)?.items.get(t.dataset.id)?.delete()),
      addCustomization: DronePanel.#addCustomization,
      removeCustomization: DronePanel.#act((m, t) => {
        const drone = droneActor(m);
        const list = [...droneConfig(drone).customizations];
        list.splice(Number(t.dataset.index), 1);
        return setConfig(drone, { customizations: list });
      }),
      sync: DronePanel.#act((m) => syncDrone(m)),
      openDrone: DronePanel.#act((m) => droneActor(m)?.sheet.render(true)),
      unlink: DronePanel.#unlink
    }
  };

  static #act(fn) {
    return function (_event, target) {
      return fn(this.mechanic, target);
    };
  }

  static async #addCustomization() {
    const input = this.element.querySelector("input[name=newCustomization]");
    const name = input?.value?.trim();
    if (!name) return;
    const drone = droneActor(this.mechanic);
    await setConfig(drone, { customizations: [...droneConfig(drone).customizations, name] });
  }

  static async #unlink() {
    const drone = droneActor(this.mechanic);
    const ok = await DialogV2.confirm({
      window: { title: "Unlink Drone" },
      content: `<p>Unlink ${esc(drone?.name ?? "the drone")} from ${esc(this.mechanic.name)}? Its current statistics stay on its sheet.</p>`
    });
    if (!ok) return;
    await unlinkDrone(this.mechanic);
    this.close();
  }

  get title() {
    return `${droneActor(this.mechanic)?.name ?? "Drone"}: ${this.mechanic.name}`;
  }

  buildView() {
    const mechanic = this.mechanic;
    const drone = droneActor(mechanic);
    const config = droneConfig(drone);
    const stats = computeDroneStats(mechanic, drone);
    const hp = drone?.system.attributes.hp ?? {};
    const { range, distance, blocker, deployed } = modState(mechanic);
    const effects = droneModEffects(drone);
    const activeKeys = new Set(effects.map((e) => e.flags[MODULE_ID].droneMod));
    const hasRanged = stats.strikes.some((s) => s.range);
    const feats = stageFeats(mechanic);
    return {
      mechanicName: mechanic.name,
      droneName: drone?.name ?? "Drone",
      droneImg: drone?.img ?? "icons/svg/mystery-man.svg",
      isGM: game.user.isGM,
      canEdit: mechanic.isOwner,
      stats,
      hp: hp.value ?? 0,
      hpMax: hp.max ?? stats.hpMax,
      temp: hp.temp ?? 0,
      rebooting: !!rebootEffect(drone),
      glitching: glitchingValue(drone),
      deployed,
      distance,
      outOfRange: typeof distance === "number" && distance > DRONE_CONTROL_RANGE,
      config,
      stageFeats: feats,
      customizations: { expected: expectedCustomizations({ stage: stats.stage, extra: extraCustomizations(mechanic) }), list: config.customizations },
      specializations: config.specializations,
      mods: DRONE_MODS.map((m) => ({ ...m, active: activeKeys.has(m.key), disabled: m.rangedOnly && !hasRanged })),
      modifyBlocker: blocker,
      modifyRange: range,
      activeMods: effects.map((e) => ({ id: e.id, name: e.name })),
      classDC: mechanicNumbers(mechanic).classDC,
      quickRepair: mechanic.itemTypes.feat.some((f) => f.slug === "quick-repair"),
      tacticalFree: feats.tactical
    };
  }

  async _renderHTML() {
    return renderDronePanel(this.buildView());
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const drone = droneActor(this.mechanic);
    if (!drone) return;
    const el = this.element;
    const on = (selector, fn) => el.querySelector(selector)?.addEventListener("change", (event) => fn(event.target));
    on("select[name=chassis]", (t) => setConfig(drone, { chassis: t.value, size: null }));
    on("select[name=size]", (t) => setConfig(drone, { size: t.value }));
    on("select[name=advancedKind]", (t) => setConfig(drone, { advancedKind: t.value }));
    on("input[name=growSize]", (t) => setConfig(drone, { growSize: t.checked }));
    on("select[name=imitatorType]", (t) => setConfig(drone, { imitatorType: t.value }));
    on("input[name=imitatorSpeed]", (t) => setConfig(drone, { imitatorSpeed: Number(t.value) || 25 }));
    on("input[name=specializations]", (t) =>
      setConfig(drone, { specializations: t.value.split(",").map((x) => x.trim()).filter(Boolean) })
    );
    el.querySelector("input[name=newCustomization]")?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        DronePanel.#addCustomization.call(this);
      }
    });
  }

  _onClose(options) {
    super._onClose?.(options);
    openDronePanels.delete(this.mechanic.id);
  }
}

/** Open the drone panel from the mechanic or the linked drone NPC. */
export function openDronePanel(actor) {
  const mechanic = isDroneNPC(actor) ? droneMechanic(actor) : actor?.type === "character" ? actor : null;
  if (!mechanic) return ui.notifications.warn("This actor isn't linked to a mechanic's drone.");
  if (!droneActor(mechanic)) {
    return ui.notifications.warn(`${mechanic.name} has no linked drone. A GM can right-click the drone NPC in the Actors list and choose Link as Mechanic Drone.`);
  }
  let panel = openDronePanels.get(mechanic.id);
  if (!panel) {
    panel = new DronePanel(mechanic);
    openDronePanels.set(mechanic.id, panel);
  }
  panel.render({ force: true });
  return panel;
}

export function refreshDronePanels() {
  for (const panel of openDronePanels.values()) panel.render();
}

/* ------------------------------ hooks ------------------------------ */

export function registerDroneHooks() {
  // While rebooting, the drone can't be harmed: block any drop in its Hit Points.
  Hooks.on("preUpdateActor", (actor, changes) => {
    if (!isDroneNPC(actor) || !rebootEffect(actor)) return;
    const newHP = fu.getProperty(changes, "system.attributes.hp.value");
    if (typeof newHP === "number" && newHP < (actor.system.attributes.hp?.value ?? 0)) {
      fu.setProperty(changes, "system.attributes.hp.value", actor.system.attributes.hp.value);
    }
    const newTemp = fu.getProperty(changes, "system.attributes.hp.temp");
    if (typeof newTemp === "number" && newTemp < (actor.system.attributes.hp?.temp ?? 0)) {
      fu.setProperty(changes, "system.attributes.hp.temp", actor.system.attributes.hp.temp);
    }
  });

  Hooks.on("updateActor", (actor, changes, options) => {
    if (isDroneMechanic(actor) && !options?.[MODULE_ID]?.sync) queueDroneSync(actor);
    if (isDroneNPC(actor) && isActiveGM()) {
      if (fu.hasProperty(changes, `flags.${MODULE_ID}.drone`)) queueDroneSync(droneMechanic(actor));
      if (fu.hasProperty(changes, "system.attributes.hp") && (actor.system.attributes.hp?.value ?? 1) <= 0) startReboot(actor);
    }
  });

  for (const hook of ["createItem", "updateItem", "deleteItem"]) {
    Hooks.on(hook, (item, ...rest) => {
      const options = hook === "updateItem" ? rest[1] : rest[0];
      const actor = item.parent;
      if (!(actor instanceof Actor) || options?.[MODULE_ID]?.sync) return;
      if (isDroneMechanic(actor) && item.type === "feat") queueDroneSync(actor);
      if (isDroneNPC(actor) && item.flags?.[MODULE_ID]?.droneMod) queueDroneSync(droneMechanic(actor));
    });
  }

  // When the reboot ends (1 minute passes, Repair, or the effect is removed) the drone comes back at 1 Hit Point.
  Hooks.on("deleteItem", (item) => {
    const drone = item.parent;
    if (!isActiveGM() || !isDroneNPC(drone) || !item.flags?.[MODULE_ID]?.droneReboot) return;
    if ((drone.system.attributes.hp?.value ?? 0) <= 0) {
      drone.update({ "system.attributes.hp.value": 1 });
      ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: droneMechanic(drone) ?? drone }),
        content: `<p><strong>${esc(drone.name)}</strong> finishes its emergency reboot with 1 Hit Point.</p>`
      });
    }
  });

  // Daily preparations repair the drone to full.
  Hooks.on("pf2e.restForTheNight", (actor) => {
    const drone = isDroneMechanic(actor) ? droneActor(actor) : null;
    if (!drone || !drone.isOwner) return;
    const effect = rebootEffect(drone);
    if (effect) effect.delete();
    drone.update({ "system.attributes.hp.value": drone.system.attributes.hp?.max ?? 1 });
  });

  // Token HUD: drone panel button on the drone and its mechanic.
  Hooks.on("renderTokenHUD", (hud, html) => {
    const actor = hud.object?.actor;
    if (!isDroneNPC(actor) && !isDroneMechanic(actor)) return;
    const root = html instanceof HTMLElement ? html : html?.[0];
    const col = root?.querySelector(".col.right");
    if (!col) return;
    const b = document.createElement("button");
    b.type = "button";
    b.classList.add("control-icon");
    b.dataset.tooltip = "Drone";
    b.innerHTML = `<i class="fa-solid fa-robot"></i>`;
    b.addEventListener("click", () => openDronePanel(actor));
    col.append(b);
  });
}
