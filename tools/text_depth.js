#!/usr/bin/env node
// Measures how much there is to read in each area of the game, beside the original Social Democracy.
//
// Usage: node tools/text_depth.js [repo] [--original <revision>]
//
// For every scene file, the opening page is the text of its first passage and the outcome pages are the text of
// each later passage that has any. Words are counted as the player would read one version of the page: markup
// and code are dropped, an insertion ([+ ... +]) counts as one word, and of conditional texts that sit side by
// side ([? if A : ... ?][? if not A : ... ?]) only the longest counts. The original is read from git at
// a35a23c, the last commit before this game began. Prints, for each area, the number of files and the median
// words of an opening page, an outcome page and a whole scene, and the share of outcome pages of 40 words or more.
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const args = process.argv.slice(2);
const k0 = args.indexOf('--original'); const ORIG = k0 >= 0 ? args.splice(k0, 2)[1] : 'a35a23c';
const repo = path.resolve(args[0] || path.join(__dirname, '..'));
const M = require(path.join(repo, 'out/html/editor/dry_model.js'));

// ---------------------------------------------------------------- counting
function words(t) { return (String(t).match(/[A-Za-z0-9][\w'’.-]*/g) || []).length; }
function strip(t) {
  return String(t).replace(/\{![\s\S]*?!\}/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ')
    .replace(/\[\+[^+]*\+\]/g, ' X ').replace(/\*\*|\*/g, '').replace(/^=.*$/gm, ' ');
}
// count text with its conditional blocks: in a run of blocks separated only by spaces, the longest counts
function count(text) {
  const s = String(text);
  let total = 0, k = 0, run = [];
  const flush = () => { if (run.length) total += Math.max.apply(null, run); run = []; };
  while (k < s.length) {
    const open = s.indexOf('[?', k);
    if (open < 0) { const rest = s.slice(k); if (rest.trim()) flush(); total += words(strip(rest)); break; }
    const between = s.slice(k, open);
    if (between.trim()) { flush(); total += words(strip(between)); }
    // find the matching ?]
    let depth = 0, j = open, end = -1;
    for (; j < s.length - 1; j++) {
      if (s[j] === '[' && s[j + 1] === '?') { depth++; j++; } else if (s[j] === '?' && s[j + 1] === ']') { depth--; j++; if (!depth) { end = j - 1; break; } }
    }
    if (end < 0) { total += words(strip(s.slice(open))); break; }
    const inner = s.slice(open + 2, end);
    const colon = inner.indexOf(':');
    run.push(count(colon >= 0 ? inner.slice(colon + 1) : inner));
    k = end + 2;
  }
  flush();
  return total;
}
function measure(text) {
  const model = M.parseFile(text);
  const pages = model.sections.map((sec) => count(M.bodyText(sec)));
  const opening = pages[0] || 0;
  const outcomes = pages.slice(1).filter((n) => n > 0);
  return {opening: opening, outcomes: outcomes, whole: pages.reduce((a, b) => a + b, 0)};
}
const median = (a) => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };

// ---------------------------------------------------------------- areas
function areaOf(rel) {
  const d = path.dirname(rel).replace(/^source\/scenes\/?/, '');
  return d || null;
}
function report(label, files, read) {
  const areas = {};
  for (const rel of files) {
    const area = areaOf(rel);
    if (!area || /qdisplay/.test(rel)) continue;
    const m = measure(read(rel));
    const a = areas[area] = areas[area] || {files: 0, opening: [], outcomes: [], whole: []};
    a.files++; a.opening.push(m.opening); a.whole.push(m.whole); Array.prototype.push.apply(a.outcomes, m.outcomes);
  }
  console.log('\n' + label);
  console.log('  area                         files  opening  outcome  whole  outcomes of 40+');
  const all = {files: 0, opening: [], outcomes: [], whole: []};
  Object.keys(areas).sort().forEach((k) => {
    const a = areas[k];
    if (/^events/.test(k)) { all.files += a.files; ['opening', 'outcomes', 'whole'].forEach((f) => Array.prototype.push.apply(all[f], a[f])); }
    line(k, a);
  });
  if (all.files) line('all events', all);
}
function line(k, a) {
  const long = a.outcomes.length ? Math.round(100 * a.outcomes.filter((n) => n >= 40).length / a.outcomes.length) + '%' : '-';
  console.log('  ' + k.padEnd(28) + String(a.files).padStart(6) + String(median(a.opening)).padStart(9) + String(median(a.outcomes)).padStart(9) +
    String(median(a.whole)).padStart(7) + long.padStart(17));
}

const now = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.scene.dry')) now.push(path.relative(repo, p));
  }
}(path.join(repo, 'source/scenes')));
report('This game (median words)', now, (rel) => fs.readFileSync(path.join(repo, rel), 'utf8'));

let orig = [];
try { orig = cp.execFileSync('git', ['ls-tree', '-r', '--name-only', ORIG, 'source/scenes'], {cwd: repo, encoding: 'utf8'}).split('\n').filter((f) => /\.scene\.dry$/.test(f)); } catch (e) {}
if (orig.length) report('The original at ' + ORIG + ' (median words)', orig, (rel) => cp.execFileSync('git', ['show', ORIG + ':' + rel], {cwd: repo, encoding: 'utf8', maxBuffer: 1 << 26}));
else console.log('\n(the original, ' + ORIG + ', is not in this clone\'s history)');
