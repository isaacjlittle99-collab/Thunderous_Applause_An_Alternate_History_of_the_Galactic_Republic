#!/usr/bin/env node
// Runs the game's checks one after another and prints a table of what passed.
//   npm test                 the fast checks (about half a minute)
//   npm run test:browser     the browser tests: three games through the real interface, the editor, and offline play
// Options: --verbose prints every check's output; --only <name,...> runs only the named checks.
// Build first (npm run build). The exit status is 1 if any check fails, and a failing check's output is printed.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const {spawnSync} = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const BROWSER = args.includes('--browser');
const VERBOSE = args.includes('--verbose');
const k = args.indexOf('--only');
const ONLY = k >= 0 ? args[k + 1].split(',') : null;
const shots = name => fs.mkdtempSync(path.join(os.tmpdir(), 'ta-' + name + '-'));

const FAST = [
  {name: 'static', what: 'qualities without defaults, and timers that never count down', cmd: ['node', 'tools/check.js', ROOT]},
  {name: 'scenarios', what: 'crafted states and short playthroughs', cmd: ['node', 'tools/scenarios.js', ROOT]},
  {name: 'state-sweep', what: 'wording that is wrong for who governs', cmd: ['node', 'tools/state_sweep.js', ROOT]},
  {name: 'text-sweep', what: 'Palpatine in office where he may not be', cmd: ['python3', 'tools/text_sweep.py', ROOT]},
  {name: 'style', what: 'phrases the style guide avoids, and American spellings', cmd: ['node', 'tools/style_lint.js']},
  {name: 'text-clash', what: 'one-off wording in repeatable text, and shared sentences', cmd: ['node', 'tools/text_clash.js']},
  {name: 'render', what: 'text that renders wrongly (new problems only)', cmd: ['node', 'tools/render_text.js', ROOT, '--known', 'tools/known/render_text.txt']},
  {name: 'ui-budget', what: 'sidebars over their word budgets, sentences in rows, and facts on two tabs', cmd: ['node', 'tools/ui_budget.js', ROOT]},
  {name: 'editor', what: 'the editor reads, writes and compiles every scene', cmd: ['node', 'tools/check_editor.js', ROOT]}
];
const SLOW = [
  {name: 'smoke', what: 'three games, one in each episode, through the real interface', cmd: () => ['node', 'tools/smoke.js', ROOT, shots('smoke'), '3']},
  {name: 'editor-smoke', what: 'editing, playtesting and exporting a mod in the browser', cmd: () => ['node', 'tools/editor_smoke.js', ROOT, shots('editor')]},
  {name: 'offline', what: 'offline play and updates, as GitHub Pages serves them', cmd: () => ['node', 'tools/offline_smoke.js', ROOT, shots('offline')]}
];

if (!fs.existsSync(path.join(ROOT, 'out', 'game.json'))) {
  console.error('out/game.json is missing: run npm run build first.');
  process.exit(2);
}
const checks = (BROWSER ? SLOW : FAST).filter(c => !ONLY || ONLY.includes(c.name));
const results = [];
for (const c of checks) {
  const cmd = typeof c.cmd === 'function' ? c.cmd() : c.cmd;
  process.stdout.write(c.name.padEnd(14) + '… ');
  const t0 = Date.now();
  const r = spawnSync(cmd[0], cmd.slice(1), {cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
  const secs = (Date.now() - t0) / 1000, out = (r.stdout || '') + (r.stderr || '') + (r.error ? String(r.error) : '');
  const ok = r.status === 0;
  // the last line of a check is its summary
  const summary = out.trim().split('\n').filter(Boolean).pop() || '';
  results.push({c, ok, secs, out, summary});
  process.stdout.write((ok ? 'pass' : 'FAIL') + ' ' + secs.toFixed(1) + 's  ' + summary.slice(0, 100) + '\n');
  if (VERBOSE) process.stdout.write(out + '\n');
}
const failed = results.filter(r => !r.ok);
for (const r of failed) {
  if (VERBOSE) continue;
  const lines = r.out.trim().split('\n');
  console.log('\n--- ' + r.c.name + ': ' + r.c.what + ' (last ' + Math.min(40, lines.length) + ' lines)');
  console.log(lines.slice(-40).join('\n'));
}
console.log('\n' + (results.length - failed.length) + ' of ' + results.length + ' checks pass' + (failed.length ? '; failed: ' + failed.map(r => r.c.name).join(', ') : '') +
  ' (' + results.reduce((a, r) => a + r.secs, 0).toFixed(0) + 's)');
process.exitCode = failed.length ? 1 : 0;
