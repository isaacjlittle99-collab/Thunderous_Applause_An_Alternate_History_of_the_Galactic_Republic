#!/usr/bin/env node
// Checks that a rewrite of the text inside the game's scripts changed only text.
//
// Usage: node tools/js_text_check.js [repo] [--base origin/main] [--show N]
//
// Tokenises each script (sw.js, sw_ui.js, history.js, game.js) at the base revision and now, with acorn. A string
// or template piece with a space in it is prose shown to the player, and is masked; every other token (code, keys,
// ids, numbers, strings without a space) must be the same, in the same order. It reports each place where the code
// differs, with a few tokens of context, so that deliberate changes (an assembled paragraph) can be read and the
// rest caught. Exit status is 1 when the code differs anywhere.
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const args = process.argv.slice(2);
const flag = (n) => { const k = args.indexOf(n); if (k < 0) return null; const v = args[k + 1]; args.splice(k, 2); return v; };
const BASE = flag('--base') || 'origin/main';
const SHOW = +(flag('--show') || 20);
const repo = path.resolve(args[0] || path.join(__dirname, '..'));
const acorn = require(path.join(repo, 'node_modules/acorn'));
const FILES = ['out/html/sw.js', 'out/html/sw_ui.js', 'out/html/history.js', 'out/html/game.js'];

function tokens(src) {
  const out = [], toks = [];
  // parse rather than tokenise: the standalone tokenizer cannot tell a regular expression from a division
  acorn.parse(src, {ecmaVersion: 2020, onToken: toks, locations: true});
  for (const t of toks) {
    if (t.type.label === 'eof') continue;
    let v;
    if (t.type.label === 'string' || t.type.label === 'template') v = /\s/.test(t.value) ? '"<prose>"' : JSON.stringify(t.value);
    else if (t.value !== undefined && t.value !== null) v = String(t.value);
    else v = t.type.label;
    out.push({v, line: t.loc.start.line});
  }
  return out;
}

// differences between two token lists, by GNU diff on one token per line
const os = require('os');
function diff(a, b) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jstc-'));
  const fa = path.join(dir, 'a'), fb = path.join(dir, 'b');
  fs.writeFileSync(fa, a.map((t) => t.v.replace(/\n/g, ' ')).join('\n') + '\n');
  fs.writeFileSync(fb, b.map((t) => t.v.replace(/\n/g, ' ')).join('\n') + '\n');
  let out = '';
  try { out = cp.execFileSync('diff', [fa, fb], {encoding: 'utf8', maxBuffer: 1 << 28}); } catch (e) { out = e.stdout || ''; }
  fs.rmSync(dir, {recursive: true, force: true});
  const hunks = [];
  for (const line of out.split('\n')) {
    const m = line.match(/^(\d+)(?:,(\d+))?([acd])(\d+)(?:,(\d+))?$/);
    if (!m) continue;
    const a1 = +m[1], a2 = m[2] ? +m[2] : a1, b1 = +m[4], b2 = m[5] ? +m[5] : b1;
    // diff counts from 1; for an add, the a range is empty after a1, for a delete the b range after b1
    hunks.push({a: m[3] === 'a' ? [a1, a1] : [a1 - 1, a2], b: m[3] === 'd' ? [b1, b1] : [b1 - 1, b2]});
  }
  return hunks;
}

const git = (a) => cp.execFileSync('git', a, {cwd: repo, encoding: 'utf8', maxBuffer: 1 << 28});
let bad = 0;
for (const f of FILES) {
  let old;
  try { old = git(['show', BASE + ':' + f]); } catch (e) { continue; }
  const now = fs.readFileSync(path.join(repo, f), 'utf8');
  const A = tokens(old), B = tokens(now);
  const hunks = diff(A, B);
  if (!hunks.length) { console.log(f + ': only text changed'); continue; }
  bad += hunks.length;
  console.log(f + ': ' + hunks.length + ' place(s) where the code differs');
  for (const h of hunks.slice(0, SHOW)) {
    const ctx = (T, r) => T.slice(Math.max(0, r[0] - 3), Math.min(T.length, r[1] + 3)).map((t) => t.v).join(' ');
    console.log('  line ' + (B[h.b[0]] ? B[h.b[0]].line : '?') + ' (base ' + (A[h.a[0]] ? A[h.a[0]].line : '?') + ')');
    console.log('    was: ' + ctx(A, h.a).slice(0, 400));
    console.log('    now: ' + ctx(B, h.b).slice(0, 400));
  }
}
console.log(bad ? 'js text check: ' + bad + ' code difference(s)' : 'js text check: only text changed');
process.exit(bad ? 1 : 0);
