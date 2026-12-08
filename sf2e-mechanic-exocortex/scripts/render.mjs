/**
 * SF2e Mechanic Exocortex: HTML for the turret panel, built from a plain view object (no Foundry calls).
 */
import { AON, ARRAYS, CHASSIS, DEGREE_LABELS, DRONE_MODS, SIZE_LABELS, STAGE_LABELS, GRADES, MINE_DAMAGE_TYPES, MINE_MODS, RANK_LABELS, UPGRADE_SLOTS, basicSaveMultiplier } from "./logic.mjs";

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

/* ============================== Mines ============================== */

/**
 * view: {
 *   mechanicName, canEdit, isGM,
 *   carried, max, deployed, exploded,
 *   dice, radius, dc, damageType, intMod,
 *   smart: { names: [], limit, active },
 *   mines: [{ id, name, distance, mods: [{ key, label }], canDetonate, canModify, blocker }],
 *   canDeploy, craftable
 * }
 */
export function renderMinePanel(view) {
  const typeOptions = MINE_DAMAGE_TYPES.map((t) => `<option value="${t}" ${t === view.damageType ? "selected" : ""}>${cap(t)}</option>`).join("");
  const counts = `
    <section class="exo-stats">
      ${stat("Carried", `${view.carried} / ${view.max}`)}
      ${stat("Deployed", view.deployed)}
      ${stat("Exploded today", view.exploded)}
      ${stat("Save DC", `${view.dc} <small>Reflex</small>`)}
    </section>`;

  const controls = `
    <section>
      <div class="exo-row">
        <button type="button" data-action="deployMine" ${view.canDeploy ? "" : "disabled"}><i class="fa-solid fa-location-crosshairs"></i> Deploy Mine</button>
        <button type="button" data-action="collectMines" ${view.deployed ? "" : "disabled"}><i class="fa-solid fa-box-archive"></i> Collect All</button>
      </div>
      <div class="exo-row">
        <button type="button" data-action="craftMines" ${view.craftable ? "" : "disabled"} title="10 minutes of exploration"><i class="fa-solid fa-screwdriver-wrench"></i> Craft ${view.craftable || 2}</button>
        <button type="button" data-action="prepareMines"><i class="fa-solid fa-sun"></i> Daily Preparations</button>
        ${view.isGM ? `<button type="button" data-action="adjustMines" data-delta="1" title="GM: add a mine">+1</button><button type="button" data-action="adjustMines" data-delta="-1" title="GM: remove a mine">&minus;1</button>` : ""}
      </div>
      <p class="exo-hint">Blast: ${esc(view.dice)}d6 ${esc(view.damageType)} in a ${esc(view.radius)}-foot emanation, basic Reflex.
        Damage <select name="damageType" ${view.canEdit ? "" : "disabled"}>${typeOptions}</select></p>
    </section>`;

  const smart = `
    <section class="exo-modify">
      <h3>Smart Mine <small>(up to ${esc(view.smart.limit)} within 60 ft.)</small></h3>
      <p>${view.smart.names.length ? `Excluded from your blasts: <strong>${view.smart.names.map(esc).join(", ")}</strong>` : "No one is excluded."}</p>
      <div class="exo-row">
        <button type="button" data-action="smartMine"><i class="fa-solid fa-user-shield"></i> Choose allies (Modify)</button>
        ${view.smart.names.length ? `<button type="button" data-action="clearSmart">Clear</button>` : ""}
      </div>
    </section>`;

  const mineMods = MINE_MODS.filter((m) => m.scope === "mine");
  const rows = view.mines.length
    ? view.mines
        .map((m) => {
          const active = new Set(m.mods.map((x) => x.key));
          const modButtons = mineMods
            .map((mod) => `<button type="button" class="exo-mod ${active.has(mod.key) ? "active" : ""}" data-action="modifyMine" data-id="${esc(m.id)}" data-mod="${mod.key}" title="${esc(mod.summary)}" ${m.canModify ? "" : "disabled"}>${esc(mod.label)}</button>`)
            .join("");
          return `<li class="exo-mine">
            <div class="exo-row">
              <a data-action="panToMine" data-id="${esc(m.id)}" title="Show on the map"><i class="fa-solid fa-bomb"></i> <strong>${esc(m.name)}</strong></a>
              <span class="exo-hint">${typeof m.distance === "number" ? `${m.distance} ft. away` : ""}</span>
              <button type="button" class="exo-detonate" data-action="detonateMine" data-id="${esc(m.id)}" ${m.canDetonate ? "" : "disabled"}><i class="fa-solid fa-burst"></i> Detonate</button>
            </div>
            <div class="exo-mods exo-mods-4">${modButtons}</div>
            ${m.blocker ? `<p class="exo-warn">${esc(m.blocker)}</p>` : ""}
          </li>`;
        })
        .join("")
    : `<li class="exo-empty">No mines deployed on this scene.</li>`;

  return `<div class="exo-panel">
    <header class="exo-header"><div><h2>${esc(view.mechanicName)}'s Mines</h2>
      <p><a href="${AON.exocortex}" target="_blank" rel="noopener">Mine exocortex</a></p></div></header>
    ${counts}${controls}
    <section><h3>Deployed mines</h3><ul class="exo-mines">${rows}</ul></section>
    ${smart}
  </div>`;
}

