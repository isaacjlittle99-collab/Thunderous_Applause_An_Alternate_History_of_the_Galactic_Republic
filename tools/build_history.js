#!/usr/bin/env node
// Plays the set history (docs/HISTORY.md) and saves the state each later episode starts from.
// One history runs from 33 BBY to 20 BBY, so Revenge of the Sith's past is Attack of the Clones'. Seeds 1, 2, 3…
// seed the engine and Math.random in turn, and the first history that meets every check at both starts
// (SW.HISTORY_CANON) is written to out/html/history_states.js. That file is built, not committed, like core.js.
// If no seed passes, the build fails and names the checks that held least often: the fix is a script entry or
// a pin in out/html/history.js, never a looser check.
// Usage: node tools/build_history.js [--max N] [--out FILE] [--quiet]   (npm run build runs it after sort_game.js)
//        node tools/build_history.js --survey N   plays seeds 1..N, writes nothing, and reports how many pass
'use strict';
const fs = require('fs');
const path = require('path');
const repo = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const MAX = +arg('--max', 500);
const OUT = path.resolve(arg('--out', path.join(repo, 'out', 'html', 'history_states.js')));
const QUIET = args.includes('--quiet');
const SURVEY = +arg('--survey', 0);
const EPS = [2, 3];

function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

globalThis.window = undefined;
const SW = require(path.join(repo, 'out/html/sw.js'));
globalThis.SW = SW;
require(path.join(repo, 'out/html/history.js'));
const engineLib = require(path.join(repo, 'node_modules/dendrynexus/lib/engine.js'));
const json = fs.readFileSync(path.join(repo, 'out/game.json'), 'utf8');

const realRandom = Math.random, realLog = console.log, realWarn = console.warn;
const say = (s) => { if (!QUIET) realLog(s); };

engineLib.convertJSONToGame(json, function (err, game) {
  if (err) throw err;
  const t0 = Date.now(), misses = {}, reached = {};
  let found = null, tried = 0, passed = 0;
  for (let seed = 1; seed <= (SURVEY || MAX) && (SURVEY || !found); seed++) {
    tried = seed;
    Math.random = mulberry(seed);
    console.log = console.warn = function () {};
    let run;
    try { run = SW.historyRun(engineLib.DendryEngine, game, EPS, {seeds: [seed], random: Math.random}); }
    finally { Math.random = realRandom; console.log = realLog; console.warn = realWarn; }
    for (const ep of Object.keys(run.states)) reached[ep] = (reached[ep] || 0) + 1;
    if (run.ok) { passed++; if (!found) found = {seed: seed, states: run.states}; continue; }
    for (const m of run.missing) { const k = 'Episode ' + run.ep + ': ' + m; misses[k] = (misses[k] || 0) + 1; }
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  if (SURVEY) {
    realLog('build_history: ' + passed + ' of ' + tried + ' seeds meet every check (' + secs + ' s); reached Episode 2: ' + (reached[2] || 0) + ', both: ' + (reached[3] || 0) + '.');
    for (const [k, n] of Object.entries(misses).sort((a, b) => b[1] - a[1])) realLog('  ' + n + '  ' + k);
    return;
  }
  if (!found) {
    realWarn('build_history: no history met every check in ' + tried + ' seeds (' + secs + ' s). Checks that failed, most often first:');
    for (const [k, n] of Object.entries(misses).sort((a, b) => b[1] - a[1])) realWarn('  ' + n + '  ' + k);
    process.exit(1);
  }
  const body = {};
  for (const ep of EPS) body[ep] = {seed: found.seed, state: found.states[ep]};
  const text = '// Built by tools/build_history.js: the set history each later episode starts from (docs/HISTORY.md).\n' +
    '// Do not edit. Rebuild with npm run build.\n' +
    '(function (g) {\n  var SW = g.SW || (typeof require === \'function\' ? require(\'./sw.js\') : null);\n' +
    '  SW.HISTORY_STATES = ' + JSON.stringify(body) + ';\n' +
    '  if (typeof module !== \'undefined\' && module.exports) module.exports = SW;\n' +
    '})(typeof window !== \'undefined\' ? window : globalThis);\n';
  fs.writeFileSync(OUT, text);
  say('build_history: seed ' + found.seed + ' (of ' + tried + ' tried, ' + secs + ' s) meets all ' +
    EPS.map(ep => SW.HISTORY_CANON[ep].length + ' checks for Episode ' + ep).join(' and ') +
    '; wrote ' + path.relative(repo, OUT) + ' (' + Math.round(text.length / 1024) + ' KB)');
});
