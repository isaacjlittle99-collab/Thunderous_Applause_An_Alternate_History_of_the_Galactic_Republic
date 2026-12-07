#!/usr/bin/env node
// Checks that a rewrite of the game's text changed only text.
//
// Usage: node tools/text_only_check.js [repo] [--base origin/main] [--list]
//
// Compares every .dry file in source/ with the same file at the base revision (origin/main by default), using the
// editor's own parser (out/html/editor/dry_model.js). Allowed to change:
//   - titles, subtitles and locked reasons (title, subtitle, unavailable-subtitle);
//   - the text of each passage, and the labels of its choices;
//   - the text of each band of a qdisplay.
// Everything else must be identical: passage ids and their order, every other property (conditions, effects,
// code, tags, images, go-to), the choices' targets and order, the code ({! ... !}) inside text, and the bands'
// ranges. Inside code, a quoted string with a space in it is prose shown to the player, and may change; the code
// around it may not. One property may be added: count-visits-max (a positive whole number), which makes Dendry count visits
// to a passage and changes no rule, so that text can read differently on a second visit. Inside text that changed:
//   - every [+ quality +] and every [? if condition : ... ?] may use only qualities the game already has, and
//     visit counts (@scene or @scene.passage) only of passages that count their visits (max-visits or
//     count-visits-max);
//   - the brackets must balance, and no line may start with @, # or a new list of choices.
// It also reports, for each area, how many files differ from the base, so a rewrite done over several sessions
// can see what is left (--list names the files not yet changed).
// Exit status is 1 when anything other than text changed.
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const args = process.argv.slice(2);
const flag = (n) => { const k = args.indexOf(n); if (k < 0) return null; const v = args[k + 1]; args.splice(k, 2); return v; };
const LIST = args.indexOf('--list') >= 0; if (LIST) args.splice(args.indexOf('--list'), 1);
const BASE = flag('--base') || 'origin/main';
const repo = path.resolve(args[0] || path.join(__dirname, '..'));
const M = require(path.join(repo, 'out/html/editor/dry_model.js'));

const TEXT_PROPS = {title: 1, subtitle: 1, unavailablesubtitle: 1};
const ADDABLE = {countvisitsmax: 1};
const git = (a) => cp.execFileSync('git', a, {cwd: repo, encoding: 'utf8', maxBuffer: 1 << 28});
function atBase(rel) { try { return git(['show', BASE + ':' + rel]); } catch (e) { return null; } }

// ---------------------------------------------------------------- passages that count their visits, in the files now
const COUNTED = new Set();
function noteCounted(rel, text) {
  const top = path.basename(rel).replace(/\.scene\.dry$/, '');
  for (const sec of M.parseFile(text).sections) {
    if (sec.props.some((p) => /^(maxvisits|countvisitsmax)$/.test(M.normName(p.name)))) COUNTED.add(sec.id ? top + '.' + sec.id : top);
  }
}

