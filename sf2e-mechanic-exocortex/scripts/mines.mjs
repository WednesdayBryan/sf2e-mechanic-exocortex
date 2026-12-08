/**
 * SF2e Mechanic Exocortex: the mine exocortex (Tech Core pg. 37).
 *
 * - Mine counts live in the mechanic's flags: carried, exploded today, damage type and the next mine number.
 * - Each deployed mine is an unlinked token of a small NPC actor the module creates for the mechanic
 *   ("<Mechanic>'s Mine", in the "Mechanic Exocortex" actor folder). Its token flag names the mechanic.
 * - Detonating a mine rolls the damage once and posts a card listing every creature in the emanation. Each row has a
 *   Reflex button; after the save, an Apply button applies none, half, full or double damage (with resistances).
 * - Mods on a mine (Big Boom, Bunker Buster, Incapacitant, Targeting Mine) and Smart Mine are effects on the
 *   mechanic that end at the end of the mechanic's next turn.
 */
import {
  DEGREES, MINE_DAMAGE_TYPES, MINE_DEPLOY_RANGE, MINE_DETONATE_RANGE, MINE_MODIFY_RANGE, MINE_MODS, MODULE_ID, SMART_MINE_RANGE,
  basicSaveMultiplier, blastDamage, blastTargets, craftMines, maxMines, mineDice, mineFormula, mineModByKey, mineModEffectSource,
  mineRadius, smartMineLimit
} from "./logic.mjs";
import {
  chat, checkSquare, gmRequest, handlers, isActiveGM, mechanicNumbers, mechanicToken, ownersOf, pickSquare, tokenDistance
} from "./common.mjs";
import { esc, renderBlastCard, renderMinePanel } from "./render.mjs";

const fu = foundry.utils;
const { ApplicationV2, DialogV2 } = foundry.applications.api;
const MINE_IMG = `modules/${MODULE_ID}/assets/mine.svg`;
const FOLDER_NAME = "Mechanic Exocortex";

/* ------------------------------ data ------------------------------ */

export const hasMineFeature = (actor) => actor?.type === "character" && actor.itemTypes.feat.some((f) => f.slug === "mine");
export const isMineMechanic = (actor) => actor?.type === "character" && (hasMineFeature(actor) || !!actor.flags?.[MODULE_ID]?.mines);

const mineFlag = (token) => token?.flags?.[MODULE_ID]?.mine ?? null;
export const isMineToken = (token) => !!mineFlag(token);

export function mineMechanic(token) {
  const id = mineFlag(token)?.mechanicId;
  return id ? (game.actors.get(id) ?? null) : null;
}

/** The mechanic's mine numbers, with defaults for a mechanic who hasn't used the panel yet. */
export function mineData(mechanic) {
  const { level, intMod, classDC } = mechanicNumbers(mechanic);
  const max = maxMines(level, intMod);
  const f = mechanic.flags?.[MODULE_ID]?.mines ?? {};
  return {
    level, intMod, classDC, max,
    carried: typeof f.carried === "number" ? f.carried : max,
    exploded: f.exploded ?? 0,
    damageType: MINE_DAMAGE_TYPES.includes(f.damageType) ? f.damageType : "fire",
    next: f.next ?? 1,
    actorId: f.actorId ?? null
  };
}

async function setMineData(mechanic, changes) {
  const update = {};
  for (const [k, v] of Object.entries(changes)) update[`flags.${MODULE_ID}.mines.${k}`] = v;
  await mechanic.update(update, { [MODULE_ID]: { sync: true } });
}

/** The mechanic's mines on a scene (the viewed one by default). */
export function minesOn(mechanic, scene = canvas?.scene) {
  return scene ? scene.tokens.filter((t) => mineFlag(t)?.mechanicId === mechanic.id) : [];
}
const allDeployed = (mechanic) => game.scenes.contents.flatMap((s) => minesOn(mechanic, s));

function mineEffects(mechanic) {
  return mechanic.itemTypes.effect.filter((e) => e.flags?.[MODULE_ID]?.mineMod);
}
function modsOnMine(mechanic, mineId) {
  return mineEffects(mechanic).filter((e) => e.flags[MODULE_ID].mineId === mineId);
}
function smartEffect(mechanic) {
  return mineEffects(mechanic).find((e) => e.flags[MODULE_ID].mineMod === "smart-mine") ?? null;
}

