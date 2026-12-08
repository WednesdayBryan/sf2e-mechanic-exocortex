/**
 * SF2e Mechanic Exocortex: Foundry helpers shared by the turret and the mines.
 */
import { MODULE_ID } from "./logic.mjs";

export const SOCKET = `module.${MODULE_ID}`;

export const isActiveGM = () => game.user === game.users.activeGM;

/** The mechanic's token on a scene (the viewed scene by default). */
export function mechanicToken(mechanic, scene = canvas?.scene) {
  if (!mechanic || !scene) return null;
  return scene.tokens.find((t) => t.actorId === mechanic.id && t.actorLink) ?? scene.tokens.find((t) => t.actorId === mechanic.id) ?? null;
}

/** Distance in feet between two token documents (edge to edge, as the system measures), or null if either isn't drawn. */
export function tokenDistance(a, b) {
  const ta = a?.object;
  const tb = b?.object;
  if (!ta || !tb) return null;
  if (typeof ta.distanceTo === "function") return ta.distanceTo(tb);
  return Math.round(canvas.grid.measurePath([ta.center, tb.center]).distance);
}

/** Level, Intelligence modifier and class DC of the mechanic. */
export function mechanicNumbers(mechanic) {
  const level = mechanic.level ?? mechanic.system.details?.level?.value ?? 1;
  const intMod = mechanic.system.abilities?.int?.mod ?? 0;
  const classDC = mechanic.classDC?.dc?.value ?? mechanic.system.attributes?.classDC?.value ?? 10 + level + 2 + intMod;
  return { level, intMod, classDC };
}

export async function chat(mechanic, html, data = {}) {
  return ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: mechanic }), content: html, ...data });
}

/** Ownership for a new or linked actor: the mechanic's owners become owners. */
export function ownersOf(mechanic) {
  const ownership = {};
  for (const [userId, level] of Object.entries(mechanic.ownership)) {
    if (userId !== "default" && level >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER) ownership[userId] = level;
  }
  return ownership;
}

/** Wait for the user to click a grid square. Right-click or Escape cancels. Resolves the square's top-left point. */
export function pickSquare(prompt) {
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

/** Check a picked square: within `range` feet of the token and not occupied. Returns an error message or null. */
export function checkSquare(fromToken, topLeft, range) {
  const size = canvas.grid.size;
  const center = { x: topLeft.x + size / 2, y: topLeft.y + size / 2 };
  const distance = Math.round(canvas.grid.measurePath([fromToken.object.center, center]).distance);
  if (distance > range) return { error: `That square is ${distance} feet away; the limit is ${range} feet.`, distance };
  const occupied = canvas.tokens.placeables.some((t) => t.bounds?.contains(center.x, center.y));
  if (occupied) return { error: "That square is occupied.", distance };
  return { error: null, distance };
}

/** Handlers the active GM runs on request from other clients. Each feature registers its own. */
export const handlers = {};

export async function gmRequest(type, data) {
  if (game.user.isGM) return handlers[type](data);
  if (!game.users.activeGM) {
    ui.notifications.warn("A GM needs to be logged in to do that.");
    return;
  }
  game.socket.emit(SOCKET, { type, data });
}

export function listenForRequests() {
  game.socket.on(SOCKET, async ({ type, data } = {}) => {
    if (!isActiveGM() || !handlers[type]) return;
    try {
      await handlers[type](data);
    } catch (e) {
      console.error(`${MODULE_ID} | ${type} failed`, e);
    }
  });
}

/** Re-render open panels after changes (each panel registers a refresh function). */
const refreshers = new Set();
export function onRefresh(fn) {
  refreshers.add(fn);
}
export const refreshPanels = foundry.utils.debounce(() => {
  for (const fn of refreshers) fn();
}, 100);
