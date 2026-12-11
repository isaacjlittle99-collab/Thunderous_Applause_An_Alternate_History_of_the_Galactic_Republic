#!/usr/bin/env node
// Influence audit for Thunderous Applause: does every mechanic the player can see change the game?
//
//   node tools/influence.js [--games n] [--quick] [--jobs n] [--only id,...] [--out dir] [--static]
//
// Three tests, the usual ones for a strategy game's systems:
//   agency       the player can move it: the choices that write it (scene effects, and the option data in sw.js);
//   consequence  moving it changes what happens: the same games (same seeds) are played with and without a one-notch
//                push to it (tools/influence/mechanics.json), and the two halves of each pair are compared;
//   legibility   the Holocron explains it (a phrase from its entry is found in library.scene.dry).
// For each pushed mechanic the report gives the share of pairs whose next 8 turns of scenes differ (divergence), and
// the paired change in each result (an ending, a path, an election, worlds lost) and in each other measure (faith,
// fear, ...) as a z score. A mechanic grades as:
//   strong    some result moves by 3 standard errors or more;
//   indirect  no result moves, but another measure does (it feeds other systems);
//   flavour   the rest of the game differs in 5% of pairs or more, and nothing measurable moves;
//   dead      the rest of the game differs in under 5% of pairs, and nothing moves: in effect nothing reads it.
// Divergence is given twice: within 8 turns of the push (early), and anywhere in the rest of the game.
// "unsteerable" is added when fewer than 3 choices move it. Structural entries (offices, seats, lists) are not pushed;
// only their levers and readers are counted. Half the games use the random player and half the five path bots.
// The report goes to reports/influence/<time>/report.md, with results.json beside it. About an hour on 4 processes.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const {spawn} = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const MECH = JSON.parse(fs.readFileSync(path.join(__dirname, 'influence', 'mechanics.json'), 'utf8')).mechanics;
const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, 'balance', 'targets.json'), 'utf8')).seed;
const SHARD = 25;
const ROUTES = ['inst', 'rimward', 'pacifist', 'hawk', 'unmask'];
// results a player plays for, and the measures that feed them
const RESULTS = ['good', 'path_done', 'beaten', 'finale', 'first_win', 'rc_chancellor_ever', 'pal_chancellor', 'worlds_lost', 'war', 'rc_seats', 'safeguards', 'charges_ok'];
const MEASURES = ['faith', 'fear', 'corruption', 'emergency_powers', 'evidence', 'capital', 'debt', 'anakin_fall', 'war_balance'];
const TABS = ['Status', 'Senate', 'Shadow', 'Forces', 'Economy', 'Polls', 'People'];

// ------------------------------------------------------------------ arguments
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const QUICK = args.includes('--quick');
const GAMES = +opt('--games', QUICK ? 100 : 300);
const JOBS = Math.max(1, +opt('--jobs', os.cpus().length));
const ONLY = opt('--only', '') ? opt('--only').split(',') : null;
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const OUT = path.resolve(opt('--out', path.join(ROOT, 'reports', 'influence', stamp + (QUICK ? '-quick' : ''))));

const configs = [{policy: 'random', n: Math.round(GAMES / 2)}].concat(ROUTES.map(r => ({policy: 'smart:' + r, n: Math.round(GAMES / 10)})));
const chosen = MECH.filter(m => !ONLY || ONLY.includes(m.id));
const pushed = chosen.filter(m => m.push);
const dateOf = spec => parseFloat(spec.slice(spec.lastIndexOf('@') + 1));
const pushQualities = spec => spec.slice(0, spec.lastIndexOf('@')).split(',').map(p => p.split(/[:=]/)[0]);
const baseSpec = d => 'capital:0@' + d;