/**
 * The chat card for a mine blast.
 * view: { mineName, mechanicName, formula, total, rollHTML, damageType, radius, dc, nonlethal, bunker,
 *         mods: [labels], excludedNames: [], targets: [{ uuid, name, img, degree, applied, damage, hardness }] }
 */
export function renderBlastCard(view) {
  const rows = view.targets.length
    ? view.targets
        .map((t) => {
          const result = t.degree
            ? `<span class="exo-degree exo-${t.degree}">${esc(DEGREE_LABELS[t.degree])}</span>`
            : `<button type="button" data-exo-action="mineSave" data-token="${esc(t.uuid)}"><i class="fa-solid fa-dice-d20"></i> Reflex</button>`;
          const mult = t.degree ? basicSaveMultiplier(t.degree) : null;
          const apply = t.applied
            ? `<span class="exo-applied">${esc(t.damage)} applied</span>`
            : t.degree
              ? `<button type="button" data-exo-action="mineApply" data-token="${esc(t.uuid)}" title="Apply ${mult === 0.5 ? "half" : mult === 2 ? "double" : mult === 0 ? "no" : "full"} damage">Apply ${esc(t.damage)}</button>`
              : "";
          return `<li><img src="${esc(t.img)}" alt="" /><span class="exo-name">${esc(t.name)}${t.hardness ? ` <small>(Hardness)</small>` : ""}</span>${result}${apply}</li>`;
        })
        .join("")
    : `<li class="exo-empty">No creatures in the area.</li>`;
  const extras = [
    view.mods.length ? `Mods: ${view.mods.map(esc).join(", ")}` : "",
    view.nonlethal ? "Nonlethal" : "",
    view.excludedNames.length ? `Smart Mine excluded: ${view.excludedNames.map(esc).join(", ")}` : ""
  ].filter(Boolean);
  const pending = view.targets.some((t) => t.degree && !t.applied);
  return `<div class="exo-blast">
    <h3><i class="fa-solid fa-burst"></i> ${esc(view.mineName)} detonates</h3>
    <p>${esc(view.radius)}-foot emanation &middot; <strong>basic Reflex DC ${esc(view.dc)}</strong> &middot; ${esc(view.damageType)} damage</p>
    ${extras.length ? `<p class="exo-hint">${extras.join(" &middot; ")}</p>` : ""}
    ${view.rollHTML ?? ""}
    <ul class="exo-targets">${rows}</ul>
    <div class="exo-row">
      ${view.targets.some((t) => !t.degree) ? `<button type="button" data-exo-action="mineSaveAll"><i class="fa-solid fa-dice-d20"></i> Roll my saves</button>` : ""}
      ${pending ? `<button type="button" data-exo-action="mineApplyAll"><i class="fa-solid fa-heart-crack"></i> Apply all rolled</button>` : ""}
    </div>
  </div>`;
}

/* ============================== Drone ============================== */

const SKILL_LABELS = { acrobatics: "Acrobatics", athletics: "Athletics", deception: "Deception", intimidation: "Intimidation", stealth: "Stealth", survival: "Survival" };
const DAMAGE_TYPES = ["bludgeoning", "piercing", "slashing"];

/**
 * view: {
 *   mechanicName, droneName, droneImg, isGM, canEdit,
 *   stats (droneStats), hp, hpMax, temp, rebooting, glitching,
 *   deployed, distance, outOfRange, config, stageFeats: { tactical, advanced, superiorCount },
 *   customizations: { expected: {commercial, tactical, advanced, superior}, list: [] }, specializations: [],
 *   mods: [{ key, label, summary, active, disabled }], modifyBlocker, modifyRange, activeMods: [{ id, name }],
 *   classDC, quickRepair, tacticalFree
 * }
 */