function targetHasHardness(actor) {
  if (!actor) return false;
  return (actor.hardness ?? 0) > 0 || actor.type === "vehicle" || !!actor.system?.traits?.value?.includes?.("object");
}

/* ------------------------------ GM handlers ------------------------------ */

const creatingActor = new Map();

/** Find or create the NPC actor whose tokens are this mechanic's mines (GM only). */
async function ensureMineActor(mechanic) {
  const existing = game.actors.get(mineData(mechanic).actorId) ?? game.actors.find((a) => a.flags?.[MODULE_ID]?.mineOf === mechanic.id);
  if (existing) return existing;
  if (creatingActor.has(mechanic.id)) return creatingActor.get(mechanic.id);
  const promise = (async () => {
    const folder = game.folders.find((f) => f.type === "Actor" && f.name === FOLDER_NAME) ?? (await Folder.create({ name: FOLDER_NAME, type: "Actor" }));
    const actor = await Actor.create({
      name: `${mechanic.name}'s Mine`,
      type: "npc",
      img: MINE_IMG,
      folder: folder.id,
      ownership: { default: 0, ...ownersOf(mechanic) },
      prototypeToken: {
        name: "Mine",
        actorLink: false,
        texture: { src: MINE_IMG, scaleX: 0.6, scaleY: 0.6 },
        disposition: mechanic.prototypeToken?.disposition ?? CONST.TOKEN_DISPOSITIONS.FRIENDLY,
        displayName: CONST.TOKEN_DISPLAY_MODES.HOVER
      },
      system: {
        details: { level: { value: mechanicNumbers(mechanic).level }, publicNotes: `<p>A mine deployed by ${mechanic.name}. The DC to Disable it is ${mechanicNumbers(mechanic).classDC}.</p>` },
        attributes: { hp: { value: 1, max: 1 } }
      },
      flags: { [MODULE_ID]: { mineOf: mechanic.id } }
    });
    await setMineData(mechanic, { actorId: actor.id });
    return actor;
  })();
  creatingActor.set(mechanic.id, promise);
  try {
    return await promise;
  } finally {
    creatingActor.delete(mechanic.id);
  }
}

handlers.createMine = async ({ mechanicId, sceneId, x, y, number }) => {
  const mechanic = game.actors.get(mechanicId);
  const scene = game.scenes.get(sceneId);
  if (!mechanic || !scene) return;
  const actor = await ensureMineActor(mechanic);
  const doc = await actor.getTokenDocument({
    x, y,
    name: `Mine ${number}`,
    actorLink: false,
    flags: { [MODULE_ID]: { mine: { mechanicId, number } } }
  });
  await scene.createEmbeddedDocuments("Token", [doc.toObject()]);
};

handlers.deleteMines = async ({ sceneId, ids }) => {
  const scene = game.scenes.get(sceneId);
  const valid = (ids ?? []).filter((id) => scene?.tokens.has(id));
  if (valid.length) await scene.deleteEmbeddedDocuments("Token", valid);
};

handlers.deleteAllMines = async ({ mechanicId }) => {
  for (const scene of game.scenes) {
    const ids = scene.tokens.filter((t) => mineFlag(t)?.mechanicId === mechanicId).map((t) => t.id);
    if (ids.length) await scene.deleteEmbeddedDocuments("Token", ids);
  }
};

/* Blast cards are only changed by the GM, one update at a time. */
let blastQueue = Promise.resolve();
function updateBlast(messageId, mutate) {
  blastQueue = blastQueue
    .then(async () => {
      const message = game.messages.get(messageId);
      const blast = fu.deepClone(message?.flags?.[MODULE_ID]?.blast);
      if (!blast) return;
      await mutate(blast);
      await message.update({ content: renderBlastCard(blast), [`flags.${MODULE_ID}.blast`]: blast });
    })
    .catch((e) => console.error(`${MODULE_ID} | blast update failed`, e));
  return blastQueue;
}

async function applyToTarget(blast, t) {
  if (!t.degree || t.applied) return;
  const token = await fromUuid(t.uuid);
  const actor = token?.actor;
  if (!actor) return;
  const multiplier = basicSaveMultiplier(t.degree);
  if (multiplier > 0) {
    const roll = Roll.fromData(blast.roll);
    const damage = roll.alter(multiplier, t.hardness ? Math.floor(5 * multiplier) : 0);
    const rollOptions = new Set([...actor.getSelfRollOptions(), "origin:exocortex-mine", ...(blast.nonlethal ? ["item:trait:nonlethal", "nonlethal"] : [])]);
    await actor.applyDamage({ damage, token, rollOptions });
  }
  t.applied = true;
}

