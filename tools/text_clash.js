#!/usr/bin/env node
// Finds text that will not read true every time the player sees it.
//
// Usage: node tools/text_clash.js [repo] [--changed] [--base origin/main] [--gone] [--repeatable]
//
// Build first (npm run build). Three checks:
//   1. One-off wording ("for the first time", "in living memory", "at last" ...) in a passage that can be read more
//      than once. A passage can be read more than once when its scene is a card, or an event that has no
//      max-visits: 1 and whose view-if does not forbid a flag that the scene itself sets (in its effects, or in the SW
//      functions they call) and that, once set, stays set; a passage of either whose
//      own view-if asks for a stage (stage = 0) that its own on-arrival moves on is read once. Endings,
//      credits, the crawl, the Holocron and How to play are not checked: they are read once a game, or are
//      reference. Wording inside a [? if ... ?] is taken as handled (a visit count, a counter or a flag decides
//      it), and so is wording on the ALLOW list below.
//   2. A sentence of eight words or more that appears, word for word, in two different scenes, other than the
//      interface lines on the SHARED list.
//   3. People who may be gone. Every passage that could fire in state D of tools/render_text.js (late in the war:
//      Farr murdered, Qui-Gon killed, Valorum out of office, Antilles gone, Bonteri and Fives dead, the Security
//      Bloc folded into the Chommell Circle) is rendered, and those that still name someone or something gone are
//      listed (not the reference pages, the endings or the credits). Some of these are right ("since Farr's
//      death"), so this list is for reading: it is printed with
//      --gone and never fails the run.
// --changed limits checks 1 and 2 to the files that differ from the base (origin/main), so a rewrite done area by
// area sees only its own work; check 2 then reports a shared sentence when either of its scenes changed.
// Exit status is 1 when check 1 or 2 finds anything.
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const args = process.argv.slice(2);
const flag = (n) => { const k = args.indexOf(n); if (k < 0) return false; args.splice(k, 1); return true; };
const CHANGED = flag('--changed');
const GONE = flag('--gone');
const LIST_REPEATABLE = flag('--repeatable'); // print the scenes that can be read more than once
const kb = args.indexOf('--base'); const BASE = kb >= 0 ? args.splice(kb, 2)[1] : 'origin/main';
const repo = path.resolve(args[0] || path.join(__dirname, '..'));
const M = require(path.join(repo, 'out/html/editor/dry_model.js'));
const say = (s) => process.stdout.write(s + '\n');

// ---------------------------------------------------------------- the wording, and what is allowed
const ONE_OFF = [
  /\bfor the first time\b/i, /\bfirst[- ]ever\b/i, /\bnever before\b/i, /\bever before\b/i, /\bin living memory\b/i,
  /\bin (a|a whole|one) generation\b/i, /\bin generations\b/i, /\bin (a|one) (thousand years|century|millennium)\b/i, /\bin centuries\b/i,
  /(?<!\b(says|said|asks|answers|replies|speaks|nods) )\bat last\b/i, /\bfinally\b/i, /\b(has|have) never (been|seen|happened|done)\b/i, /\bno (chancellor|senator|one|government)( in [a-z ]+)? (has|had) ever\b/i,
  /\bunprecedented\b/i, /\bhistoric\b/i, /\bfor the last time\b/i, /\bonce and for all\b/i
];
// 'scene[.passage]': [the wording it may use, and why]
const ALLOW = {
  'ca_road_rimward.congress': ['for the first time'] // SW.roadStep moves the stage on: the passage is read once
};
// scenes read once a game, or reference text
const NOT_NARRATIVE = new Set(['ending_slides', 'game_over', 'episode_crawl', 'credits', 'library', 'root']);
// lines of the interface that are the same wherever they appear, by their first words
const SHARED = [/^our advisors can act again in/, /^we pledged the x no new/, /^our relations with the order are/, /^from now on events move month by month/];
// pages that are two versions of one page (the story mode's copy of the main page)
const SAME_PAGE = [['main', 'main_story']];

