#!/usr/bin/env node
// Renders every passage of every scene, as the player would read it, in four states of the game, and writes the
// text to one Markdown file per area, to read a rewrite through. Also reports text that renders wrongly.
//
// Usage: node tools/render_text.js [repo] [outdir] [--only <scene id prefix>[,<prefix>...]]
//
// Build first (npm run build). Each passage is opened in its own engine (whether or not it could fire then), a
// choice's passage after its scene's first page, so the scene's own set-up has run:
//   A. 32 BBY, before the war, the Caucus in opposition to Valorum;
//   B. 22 BBY, at war, the Caucus holding the Chancellery;
//   C. 20 BBY, at war, Palpatine as Chancellor, the Sith named and the case against him under way;
//   D. 19 BBY, late in the war, after the people who can leave the story have left it: Farr murdered, Qui-Gon
//      killed, Valorum out of office, Antilles gone, Bonteri and Fives dead, the Security Bloc folded into the
//      Chommell Circle, and Mon Mothma leading the Caucus in opposition (tools/text_clash.js reads this state).
// The text in state A is written out in full; B, C and D only where they differ from A. Choices are listed with
// their subtitles, or their locked reasons. Chance is fixed, so two runs give the same text.
// Reported (exit status 1): "undefined", "NaN", "null" or "[object Object]" in the text, template code the
// engine did not read ([+, [?, ?]), a space before punctuation, empty brackets, a doubled word, and passages
// or choices that fail to render. Spaces are collapsed as the browser does. Some events take names from the
// code that fires them, so opened alone they show gaps: compare problems.txt (in the outdir) with the same
// run on main, not with nothing. Without an outdir, only the report is printed. With --known <file>, the problems
// listed there are expected and only new ones fail (npm test uses tools/known/render_text.txt); --update-known
// rewrites the file with the problems found now.
'use strict';
const fs = require('fs');
const path = require('path');

// state D, shared with text_clash.js
function STATE_D(SW, Q) {
  Q.date = 170; Q.bby = 19; Q.elections_held = 3; Q.war = 1; Q.war_begins_seen = 1; Q.dooku_movement = 1; Q.cis_formed = 1;
  Q.kamino_army = 1; Q.clones = 6; Q.emergency_powers = 5; Q.anakin_found = 1; Q.evidence = 3; Q.capital = 5;
  Q.farr_dead = 1; Q.farr_murder_seen = 1; Q.adv_farr = 0; Q.quigon_killed = 1; Q.valorum_fallen = 1; Q.antilles_gone = 1;
  Q.bonteri_dead = 1; Q.fives_dead = 1; Q.fives_seen = 1; Q.rc_leader = 'Mon Mothma';
  SW.mergeBloc(Q, 'sec', 'pal'); Q.sec_folded = 1;
  Q.chancellor_bloc = 'pal'; Q.chancellor = 'Palpatine'; SW.setGovt(Q, ['pal', 'guild', 'mod']);
}
// the four states, shared with ui_budget.js
function STATES_FOR(SW) {
  return {
    A: (Q) => { Q.date = 0; Q.bby = 32; Q.chancellor = 'Valorum'; Q.chancellor_bloc = 'mod'; SW.setGovt(Q, ['mod', 'pal', 'guild']); },
    B: (Q) => {
      Q.date = 120; Q.bby = 22; Q.elections_held = 2; Q.war = 1; Q.war_begins_seen = 1; Q.dooku_movement = 1; Q.cis_formed = 1;
      Q.kamino_army = 1; Q.clones = 4; Q.emergency_powers = 3; Q.anakin_found = 1; Q.evidence = 3; Q.capital = 5;
      Q.chancellor_bloc = 'rc'; Q.chancellor = 'Bail Organa'; SW.setGovt(Q, ['rc', 'mod', 'ind']);
    },
    C: (Q) => {
      Q.date = 160; Q.bby = 20; Q.elections_held = 3; Q.war = 1; Q.war_begins_seen = 1; Q.dooku_movement = 1; Q.cis_formed = 1;
      Q.kamino_army = 1; Q.clones = 6; Q.emergency_powers = 5; Q.anakin_found = 1; Q.evidence = 6; Q.capital = 5; Q.sith_named = 1;
      Q.grand_plan = 60; Q.pal_r = 12; Q.chancellor_bloc = 'pal'; Q.chancellor = 'Palpatine'; SW.setGovt(Q, ['pal', 'sec', 'guild']);
    },
    D: (Q) => { STATE_D(SW, Q); }
  };
}
if (require.main !== module) { module.exports = {STATE_D: STATE_D, STATES_FOR: STATES_FOR}; return; }

