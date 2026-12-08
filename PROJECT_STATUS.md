# SF2e Mechanic Exocortex: project status

Last updated: December 8, 2026. Current release: **v0.1.0** (released December 8, 2026; not yet tried in Foundry).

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