handlers.recordSave = ({ messageId, uuid, degree }) =>
  updateBlast(messageId, async (blast) => {
    const t = blast.targets.find((x) => x.uuid === uuid);
    if (!t || t.degree || !DEGREES.includes(degree)) return;
    t.degree = degree;
    t.damage = blastDamage(blast.total, degree, { bunker: t.hardness });
    if (game.settings.get(MODULE_ID, "autoApplyMines")) await applyToTarget(blast, t);
  });

handlers.applyBlast = ({ messageId, uuids }) =>
  updateBlast(messageId, async (blast) => {
    for (const t of blast.targets) if (uuids.includes(t.uuid)) await applyToTarget(blast, t);
  });

/* ------------------------------ actions ------------------------------ */

export async function deployMine(mechanic) {
  const data = mineData(mechanic);
  if (data.carried <= 0) return ui.notifications.warn(`${mechanic.name} has no mines left in the custom rig.`);
  const scene = canvas.scene;
  const mToken = mechanicToken(mechanic, scene);
  if (!mToken?.object) return ui.notifications.warn(`${mechanic.name} needs a token on this scene to deploy a mine.`);
  const topLeft = await pickSquare(`Click an unoccupied square within ${MINE_DEPLOY_RANGE} feet for the mine (right-click or Escape cancels).`);
  if (!topLeft) return;
  const { error, distance } = checkSquare(mToken, topLeft, MINE_DEPLOY_RANGE);
  if (error) return ui.notifications.warn(error);
  const fresh = mineData(mechanic);
  if (fresh.carried <= 0) return;
  await setMineData(mechanic, { carried: fresh.carried - 1, next: fresh.next + 1 });
  await gmRequest("createMine", { mechanicId: mechanic.id, sceneId: scene.id, x: topLeft.x, y: topLeft.y, number: fresh.next });
  await chat(mechanic, `<p><strong>Deploy Mine:</strong> Mine ${fresh.next} flies ${distance} feet and hovers in place. (${fresh.carried - 1} left in the rig.)</p>`);
}

export async function collectMines(mechanic) {
  const scene = canvas.scene;
  const mines = minesOn(mechanic, scene);
  if (!mines.length) return;
  const data = mineData(mechanic);
  await setMineData(mechanic, { carried: data.carried + mines.length });
  await gmRequest("deleteMines", { sceneId: scene.id, ids: mines.map((t) => t.id) });
  const gone = mineEffects(mechanic).filter((e) => e.flags[MODULE_ID].mineId);
  if (gone.length) await mechanic.deleteEmbeddedDocuments("Item", gone.map((e) => e.id));
  await chat(mechanic, `<p>Collects ${mines.length} deployed mine${mines.length === 1 ? "" : "s"} back into the custom rig (${data.carried + mines.length} carried).</p>`);
}

export async function craft(mechanic) {
  const data = mineData(mechanic);
  const n = craftMines({ carried: data.carried, deployed: allDeployed(mechanic).length, max: data.max });
  if (!n) return ui.notifications.info(`${mechanic.name} already has the maximum number of mines.`);
  await setMineData(mechanic, { carried: data.carried + n });
  await chat(mechanic, `<p>Spends 10 minutes crafting ${n} mine${n === 1 ? "" : "s"} with the custom rig (${data.carried + n} carried).</p>`);
}

/** Daily preparations: a fresh set of mines; mines left from yesterday are destroyed. */
export async function prepareMines(mechanic, { quiet = false } = {}) {
  const data = mineData(mechanic);
  await setMineData(mechanic, { carried: data.max, exploded: 0, next: 1 });
  if (allDeployed(mechanic).length) await gmRequest("deleteAllMines", { mechanicId: mechanic.id });
  const effects = mineEffects(mechanic);
  if (effects.length) await mechanic.deleteEmbeddedDocuments("Item", effects.map((e) => e.id));
  if (!quiet) await chat(mechanic, `<p>Prepares ${data.max} mines for the day.</p>`);
}

