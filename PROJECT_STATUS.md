# SF2e Mechanic Exocortex: project status

Last updated: December 8, 2026. Current release: **v0.3.0** (released December 8, 2026: drone). v0.2.0 added the mines and the turret damage fix. Bryan's first test on The Forge (December 8, 2026): the turret and the mines work. More playtesting is planned to find any other bugs.

## Where things are

- **This folder** (Dropbox\Claude\SF2e Mechanic Exocortex) is the working copy and a Git repository.
- **GitHub:** https://github.com/WednesdayBryan/sf2e-mechanic-exocortex (public, account WednesdayBryan).
- **Install / update in Foundry or The Forge** with the manifest URL:
  `https://github.com/WednesdayBryan/sf2e-mechanic-exocortex/releases/latest/download/module.json`
- **Target:** The Forge, Foundry v14 and the Starfinder 2e system 1.6 or newer, the same setup as SF2e Starship Sheets.

## Design decisions to keep (chosen by Bryan, December 8, 2026)

- **Turret weapon:** it lives on the mechanic's sheet as a real weapon item with the flag `flags.sf2e-mechanic-exocortex.turret`. Upgrades install the system's normal way, as subitems of the weapon, with two slots.
- **Turret NPC:** Bryan's own turret NPC is linked from the Actors directory context menu (**Link as Mechanic Turret**).
  - Flags: `mechanicId` on the NPC and `turretId` on the mechanic.
  - The module writes only the level, AC, HP, Hardness, Fortitude, Reflex and darkvision.
- **Cover:** handled by hand. There's no cover module.
- **Packaging:** a separate module from SF2e Starship Sheets. Mines and the drone come later.
- **Never add actor or item types** (the lesson from SF2e Starship Sheets).

## How Strikes come from the turret

The system's roll context picks the attacker's token from `actor.getActiveTokens(true, true)`. It does this synchronously when the roll starts (src/module/actor/roll-context/base.ts in foundryvtt/pf2e, v14-dev).

- **Strike buttons:** the module wraps `CharacterPF2e.prototype.prepareAttacks`, so the Turret Strike's variant rolls and damage/critical are replaced.
- **Origin token:** for each such call, the module overrides `getActiveTokens` to return the turret's token.

## To check in Foundry first

- The Turret weapon shows as a ready Strike on the mechanic's sheet (worn, no hands, no ammo).
- Range penalties and the out-of-range warning are measured from the turret.
- The NPC keeps `system.attributes.hardness.value`, and damage is reduced by it.
- The header buttons appear on the system's character and NPC sheets.
- A player can deploy and recall the turret while the GM is logged in.
- Upgrades can be dropped onto the panel.

## Mines (v0.2.0, released December 8, 2026; working in Bryan's first test)

- **Counts:** in `flags.sf2e-mechanic-exocortex.mines` on the mechanic: `carried`, `exploded`, `damageType`, `next` and `actorId`.
- **Deployed mines:** unlinked tokens of a GM-created NPC actor, each with the token flag `mine.mechanicId`.
- **Blast card:** a chat message whose flag `blast` holds the roll JSON and the targets. Only the active GM updates it, one change at a time (save results and applied damage). Damage is applied with `Roll.fromData(roll).alter(multiplier, bunkerBonus)` and `actor.applyDamage`.
- **Bryan's call (December 8, 2026):** the blast is a 10-foot **emanation**, not a burst.
- **Not done yet:** the Detonate Mine *reaction* trigger isn't watched automatically, and Long-range Propulsors and Troubleshoot aren't offered for mines.

## Playtest fixes

- **v0.2.0:** the damage button on a turret attack card did nothing. The card's speaker was the turret token, so the system looked for the Strike on the turret NPC. A `preCreateChatMessage` hook now makes the mechanic the speaker of any card whose `flags.<system>.origin.uuid` is the turret weapon.

## Drone (v0.3.0, released December 8, 2026; not yet tried in Foundry)

- **Linking:** the GM's own NPC, linked with **Link as Mechanic Drone**. Flags: `droneOf` on the NPC, `droneId` on the mechanic. The build lives in the NPC's flag `drone` (chassis, size, advancedKind, growSize, customizations, specializations, imitatorType, imitatorSpeed).
- **Stats:** `droneStats` in logic.mjs follows the robot companion rules from AoN (rules 1313 and 1316, companion advancements), with stages from the Tactical, Advanced and Superior Drone feats. The module's own NPC attacks carry the flag `droneStrike`.
- **Bunker Buster on the drone:** it applies against objects, vehicles and hazards. The drone's damage rolls aren't wrapped like the turret's, so creatures with Hardness that aren't objects don't trigger it.
- **Not automated:**
  - customizations and specialization benefits (recorded in the panel only)
  - the robot companion dying rules (the drone uses the mechanic's emergency reboot instead)
  - blocking the drone's actions beyond 150 feet (the panel only warns)
  - the advanced maneuver (named in the panel)