// ---------------------------------------------------------------- template references in a piece of text
const VISITS = /@([\w-]+(?:\.[\w-]+)*)/g;
function visitRefs(cond, problems) {
  let m;
  while ((m = VISITS.exec(cond))) if (!COUNTED.has(m[1])) problems.push('reads the visits of "' + m[1] + '", which does not count its visits');
  return cond.replace(VISITS, ' ');
}
// ---------------------------------------------------------------- the qualities the game has
const KNOWN = new Set(['true', 'false', 'and', 'or', 'not', 'if']);
function noteQualities(text) {
  let m;
  const js = /\b[QD]\.([a-zA-Z_]\w*)|\bQ\[\s*['"]([a-zA-Z_]\w*)['"]\s*\]/g; // Q.x, and D.x for the script's defaults
  while ((m = js.exec(text))) KNOWN.add(m[1] || m[2]);
}
function noteDendry(text) { M.qualitiesIn(String(text).replace(/\{![\s\S]*?!\}/g, '')).forEach((q) => KNOWN.add(q)); }
const baseFiles = git(['ls-tree', '-r', '--name-only', BASE, 'source', 'out/html']).split('\n').filter(Boolean);
for (const f of baseFiles) {
  if (/\.js$/.test(f) && !/(jquery|d3)/.test(f)) noteQualities(atBase(f) || '');
  if (!/\.dry$/.test(f)) continue;
  const text = atBase(f) || '';
  noteQualities(text);
  if (/qdisplay/.test(f)) continue;
  for (const sec of M.parseFile(text).sections) {
    for (const p of sec.props) if (!TEXT_PROPS[M.normName(p.name)]) noteDendry(p.value);
    for (const r of refs(M.bodyText(sec) + '\n' + sec.props.map((p) => p.value).join('\n')).names) KNOWN.add(r);
  }
}
// a quality the script sets now: assembled paragraphs may add display text built from data the game already holds
for (const f of ['out/html/sw.js', 'out/html/sw_ui.js']) { try { noteQualities(fs.readFileSync(path.join(repo, f), 'utf8')); } catch (e) { /* not there */ } }
// a quality set in a scene file (on-arrival: x = 1), and qdisplay names
for (const f of baseFiles) if (/qdisplays\/(\w+)\.qdisplay\.dry$/.test(f)) KNOWN.add(RegExp.$1);

function refs(text) {
  const names = [], problems = [];
  const s = String(text);
  let open = 0;
  for (let k = 0; k < s.length; k++) {
    const two = s.substr(k, 2);
    if (two === '[+') {
      const end = s.indexOf('+]', k + 2);
      if (end < 0) { problems.push('a [+ with no +]'); break; }
      const inner = s.slice(k + 2, end).split(':');
      M.qualitiesIn(inner[0]).forEach((q) => names.push(q));
      if (inner[1]) names.push(inner[1].trim());
      k = end + 1;
    } else if (two === '[?') {
      const m = /^\[\?\s*if\s+([^:]*):/.exec(s.slice(k));
      if (!m) { problems.push('a [? without "if condition :"'); continue; }
      M.qualitiesIn(visitRefs(m[1], problems)).forEach((q) => names.push(q));
      open++; k += m[0].length - 1;
    } else if (two === '?]') {
      open--; if (open < 0) { problems.push('a ?] with no [? if'); open = 0; }
      k++;
    }
  }
  if (open > 0) problems.push(open + ' [? if with no ?]');
  return {names: names, problems: problems};
}
function checkText(where, text, out) {
  const r = refs(text);
  r.problems.forEach((p) => out.push(where + ': ' + p));
  r.names.forEach((q) => { if (!KNOWN.has(q) && !/^\d/.test(q)) out.push(where + ': unknown quality "' + q + '"'); });
}
const codeIn = (t) => (String(t).match(/\{![\s\S]*?!\}/g) || []).join('\n');
const norm = (v) => String(v === undefined ? '' : v).replace(/\s+/g, ' ').trim();
// code with its prose masked: quoted strings that contain a space are text the player reads
const prose = (v) => norm(v).replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, (q) => (/ /.test(q) ? '\'…\'' : q));

// ---------------------------------------------------------------- one file
function compareScene(rel, base, now, out) {
  const a = M.parseFile(base), b = M.parseFile(now);
  b.errors.forEach((e) => out.push(rel + ':' + e.line + ': ' + e.message));
  const ids = (m) => m.sections.map((s) => s.id === null ? '(top)' : s.id);
  if (ids(a).join(',') !== ids(b).join(',')) { out.push(rel + ': passages differ: ' + ids(a).join(',') + ' -> ' + ids(b).join(',')); return; }
  let changed = false;
  a.sections.forEach((sa, k) => {
    const sb = b.sections[k], where = rel + ' @' + (sa.id || '(top)');
    const had = new Set(sa.props.map((p) => M.normName(p.name)));
    const added = sb.props.filter((p) => ADDABLE[M.normName(p.name)] && !had.has(M.normName(p.name)));
    added.forEach((p) => { if (!/^[1-9]\d*$/.test(norm(p.value))) out.push(where + ': ' + p.name + ' must be a positive whole number'); });
    const bProps = sb.props.filter((p) => added.indexOf(p) < 0);
    const pn = (props) => props.map((p) => M.normName(p.name)).join(',');
    if (pn(sa.props) !== pn(bProps)) out.push(where + ': properties differ: ' + pn(sa.props) + ' -> ' + pn(bProps));
    else sa.props.forEach((pa, j) => {
      const pb = bProps[j], n = M.normName(pa.name);
      if (TEXT_PROPS[n]) {
        if (norm(pa.value) !== norm(pb.value)) { changed = true; checkText(where + ' ' + pa.name, pb.value, out); }
        if (codeIn(pa.value) !== codeIn(pb.value)) out.push(where + ' ' + pa.name + ': code inside the text changed');
      } else if (norm(pa.value) !== norm(pb.value)) {
        if (prose(pa.value) === prose(pb.value)) changed = true;
        else out.push(where + ': ' + pa.name + ' changed: "' + norm(pa.value).slice(0, 80) + '" -> "' + norm(pb.value).slice(0, 80) + '"');
      }
    });
    const ta = M.bodyText(sa), tb = M.bodyText(sb);
    if (norm(ta) !== norm(tb)) {
      changed = true;
      checkText(where + ' text', tb, out);
      M.bodyProblems(tb).forEach((p) => out.push(where + ' text: ' + p));
      if (prose(codeIn(ta)) !== prose(codeIn(tb))) out.push(where + ' text: code inside the text changed');
    }
    const on = (s) => s.options.map((o) => o.target + (o.props || []).map((p) => '|' + p.name + '=' + norm(p.value)).join('')).join(',');
    if (on(sa) !== on(sb)) out.push(where + ': choices differ: ' + on(sa) + ' -> ' + on(sb));
    else sa.options.forEach((oa, j) => {
      const ob = sb.options[j];
      if (norm(oa.label) !== norm(ob.label)) { changed = true; checkText(where + ' choice ' + oa.target, ob.label, out); }
    });
  });
  return changed;
}
function compareQdisplay(rel, base, now, out) {
  const bands = (t) => t.split('\n').filter((l) => l.trim()).map((l) => { const m = /^(\([^)]*\))\s*(.*)$/.exec(l.trim()); return m ? {range: m[1], text: m[2]} : {range: null, text: l}; });
  const a = bands(base), b = bands(now);
  if (a.map((x) => x.range).join('|') !== b.map((x) => x.range).join('|')) { out.push(rel + ': ranges differ'); return; }
  let changed = false;
  a.forEach((x, k) => { if (norm(x.text) !== norm(b[k].text)) { changed = true; checkText(rel + ' ' + x.range, b[k].text, out); } });
  return changed;
}

// ---------------------------------------------------------------- all files
const nowFiles = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.dry')) nowFiles.push(path.relative(repo, p));
  }
}(path.join(repo, 'source')));
nowFiles.forEach((rel) => { if (/\.scene\.dry$/.test(rel)) noteCounted(rel, fs.readFileSync(path.join(repo, rel), 'utf8')); });
const problems = [], areas = {}, untouched = [];
const baseDry = new Set(baseFiles.filter((f) => /^source\/.*\.dry$/.test(f)));
for (const rel of nowFiles) {
  const base = atBase(rel);
  if (base === null) { problems.push(rel + ': a new file (not in ' + BASE + ')'); continue; }
  baseDry.delete(rel);
  const now = fs.readFileSync(path.join(repo, rel), 'utf8');
  const changed = /qdisplay/.test(rel) ? compareQdisplay(rel, base, now, problems) : compareScene(rel, base, now, problems);
  const area = path.dirname(rel).replace(/^source\/?/, '') || '(top)';
  const a = areas[area] = areas[area] || {changed: 0, total: 0};
  a.total++; if (changed) a.changed++; else untouched.push(rel);
}
baseDry.forEach((rel) => problems.push(rel + ': removed (still in ' + BASE + ')'));

console.log('Text rewritten, by area (files changed / files):');
Object.keys(areas).sort().forEach((k) => console.log('  ' + (areas[k].changed + '/' + areas[k].total).padStart(7) + '  ' + k));
if (LIST && untouched.length) { console.log('Not yet changed:'); untouched.forEach((f) => console.log('  ' + f)); }
if (problems.length) { console.log('\nChanges other than text (' + problems.length + '):'); problems.forEach((p) => console.log('  ' + p)); }
console.log('text-only check: ' + (problems.length ? problems.length + ' problem(s)' : 'only text changed'));
process.exitCode = problems.length ? 1 : 0;
