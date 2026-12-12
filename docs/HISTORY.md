# The set history

*Attack of the Clones* starts in 24 BBY and *Revenge of the Sith* in 20 BBY. The years before each start are the same in every game. They follow the films and *The Clone Wars*, and where those say nothing, they follow whatever best leads into the films:
- a Caucus that achieved little;
- a Senate drifting towards Palpatine;
- a Rim faction that has largely gone by 22 BBY.

Read this with `docs/LORE.md`, which sets the labels and the rule of precedence:
- **C**: canon;
- **L**: Legends;
- **G**: the game's own invention.

## How it is made

`tools/build_history.js` runs in `npm run build`. It plays the years before each episode through the game's own engine, so every flag is set the way a played game sets it. Three things keep the run on canon:
- **The script** (`SW.HISTORY_SCRIPT` in `out/html/history.js`) gives the option the Caucus takes at each story event. Everything else is a passive Caucus's choice, which never spends capital, courts a bloc or campaigns.
- **The pins** (`SW.HISTORY_PINS`) fix the votes and rolls that the films settle. Each pin is a single call to `SW.historyFix` in the scene or function that decides it, so the game's own code then sets every consequence.
- **The checklist** (`SW.HISTORY_CANON`) is the list below. The build plays seeds 1, 2, 3… until one history meets every check. The first one that does is saved in `out/html/history_states.js`, and every later-episode game starts from that state. If no seed passes in 500 tries, the build fails and names the checks that never held. The fix is then a script entry or a pin, never a looser check.

`node tools/build_history.js --survey 60` plays sixty seeds and reports how many pass and which checks fail; about two in five pass.

The checklist's lines are also the record the player reads (the opening crawl and the Holocron's *The years before*), so what the player is told is always what was checked.

## Episode II: to 24 BBY

### Timeline
Months count from the start of 33 BBY (month 0). 32 BBY is months 12 to 23.

| When | Beat | Label | Game event and option |
|---|---|---|---|
| 33 BBY | The Senate debated a tax on the trade routes to the outlying systems. | C (the *Phantom Menace* crawl) | `a1_trade_taxation_1`: support |
| 33 BBY | The Senate let the Trade Federation arm itself against pirates. | L (*Cloak of Deception*) | `a1_tf_droids`: accept |
| 33 BBY | Radicals of the Nebula Front tried to kill Chancellor Valorum at Eriadu. | L (*Cloak of Deception*) | `a1_eriadu_summit`: rally |
| 33 BBY | The Jedi put down the Yinchorri uprising. | L | `a1_yinchorri`: jedi |
| 32 BBY | The Trade Federation blockaded and then invaded Naboo, while the Senate argued over procedure. | C | `a1_naboo_blockade`: session; `a1_naboo_invasion`: wait |
| 32 BBY | Queen Amidala moved a Vote of No Confidence in Chancellor Valorum, and it carried. | C | `a1_amidala_plea`: yes; `a1_vonc` pinned to pass |
| 32 BBY | The Senate elected Senator Palpatine of Naboo Supreme Chancellor over Bail Antilles and Ainlee Teem. | C | the election is pinned to Palpatine |
| 32 BBY | The Naboo took back their world. Qui-Gon Jinn fell in the battle, and Viceroy Gunray was sent to Coruscant for trial. | C | `a1_battle_of_naboo`: trial; Qui-Gon's survival is pinned to no |
| 32 BBY | Bail Organa took Bail Antilles's seat for Alderaan. He has led the Caucus ever since. | C (the seat), G (the Caucus) | `a1_antilles_fate`; the Caucus's congress is pinned to the Institutionalists |
| 32 to 28 BBY | Nute Gunray stood trial four times before the Supreme Court and kept his title and his fortune. | C | `a2_gunray_trial`: drop, every time |
| 28 BBY | Padmé Amidala, her reign as Queen over, came to the Senate as the senator for Naboo. | C | `a2_padme_senator` |
| 28 BBY | Palpatine won a second four-year term. | C (implied by the term rules) | the election is pinned to Palpatine |
| 24 BBY | Count Dooku called on the neglected worlds to leave the Republic, and the Separatist Crisis began. | C | `a3_dooku_raxus`: dialogue |

Palpatine's second term began at month 66 and ends at month 114, a few months into Episode II. In canon the Senate let him stay on in 24 BBY, but in the game that vote (`a3_term_limit`) is the player's.

### The other choices
These set flags without making a beat of their own. Each is the most passive option that fits the films.

| Event | Option | Why |
|---|---|---|
| `a1_bureaucrats` | thank | G. The Caucus took the advice and did nothing. |
| `a1_valorum_scandal` | silent | C: Palpatine calls the charges against Valorum baseless, and the Senate believed them anyway. |
| `a1_sith_returned` | confide | C: the Jedi kept the Sith's return to themselves. |
| `a1_dooku_leaves` | ignore | The game shows his departure in 32 BBY, as Legends has it. Canon dates it earlier, so the record leaves it out. |
| `a2_first_term` | cooperate | C: Organa and Amidala trusted Palpatine for years. |
| `a2_bureaucracy` | accept | G. The Senate welcomed an efficient Chancellor's reforms. |
| `a2_damask_trail` | leave | G. Nobody followed the money. |
| `a2_hutt_report` | quiet | G. |
| `a2_tarkin` | ignore | G. |
| `a2_tf_sanctions` | oppose | G. The Caucus objected, and the Federation kept its seats (C). |
| `a2_satine` | welcome | C: Amidala and Satine Kryze were friends. |
| `a2_palpatine_anakin` | nothing | C: nobody came between them. |
| `a2_ruusan_day` | celebrate | G. |
| the Chancellor elections | tally only | The Caucus ran nobody and backed nobody. |
| the coalition talks | remain in opposition | G. Palpatine governed without the Caucus. |
| the Caucus's congress | let the delegates decide | The pin then gives the congress to the Institutionalists, so Organa keeps the chair. |
| `a2_mothma_arrives` | (no choice) | The game brings Mon Mothma to the Senate in 30 BBY. Canon has her there by 32 BBY, so the record leaves it out. |

