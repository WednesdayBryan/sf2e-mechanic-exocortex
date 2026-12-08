# SF2e Mechanic Exocortex

Automation for the Starfinder Second Edition mechanic's exocortex ([Tech Core pg. 37](https://2e.aonsrd.com/classes/7-mechanic/exocortex)) in Foundry VTT v14 with the `sf2e` system. It covers all three exocortexes: the **turret**, the **mines** and the **drone**.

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

## Mines

Open the **Mines** panel from the **Mines** button in the mechanic's sheet header, or the bomb button on the mechanic's token HUD or a mine token's HUD. It appears for any character with the Mine exocortex.

- **Counts:** carried out of the daily maximum (4 + INT, +2 at 5th level and every 5 levels after), deployed, and exploded today.
- **Deploy Mine:** click an unoccupied square within 60 feet. Each mine is numbered (Mine 1, Mine 2 and so on).
  - The GM's client places the mine as a token of a small NPC actor named "<Mechanic>'s Mine". The module creates that actor the first time, in an Actors folder called "Mechanic Exocortex".
  - The mine leaves the carried count.
- **Collect All:** returns every deployed mine on the scene to the custom rig.
- **Craft:** adds 2 mines (10 minutes of exploration). Carried plus deployed can't go over the maximum.
- **Daily Preparations:** a fresh set of mines. Deployed mines are destroyed and the exploded count resets. **Rest for the Night** does this automatically.
- **GM +1 / −1:** corrects the carried count.
- **Damage type:** fire or piercing, chosen in the panel.

### Detonating

Click **Detonate** on a mine in the panel, or use the burst button on the mine token's HUD. The mine must be within 150 feet of the mechanic.

1. The mine explodes in a **10-foot emanation** (15 feet at 10th level, 20 at 15th, +5 with Big Boom), measured edge to edge from the mine's square.
2. Every creature in the area is targeted automatically. Other mines and anyone excluded by Smart Mine are left out.
3. Damage is rolled once: 2d6, +1d6 at 3rd level and every 2 levels after, + INT with Targeting Mine.
4. A chat card lists everyone in the area, with the basic Reflex DC (the mechanic's class DC).
   - Each creature has a **Reflex** button. Only that creature's owner or the GM can roll it. **Roll my saves** rolls all of yours at once; for the GM, that means the NPCs.
   - After a save, the row shows the result and an **Apply** button for none, half, full or double damage. Resistances and weaknesses apply.
   - Bunker Buster adds 5 against Hardness. Incapacitant marks the damage nonlethal.
   - **Apply all rolled** applies every rolled save at once.
   - The world setting **Apply mine damage automatically** applies damage as soon as each save is rolled.
5. The mine token is removed and the exploded count goes up.

### Mods

- **Mods on one deployed mine** (within 60 feet): each mine's row has Big Boom, Bunker Buster, Incapacitant and Targeting Mine. Each is an effect on the mechanic, ending at the end of the mechanic's next turn or when that mine explodes.
- **Smart Mine:** **Choose allies** lists everyone within 60 feet of the mechanic, allies first and already checked, up to the limit (1, 3 at 5th level, 6 at 10th). The picks are left out of every blast until the end of the mechanic's next turn.

## Drone

### Setting up (GM)

1. Make an NPC for the drone (any name and art).
2. In the **Actors** directory, right-click it and choose **Link as Mechanic Drone**.
3. Pick the mechanic and the chassis: Agile, Imitator, Powerful, Surveillance or Tank.

The NPC's tokens become linked, and the mechanic's owners become its owners.

### What the module keeps current

The drone follows the robot companion rules (Tech Core pg. 72-74) at the mechanic's level. Its advancement comes from the mechanic's feats:

- **Commercial:** the Drone feature alone.
- **Tactical:** with **Tactical Drone**.
- **Advanced:** with **Advanced Drone**; choose burly or deft in the panel.
- **Superior:** with **Superior Drone**.

From the chassis and advancement, the module writes:

- level, attributes, AC, and Hit Points (chassis HP + (6 + Con) per level)
- Fortitude, Reflex, Will and Perception (trained, then expert, then master)
- skills (Acrobatics, Athletics, the chassis skill, and Intimidation, Stealth and Survival from tactical on)
- size (growing with advancement is optional; there's a checkbox), Speeds, and low-light vision or darkvision
- the construct, robot and tech traits, the robot immunities, and weakness to electricity equal to half its level

It also keeps one NPC attack for each chassis Strike, with the attack bonus, damage dice (1, 2 or 3) and the burly or deft damage. Your own traits, immunities, senses and attacks on the NPC are left alone. Customizations and specialization benefits are recorded in the panel, but their effects go on the drone's sheet by hand.

### The drone panel

Open it with the **Drone** button in the header of the mechanic's or drone's sheet, or the robot button on either token's HUD.

- **Command (1 action):** the drone gets 2 actions.
- **Command (2 actions):** it gets 3 actions.
- **Control range:** the panel warns when the drone is beyond 150 feet, where it can't act.
- **Repair:** restores the drone to full Hit Points. It takes 1 hour, or 10 minutes with Quick Repair.
- **Emergency reboot:** at 0 Hit Points the drone gets an **Emergency Reboot** effect for 10 rounds (1 minute). While it's on, the drone's Hit Points can't drop. When it ends, the drone has 1 Hit Point. **Finish reboot** ends it early, outside combat.
- **Rest for the Night:** repairs the drone to full.
- **Modify** (adjacent, or 60 feet with Remote Mods and 150 feet at 15th level). Each mod is an effect on the drone that lasts until the end of the mechanic's next turn.
  - Desperate Repair: temporary HP equal to level + INT.
  - Killbot: +2 status damage per die, max +8.
  - Bunker Buster.
  - Incapacitant: nonlethal.
  - Long-range Propulsors: ranged attacks only.
  - Magnetic Levitators: fly 10 feet.
  - Troubleshoot.