async function adjust(mechanic, delta) {
  const data = mineData(mechanic);
  await setMineData(mechanic, { carried: Math.max(0, data.carried + delta) });
}

export async function modifyMine(mechanic, mineId, key) {
  const mod = mineModByKey(key);
  const mine = canvas.scene?.tokens.get(mineId);
  if (!mod || !mine) return;
  const distance = tokenDistance(mechanicToken(mechanic), mine);
  if (typeof distance === "number" && distance > MINE_MODIFY_RANGE) {
    return ui.notifications.warn(`${mine.name} is ${distance} feet away; you can Modify a deployed mine within ${MINE_MODIFY_RANGE} feet.`);
  }
  const same = modsOnMine(mechanic, mineId).filter((e) => e.flags[MODULE_ID].mineMod === key);
  if (same.length) await mechanic.deleteEmbeddedDocuments("Item", same.map((e) => e.id));
  await mechanic.createEmbeddedDocuments("Item", [mineModEffectSource(mod, { mineId, mineName: mine.name })]);
  await chat(mechanic, `<p>Uses <strong>Modify (${esc(mod.label)})</strong> on ${esc(mine.name)}: ${esc(mod.summary)}</p>`);
}

/** Pick the creatures Smart Mine excludes: tokens within 60 feet, allies checked first. */
export async function chooseSmartMine(mechanic) {
  const scene = canvas.scene;
  const mToken = mechanicToken(mechanic, scene);
  if (!mToken?.object) return ui.notifications.warn(`${mechanic.name} needs a token on this scene.`);
  const limit = smartMineLimit(mechanicNumbers(mechanic).level);
  const current = new Set(smartEffect(mechanic)?.flags[MODULE_ID].excluded ?? []);
  const friendly = mToken.disposition;
  const candidates = scene.tokens
    .filter((t) => t.actor && !isMineToken(t) && (t.id === mToken.id || (tokenDistance(mToken, t) ?? Infinity) <= SMART_MINE_RANGE))
    .map((t) => ({ t, ally: t.disposition === friendly, distance: t.id === mToken.id ? 0 : tokenDistance(mToken, t) }))
    .sort((a, b) => Number(b.ally) - Number(a.ally) || a.distance - b.distance);
  if (!candidates.length) return ui.notifications.info("No one is within 60 feet.");
  let preset = candidates.filter((c) => current.has(c.t.id));
  if (!preset.length) preset = candidates.filter((c) => c.ally).slice(0, limit);
  const checked = new Set(preset.map((c) => c.t.id));
  const rows = candidates
    .map(
      (c) => `<label class="exo-pick"><input type="checkbox" name="ex" value="${c.t.id}" ${checked.has(c.t.id) ? "checked" : ""} />
        <img src="${esc(c.t.texture.src)}" alt="" width="28" height="28" /> ${esc(c.t.name)}
        <small>${c.t.id === mToken.id ? "(you)" : `${c.distance} ft.`}${c.ally ? " &middot; ally" : ""}</small></label>`
    )
    .join("");
  const chosen = await DialogV2.prompt({
    window: { title: `Smart Mine: exclude up to ${limit}` },
    content: `<p>Checked creatures are left out of the area of every mine you detonate until the end of your next turn.</p><div class="exo-picks">${rows}</div>`,
    ok: {
      label: "Modify (Smart Mine)",
      callback: (_e, button) => [...button.form.querySelectorAll("input[name=ex]:checked")].map((i) => i.value).slice(0, limit)
    },
    render: (_event, dialog) => {
      const root = dialog?.element ?? dialog;
      const boxes = [...(root?.querySelectorAll?.("input[name=ex]") ?? [])];
      const update = () => {
        const n = boxes.filter((b) => b.checked).length;
        for (const b of boxes) if (!b.checked) b.disabled = n >= limit;
      };
      boxes.forEach((b) => b.addEventListener("change", update));
      update();
    },
    rejectClose: false
  });
  if (!chosen) return;
  const old = mineEffects(mechanic).filter((e) => e.flags[MODULE_ID].mineMod === "smart-mine");
  if (old.length) await mechanic.deleteEmbeddedDocuments("Item", old.map((e) => e.id));
  if (!chosen.length) return;
  const names = chosen.map((id) => scene.tokens.get(id)?.name ?? "?");
  await mechanic.createEmbeddedDocuments("Item", [mineModEffectSource(mineModByKey("smart-mine"), { excluded: chosen, names })]);
  await chat(mechanic, `<p>Uses <strong>Modify (Smart Mine)</strong>: ${names.map(esc).join(", ")} ${names.length === 1 ? "is" : "are"} excluded from the area of all mines detonated until the end of the next turn.</p>`);
}

