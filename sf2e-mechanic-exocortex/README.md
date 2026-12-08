# SF2e Mechanic Exocortex

Automation for the Starfinder Second Edition mechanic's exocortex ([Tech Core pg. 37](https://2e.aonsrd.com/classes/7-mechanic/exocortex)) in Foundry VTT v14 with the `sf2e` system. This first version covers the **turret**.

## How it's built

- **The turret's weapon** is a real weapon item named "Turret" on the mechanic's sheet: martial, 1d8, no ammo, no hands. It holds the selected array, the grade and any installed upgrades. The attack modifier, proficiency, feats and multiple attack penalty all come from the mechanic, as the rules require.
- **The turret on the map** is an ordinary NPC actor, linked to the mechanic by flags. The module keeps these numbers in step with the mechanic:
  - level
  - AC (the mechanic's class DC)
  - Hit Points: 10 + (2 + INT) × level
  - Hardness: 5, then 10 at 5th level, 15 at 10th and 20 at 15th
  - Fortitude and Reflex: trained, then expert at 10th level and master at 15th, using INT
  - darkvision

  Its name, art, size, token settings and any traits or immunities you gave it stay yours.
- **Turret Strikes are measured from the turret's token.** When the mechanic rolls the Turret Strike (from the turret panel or the mechanic's own sheet), the system treats the turret's token as the attacker's position. That covers range, range increment penalties and the out-of-range check, for both attack and damage. Cover is still judged by hand, from the turret.

No new actor or item types are added, so disabling the module never breaks a world.

## Setting up (GM)

1. In the **Actors** directory, right-click the turret NPC and choose **Link as Mechanic Turret**.
2. Pick the mechanic and a starting array.

The module then:

- makes the NPC's prototype token linked, and links its tokens already on the map, so HP is shared
- gives the mechanic's owners ownership of the turret
- creates the Turret weapon on the mechanic if it doesn't have one
- fills in the turret's stats at full HP

## The turret panel

Open it with the **Turret** button in the header of the mechanic's or turret's sheet, the gun button on either token's HUD, or the macro `game.modules.get("sf2e-mechanic-exocortex").api.openPanel(actor)`.

- **Stats:** level, AC, HP, Broken Threshold, Hardness, saves and senses, plus Broken and Glitching tags.
- **Strike:** one button for each multiple attack penalty step. It is refused when:
  - the turret is stored
  - it is broken (HP at or below the Broken Threshold)
  - the mechanic is more than 150 feet away
- **Deploy Turret / Recall Turret:**
  - **Deploy:** click an unoccupied square within 30 feet of the mechanic. The GM's client creates the token, so players don't need token permissions.
  - **Recall:** removes the token.
- **Modify** (1 action, within reach, or 60 feet with Remote Mods and 150 feet at 15th level). Each lasting mod is an effect on the mechanic that ends at the end of the mechanic's next turn. Applying the same mod again refreshes it, and the **×** next to an active mod ends it early.
  - Bunker Buster: +5 damage when the target has Hardness, is an object or is a vehicle.
  - Incapacitant: the turret gains nonlethal.
  - Long-range Propulsors: +30 feet range increment.
  - Troubleshoot: the turret's glitching drops by 1.
  - Pinpoint Shot: + INT damage.
  - Shift Array: change the array now.
- **Weapon:**
  - **Array:** change it here (the 10-minute adjustment).
  - **Grade:** commercial to paragon.
  - **Upgrades:** drag an upgrade item onto the Upgrades box to install it. There are two slots, and they're on the custom rig. The **×** removes an upgrade.
- **GM footer:** Recalculate, open the turret sheet, and Unlink.

## Automatic upkeep (run by the GM's client)

- The turret gains the **Broken** condition at or below its Broken Threshold and loses it above.
- At **0 HP** it collapses: its token is removed and a chat message says so.
- While **stored**, it regains **5 HP at the end of the mechanic's turn** in an encounter.
- **Rest for the Night** restores it to full HP.
- When the mechanic's level, Intelligence or class DC changes, the turret's stats update.