const args = process.argv.slice(2);
const k0 = args.indexOf('--only'); const ONLY = k0 >= 0 ? args.splice(k0, 2)[1] : null;
// --known <file>: the problems already known, one per line; only new ones fail. --update-known rewrites the file.
const k1 = args.indexOf('--known'); const KNOWN = k1 >= 0 ? path.resolve(args.splice(k1, 2)[1]) : null;
const k2 = args.indexOf('--update-known'); const UPDATE_KNOWN = k2 >= 0 ? !!args.splice(k2, 1) : false;
const repo = path.resolve(args[0] || path.join(__dirname, '..'));
const outDir = args[1] ? path.resolve(args[1]) : null;
globalThis.window = undefined;
const SW = require(path.join(repo, 'out/html/sw.js')); globalThis.SW = SW;
require(path.join(repo, 'out/html/sw_ui.js'));
const E = require(path.join(repo, 'node_modules/dendrynexus/lib/engine.js'));
const say = (s) => process.stdout.write(s + '\n');
console.log = () => {};
function UI() {}
E.UserInterface.makeParentOf(UI);

// fixed chance: the same text on every run
let seed = 1;
Math.random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
SW.rnd = () => 0.5;
const STATES = STATES_FOR(SW);


// a scene id's file, for grouping by area
const AREA = {};
(function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p);
    else if (f.endsWith('.scene.dry')) AREA[f.replace('.scene.dry', '')] = path.relative(path.join(repo, 'source/scenes'), dir).replace(/\//g, '_') || 'scenes';
  }
}(path.join(repo, 'source/scenes')));

// content to text: paragraphs joined by blank lines; spaces inside a paragraph kept as the engine made them
function para(c) {
  if (c === null || c === undefined) return '';
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(para).join('');
  if (c.type === 'magic') return String(c.content).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
  const inner = para(c.content);
  if (c.type === 'emphasis-2') return '**' + inner + '**';
  if (c.type === 'emphasis-1') return '*' + inner + '*';
  if (c.type === 'heading') return '#### ' + inner;
  return inner;
}
const pageText = (list) => list.map((c) => para(c).replace(/[ \t]+/g, ' ').replace(/ \n/g, '\n').trim()).filter(Boolean).join('\n\n');
const oneLine = (c) => para(c).replace(/\s+/g, ' ').trim();

const PROBLEMS = [
  [/\bundefined\b|\bNaN\b|\bnull\b|\[object Object\]/, 'undefined, NaN or null'],
  [/\[\+|\[\?|\?\]|\+\]/, 'template code shown'],
  [/\w \.(?!\.)|\w ,|\w ;|\w :(?!\))/, 'space before punctuation'],
  [/\(\s*\)|\[\s*\]|""/, 'empty brackets or quotes'],
  [/\b(the|a|an|of|to|and) \1\b/i, 'doubled word']
];