### Starting conditions
- The story has not ended, and Sidious is undiscovered.
- The Chancellor is Palpatine. He took office in 32 BBY and has won two terms.
- The Vote of No Confidence carried, and Valorum has fallen.
- Bail Antilles has left. The Caucus is led by the Institutionalists, with Bail Organa in the chair, and it sits in opposition.
- Padmé Amidala is the senator for Naboo. Anakin Skywalker was found, and Qui-Gon Jinn is dead.
- Nute Gunray was never convicted.
- Dooku's movement exists. There is no war, and the Senate knows nothing of Kamino.
- Palpatine's bloc is the largest in the Senate.

## Episode III: to 20 BBY

### Timeline
Everything above, then:

| When | Beat | Label | Game event and option |
|---|---|---|---|
| 24 BBY | Palpatine's second term ran out, and the Senate let him stay in office for the duration of the crisis. Organa voted against. | C | `a3_term_limit`: oppose; the vote is pinned to pass |
| 24 to 22 BBY | Senator Amidala led the opposition to the Military Creation Act, and it never passed. | C | `a3_mca`: oppose; the vote is pinned to fail |
| 23 BBY | Amidala kept up a quiet friendship with Mina Bonteri of Onderon, who had gone over to the Separatists. | C (*Heroes on Both Sides*) | `a3_bonteri`: answer |
| 22 BBY | Assassins tried twice to kill Senator Amidala on Coruscant, and the Jedi took over her protection. | C | `a3_padme_attack`: jedi |
| 22 BBY | Obi-Wan Kenobi found a clone army on Kamino, a world missing from the Jedi Archives. | C | `a3_kamino_discovered` |
| 22 BBY | On the motion of Representative Jar Jar Binks, the Senate gave the Chancellor emergency powers, and he raised the Grand Army of the Republic. | C | `a3_geonosis`: powers_no; the powers vote is pinned to pass |
| 22 BBY | The war began at Geonosis, and the Separatist senators left the Senate. | C | `a3_geonosis` |
| 22 BBY | The Jedi took command in the Grand Army. | C | `a4_war_begins`: generals (or suspend, when the Jedi Service Act stands) |
| 22 BBY | The Caucus took seats on the Chancellor's Loyalist Committee. | C (the committee), G (our seats) | `a4_loyalist_committee`: join |
| 21 BBY | Onaconda Farr of Rodia, with his world starving, came to terms with the Separatists. His own aide poisoned him later that year. | C | `a4_farr_famine`: deal; `a4_farr_murder` pinned to his death |
| 21 BBY | Mina Bonteri was killed on Raxus after she moved for peace. | C | `a4_bonteri_dead` |
| 21 BBY | The Senate debated a bill to deregulate the banks and pay for more clones. Amidala and Organa spoke against it. | C | `a4_banking`: peace; no pin, and the record never gives the result (see `docs/LORE.md`) |
| 21 BBY | After bombings on Coruscant, the Senate passed the Enhanced Security and Enforcement Act over the Caucus's objections. | C | `a4_security_act`: oppose; the vote is pinned to pass |
| 21 BBY | The Senate continued the Chancellor's mandate for as long as the war lasts. | G (the game splits canon's extension in two) | `a4_indefinite_term`: oppose; the vote is pinned to pass |

### The other choices

| Event | Option | Why |
|---|---|---|
| `a3_wedding` | secret | C: Anakin and Padmé married in secret. |
| `a4_war_aims` | peace | C: Amidala and Organa pressed for peace talks. |
| `a4_hostage_crisis` | measured, or crackdown without the capital | G. |
| `a4_dooku_doubt` | refuse | G. Dooku never changed sides. |

### Events that never happen in the history
These are 19 BBY in canon, or the game's own and against canon. Their scenes carry `not in_history`:
- `a2_kamino_found` and `a3_false_flag` (G);
- `a4_banking_seizure` (*Crisis at the Heart*, 19 BBY);
- `a4_temple_bombing` (19 BBY);
- `a4_delegation` (the Petition of 2,000, 19 BBY);
- `a4_fives` (19 BBY).

### Starting conditions
- Everything in Episode II's list except the line about the war and Kamino.
- The Military Creation Act failed.
- The Senate knows of Kamino, the war began at Geonosis with the emergency powers vote, and the clones fight under Jedi generals.
- The Caucus sits on the Loyalist Committee.
- Farr and Bonteri are dead.
- The Security Act is law, and Palpatine's mandate runs for the duration of the war.
- Padmé is married, in secret.
- None of the 19 BBY events has happened, Dooku has not turned or died, and nobody has found the clones' chips.
- At least 35% of the Senate has seceded, and the Separatists hold no seats.
- Most of the Outer Rim's delegations have left (at least half). This is how the game shows canon's Rim Faction leaving the Senate before 22 BBY.
- The war stands close to even, with the Republic slightly ahead (war balance between 0 and 4): the Outer Rim Sieges only begin in 19 BBY.
- The Chancellor holds at least four emergency powers.