// ------------------------------------------------------------------ running the games
function run(tmp) {
  const specs = [...new Set(pushed.map(m => baseSpec(dateOf(m.push))))].concat([...new Set(pushed.map(m => m.push))]);
  const tasks = [];
  for (const spec of specs) for (const c of configs) for (let from = 0; from < c.n; from += SHARD) tasks.push({spec, c, from, games: Math.min(SHARD, c.n - from)});
  const results = {}, crashes = [];
  let next = 0, done = 0;
  const t0 = Date.now();
  return new Promise(resolve => {
    if (!tasks.length) return resolve({results, crashes});
    const launch = () => {
      if (next >= tasks.length) return;
      const t = tasks[next++], file = path.join(tmp, (next) + '.json');
      const p = spawn(process.execPath, [path.join(ROOT, 'tools', 'sim.js'), ROOT, String(t.games), t.c.policy, String(SEED), '--from', String(t.from), '--json', file, '--push', t.spec],
        {env: Object.assign({}, process.env, {EPISODE: '1'}), stdio: ['ignore', 'ignore', 'pipe']});
      let err = '';
      p.stderr.on('data', d => { err = (err + d).slice(-3000); });
      p.on('close', code => {
        done++;
        if (code === 0 && fs.existsSync(file)) {
          const rows = JSON.parse(fs.readFileSync(file, 'utf8')).rows;
          const r = results[t.spec] = results[t.spec] || {};
          const byG = r[t.c.policy] = r[t.c.policy] || {};
          for (const row of rows) byG[row.g] = row;
          fs.unlinkSync(file);
        } else crashes.push({spec: t.spec, policy: t.c.policy, from: t.from, code, err: err.trim().split('\n').slice(-5).join('\n')});
        const secs = Math.round((Date.now() - t0) / 1000);
        process.stderr.write('\r[' + done + '/' + tasks.length + '] ' + secs + 's  ' + t.spec + ' ' + t.c.policy + (code ? ' CRASHED' : '') + '            ');
        if (done === tasks.length) { process.stderr.write('\n'); resolve({results, crashes}); } else launch();
      });
    };
    for (let i = 0; i < Math.min(JOBS, tasks.length); i++) launch();
  });
}

