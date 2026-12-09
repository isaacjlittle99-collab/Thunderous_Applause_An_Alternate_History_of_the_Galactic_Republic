#!/usr/bin/env node
// Checks the game's text against docs/STYLE.md: the habits of machine-written prose, American spellings, and
// the information rules for subtitles.
//
// Usage: node tools/style_lint.js [repo] [--only <path fragment>] [--summary] [--warn]
//
// Reads what the player sees: in every .dry file the titles, subtitles, locked reasons, text and choice labels,
// and the bands of each qdisplay; in the scripts (sw.js, sw_ui.js, game.js, history.js) the string literals that
// read as prose; and the text of index.html, editor.html and the editor's scripts.
//   --only    lint only files whose path contains this
//   --summary print the count for each rule instead of every finding
//   --warn    also print warnings: heuristics that need a reader's judgement (short closing sentences)
// Exit status is 1 when anything other than a warning is found. ALLOW lists known exceptions.
'use strict';
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const opt = (n) => { const k = args.indexOf(n); if (k < 0) return null; const v = args[k + 1]; args.splice(k, 2); return v; };
const has = (n) => { const k = args.indexOf(n); if (k < 0) return false; args.splice(k, 1); return true; };
const ONLY = opt('--only'), SUMMARY = has('--summary'), WARN = has('--warn');
const repo = path.resolve(args[0] || path.join(__dirname, '..'));
const M = require(path.join(repo, 'out/html/editor/dry_model.js'));

// Known exceptions: a file (regex on its path), a rule, and the text it is allowed in (regex).
const ALLOW = [
  {file: /./, rule: 'stock word', text: /\b(navigate|navigates|navigated|navigating) (the|a|an) (hyperspace|route|lane|ship|freighter|field|belt|Maw)/i},
  {file: /./, rule: 'stock word', text: /\b(stark|landscape)\b.*\b(planet|world|terrain|desert|ice)\b/i},
  {file: /./, rule: 'stock phrase', text: /War in the Shadows/}, // the event's name
  {file: /./, rule: 'stock word', text: /\btrust\b[^.]*\bunwavering\b/i}, // a band of trust on the Shadow tab
  {file: /./, rule: 'stock word', text: /\bStark (Hyperspace War|Commercial Combine)\b/}, // a name in Legends
  {file: /editor\.js$/, rule: 'em dash or spaced dash', text: /- @id: Label/}, // the syntax of a choice line, quoted in the editor's help
  {file: /editor|game\.js|index\.html/, rule: 'American spelling', text: /\b(dialog|color|program)\b/} // code words shown as labels
];

// ---------------------------------------------------------------- the rules
const STOCK = ['delve', 'delves', 'delving', 'tapestry', 'testament', 'pivotal', 'navigate', 'navigates', 'navigating', 'landscape',
  'beacon', 'echo', 'echoes', 'echoed', 'echoing', 'whisper', 'whispers', 'whispered', 'whispering', 'looming', 'looms', 'loomed',
  'palpable', 'stark', 'starkly', 'unwavering', 'underscore', 'underscores', 'underscored', 'amid', 'amidst', 'shadowy',
  'intricate', 'multifaceted', 'realm', 'unravel', 'unravels', 'unravelling', 'resonate', 'resonates', 'ominous', 'ominously',
  'sinister', 'harrowing', 'seismic', 'crucible', 'linchpin', 'bustling', 'meticulous', 'meticulously', 'ledger', 'ledgers'];