async function clearSmart(mechanic) {
  const old = mineEffects(mechanic).filter((e) => e.flags[MODULE_ID].mineMod === "smart-mine");
  if (old.length) await mechanic.deleteEmbeddedDocuments("Item", old.map((e) => e.id));
}

/** Detonate Mine: roll damage, find everyone in the emanation, target them and post the save card. */
export async function detonateMine(mechanic, mineId) {
  const scene = canvas.scene;
  const mine = scene?.tokens.get(mineId);
  if (!mine?.object) return ui.notifications.warn("That mine isn't on this scene.");
  const distance = tokenDistance(mechanicToken(mechanic, scene), mine);
  if (typeof distance === "number" && distance > MINE_DETONATE_RANGE) {
    return ui.notifications.warn(`${mine.name} is ${distance} feet away; you can detonate a mine within ${MINE_DETONATE_RANGE} feet.`);
  }
  const data = mineData(mechanic);
  const modEffects = modsOnMine(mechanic, mineId);
  const has = (key) => modEffects.some((e) => e.flags[MODULE_ID].mineMod === key);
  const smart = smartEffect(mechanic);
  const excluded = smart?.flags[MODULE_ID].excluded ?? [];
  const radius = mineRadius(data.level, has("big-boom"));

  const candidates = scene.tokens
    .filter((t) => t.id !== mine.id && t.actor && t.object)
    .map((t) => ({ id: t.id, distance: tokenDistance(mine, t), isMine: isMineToken(t) }));
  const ids = blastTargets(candidates, radius, excluded);

  const DamageRoll = CONFIG.Dice.rolls.find((r) => r.name === "DamageRoll") ?? Roll;
  const formula = mineFormula({ level: data.level, intMod: data.intMod, damageType: data.damageType, targeting: has("targeting-mine") });
  const roll = await new DamageRoll(formula).evaluate();
  if (game.dice3d) game.dice3d.showForRoll(roll, game.user, true).catch(() => {});

  const bunker = has("bunker-buster");
  const blast = {
    mineName: mine.name,
    mechanicId: mechanic.id,
    formula,
    total: roll.total,
    roll: roll.toJSON(),
    rollHTML: await roll.render(),
    damageType: data.damageType,
    radius,
    dc: data.classDC,
    nonlethal: has("incapacitant"),
    bunker,
    mods: MINE_MODS.filter((m) => m.scope === "mine" && has(m.key)).map((m) => m.label),
    excludedNames: excluded.map((id) => scene.tokens.get(id)?.name).filter(Boolean),
    targets: ids.map((id) => {
      const t = scene.tokens.get(id);
      return { uuid: t.uuid, name: t.name, img: t.texture.src, degree: null, applied: false, damage: 0, hardness: bunker && targetHasHardness(t.actor) };
    })
  };

  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: mechanic }),
    content: renderBlastCard(blast),
    flags: { [MODULE_ID]: { blast } },
    sound: CONFIG.sounds.dice
  });

  canvas.ping?.(mine.object.center);
  game.user.updateTokenTargets?.(ids);
  await setMineData(mechanic, { exploded: data.exploded + 1 });
  if (modEffects.length) await mechanic.deleteEmbeddedDocuments("Item", modEffects.map((e) => e.id));
  await gmRequest("deleteMines", { sceneId: scene.id, ids: [mine.id] });
}

/* ------------------------------ chat card buttons ------------------------------ */

async function rollSave(message, uuid, event) {
  const blast = message.flags[MODULE_ID].blast;
  const token = fromUuidSync(uuid);
  const actor = token?.actor;
  if (!actor) return;
  if (!actor.isOwner) return ui.notifications.warn(`Only ${actor.name}'s owner or the GM can roll this save.`);
  const save = actor.saves?.reflex;
  if (!save) return ui.notifications.warn(`${actor.name} has no Reflex save.`);
  const roll = await save.roll({
    dc: blast.dc,
    token,
    label: `Reflex save against ${blast.mineName}`,
    extraRollOptions: ["exocortex-mine", "area-effect"],
    skipDialog: event?.shiftKey ?? undefined
  });
  const index = roll?.options?.degreeOfSuccess ?? roll?.degreeOfSuccess;
  const degree = DEGREES[index];
  if (degree) await gmRequest("recordSave", { messageId: message.id, uuid, degree });
}