// ------------------------------------------------------------------ the static counts: levers, readers, the Holocron
let DRY = '';
(function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.dry')) DRY += fs.readFileSync(p, 'utf8') + '\n';
  }
}(path.join(ROOT, 'source')));
const SWJS = fs.readFileSync(path.join(ROOT, 'out', 'html', 'sw.js'), 'utf8');
const LIBRARY = fs.readFileSync(path.join(ROOT, 'source', 'scenes', 'library.scene.dry'), 'utf8').toLowerCase();
const DRY_LINES = DRY.split('\n'), SW_LINES = SWJS.split('\n');
// the budget's lines and measures, and the Chancellor's abilities, run on the player's choice, so their writes are levers
const CHOICE_BLOCK = new Array(SW_LINES.length).fill(false);
for (const start of [/^  SW\.BUDGET_LINES = \{/, /^  SW\.BUDGET_MEASURES = \{/, /^  SW\.ABILITIES = \{/]) {
  const i0 = SW_LINES.findIndex(l => start.test(l));
  for (let i = i0; i0 >= 0 && i < SW_LINES.length; i++) { CHOICE_BLOCK[i] = true; if (i > i0 && /^  \};?\s*$/.test(SW_LINES[i])) break; }
}
const COND = /^\s*(view-if|choose-if|go-to|order|priority|frequency|max-visits|min-choices|unavailable-subtitle)\s*:|\[\?\s*if/;
// an option in the script's own data: ['label', 'subtitle', function (Q) {...}], or a branch on the player's answer
const OPTION = /\[\s*'[^']*',\s*'[^']*',\s*function|\b(choice|how|act|answer|pick|which)\s*===\s*'/;
function name(q) { return q.endsWith('_') ? q.replace(/_$/, '_\\w+') : q + '\\b'; }
function statics(qs) {
  let levers = 0, readers = 0;
  for (const q of qs) {
    const n = name(q);
    const writeDry = new RegExp('(^|[^\\w.])(Q\\.)?' + n + '\\s*([-+*/]?=)(?!=)'), writeSw = new RegExp('Q(\\.' + n + "|\\['" + q + "[^\\]]*\\])\\s*([-+*/]?=)(?!=)");
    const readSw = new RegExp('Q(\\.' + n + "|\\['" + q + ')(?!\\s*([-+*/]?=(?!=)|\\+\\+|--))', 'g');
    for (const l of DRY_LINES) {
      if (!new RegExp('\\b' + n).test(l)) continue;
      if (COND.test(l)) readers++;
      else if (writeDry.test(l) && (/on-arrival|on-departure|\{!/.test(l) || /Q\./.test(l) || /^\s*[\w ]+\s*[-+*/]?=/.test(l))) levers++;
    }
    for (let i = 0; i < SW_LINES.length; i++) {
      const l = SW_LINES[i];
      if ((OPTION.test(l) || CHOICE_BLOCK[i]) && writeSw.test(l)) levers++;
      readers += (l.match(readSw) || []).length;
    }
  }
  return {levers, readers};
}

// ------------------------------------------------------------------ comparing the pairs
function paired(base, push) {
  const pairs = [];
  for (const pol in base) for (const g in base[pol]) {
    const a = base[pol][g], b = push && push[pol] && push[pol][g];
    if (a && b && a.pushed && b.pushed) pairs.push([a, b, pol]);
  }
  return pairs;
}
function zOf(diffs) {
  const n = diffs.length;
  if (!n) return {mean: 0, z: 0};
  const mean = diffs.reduce((s, x) => s + x, 0) / n;
  const sd = n > 1 ? Math.sqrt(diffs.reduce((s, x) => s + (x - mean) * (x - mean), 0) / (n - 1)) : 0;
  return {mean, z: sd ? mean / (sd / Math.sqrt(n)) : (mean ? Infinity : 0)};
}
function analyse(m, results) {
  const qs = m.qualities || (m.push ? pushQualities(m.push) : []);
  const st = statics(qs);
  const out = {id: m.id, tab: m.tab, label: m.label, kind: m.kind, levers: st.levers, readers: st.readers,
    holocron: !m.holocron || LIBRARY.indexOf(m.holocron.toLowerCase()) >= 0, why: m.why || ''};
  if (!m.push) { out.grade = 'structural'; return out; }
  const pairs = paired(results[baseSpec(dateOf(m.push))] || {}, results[m.push]);
  const self = new Set(pushQualities(m.push));
  let div = 0, rest = 0;
  const first = {};
  for (const [a, b] of pairs) {
    if (a.rest !== b.rest) rest++;
    if (a.trail === b.trail) continue;
    div++;
    const ta = a.trail.split(' '), tb = b.trail.split(' ');
    let k = 0;
    while (k < ta.length && ta[k] === tb[k]) k++;
    const key = (ta[k] || 'end') + ' / ' + (tb[k] || 'end');
    first[key] = (first[key] || 0) + 1;
  }
  out.pairs = pairs.length;
  out.divergence = pairs.length ? div / pairs.length : 0;
  out.rest = pairs.length ? rest / pairs.length : 0;
  out.first = Object.entries(first).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, v]) => k + ' (' + v + ')');
  const moves = (keys) => keys.filter(k => !self.has(k)).map(k => Object.assign({k}, zOf(pairs.map(([a, b]) => (+b[k] || 0) - (+a[k] || 0)))))
    .sort((x, y) => Math.abs(y.z) - Math.abs(x.z));
  out.results = moves(RESULTS);
  out.measures = moves(MEASURES);
  const topR = out.results.length ? Math.abs(out.results[0].z) : 0, topM = out.measures.length ? Math.abs(out.measures[0].z) : 0;
  out.grade = topR >= 3 ? 'strong' : (topM >= 3 ? 'indirect' : (out.rest >= 0.05 ? 'flavour' : 'dead'));
  return out;
}

// ------------------------------------------------------------------ the report
const fmtMove = x => x ? x.k + ' ' + (x.mean >= 0 ? '+' : '') + (Math.abs(x.mean) < 1 ? x.mean.toFixed(3) : x.mean.toFixed(1)) + ' (z ' + (isFinite(x.z) ? x.z.toFixed(1) : '∞') + ')' : '';
function report(rows, crashes, secs) {
  const order = {dead: 0, flavour: 1, indirect: 2, strong: 3, structural: 4};
  let md = '# Influence audit\n\n';
  md += GAMES + ' paired games per pushed mechanic (half random, half the five path bots), seed ' + SEED + ', ' + Math.round(secs / 60) + ' minutes on ' + JOBS + ' processes.\n\n';
  const count = {};
  for (const r of rows) count[r.grade] = (count[r.grade] || 0) + 1;
  md += Object.keys(order).filter(g => count[g]).map(g => count[g] + ' ' + g).join(', ') + '. ' +
    rows.filter(r => r.levers < 3 && r.grade !== 'structural').length + ' with fewer than 3 levers; ' + rows.filter(r => !r.holocron).length + ' without a Holocron entry.\n\n';
  if (crashes.length) md += '**' + crashes.length + ' shards crashed:** ' + crashes.map(c => c.spec + ' ' + c.policy + ' ' + c.from).join('; ') + '\n\n';
  for (const tab of TABS) {
    const list = rows.filter(r => r.tab === tab).sort((a, b) => order[a.grade] - order[b.grade]);
    if (!list.length) continue;
    md += '## ' + tab + '\n\n| Mechanic | Grade | Diverge early | Diverge in game | Biggest result move | Biggest other move | Levers | Readers | Holocron |\n|---|---|---|---|---|---|---|---|---|\n';
    for (const r of list) {
      md += '| ' + r.label + ' | ' + r.grade + (r.levers < 3 && r.grade !== 'structural' ? ', unsteerable' : '') + ' | ' + (r.pairs ? Math.round(100 * r.divergence) + '%' : '') + ' | ' + (r.pairs ? Math.round(100 * r.rest) + '%' : '') + ' | ' +
        fmtMove(r.results && r.results[0]) + ' | ' + fmtMove(r.measures && r.measures[0]) + ' | ' + r.levers + ' | ' + r.readers + ' | ' + (r.holocron ? 'yes' : '**no**') + ' |\n';
    }
    md += '\n';
  }
  md += '## Where the pushed games first part from the others\n\n';
  for (const r of rows.filter(x => x.first && x.first.length)) md += '- **' + r.label + ':** ' + r.first.join('; ') + '\n';
  md += '\n## Structural entries\n\n';
  for (const r of rows.filter(x => x.grade === 'structural')) md += '- **' + r.label + '** (' + r.levers + ' levers, ' + r.readers + ' readers): ' + r.why + '.\n';
  return md;
}

(async function () {
  // --static: the counts alone, with no games played
  if (args.includes('--static')) {
    for (const m of chosen) {
      const st = statics(m.qualities || (m.push ? pushQualities(m.push) : []));
      console.log([m.id, st.levers + ' levers', st.readers + ' readers', (!m.holocron || LIBRARY.indexOf(m.holocron.toLowerCase()) >= 0) ? 'Holocron' : 'NO HOLOCRON'].join('  '));
    }
    return;
  }
  fs.mkdirSync(OUT, {recursive: true});
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'influence-'));
  const t0 = Date.now();
  const {results, crashes} = await run(tmp);
  const rows = chosen.map(m => analyse(m, results));
  const secs = (Date.now() - t0) / 1000;
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({made: new Date().toISOString(), games: GAMES, seed: SEED, rows, crashes}, null, 1));
  fs.writeFileSync(path.join(OUT, 'report.md'), report(rows, crashes, secs));
  try { fs.rmSync(tmp, {recursive: true, force: true}); } catch (e) { /* leave it */ }
  console.log('Report: ' + path.relative(process.cwd(), path.join(OUT, 'report.md')));
  const dead = rows.filter(r => r.grade === 'dead');
  console.log(rows.length + ' mechanics; dead: ' + (dead.map(r => r.id).join(', ') || 'none'));
  process.exit(crashes.length ? 1 : 0);
})();