const STOCK_RE = new RegExp('\\b(' + STOCK.join('|') + ')\\b', 'i');
const PHRASES = /\b(a chill\b|the walls have ears|the weight of|hangs in the air|hung in the air|sends? shockwaves|holds? its breath|held its breath|grips the|gripped the|a sense of|in the shadows|from the shadows|into the shadows|casts? a long shadow|history will (remember|judge)|turning point|(will )?never be the same|time will tell|only time will tell|the clock is ticking|that is rather the point|nobody asks too many questions|make no mistake|little did|a dark secret|sinister clue|dark forces|game-changer|a stark reminder|by the book|honest broker|(open|opens|opened|opening|cook|cooks|cooked|cooking) the books|paper trail|smoking gun|nerves of steel|steely|iron grip)/i;
const OPENER = /(^|[.!?]["”’]?\s+)(Somewhere,|For now,|And yet,|In the end,|Something has changed|It is worth noting|Meanwhile, somewhere|Little by little,|Make no mistake)/;
const NOT_BUT = /\bnot (just|merely|simply|only)\b|\bnot\b[^.;:!?"“”]{1,50}?,? but (rather )?\b|\bmore than (just )?(a|an)\b[^.;]{1,40}, it is\b/i;
const DASH = /—| – | -- |\s-\s/;
const AMERICAN = new RegExp('\\b(' + [
  '(col|fav|hon|lab|behavi|neighb|rum|arm|harb|vig|endeav|parl|savi|val|flav|hum|od|splend|cand|ard|clam|glam|savi|rig)or(s|ed|ing|able|ite|ites|ful)?',
  'cent(er|ers|ered|ering)', 'theat(er|ers)', 'fib(er|ers)', 'calib(er|ers)', 'somb(er)', 'lust(er)', 'spect(er|ers)', 'meag(er)',
  '(defen|offen|preten)se', '(travel|cancel|label|model|fuel|signal|total|level|marvel|quarrel|counsel|channel|tunnel|duel|rival|equal|jewel)(ed|ing|er|ers)',
  'programs?', 'gray', 'grays', 'catalogs?', 'dialogs?', 'toward', 'afterward', 'gotten', 'enroll', 'enrolls', 'fulfill', 'fulfills',
  'skillful', 'willful', 'installment', 'maneuvers?', 'maneuvered', 'maneuvering', 'jewelry', 'aluminum', 'plow', 'plows', 'cozy',
  'analyze', 'analyzed', 'analyzes', 'analyzing', 'paralyze', 'paralyzed', 'mold', 'molds', 'molded', 'judgement-free',
  'percent', 'airplane', 'math'
].join('|') + ')\\b', 'i');
// -ize words, except those that are -ize in British English too
const IZE = /\b([a-z]+?)iz(e|es|ed|ing|ation|ations|er|ers)\b/i;
const IZE_OK = /^(s|se|pr|caps|res|downs|overs|outs|unders|ma|ba|ass)$/i; // size, seize, prize, capsize, maize, baize, assize
// numbers a subtitle may show: political capital, time, seats and votes, dates, polls, thresholds
const SUB_NUMBER_OK = /[−+-]?\d+(\.\d+)? political capital|\d+ (months?|quarters?|years?|turns?|seats?|votes?|weeks?|days?|BBY|ABY|percent|emergency powers?|pieces of evidence|senators?|members?|of the \d+)\b|\d+(\.\d+)?%|\d+ (of|out of) \d+|\b(19|2[0-9]|3[0-9]) BBY|Article \d+|\bno\. ?\d+/gi;

// ---------------------------------------------------------------- text as the player reads it
function plain(raw) {
  return String(raw)
    .replace(/\{![\s\S]*?!\}/g, ' ')
    .replace(/\[\?\s*if\s+[^:]*:/g, ' ').replace(/\?\]/g, ' ')
    .replace(/\[\+[^+]*\+\]/g, 'X')
    .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')
    .replace(/\*\*|\*|__/g, '')
    .replace(/^=+\s*/gm, '');
}
const noSpeech = (t) => t.replace(/"[^"]*"|“[^”]*”/g, '""');

const findings = [];
function add(rule, unit, excerpt, warning) {
  if (ALLOW.some((a) => a.rule === rule && a.file.test(unit.file) && a.text.test(unit.text))) return;
  findings.push({rule: rule, file: unit.file, line: unit.line, excerpt: excerpt, warning: !!warning});
}
function around(text, re) {
  const m = re.exec(text); if (!m) return text.slice(0, 80);
  const s = Math.max(0, m.index - 40);
  return (s ? '…' : '') + text.slice(s, m.index + m[0].length + 40).replace(/\s+/g, ' ').trim() + '…';
}

// unit: {file, line, kind, text}; kind is body, title, subtitle, locked, label, band or script
function lint(unit) {
  const t = unit.text = plain(unit.raw);
  if (!/[a-z]/i.test(t)) return;
  const test = (rule, re, warning) => { if (re.test(t)) add(rule, unit, around(t, re), warning); };
  test('em dash or spaced dash', DASH);
  test('stock word', STOCK_RE);
  test('stock phrase', PHRASES);
  test('stock opener', OPENER);
  test('"not X but Y" or "not just"', NOT_BUT);
  test('American spelling', AMERICAN);
  const ize = IZE.exec(t);
  if (ize && !IZE_OK.test(ize[1])) add('American spelling', unit, around(t, IZE));
  const AMEDDA = /\bSpeaker (Mas )?Amedda|Amedda,? (the |as )?Speaker/;
  if (AMEDDA.test(t)) add('Amedda called Speaker (he is Vice Chair)', unit, around(t, AMEDDA));
  const outside = noSpeech(t);
  if (/\?/.test(outside) && unit.kind !== 'script') add('question in narration', unit, around(outside, /[^.!?]*\?/));
  const semis = (outside.match(/;/g) || []).length;
  if (unit.kind === 'body' && semis > 1) add('more than one semicolon in a paragraph', unit, around(t, /;/));
  if (/subtitle|locked|label/.test(unit.kind) && semis) add('semicolon in a subtitle or label', unit, around(t, /;/));
  if (/subtitle|locked/.test(unit.kind)) {
    const rest = t.replace(SUB_NUMBER_OK, ' ');
    if (/(^|[^\w.])[+−-]?\d/.test(rest)) add('a number in a subtitle other than political capital, time, seats or polls', unit, t.slice(0, 120));
    if (/(^|\s)-\d+ political capital/.test(t)) add('hyphen for minus in a cost (use −)', unit, t.slice(0, 80));
    if (/\d+ capital\b/.test(t)) add('"capital" without "political" in a subtitle', unit, t.slice(0, 80));
  }
  if (WARN) {
    if (unit.kind === 'body') {
      const sents = outside.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/);
      const last = sents[sents.length - 1] || '';
      if (sents.length > 1 && last.split(' ').length <= 5 && !/""/.test(last)) add('short closing sentence (a zinger?)', unit, last, true);
    }
  }
}

// ---------------------------------------------------------------- .dry files
function lintDry(rel, text) {
  const lines = text.split('\n');
  if (/qdisplay/.test(rel)) {
    lines.forEach((l, k) => { const m = /^\([^)]*\)\s*(.*)$/.exec(l.trim()); if (m) lint({file: rel, line: k + 1, kind: 'band', raw: m[1]}); });
    return;
  }
  const model = M.parseFile(text);
  let start = 0;
  for (const sec of model.sections) {
    const at = (needle) => {
      const n = String(needle).trim().slice(0, 40);
      for (let k = 0; k < sec.lines.length; k++) if (n && sec.lines[k].indexOf(n) >= 0) return start + k + 1;
      return start + 1;
    };
    for (const p of sec.props) {
      const n = M.normName(p.name);
      if (n === 'title') lint({file: rel, line: at(p.value), kind: 'title', raw: p.value});
      else if (n === 'subtitle') lint({file: rel, line: at(p.value), kind: 'subtitle', raw: p.value});
      else if (n === 'unavailablesubtitle') lint({file: rel, line: at(p.value), kind: 'locked', raw: p.value});
    }
    M.bodyText(sec).split(/\n\s*\n/).forEach((para) => { if (para.trim()) lint({file: rel, line: at(para.trim().split('\n')[0]), kind: 'body', raw: para}); });
    for (const o of sec.options) if (o.label) lint({file: rel, line: at(o.label), kind: 'label', raw: o.label});
    start += sec.lines.length;
  }
}

// ---------------------------------------------------------------- scripts and pages
function lintScript(rel, text) {
  const lines = text.split('\n');
  let inBlock = false;
  lines.forEach((line, k) => {
    let l = line;
    if (inBlock) { const e = l.indexOf('*/'); if (e < 0) return; l = l.slice(e + 2); inBlock = false; }
    l = l.replace(/\/\*[\s\S]*?\*\//g, ' ');
    if (/\/\*/.test(l)) { l = l.slice(0, l.indexOf('/*')); inBlock = true; }
    if (/^\s*\/\//.test(l)) return;
    const re = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
    let m;
    while ((m = re.exec(l))) {
      // a string may hold part of an HTML tag, finished in the next string
      const s = (m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]).replace(/\$\{[^}]*\}/g, 'X').replace(/\\(['"`])/g, '$1')
        .replace(/<[^>]*>/g, ' ').replace(/<[^>]*$/, ' ').replace(/^[^<>]*>/, ' ');
      // prose: four or more words with letters, not code, CSS or a selector
      if ((s.match(/[A-Za-z]{2,}/g) || []).length < 4 || / => |function\s*\(|^[#.][\w-]+[ ,{]|:\s*\d+px|^\s*<\w+[^>]*>\s*$/.test(s)) continue;
      lint({file: rel, line: k + 1, kind: 'script', raw: s});
    }
  });
}
function lintHtml(rel, text) {
  const body = text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, (m) => m.replace(/[^\n]/g, ' '));
  body.split('\n').forEach((l, k) => {
    const t = l.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    if ((t.match(/[A-Za-z]{2,}/g) || []).length >= 3) lint({file: rel, line: k + 1, kind: 'script', raw: t});
    const attr = /(?:title|placeholder|aria-label|alt)="([^"]{12,})"/g; let m;
    while ((m = attr.exec(l))) lint({file: rel, line: k + 1, kind: 'script', raw: m[1]});
  });
  (text.match(/<script>[\s\S]*?<\/script>/gi) || []).forEach(() => {});
}

// ---------------------------------------------------------------- run
const files = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.dry')) files.push(path.relative(repo, p));
  }
}(path.join(repo, 'source')));
['sw.js', 'sw_ui.js', 'game.js', 'history.js', 'index.html', 'editor.html', 'editor/editor.js', 'editor/names.js', 'mod_loader.js']
  .forEach((f) => { if (fs.existsSync(path.join(repo, 'out/html', f))) files.push('out/html/' + f); });
for (const rel of files) {
  if (ONLY && rel.indexOf(ONLY) < 0) continue;
  const text = fs.readFileSync(path.join(repo, rel), 'utf8');
  if (rel.endsWith('.dry')) lintDry(rel, text);
  else if (rel.endsWith('.html')) { lintHtml(rel, text); lintScript(rel, (text.match(/<script>[\s\S]*?<\/script>/gi) || []).join('\n')); }
  else lintScript(rel, text);
}

const errors = findings.filter((f) => !f.warning);
if (SUMMARY) {
  const by = {};
  findings.forEach((f) => { const k = (f.warning ? 'warning: ' : '') + f.rule; by[k] = (by[k] || 0) + 1; });
  Object.keys(by).sort((a, b) => by[b] - by[a]).forEach((k) => console.log(String(by[k]).padStart(6) + '  ' + k));
} else {
  findings.forEach((f) => console.log(f.file + ':' + f.line + '  ' + (f.warning ? 'warning: ' : '') + f.rule + '  ' + f.excerpt));
}
console.log('style lint: ' + errors.length + ' finding(s)' + (WARN ? ', ' + (findings.length - errors.length) + ' warning(s)' : ''));
process.exitCode = errors.length ? 1 : 0;