async function onBlastButton(message, button, event) {
  event.preventDefault();
  const blast = message.flags[MODULE_ID].blast;
  const action = button.dataset.exoAction;
  if (action === "mineSave") return rollSave(message, button.dataset.token, event);
  if (action === "mineSaveAll") {
    const mine = blast.targets.filter((t) => {
      if (t.degree) return false;
      const actor = fromUuidSync(t.uuid)?.actor;
      return actor?.isOwner && (!game.user.isGM || !actor.hasPlayerOwner);
    });
    if (!mine.length) return ui.notifications.info("You have no saves left to roll on this blast.");
    for (const t of mine) await rollSave(message, t.uuid, { shiftKey: true });
    return;
  }
  if (action === "mineApply") return gmRequest("applyBlast", { messageId: message.id, uuids: [button.dataset.token] });
  if (action === "mineApplyAll") {
    const uuids = blast.targets.filter((t) => t.degree && !t.applied).map((t) => t.uuid);
    return gmRequest("applyBlast", { messageId: message.id, uuids });
  }
}

export function activateBlastCard(message, html) {
  if (!message.flags?.[MODULE_ID]?.blast) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  for (const button of root?.querySelectorAll("[data-exo-action]") ?? []) {
    button.addEventListener("click", (event) => onBlastButton(message, button, event));
  }
}

/* ------------------------------ mines panel ------------------------------ */

export const openMinePanels = new Map();

class MinePanel extends ApplicationV2 {
  constructor(mechanic, options = {}) {
    super({ id: `${MODULE_ID}-mines-${mechanic.id}`, ...options });
    this.mechanic = mechanic;
  }

  static DEFAULT_OPTIONS = {
    classes: [MODULE_ID],
    window: { title: "Mines", icon: "fa-solid fa-bomb", resizable: true },
    position: { width: 480, height: "auto" },
    actions: {
      deployMine: MinePanel.#act((m) => deployMine(m)),
      collectMines: MinePanel.#act((m) => collectMines(m)),
      craftMines: MinePanel.#act((m) => craft(m)),
      prepareMines: MinePanel.#prepare,
      adjustMines: MinePanel.#act((m, t) => adjust(m, Number(t.dataset.delta) || 0)),
      detonateMine: MinePanel.#act((m, t) => detonateMine(m, t.dataset.id)),
      modifyMine: MinePanel.#act((m, t) => modifyMine(m, t.dataset.id, t.dataset.mod)),
      smartMine: MinePanel.#act((m) => chooseSmartMine(m)),
      clearSmart: MinePanel.#act((m) => clearSmart(m)),
      panToMine: MinePanel.#act((_m, t) => {
        const token = canvas.scene?.tokens.get(t.dataset.id)?.object;
        if (token) {
          canvas.animatePan({ x: token.center.x, y: token.center.y });
          canvas.ping?.(token.center);
        }
      })
    }
  };

  static #act(fn) {
    return function (_event, target) {
      return fn(this.mechanic, target);
    };
  }

  static async #prepare() {
    const ok = await DialogV2.confirm({
      window: { title: "Daily Preparations" },
      content: `<p>Prepare a fresh set of mines for ${esc(this.mechanic.name)}? Deployed mines are destroyed and the exploded count resets. (Rest for the Night does this automatically.)</p>`
    });
    if (ok) await prepareMines(this.mechanic);
  }

  get title() {
    return `Mines: ${this.mechanic.name}`;
  }

  buildView() {
    const mechanic = this.mechanic;
    const data = mineData(mechanic);
    const mToken = mechanicToken(mechanic);
    const deployedHere = minesOn(mechanic);
    const deployedTotal = allDeployed(mechanic).length;
    const smart = smartEffect(mechanic);
    const scene = canvas.scene;
    return {
      mechanicName: mechanic.name,
      canEdit: mechanic.isOwner,
      isGM: game.user.isGM,
      carried: data.carried,
      max: data.max,
      deployed: deployedTotal,
      exploded: data.exploded,
      dice: mineDice(data.level),
      radius: mineRadius(data.level),
      dc: data.classDC,
      damageType: data.damageType,
      intMod: data.intMod,
      smart: {
        limit: smartMineLimit(data.level),
        names: (smart?.flags[MODULE_ID].excluded ?? []).map((id) => scene?.tokens.get(id)?.name).filter(Boolean)
      },
      mines: deployedHere
        .sort((a, b) => (mineFlag(a).number ?? 0) - (mineFlag(b).number ?? 0))
        .map((t) => {
          const distance = tokenDistance(mToken, t);
          const tooFar = typeof distance === "number" && distance > MINE_DETONATE_RANGE;
          const modFar = typeof distance === "number" && distance > MINE_MODIFY_RANGE;
          return {
            id: t.id,
            name: t.name,
            distance,
            mods: modsOnMine(mechanic, t.id).map((e) => ({ key: e.flags[MODULE_ID].mineMod })),
            canDetonate: mechanic.isOwner && !tooFar,
            canModify: mechanic.isOwner && !modFar,
            blocker: tooFar ? `Beyond ${MINE_DETONATE_RANGE} feet: move closer to detonate.` : null
          };
        }),
      canDeploy: mechanic.isOwner && data.carried > 0,
      craftable: craftMines({ carried: data.carried, deployed: deployedTotal, max: data.max })
    };
  }

  async _renderHTML() {
    return renderMinePanel(this.buildView());
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    this.element.querySelector("select[name=damageType]")?.addEventListener("change", (event) => setMineData(this.mechanic, { damageType: event.target.value }));
  }

  _onClose(options) {
    super._onClose?.(options);
    openMinePanels.delete(this.mechanic.id);
  }
}

