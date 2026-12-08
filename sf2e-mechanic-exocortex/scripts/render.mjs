/**
 * SF2e Mechanic Exocortex: HTML for the turret panel, built from a plain view object (no Foundry calls).
 */
import { AON, ARRAYS, GRADES, RANK_LABELS, UPGRADE_SLOTS } from "./logic.mjs";

export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function signed(n) {
  const v = Number(n) || 0;
  return v >= 0 ? `+${v}` : `${v}`;
}

const cap = (s) => String(s ?? "").charAt(0).toUpperCase() + String(s ?? "").slice(1);

function stat(label, value) {
  return `<div class="exo-stat"><span class="exo-stat-label">${esc(label)}</span><span class="exo-stat-value">${value}</span></div>`;
}

/**
 * view: {
 *   mechanicName, turretName, turretImg, isGM, canEdit,
 *   stats: { level, ac, hp, hpMax, brokenThreshold, hardness, fortitude, reflex, saveRank },
 *   broken, deployed, distance, glitching,
 *   hasWeapon, array, grade, upgrades: [{ id, name, img }],
 *   strikes: [{ index, label }], fireBlocker,
 *   mods: [{ key, label, summary, source, active }], modifyBlocker, modifyRange,
 *   activeMods: [{ id, name }]
 * }
 */
export function renderPanel(view) {
  const s = view.stats;
  const status = view.deployed
    ? `Deployed${typeof view.distance === "number" ? ` &middot; ${view.distance} ft. from ${esc(view.mechanicName)}` : ""}`
    : "Stored in the custom rig";
  const flags = [
    view.broken ? `<span class="exo-tag exo-bad">Broken</span>` : "",
    view.glitching ? `<span class="exo-tag exo-bad">Glitching ${esc(view.glitching)}</span>` : ""
  ].join("");

  const header = `
    <header class="exo-header">
      <img src="${esc(view.turretImg)}" alt="" />
      <div>
        <h2>${esc(view.turretName)}</h2>
        <p>${esc(view.mechanicName)}'s exocortex &middot; ${status} ${flags}</p>
      </div>
    </header>`;

  const stats = `
    <section class="exo-stats">
      ${stat("Level", s.level)}
      ${stat("AC", s.ac)}
      ${stat("HP", `${s.hp} / ${s.hpMax}`)}
      ${stat("Broken Threshold", s.brokenThreshold)}
      ${stat("Hardness", s.hardness)}
      ${stat("Fortitude", `${signed(s.fortitude)} <small>${RANK_LABELS[s.saveRank]}</small>`)}
      ${stat("Reflex", `${signed(s.reflex)} <small>${RANK_LABELS[s.saveRank]}</small>`)}
      ${stat("Senses", "Darkvision")}
    </section>`;

  if (!view.hasWeapon) {
    return `<div class="exo-panel">${header}${stats}
      <section><p>${esc(view.mechanicName)} has no turret weapon yet.</p>
      ${view.canEdit ? `<button type="button" data-action="createWeapon"><i class="fa-solid fa-plus"></i> Create the turret weapon</button>` : ""}
      </section></div>`;
  }

  const arrayOptions = Object.entries(ARRAYS)
    .map(([k, a]) => `<option value="${k}" ${k === view.array ? "selected" : ""}>${esc(a.label)} (1d8 ${a.damageType}, ${a.range} ft.)</option>`)
    .join("");
  const gradeOptions = GRADES.map((g) => `<option value="${g}" ${g === view.grade ? "selected" : ""}>${cap(g)}</option>`).join("");
  const upgrades = view.upgrades.length
    ? view.upgrades
        .map(
          (u) => `<li><img src="${esc(u.img)}" alt="" /><span>${esc(u.name)}</span>
            ${view.canEdit ? `<a data-action="removeUpgrade" data-id="${esc(u.id)}" title="Remove upgrade"><i class="fa-solid fa-xmark"></i></a>` : ""}</li>`
        )
        .join("")
    : `<li class="exo-empty">No upgrades installed.</li>`;

  const weapon = `
    <section class="exo-weapon">
      <h3>Weapon</h3>
      <div class="exo-row">
        <label>Array <select name="array" ${view.canEdit ? "" : "disabled"}>${arrayOptions}</select></label>
        <label>Grade <select name="grade" ${view.canEdit ? "" : "disabled"}>${gradeOptions}</select></label>
        <button type="button" data-action="openWeapon" title="Open the turret weapon"><i class="fa-solid fa-gun"></i></button>
      </div>
      <p class="exo-hint">Changing the array normally takes 10 minutes with your custom rig (or use the Shift Array mod).</p>
      <h4>Upgrades (${view.upgrades.length}/${UPGRADE_SLOTS})</h4>
      <ul class="exo-upgrades" data-drop="upgrade">${upgrades}</ul>
      ${view.canEdit ? `<p class="exo-hint">Drag an upgrade here to install it in your custom rig.</p>` : ""}
    </section>`;

  const strikes = view.strikes
    .map(
      (st) => `<button type="button" data-action="fire" data-variant="${st.index}" ${view.fireBlocker ? "disabled" : ""}>${esc(st.label)}</button>`
    )
    .join("");
  const fire = `
    <section class="exo-fire">
      <h3>Strike</h3>
      <div class="exo-row">${strikes}</div>
      ${view.fireBlocker ? `<p class="exo-warn">${esc(view.fireBlocker)}</p>` : `<p class="exo-hint">Range and distance are measured from the turret. Target a creature first.</p>`}
      <div class="exo-row">
        <button type="button" data-action="deploy">${view.deployed ? `<i class="fa-solid fa-box-archive"></i> Recall Turret` : `<i class="fa-solid fa-location-crosshairs"></i> Deploy Turret`}</button>
      </div>
    </section>`;

  const modButtons = view.mods
    .map(
      (m) => `<button type="button" class="exo-mod ${m.active ? "active" : ""}" data-action="modify" data-mod="${m.key}" ${view.modifyBlocker ? "disabled" : ""}
          title="${esc(m.summary)}">${esc(m.label)}${m.source === "turret" ? ` <small>(turret)</small>` : ""}</button>`
    )
    .join("");
  const active = view.activeMods.length
    ? `<ul class="exo-active">${view.activeMods
        .map((m) => `<li>${esc(m.name)} <a data-action="endMod" data-id="${esc(m.id)}" title="End this mod"><i class="fa-solid fa-xmark"></i></a></li>`)
        .join("")}</ul>`
    : "";
  const modify = `
    <section class="exo-modify">
      <h3><a href="${AON.modify}" target="_blank" rel="noopener">Modify</a> <small>(1 action, range ${esc(view.modifyRange)} ft.)</small></h3>
      <div class="exo-mods">${modButtons}</div>
      ${view.modifyBlocker ? `<p class="exo-warn">${esc(view.modifyBlocker)}</p>` : ""}
      ${active}
    </section>`;

  const gm = view.isGM
    ? `<footer class="exo-footer">
        <button type="button" data-action="sync"><i class="fa-solid fa-rotate"></i> Recalculate</button>
        <button type="button" data-action="openTurret"><i class="fa-solid fa-robot"></i> Turret sheet</button>
        <button type="button" data-action="unlink"><i class="fa-solid fa-link-slash"></i> Unlink</button>
      </footer>`
    : "";

  return `<div class="exo-panel">${header}${stats}${fire}${modify}${weapon}${gm}</div>`;
}
