#!/usr/bin/env node
// Keeps the sidebars as terse as Social Democracy's. Renders every tab in the four states of tools/render_text.js
// and fails (exit status 1) when:
//   - a tab shows more words, rows or notes than its budget in tools/known/ui_budget.json;
//   - a row's value runs past eight words (a sentence belongs in a warning, a hover title or the Holocron);
//   - the same label and worded value appear on two tabs (each fact has one home).
// Only what the player reads counts: hover titles are left out.
//
// Usage: node tools/ui_budget.js [repo] [--update]
//   --update  writes the budgets as today's largest counts plus 15% (and at least two rows or notes), after a
//             deliberate change to a tab.
// Build first (npm run build).
'use strict';
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const UPDATE = args.includes('--update');
const repo = path.resolve(args.filter((a) => a[0] !== '-')[0] || path.join(__dirname, '..'));
const BUDGET_FILE = path.join(repo, 'tools/known/ui_budget.json');
const MAX_VALUE_WORDS = 8;
const TABS = ['main', 'senate', 'shadow', 'forces', 'economy', 'polls', 'chancellery'];

globalThis.window = undefined;
const SW = require(path.join(repo, 'out/html/sw.js')); globalThis.SW = SW;
require(path.join(repo, 'out/html/sw_ui.js'));
const E = require(path.join(repo, 'node_modules/dendrynexus/lib/engine.js'));
const {STATES_FOR} = require(path.join(repo, 'tools/render_text.js'));
const say = (s) => process.stdout.write(s + '\n');
console.log = () => {};
function UI() {}
E.UserInterface.makeParentOf(UI);
let seed = 1;
Math.random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
SW.rnd = () => 0.5;
const STATES = STATES_FOR(SW);

// what the player reads: tags, hover titles and the map's hover text out, entities as their characters
const text = (h) => String(h).replace(/<title>[\s\S]*?<\/title>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#?\w+;/g, "'").replace(/\s+/g, ' ').trim();
const words = (t) => (t ? t.split(' ').filter((w) => /[\w\d%]/.test(w)).length : 0);
// the rows of a tab: the label and value spans of each sb-row (rows never nest)
function rows(h) {
  const out = [], re = /<div class="sb-row[^"]*"><span class="sb-k">([\s\S]*?)<\/span><span class="sb-v">([\s\S]*?)<\/span><\/div>/g;
  let m;
  while ((m = re.exec(h))) out.push({k: text(m[1]), v: text(m[2])});
  return out;
}
const notes = (h) => (h.match(/class="sb-note/g) || []).length;

E.convertJSONToGame(fs.readFileSync(path.join(repo, 'out/game.json'), 'utf8'), (err, G) => {
  if (err) throw err;
  const found = [], most = {}, seen = {};
  for (const sk in STATES) {
    seed = 1;
    const eng = new E.DendryEngine(new UI(), G); eng.beginGame([5]);
    const Q = eng.state.qualities;
    SW.newGame(Q, 0); Q.started = 1; Q.time = 40; Q.months_per_turn = 3;
    STATES[sk](Q); SW.everyVisit(Q);
    for (const tab of TABS) {
      const h = SW.statusHTML(Q, tab), rs = rows(h);
      const n = {words: words(text(h)), rows: rs.length, notes: notes(h)};
      const m = most[tab] = most[tab] || {words: 0, rows: 0, notes: 0};
      for (const k in n) m[k] = Math.max(m[k], n[k]);
      for (const r of rs) {
        if (words(r.v) > MAX_VALUE_WORDS) found.push(tab + ' [' + sk + ']: the value of "' + r.k + '" runs to ' + words(r.v) + ' words: ' + r.v.slice(0, 80));
        // a bare number can match by chance (seats and polls agree until the first election), so only worded values count
        if (!r.k || !/[a-z]{2}/i.test(r.v)) continue;
        const key = (r.k + ': ' + r.v).toLowerCase();
        (seen[key] = seen[key] || new Set()).add(tab);
      }
    }
  }
  for (const key in seen) if (seen[key].size > 1) found.push('"' + key + '" is on ' + Array.from(seen[key]).join(' and ') + '; give it one home');

  if (UPDATE) {
    const budget = {};
    // 15% of room, and at least two more rows or warnings, since a warning that none of the four states shows is fine
    const room = (n, least) => Math.max(Math.ceil(n * 1.15), n + least);
    for (const tab of TABS) budget[tab] = {words: room(most[tab].words, 10), rows: room(most[tab].rows, 2), notes: room(most[tab].notes, 2)};
    fs.mkdirSync(path.dirname(BUDGET_FILE), {recursive: true});
    fs.writeFileSync(BUDGET_FILE, JSON.stringify(budget, null, 2) + '\n');
    say('wrote the budgets to ' + path.relative(process.cwd(), BUDGET_FILE));
  }
  const budget = fs.existsSync(BUDGET_FILE) ? JSON.parse(fs.readFileSync(BUDGET_FILE, 'utf8')) : {};
  for (const tab of TABS) {
    const b = budget[tab];
    if (!b) { found.push(tab + ': no budget; run node tools/ui_budget.js --update'); continue; }
    for (const k of ['words', 'rows', 'notes']) {
      if (most[tab][k] > b[k]) found.push(tab + ': ' + most[tab][k] + ' ' + k + ', over its budget of ' + b[k]);
    }
  }
  found.forEach((f) => say('  ' + f));
  const sizes = TABS.map((t) => t + ' ' + most[t].words + 'w/' + most[t].rows + 'r').join(', ');
  say('ui budget: ' + found.length + ' finding(s); the largest tab in any state: ' + sizes);
  process.exitCode = found.length ? 1 : 0;
});