export function openMinePanel(actor) {
  const mechanic = actor?.type === "character" ? actor : null;
  if (!mechanic) return ui.notifications.warn("Open the mines panel from the mechanic.");
  let panel = openMinePanels.get(mechanic.id);
  if (!panel) {
    panel = new MinePanel(mechanic);
    openMinePanels.set(mechanic.id, panel);
  }
  panel.render({ force: true });
  return panel;
}

export function refreshMinePanels() {
  for (const panel of openMinePanels.values()) panel.render();
}

/* ------------------------------ hooks ------------------------------ */

export function registerMineSettings() {
  game.settings.register(MODULE_ID, "autoApplyMines", {
    name: "Apply mine damage automatically",
    hint: "When a creature rolls its save against a mine, apply the damage at once instead of waiting for the Apply button.",
    scope: "world",
    config: true,
    type: Boolean,
    default: false
  });
}

export function registerMineHooks() {
  Hooks.on("renderChatMessageHTML", activateBlastCard);

  // Mine tokens: Detonate and Mines buttons on the token HUD.
  Hooks.on("renderTokenHUD", (hud, html) => {
    const doc = hud.object?.document;
    const root = html instanceof HTMLElement ? html : html?.[0];
    const col = root?.querySelector(".col.right");
    if (!col) return;
    const add = (icon, tip, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.classList.add("control-icon");
      b.dataset.tooltip = tip;
      b.innerHTML = `<i class="${icon}"></i>`;
      b.addEventListener("click", fn);
      col.append(b);
    };
    const mechanic = isMineToken(doc) ? mineMechanic(doc) : isMineMechanic(hud.object?.actor) ? hud.object.actor : null;
    if (!mechanic) return;
    if (isMineToken(doc) && mechanic.isOwner) add("fa-solid fa-burst", "Detonate Mine", () => detonateMine(mechanic, doc.id));
    add("fa-solid fa-bomb", "Mines", () => openMinePanel(mechanic));
  });

  Hooks.on("pf2e.restForTheNight", (actor) => {
    if (isMineMechanic(actor) && actor.isOwner) prepareMines(actor, { quiet: true });
  });

  // A GM-created mine actor keeps its level in step with the mechanic.
  Hooks.on("updateActor", (actor) => {
    if (!isActiveGM() || !isMineMechanic(actor)) return;
    const mineActor = game.actors.get(mineData(actor).actorId);
    const level = mechanicNumbers(actor).level;
    if (mineActor && mineActor.system.details?.level?.value !== level) mineActor.update({ "system.details.level.value": level });
  });
}

export { MINE_IMG };