E.convertJSONToGame(fs.readFileSync(path.join(repo, 'out/game.json'), 'utf8'), (err, G) => {
  if (err) throw err;
  const found = [];
  const pages = {};
  const ids = Object.keys(G.scenes).filter((id) => AREA[id.split('.')[0]] !== undefined && (!ONLY || ONLY.split(',').some((p) => id.indexOf(p) === 0))).sort();
  for (const id of ids) {
    const top = id.split('.')[0];
    const area = AREA[top];
    const rendered = {};
    for (const sk in STATES) {
      seed = 1 + id.length * 7919;
      const eng = new E.DendryEngine(new UI(), G); eng.beginGame([5]);
      const Q = eng.state.qualities;
      SW.newGame(Q, 0); Q.started = 1; Q.time = 40; Q.months_per_turn = 3;
      STATES[sk](Q); SW.everyVisit(Q);
      // a leader's storyline ends on the road chosen at its second event: states A and C take the first road, B and D the second
      const road = /^ls_(\w+)_3$/.exec(top);
      if (road) Q['ls_' + road[1] + '_road'] = (sk === 'A' || sk === 'C') ? 'a' : 'b';
      let text = '', choices = [];
      if (id !== top) try { eng.goToScene(top); } catch (e) { /* reported when the scene itself is rendered */ }
      const prior = eng.state.currentContent || [], before = prior.length, first = prior[0];
      try { eng.goToScene(id); } catch (e) { found.push(id + ' [' + sk + ']: fails to open: ' + String(e.message).slice(0, 100)); continue; }
      const all = eng.state.currentContent || [];
      text = pageText(before && all[0] === first && all.length >= before ? all.slice(before) : all);
      try {
        choices = (eng.getCurrentChoices() || []).map((c) => '- ' + oneLine(c.title) + (c.subtitle ? '  \n  *' + oneLine(c.subtitle) + '*' : '') + (c.canChoose === false ? ' (locked)' : ''));
      } catch (e) { found.push(id + ' [' + sk + ']: choices fail: ' + String(e.message).slice(0, 100)); }
      const whole = text + '\n' + choices.join('\n');
      for (const [re, what] of PROBLEMS) {
        const m = re.exec(whole.replace(/^#### .*$/gm, ''));
        if (m) found.push(id + ' [' + sk + ']: ' + what + ': …' + whole.slice(Math.max(0, m.index - 50), m.index + 40).replace(/\s+/g, ' ') + '…');
      }
      rendered[sk] = whole;
    }
    const sc = G.scenes[id];
    let md = '### ' + id + (sc.title ? ': ' + oneLine(sc.title) : '') + '\n\n';
    if (rendered.A !== undefined) md += rendered.A.trim() + '\n\n';
    for (const sk of ['B', 'C', 'D']) if (rendered[sk] !== undefined && rendered[sk] !== rendered.A) md += '*In state ' + sk + ':*\n\n' + rendered[sk].trim() + '\n\n';
    (pages[area] = pages[area] || []).push(md);
  }
  if (outDir) {
    fs.mkdirSync(outDir, {recursive: true});
    for (const area in pages) fs.writeFileSync(path.join(outDir, area + '.md'), '# ' + area.replace(/_/g, '/') + '\n\n' + pages[area].join(''));
  }
  const uniq = Array.from(new Set(found)).sort();
  if (outDir) {
    fs.writeFileSync(path.join(outDir, 'problems.txt'), uniq.join('\n') + '\n');
    say('wrote ' + Object.keys(pages).length + ' areas and problems.txt to ' + outDir);
  }
  if (KNOWN && UPDATE_KNOWN && !ONLY) {
    fs.mkdirSync(path.dirname(KNOWN), {recursive: true});
    fs.writeFileSync(KNOWN, uniq.join('\n') + (uniq.length ? '\n' : ''));
    say('wrote ' + uniq.length + ' known problem(s) to ' + path.relative(process.cwd(), KNOWN));
  }
  if (KNOWN) {
    const known = fs.existsSync(KNOWN) ? fs.readFileSync(KNOWN, 'utf8').split('\n').filter(Boolean) : [];
    const knownSet = new Set(known), found = new Set(uniq);
    const fresh = uniq.filter((f) => !knownSet.has(f));
    // with --only, problems outside the chosen scenes are not looked for, so none can be called fixed
    const fixed = ONLY ? [] : known.filter((f) => !found.has(f));
    fresh.forEach((f) => say('  NEW ' + f.slice(0, 260)));
    if (fixed.length) {
      say(fixed.length + ' known problem(s) no longer found; take them out of ' + path.relative(process.cwd(), KNOWN) + ' (or run with --update-known):');
      fixed.forEach((f) => say('  FIXED ' + f.slice(0, 260)));
    }
    say('render: ' + uniq.length + ' problem(s) in ' + ids.length + ' passages, 4 states each; ' + fresh.length + ' new, ' + (uniq.length - fresh.length) + ' known');
    process.exitCode = fresh.length ? 1 : 0;
  } else {
    uniq.forEach((f) => say('  ' + f.slice(0, 260)));
    say('render: ' + uniq.length + ' problem(s) in ' + ids.length + ' passages, 4 states each');
    process.exitCode = uniq.length ? 1 : 0;
  }
});
