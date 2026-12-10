# Style guide

Every word the player reads follows this guide: cards, events, choices, subtitles, the Holocron, How to play, the crawl, the news, the endings, panels and labels. Lore comes from `docs/LORE.md`. The checks are in `tools/style_lint.js`, `tools/text_only_check.js`, `tools/text_clash.js` and `tools/text_depth.js`.

The model is the original *Social Democracy* (in this repository's history at commit `a35a23c`): a plain, explanatory political history, written from inside a party. We match its depth and its rules for what the player is told. We don't copy its clichés.

## 1. The voice

**Who speaks.** The Ruusan Caucus speaks as **we**: "We cannot carry the vote without the Rimward wing." Narration that is not the Caucus's view is plain third person: "The Trade Federation's lobby is unusually quiet this week." The player is never "you", except in How to play and the interface.

**Tense.** Present tense for what is happening now. Past tense for what came before.

**Register.** A well-informed political history, sober and specific:
- It names people with their worlds and offices, and names places and dates.
- It explains why a thing matters: who wants it, who fears it, what it could lead to.
- Wryness is allowed once in a while, if it comes from a fact ("The money arrives through three intermediaries and a charitable foundation on Muunilinst."), not from a closing quip.

**Sentences.** Mostly plain declarative sentences of varied length.
- Commas and full stops do almost all the work. A colon introduces a list or a quotation.
- At most one semicolon in a paragraph, and none in subtitles.
- No em dashes.

**Paragraphs.** One to four sentences. A page of three paragraphs should look uneven, not like three bricks.

**Spelling.** British: favour, defence, organise, honour, centre, programme, cheque, travelling. Numbers:
- one to nine in words in prose; numerals for dates (33 BBY), seats, votes, credits and political capital;
- changes in political capital use the minus sign (−) or a plus: "−1 political capital", "+2 political capital".

**Names.**
- On first mention on a page, a person gets **bold**, their title and their world: "Senator **Onaconda Farr** of Rodia". After that, the surname alone: "Farr".
- Blocs, committees and acts keep the names in the glossary below.
- Titles of documents, ships and books go in *italics*.
- Colour markup is used only where the game already colours bloc names.

## 2. The thriller register (the plot)

The thread of the Sith, his circle, the evidence and the arrests reads as a literary political thriller. It belongs to the same game and keeps the same voice:
- the Caucus is still "we" in the choices;
- the information rules still hold;
- the glossary is the same.

**Where it applies:**
- **Cards:**
  - `ca_investigate`, `ca_hunt`, `ca_circle`, `ca_enemy`, `ca_confront`;
  - `ld_evidence`;
  - the evidence options of `sa_judiciary`.
- **Events:**
  - `a1_sith_returned`;
  - `a2_damask_trail`, `a2_archive_gap`, `a2_quigon_hunt`, `a2_kamino_found`, `a2_gunray_trial`;
  - `a3_false_flag`, `a3_kamino_discovered`, `a3_padme_attack`;
  - `a4_labyrinth`, `a4_sifo_dyas`, `a4_fives`, `a4_farr_murder`, `a4_temple_bombing`, `a4_dooku_doubt`;
  - the leaders' storylines of Organa, Mothma and Amidala: `ls_organa_*`, `ls_mothma_*`, `ls_amidala_*`;
  - the recurring `rec_sith_named`, `rec_sidious_alarm`, `rec_sidious_flees`, `rec_scheme`, `rec_scheme_foreseen`, `rec_amedda_files`, `rec_case_ready`, `rec_leak`, `rec_circle_*`, `rec_bureau_moves`, `rec_assassination`, `rec_arrests_warning`, `rec_senatorial_arrests`, `rec_chancellor_arrest`, `rec_war_in_shadows`, `rec_anakin_choice`;
  - the finale's `fin_arrest*`, `fin_charges`, `fin_truth`, `fin_gambit*`, `fin_order66`, `fin_purge`, `fin_new_order`, `fin_jedi_regency`, `fin_restoration`.
- **Script text:** `SW.SCHEMES`, `SW.SUSPECTS`, the Shadow tab and the evidence display.

**How it reads:**
- **A scene, not a summary.** Put the reader in one place at one hour: the records annexe of the Senate Office Building after the late session; a box at the Galaxies Opera House; a CSF interview room in the lower levels. One or two physical details, chosen because they matter, such as a datapad's timestamp or a door that should have been locked.
- **People act and speak.** Aides, investigators, informants, Jedi and clone troopers say short things to each other. What they leave out tells as much as what they say. Speech goes in double quotation marks, with the speaker named or clear.
- **Evidence is shown, not labelled.**
  - Show the payment records, the gap in the transmission log, the requisition with a name blacked out, a poison that harms only Rodians.
  - Don't write "a sinister clue" or "a dark secret".
  - The player knows who Palpatine is. The characters don't. Let that do the work.
- **Understatement.** Facts carry the dread: no adjectives of menace, no mood words.
- **Pacing.**
  - Shorter paragraphs; a cut from one place to another is a new paragraph.
  - End a page on a fact or a decision, not a line meant to be quoted.
  - Pages run long: openings of 120–180 words, outcomes of 60–100.
- **Models.** The Senate scenes of *Andor*; *The Clone Wars* arcs on Farr's murder, Fives and the Temple bombing; *Cloak of Deception*; *Darth Plagueis*; *Labyrinth of Evil*. Outside Star Wars: le Carré, and *All the President's Men*.

## 3. What the player is told (the original's rules)

1. **Option subtitles.**
   - First any change in political capital, as a number, whether a cost or a gain: "−1 political capital", "+2 political capital". Then "Takes the turn." where it does. The original does the same with its resources and budget.
   - Then any requirement the player must meet: "Needs the Rim Charter."
   - Then at most one plain hint at the main consequence, in words: "The guilds will not forget it." or "The Hawks will call it weakness."
   - No other numbers, no effect sizes, no lists of effects.
2. **Locked options.** Say why, in plain words, and what is missing: "Needs 2 political capital.", "Our relations with the Rimward Coalition are not good enough.", "3 months before the next advisor action."
3. **Subtitles of cards and events.** A card's subtitle says in one sentence what the card is for: "Raise money from the Caucus's patrons." An event's subtitle is a short teaser: "Onaconda Farr is dead." or "A dead man's company is still spending."
4. **Panels and displays.**
   - Show the state in words: "Faith in the Republic: shaken".
   - Numbers appear only where the original shows them: seats, votes, polls, dates, political capital, and the count of evidence a trial needs.
5. **The Holocron and How to play.**
   - Explain the setting, the institutions, the people, and how each system works, in words.
   - Keep the thresholds and requirements a player acts on: three fifths of the Senate, six emergency powers, the evidence a trial needs.
   - Drop effect sizes and formulas ("Navy loyalty +5", "+0.3 a quarter").
   - If a number goes, its meaning stays: "a large rise in the Navy's loyalty to the Senate".
6. **Never mislead.** A hint must be true in every state where it shows. If a consequence depends on the state, either say so ("if the guilds are already angry...") or say nothing.

## 4. Each kind of text

**Cards** (Caucus Affairs, Senate Affairs, Last Days, the Chancellery, advisors):
- the title names the business: *Patron Contributions*;
- the subtitle follows rule 3;
- the opening page is one or two short paragraphs, 30–60 words: the situation, and who is pressing for what;
- each option has a label (a position or an action: "Appeal to the member worlds directly.") and a subtitle under rule 1;
- an outcome is 20–50 words: what happens, and who notices.

**Events** (the acts, the finale, recurring events):
- **Opening page:** 80–130 words in two or three paragraphs. Say who leads which faction, what they want, why it matters now, and what the Caucus can do.
- **Choices:** positions the Caucus takes, in its own voice. "The Nazis' moment will pass. Let's not get too hasty." is the model.
- **Outcome pages:** 40–80 words, longer at turning points. Say what happened next, who gained and who lost, how the other blocs read it, and what it may lead to.
- **Detail that changes with the state** (`[? if … : … ?]`) makes an outcome specific: the leader's name, whether we govern, whether the war has begun.
- **No choices:** an event with only *Continue* still has an opening page at full depth.

**Choice labels.** One sentence, in the Caucus's voice or as an action, ending with a full stop. No "Option:" prefixes, no rhetorical questions.

**News lines** (the feed, the Committees Report). One sentence in the voice of a HoloNet bulletin: who, what, where. "The Trade Federation's lobby files four amendments to the tariff bill." No commentary.

**The Holocron.** Reference entries in the plain voice, at the depth of the original's library:
- the Republic's history up to 33 BBY;
- the Senate and its institutions, the blocs and their wings, the Core and the Rim, the Jedi, the people;
- how each system works, in words, under rule 5.

Each entry opens with one sentence saying what it is.

**How to play.** Second person ("you"), short and practical. It explains what the screens show and what the player decides. It doesn't repeat the Holocron.

**The crawl.** Three short paragraphs in the films' manner: the situation, the danger, what our side intends. Present tense.

**Endings and epilogues.** Present tense, as a narrator at the close: what becomes of the Republic, the Senate, the Caucus and the people. Specific, unsentimental, two to four paragraphs. A line that looks further ahead may use the future ("Schools on a million worlds will teach the charter's preamble").

**Interface labels.** Short and literal: "Save/Load", "Holocron", "Reload". Sentences in bars and dialogs follow the main voice in the second person.

## 5. Glossary (one name for each thing)

| Use | Not |
|---|---|
| political capital (in subtitles and costs, always in full) | capital alone, points, influence |
| faith in the Republic; in panels, Faith | trust, legitimacy |
| fear | panic, terror |
| corruption | graft (except as a word in prose) |
| separatism | secessionism |
| Rim hardship | Rim suffering, poverty index |
| war weariness | |
| momentum (the Caucus's standing in the polls) | |
| the evidence; the case against him | proof points, clues |
| emergency powers | special powers |
| the Ruusan Caucus; the Caucus | the party, the RC |
| our wings: the Institutionalists, the Rimward wing, the Pacifists, the Hawks | factions (except in the Holocron's explanation) |
| the chair (the leader of our leading wing, who chairs the Caucus) | the party leader, the head of the Caucus |
| an acting leader (who stands for Chancellor when the chair cannot) | a stand-in, a deputy |
| a pledge to the congress; the chair's pledge | a promise, a campaign pledge (that is an election pledge) |
| our Chancellor's ability (one per leader, on the Chancellery card) | a power (the Chancellery's powers are the emergency ones) |
| relations with the Jedi Council; in panels, The Jedi Council (how the Council regards the Caucus) | the Jedi's trust, our standing with the Jedi |
| public trust in the Jedi (how the public regards the Order) | the Jedi's popularity, the Order's reputation |
| the Senate's blocs: Core Moderates, the Commerce Guilds, the Chommell Circle, the Rimward Coalition, the Security Bloc, the Independents, the Rim Freedom Caucus, the Separatist Caucus | parties |
| the Chancellery (the Chancellor's office and staff) | the executive |
| the Vice Chair (Mas Amedda's office) | the Speaker |
| the Supreme Chancellor; the Chancellor | the President |
| the Judicial Forces; the Senate Guard; the Coruscant Guard | the police (except the CSF) |
| the Grand Army; the Republic Navy | the military (as a proper name) |
| Takes the turn. (an action that uses the quarter's turn) | Ends turn |
| the standing budget (the programmes and taxes that run on until a budget changes them) | the baseline, the budget lines |
| the appropriations bill; the budget (the yearly bill that changes the standing budget) | the finance bill |
| a programme (Rim relief, defence, subsidies, repaying the Banking Clan) | a priority |
| the forecast (next year's surplus or deficit if nothing changes) | the projection, the outlook |
| a project for a bloc's worlds; a project | an earmark, pork |
| an emergency budget; a supplementary appropriation | a second budget, a mid-year budget |

## 6. Signs of machine writing to avoid

These make text sound generated. `tools/style_lint.js` catches what it can; the rest is for the reader.
- **Em dashes** joining clauses. Use a full stop or a comma.
- **"Not X, but Y"**, "not just X", "more than X, it is Y". State the thing.
- **Groups of three** for rhythm ("vast, slow and corrupt"). Use two, or four, or one.
- **Closing zingers:** a short last sentence that comments on the paragraph ("That is rather the point.", "Nobody asks too many questions.", "It is not enough."). End on a fact instead.
- **Stock words:**
  - delve, tapestry, testament, pivotal, navigate (except ships), landscape (except land);
  - beacon, echo(es), whisper(s), looming, shadows used as a metaphor;
  - palpable, stark, unwavering, underscore, amid, ledger(s);
  - "a chill", "the walls have ears", "the weight of", "hangs in the air", "sends shockwaves".
- **Stock idioms**, above all in titles and labels: "by the book", "honest broker", "open the books", "cook the books", "paper trail", "smoking gun", "nerves of steel", "iron grip", and images such as "sunlight" for openness or "steel" for resolve. A title names the business plainly: *Closed Sessions*, not *Sunlight*. Records are "accounts", "bank records" or "payment records".
- **Abstractions with feelings:** "Fear grips the Senate", "the galaxy holds its breath". Name who is afraid and what they do.
- **Rhetorical questions in narration.** Questions belong to characters.
- **Openers:** "Somewhere,", "For now,", "And yet,", "In the end,", "Something has changed.", "It is worth noting".
- **Chains** of colons and semicolons, and paragraphs that all have the same length.
- **Vague grandeur:** "history will remember", "a turning point for the galaxy", "nothing will ever be the same".

## 7. Writing in the scene files

- **Change text only.** Never change a scene id, an option, a condition, an effect, code, or a tag. `tools/text_only_check.js` enforces this. The one property that may be added is `count-visits-max` (section 8).
- **Text that varies:**
  - `[+ quality +]` inserts a value;
  - `[? if condition : text ?]` shows text only in some states;
  - new `[? if … ?]` blocks may be added when they use qualities the game already sets, and `tools/render_text.js` renders them;
  - keep one paragraph inside each `[? if … ?]`; for two paragraphs, use two blocks with the same condition.
- **Markup:** `**bold**` and `*italic*` only, plus the existing colour spans.
- **No quotation from the films or novels** beyond a short line, attributed. Write our own.

## 8. Text that is read more than once

About half the game's text can be read more than once in a game: every card, and every event that can fire again. A player who plays *Emergency Measures* twice reads its outcome twice. Each time it must still be true.

**What can't be said in repeatable text** (`tools/text_clash.js` finds it):
- one-off claims: "for the first time", "never before", "in living memory", "in a generation", "at last", "unprecedented", "historic";
- fixed details that read oddly on a second visit: the same named world, the same quotation, the same count ("a dozen sectors"). Choose details that stay true ("every sector where an assembly has a vote on secession on its calendar"), or ones that come from the state.

**Where a repeat should show, the text changes with the state:**
1. First, use a counter the game already keeps: `guild_money`, `guild_breaks`, `rc_emergency_taken`, `rc_terms`, `elections_held`, `congresses` and the like.
2. Where there is none, give the passage `count-visits-max: 9` and test its visits with `@scene.passage`. This property only makes Dendry count visits. It changes no rule, and a save from before it reads as a first visit. The count includes the current visit, so the first reading is `@scene.passage <= 1`:

   ```
   @return
   view-if: emergency_powers > 0
   count-visits-max: 9

   Our Chancellor goes before the Senate and hands back powers the office could have kept. [? if @sa_emergency.return <= 1 : No Chancellor in living memory has given one up unasked, ...?][? if @sa_emergency.return > 1 : The Caucus has done this before, and the chamber is readier for it now. ...?]
   ```
3. Use visit counts sparingly: for the cards played most often, and the outcomes a player will meet again.

| Before (read twice, says the same) | After |
|---|---|
| Our Chancellor goes before the Senate and hands back powers the office could have kept. No Chancellor in living memory has done it unasked. | First time: "No Chancellor in living memory has given one up unasked, and for a moment the chamber is quiet while the senators work out what they have heard." Later: "The Caucus has done this before, and the chamber is readier for it now." |
| Republic marshals land in a dozen wavering sectors … On Ord Mantell, Judicial troopers remove a planetary governor. | The order goes out to every sector where an assembly has a vote on secession on its calendar … Where one does not, Judicial troopers clear the chamber. |

**Text that refers to other events** depends on their flags. Farr's murder mentions the line to Raxus only `if farr_compromised`.

**People and blocs who may be gone.** Never name someone as present without a condition if they can leave the story:
- Onaconda Farr (`farr_dead`), Qui-Gon Jinn (`quigon_killed`), Bail Antilles (`antilles_gone`), Mina Bonteri (`bonteri_dead`), Fives (`fives_dead`);
- Valorum as Chancellor (`valorum_fallen`);
- the advisors (`adv_*`);
- a bloc that can fold or defect: the Security Bloc (`parties_has_sec`, `sec_folded`), the Rimward Coalition (`rim_defected`), the Rim Freedom Caucus (`rfc_defected`).

For an office whose holder changes, use the quality: `[+ chancellor +]`, `[+ rc_leader +]`, `[+ <bloc>_leader +]`, `[+ minister_<committee>_name +]`. `tools/text_clash.js --gone` lists the passages that could fire late in the war and still name someone who is gone, to read through.

**No sentence is shared word for word between two scenes**, except fixed interface lines ("Our advisors can act again in …"). Two events that tell the same kind of story (a rally stormed during a campaign, a referendum and an election) each get their own wording.