export function renderDronePanel(view) {
  const s = view.stats;
  const chassis = CHASSIS[view.config.chassis] ?? CHASSIS.agile;
  const status = view.rebooting
    ? `<span class="exo-tag exo-bad">Rebooting</span>`
    : view.deployed
      ? typeof view.distance === "number"
        ? `${view.distance} ft. from ${esc(view.mechanicName)}${view.outOfRange ? ` <span class="exo-tag exo-bad">Out of control range</span>` : ""}`
        : "On the map"
      : "Not on this scene";
  const header = `
    <header class="exo-header">
      <img src="${esc(view.droneImg)}" alt="" />
      <div>
        <h2>${esc(view.droneName)}</h2>
        <p>${esc(view.mechanicName)}'s drone &middot; ${STAGE_LABELS[s.stage]} ${esc(chassis.label)} chassis${s.stage === "advanced" || s.stage === "superior" ? ` (${s.kind})` : ""} &middot; ${status}
        ${view.glitching ? `<span class="exo-tag exo-bad">Glitching ${esc(view.glitching)}</span>` : ""}</p>
      </div>
    </header>`;

  const skills = Object.entries(s.skills)
    .map(([k, v]) => `${SKILL_LABELS[k]} ${signed(v)}`)
    .join(", ");
  const strikes = s.strikes
    .map((st) => `<li><strong>${esc(st.name)}</strong> ${signed(st.bonus)} &middot; ${esc(st.damage)} ${esc(st.damageType)}${st.range ? ` &middot; range ${st.range.increment} ft.` : ""} <small>(${st.traits.map(esc).join(", ")})</small></li>`)
    .join("");
  const stats = `
    <section class="exo-stats">
      ${stat("Level", s.level)}
      ${stat("AC", s.ac)}
      ${stat("HP", `${view.hp} / ${view.hpMax}${view.temp ? ` <small>+${view.temp} temp</small>` : ""}`)}
      ${stat("Perception", `${signed(s.perception)} <small>${RANK_LABELS[s.saveRank]}</small>`)}
      ${stat("Fortitude", signed(s.saves.fortitude))}
      ${stat("Reflex", signed(s.saves.reflex))}
      ${stat("Will", signed(s.saves.will))}
      ${stat("Companion DC", view.classDC)}
    </section>
    <section>
      <p class="exo-hint">Str ${signed(s.abilities.str)} Dex ${signed(s.abilities.dex)} Con ${signed(s.abilities.con)} Int ${signed(s.abilities.int)} Wis ${signed(s.abilities.wis)} Cha ${signed(s.abilities.cha)}
        &middot; ${SIZE_LABELS[s.size]} &middot; Speed ${s.speed} ft.${s.otherSpeeds.map((o) => `, ${o.type} ${o.value} ft.`).join("")} &middot; ${s.senses[0].type === "darkvision" ? "darkvision" : "low-light vision"}</p>
      <p class="exo-hint">Skills: ${skills}</p>
      <ul class="exo-active">${strikes}</ul>
      ${s.maneuver ? `<p class="exo-hint">Advanced maneuver: <strong>${esc(s.maneuver)}</strong></p>` : ""}
    </section>`;

  const command = `
    <section class="exo-fire">
      <h3>Command and Repair</h3>
      <div class="exo-row">
        <button type="button" data-action="command" data-cost="1" ${view.rebooting || view.outOfRange ? "disabled" : ""}>Command (1 action): 2 actions</button>
        <button type="button" data-action="command" data-cost="2" ${view.rebooting || view.outOfRange ? "disabled" : ""}>Command (2 actions): 3 actions</button>
      </div>
      ${view.tacticalFree ? `<p class="exo-hint">Tactical Drone: without a Command, the drone can still use 1 action on your turn to Stride or Strike.</p>` : ""}
      ${view.outOfRange ? `<p class="exo-warn">The drone is beyond 150 feet and can't perform any actions.</p>` : ""}
      <div class="exo-row">
        <button type="button" data-action="repair" ${view.canEdit ? "" : "disabled"}><i class="fa-solid fa-screwdriver-wrench"></i> Repair to full (${view.quickRepair ? "10 minutes" : "1 hour"})</button>
        ${view.rebooting && view.canEdit ? `<button type="button" data-action="finishReboot">Finish reboot (1 HP)</button>` : ""}
      </div>
    </section>`;

  const modButtons = view.mods
    .map(
      (m) => `<button type="button" class="exo-mod ${m.active ? "active" : ""}" data-action="modifyDrone" data-mod="${m.key}" title="${esc(m.summary)}" ${view.modifyBlocker || m.disabled ? "disabled" : ""}>${esc(m.label)}</button>`
    )
    .join("");
  const active = view.activeMods.length
    ? `<ul class="exo-active">${view.activeMods.map((m) => `<li>${esc(m.name)} <a data-action="endMod" data-id="${esc(m.id)}" title="End this mod"><i class="fa-solid fa-xmark"></i></a></li>`).join("")}</ul>`
    : "";
  const modify = `
    <section class="exo-modify">
      <h3><a href="${AON.modify}" target="_blank" rel="noopener">Modify</a> <small>(1 action, range ${esc(view.modifyRange)} ft.)</small></h3>
      <div class="exo-mods">${modButtons}</div>
      ${view.modifyBlocker ? `<p class="exo-warn">${esc(view.modifyBlocker)}</p>` : ""}
      ${active}
    </section>`;

  const dis = view.canEdit ? "" : "disabled";
  const chassisOptions = Object.entries(CHASSIS).map(([k, c]) => `<option value="${k}" ${k === view.config.chassis ? "selected" : ""}>${esc(c.label)}</option>`).join("");
  const sizeOptions = chassis.sizes.map((z) => `<option value="${z}" ${z === (view.config.size ?? chassis.sizes[0]) ? "selected" : ""}>${SIZE_LABELS[z]}</option>`).join("");
  const kindOptions = ["burly", "deft"].map((k) => `<option value="${k}" ${k === s.kind ? "selected" : ""}>${k === "burly" ? "Burly" : "Deft"}</option>`).join("");
  const typeOptions = DAMAGE_TYPES.map((t) => `<option value="${t}" ${t === (view.config.imitatorType ?? "bludgeoning") ? "selected" : ""}>${t}</option>`).join("");
  const exp = view.customizations.expected;
  const custList = view.customizations.list.length
    ? view.customizations.list.map((c, i) => `<li>${esc(c)} ${view.canEdit ? `<a data-action="removeCustomization" data-index="${i}" title="Remove"><i class="fa-solid fa-xmark"></i></a>` : ""}</li>`).join("")
    : `<li class="exo-empty">None recorded.</li>`;
  const build = `
    <section class="exo-weapon">
      <h3>Build</h3>
      <div class="exo-row">
        <label>Chassis <select name="chassis" ${dis}>${chassisOptions}</select></label>
        <label>Size <select name="size" ${dis}>${sizeOptions}</select></label>
        ${s.stage === "advanced" || s.stage === "superior" ? `<label>Advanced <select name="advancedKind" ${dis}>${kindOptions}</select></label>` : ""}
      </div>
      <div class="exo-row">
        <label><input type="checkbox" name="growSize" ${view.config.growSize ? "checked" : ""} ${dis} /> Grow a size with advancement</label>
        ${view.config.chassis === "imitator" ? `<label>Attack <select name="imitatorType" ${dis}>${typeOptions}</select></label>
          <label>Speed <input type="number" name="imitatorSpeed" value="${esc(view.config.imitatorSpeed ?? 25)}" step="5" min="5" style="width:4em" ${dis} /></label>` : ""}
      </div>
      <p class="exo-hint">Advancement comes from ${esc(view.mechanicName)}'s feats: ${view.stageFeats.tactical ? "Tactical Drone" : "no Tactical Drone"}${view.stageFeats.advanced ? ", Advanced Drone" : ""}${view.stageFeats.superiorCount ? `, Superior Drone &times;${view.stageFeats.superiorCount}` : ""}.</p>
      <h4>Customizations <small>(expected: ${exp.commercial} commercial${exp.tactical ? `, ${exp.tactical} tactical` : ""}${exp.advanced ? `, ${exp.advanced} advanced` : ""}${exp.superior ? `, ${exp.superior} superior` : ""})</small>
        <a href="https://2e.aonsrd.com/companions/types/robot/customizations" target="_blank" rel="noopener"><i class="fa-solid fa-book"></i></a></h4>
      <ul class="exo-upgrades">${custList}</ul>
      ${view.canEdit ? `<div class="exo-row"><input type="text" name="newCustomization" placeholder="Customization name" /><button type="button" data-action="addCustomization">Add</button></div>` : ""}
      ${s.stage === "superior" ? `<h4>Specializations</h4><input type="text" name="specializations" value="${esc(view.specializations.join(", "))}" placeholder="Names, separated by commas" ${dis} />` : ""}
      <p class="exo-hint">Customizations and specialization benefits are recorded here; apply their effects on the drone's sheet.</p>
    </section>`;

  const gm = view.isGM
    ? `<footer class="exo-footer">
        <button type="button" data-action="sync"><i class="fa-solid fa-rotate"></i> Recalculate</button>
        <button type="button" data-action="openDrone"><i class="fa-solid fa-robot"></i> Drone sheet</button>
        <button type="button" data-action="unlink"><i class="fa-solid fa-link-slash"></i> Unlink</button>
      </footer>`
    : "";

  return `<div class="exo-panel">${header}${stats}${command}${modify}${build}${gm}</div>`;
}