// ---------------------------------------------------------------- the files
const git = (a) => cp.execFileSync('git', a, {cwd: repo, encoding: 'utf8', maxBuffer: 1 << 28});
const files = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.scene.dry')) files.push(path.relative(repo, p));
  }
}(path.join(repo, 'source/scenes')));
let changed = null;
if (CHANGED) {
  changed = new Set();
  for (const rel of files) {
    let base = null;
    try { base = git(['show', BASE + ':' + rel]); } catch (e) { /* a new file counts as changed */ }
    if (base === null || base !== fs.readFileSync(path.join(repo, rel), 'utf8')) changed.add(rel);
  }
}
// flags that, once set to 1, stay set: assigned 1 somewhere and never assigned 0 outside the defaults
const PERMANENT = (function () {
  const one = new Set(), zero = new Set();
  const scan = (code) => {
    let m;
    const r1 = /\b([a-z_]\w*)['"]?\]?\s*=(?!=)\s*(1|true)\b/g, r0 = /\b([a-z_]\w*)['"]?\]?\s*=(?!=)\s*(0|false|''|"")(?![\w.])/g;
    while ((m = r1.exec(code))) one.add(m[1]);
    while ((m = r0.exec(code))) zero.add(m[1]);
  };
  for (const rel of files) {
    for (const sec of M.parseFile(fs.readFileSync(path.join(repo, rel), 'utf8')).sections) {
      sec.props.forEach((p) => { if (/^on(arrival|departure|display)$/.test(M.normName(p.name))) scan(p.value); });
      (M.bodyText(sec).match(/\{![\s\S]*?!\}/g) || []).forEach(scan);
    }
  }
  for (const f of ['sw.js', 'sw_ui.js', 'game.js', 'history.js']) {
    let js = '';
    try { js = fs.readFileSync(path.join(repo, 'out/html', f), 'utf8'); } catch (e) { continue; }
    scan(js.replace(/\bD\.\w+\s*=[^;]*;/g, ' ').replace(/var ZERO = \[[^\]]*\]/, ' '));
  }
  return new Set(Array.from(one).filter((q) => !zero.has(q)));
}());
// the flags each SW function sets to 1, with those of the SW functions it calls (two levels)
const FN_SETS = (function () {
  const js = (() => { try { return fs.readFileSync(path.join(repo, 'out/html/sw.js'), 'utf8'); } catch (e) { return ''; } })();
  const body = {}, parts = js.split(/\n {2}SW\.(\w+) = function/);
  for (let k = 1; k < parts.length; k += 2) body[parts[k]] = parts[k + 1];
  const own = (code) => { const set = new Set(); let m; const re = /\bQ\.([a-z_]\w*)\s*=(?!=)\s*(1|true)\b/g; while ((m = re.exec(code))) set.add(m[1]); return set; };
  const calls = (code) => { const set = new Set(); let m; const re = /\bSW\.(\w+)\(/g; while ((m = re.exec(code))) if (body[m[1]] !== undefined) set.add(m[1]); return set; };
  const out = {};
  for (const name in body) {
    const set = own(body[name]);
    for (const c of calls(body[name])) { own(body[c]).forEach((q) => set.add(q)); for (const c2 of calls(body[c])) own(body[c2]).forEach((q) => set.add(q)); }
    out[name] = set;
  }
  return out;
}());
// the flags a scene sets to 1, in its own effects and through the SW functions they call
function sceneSets(model) {
  const set = new Set();
  model.sections.forEach((sec) => {
    const code = sec.props.filter((p) => /^on(arrival|departure|display)$/.test(M.normName(p.name))).map((p) => p.value).join('\n') +
      '\n' + (M.bodyText(sec).match(/\{![\s\S]*?!\}/g) || []).join('\n');
    let m;
    const r1 = /\b([a-z_]\w*)\s*=(?!=)\s*(1|true)\b/g;
    while ((m = r1.exec(code))) set.add(m[1]);
    const r2 = /\bSW\.(\w+)\(/g;
    while ((m = r2.exec(code))) (FN_SETS[m[1]] || []).forEach((q) => set.add(q));
  });
  return set;
}
const forbids = (vi, q) => new RegExp('\\bnot\\s+' + q + '\\b|\\b' + q + '\\s*=\\s*0\\b').test(vi);
// a passage (not a whole scene, whose flags the script may set again) read once because its view-if asks for a stage
// its own on-arrival moves on
function stageOnce(sec) {
  const vi = prop(sec, 'viewif'), oa = prop(sec, 'onarrival');
  if (!vi || !oa) return false;
  let m;
  const re = /\b([a-z_]\w*)\s*=\s*(-?\d+|"[^"]*")|\bnot\s+([a-z_]\w*)/g;
  while ((m = re.exec(vi))) {
    const q = m[1] || m[3];
    if (new RegExp('\\b' + q + '\\s*(=(?!=)|\\+=|-=)').test(oa)) return true;
  }
  return false;
}
const topId = (rel) => path.basename(rel).replace(/\.scene\.dry$/, '');
const prop = (sec, n) => { const p = sec.props.find((q) => M.normName(q.name) === n); return p ? String(p.value) : null; };

// a scene that can be read once only
function oneOff(model) {
  const top = model.sections[0];
  if (!top) return true;
  if (prop(top, 'iscard') === 'true') return false;
  const mv = prop(top, 'maxvisits');
  if (mv !== null && Number(mv) === 1) return true;
  const vi = prop(top, 'viewif') || '';
  for (const q of sceneSets(model)) if (PERMANENT.has(q) && forbids(vi, q)) return true;
  return false;
}

// the text of a passage with what is inside [? if ... ?] and {! ... !} blanked out
function unconditioned(text) {
  const s = String(text);
  let out = '', depth = 0;
  for (let k = 0; k < s.length; k++) {
    const two = s.substr(k, 2);
    if (two === '{!') { const e = s.indexOf('!}', k + 2); k = e < 0 ? s.length : e + 1; out += ' '; continue; }
    if (two === '[?') { depth++; k++; out += ' '; continue; }
    if (two === '?]' && depth) { depth--; k++; out += ' '; continue; }
    out += depth ? ' ' : s[k];
  }
  return out;
}

// sentences of a passage, markup removed; conditional blocks and insertions break or stand in for words
function sentences(text) {
  const s = String(text).replace(/\{![\s\S]*?!\}/g, '\n').replace(/\[\?\s*if[^:]*:/g, '\n').replace(/\?\]/g, '\n')
    .replace(/\[\+[^+]*\+\]/g, 'X').replace(/<[^>]+>/g, ' ').replace(/\*\*|\*/g, '').replace(/^=.*$/gm, '\n');
  return s.split(/(?<=[.!?]["”’']?)\s+|\n+/).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
const normSentence = (t) => t.toLowerCase().replace(/[“”"’‘']/g, "'").replace(/[^\w' ]+/g, ' ').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- checks 1 and 2
const failures = [];
const seen = new Map();
let repeatable = 0;
for (const rel of files) {
  const model = M.parseFile(fs.readFileSync(path.join(repo, rel), 'utf8'));
  const top = topId(rel);
  const mine = !changed || changed.has(rel);
  const repeats = !NOT_NARRATIVE.has(top) && !oneOff(model);
  if (repeats) repeatable++;
  if (repeats && LIST_REPEATABLE) console.log('repeatable: ' + rel);
  for (const sec of model.sections) {
    const id = sec.id ? top + '.' + sec.id : top;
    const body = M.bodyText(sec);
    if (repeats && mine && !(sec.id && stageOnce(sec))) {
      const plain = unconditioned(body);
      for (const re of ONE_OFF) {
        const m = re.exec(plain);
        if (!m) continue;
        const ok = (ALLOW[id] || ALLOW[top] || []).some((w) => m[0].toLowerCase() === w.toLowerCase());
        if (!ok) failures.push(rel + ' @' + (sec.id || '(top)') + ': "' + m[0] + '" in text that can be read more than once: …' +
          plain.slice(Math.max(0, m.index - 60), m.index + 50).replace(/\s+/g, ' ').trim() + '…');
      }
    }
    for (const t of sentences(body)) {
      const n = normSentence(t);
      if (n.split(' ').length < 8 || SHARED.some((re) => re.test(n))) continue;
      const e = seen.get(n) || {text: t, where: new Map()};
      if (!e.where.has(top)) e.where.set(top, rel);
      seen.set(n, e);
    }
  }
}
for (const [, e] of seen) {
  if (e.where.size < 2) continue;
  const tops = Array.from(e.where.keys());
  if (SAME_PAGE.some((pair) => tops.every((t) => pair.indexOf(t) >= 0))) continue;
  const rels = Array.from(e.where.values());
  if (changed && !rels.some((r) => changed.has(r))) continue;
  failures.push('shared by ' + Array.from(e.where.keys()).join(', ') + ': "' + e.text.slice(0, 140) + '"');
}

// ---------------------------------------------------------------- check 3, in state D
const GONE_NAMES = [
  [/\bFarr\b/, 'Farr (murdered)'], [/\bQui-Gon\b/, 'Qui-Gon (killed)'],
  [/\bChancellor Valorum\b|\bValorum's (government|Chancellery|office)\b/, 'Valorum as Chancellor (out of office)'],
  [/\bAntilles\b/, 'Antilles (gone)'], [/\bBonteri\b/, 'Bonteri (dead)'], [/\bFives\b/, 'Fives (dead)'],
  [/\bSecurity Bloc\b/, 'the Security Bloc (folded into the Chommell Circle)']
];
function goneCheck(done) {
  globalThis.window = undefined;
  const SW = require(path.join(repo, 'out/html/sw.js')); globalThis.SW = SW;
  require(path.join(repo, 'out/html/sw_ui.js'));
  const E = require(path.join(repo, 'node_modules/dendrynexus/lib/engine.js'));
  const {STATE_D} = require(path.join(repo, 'tools/render_text.js'));
  const quiet = console.log; console.log = () => {};
  function UI() {}
  E.UserInterface.makeParentOf(UI);
  let seed = 1;
  Math.random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  SW.rnd = () => 0.5;
  const flat = (c) => Array.isArray(c) ? c.map(flat).join(' ') : (typeof c === 'string' ? c : (c && c.content !== undefined ? flat(c.content) : ''));
  const tops = new Set(files.map(topId).filter((t) => !NOT_NARRATIVE.has(t)));
  const listed = [];
  E.convertJSONToGame(fs.readFileSync(path.join(repo, 'out/game.json'), 'utf8'), (err, G) => {
    if (err) throw err;
    for (const id of Object.keys(G.scenes).filter((x) => tops.has(x.split('.')[0])).sort()) {
      const top = id.split('.')[0];
      seed = 1 + id.length * 7919;
      const eng = new E.DendryEngine(new UI(), G); eng.beginGame([5]);
      const Q = eng.state.qualities;
      SW.newGame(Q, 0); Q.started = 1; Q.time = 40; Q.months_per_turn = 3;
      STATE_D(SW, Q); SW.everyVisit(Q);
      const fires = (sc) => { try { return !sc.viewIf || !!sc.viewIf.call(eng, eng.state, Q); } catch (e) { return true; } };
      if (!fires(G.scenes[top]) || (id !== top && !fires(G.scenes[id]))) continue;
      let text = '';
      try {
        if (id !== top) eng.goToScene(top);
        const prior = eng.state.currentContent || [], before = prior.length, first = prior[0];
        eng.goToScene(id);
        const all = eng.state.currentContent || [];
        text = flat(before && all[0] === first && all.length >= before ? all.slice(before) : all);
        text += ' ' + (eng.getCurrentChoices() || []).map((c) => flat(c.title) + ' ' + flat(c.subtitle || '')).join(' ');
      } catch (e) { continue; }
      const names = GONE_NAMES.filter(([re]) => re.test(text)).map(([, w]) => w);
      if (names.length) listed.push(id + ': ' + names.join('; '));
    }
    console.log = quiet;
    done(listed);
  });
}

// ---------------------------------------------------------------- report
say('text clash: ' + repeatable + ' of ' + files.length + ' scenes can be read more than once' + (changed ? '; checking the ' + changed.size + ' changed files' : ''));
failures.forEach((f) => say('  ' + f.slice(0, 300)));
goneCheck((listed) => {
  if (GONE) {
    say('\nIn state D, passages that could fire and still name someone or something gone (' + listed.length + '), to read:');
    listed.forEach((l) => say('  ' + l));
  } else say('state D: ' + listed.length + ' passages name someone or something gone (list them with --gone)');
  say('text clash: ' + (failures.length ? failures.length + ' problem(s)' : 'none'));
  process.exitCode = failures.length ? 1 : 0;
});
