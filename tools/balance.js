#!/usr/bin/env node
// Balance checks for Thunderous Applause: simulated players by the hundred, their results against the rules in
// tools/balance/targets.json, and the change from a baseline (tools/balance/baseline.json by default).
//
//   node tools/balance.js run [--quick|--full] [--only id,...] [--games n] [--jobs n] [--out dir] [--base file|--no-base]
//   node tools/balance.js baseline [--jobs n]        a full run, saved as the new baseline
//   node tools/balance.js compare <run dir or results.json> [--base file]
//
// A run splits each config's games into shards and plays them in parallel with tools/sim.js. Game n of a config is
// always the same game, so a quick run plays the first games of a full one, and on unchanged code it matches the
// baseline exactly. The report goes to reports/balance/<time>-<mode>/report.md, with results.json beside it.
// The exit status is 1 when a rule at level "fail" fails (or "fail-full", in a full run), or a shard crashes.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const {spawn, execSync} = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TARGETS = JSON.parse(fs.readFileSync(path.join(__dirname, 'balance', 'targets.json'), 'utf8'));
const BASELINE = path.join(__dirname, 'balance', 'baseline.json');

// ------------------------------------------------------------------ arguments
function parseArgs(argv) {
  const a = {cmd: 'run', mode: 'quick', only: null, games: 0, jobs: os.cpus().length, out: '', base: BASELINE, rest: []};
  const args = argv.slice(2);
  if (args[0] && !args[0].startsWith('--')) a.cmd = args.shift();
  for (let i = 0; i < args.length; i++) {
    const k = args[i], v = () => args[++i];
    if (k === '--quick') a.mode = 'quick';
    else if (k === '--full') a.mode = 'full';
    else if (k === '--only') a.only = v().split(',');
    else if (k === '--games') a.games = +v();
    else if (k === '--jobs') a.jobs = Math.max(1, +v());
    else if (k === '--out') a.out = v();
    else if (k === '--base') a.base = v();
    else if (k === '--no-base') a.base = '';
    else a.rest.push(k);
  }
  if (a.cmd === 'baseline') {
    // a baseline is always the whole matrix at full size, so that every later run has something to compare with
    if (a.only || a.games) { console.error('The baseline is always a full run of every config: drop --only and --games.'); process.exit(2); }
    a.mode = 'full';
  }
  return a;
}

// ------------------------------------------------------------------ the configs to run
const globRe = g => new RegExp('^' + g.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
const matches = (id, globs) => globs.some(g => globRe(g).test(id));

function selectConfigs(a) {
  let cfgs = TARGETS.matrix.map(c => Object.assign({}, c, {n: a.games || c[a.mode]})).filter(c => c.n > 0);
  if (a.only) cfgs = cfgs.filter(c => matches(c.id, a.only));
  return cfgs;
}

// ------------------------------------------------------------------ running the shards
function runShards(cfgs, a, tmp) {
  const size = TARGETS.shard || 25, tasks = [];
  for (const c of cfgs) for (let from = 0; from < c.n; from += size) tasks.push({c, from, games: Math.min(size, c.n - from)});
  // the slowest configs first, so that the pool does not end waiting on one long shard
  tasks.sort((x, y) => (y.c.episode === 1) - (x.c.episode === 1));
  const results = [], crashes = [];
  let next = 0, done = 0;
  const started = Date.now();
  return new Promise(resolve => {
    const launch = () => {
      if (next >= tasks.length) { if (done === tasks.length) resolve({results, crashes}); return; }
      const t = tasks[next++], file = path.join(tmp, t.c.id.replace(/:/g, '_') + '_' + t.from + '.json');
      const args = [path.join(ROOT, 'tools', 'sim.js'), ROOT, String(t.games), t.c.policy, String(TARGETS.seed), '--from', String(t.from), '--json', file];
      const p = spawn(process.execPath, args, {env: Object.assign({}, process.env, {EPISODE: String(t.c.episode)}), stdio: ['ignore', 'ignore', 'pipe']});
      let err = '';
      p.stderr.on('data', d => { err = (err + d).slice(-4000); });
      p.on('close', code => {
        done++;
        if (code === 0 && fs.existsSync(file)) results.push({task: t, data: JSON.parse(fs.readFileSync(file, 'utf8'))});
        else crashes.push({id: t.c.id, from: t.from, code, err: err.trim().split('\n').slice(-6).join('\n')});
        const secs = Math.round((Date.now() - started) / 1000);
        process.stderr.write('\r[' + done + '/' + tasks.length + '] ' + secs + 's  ' + t.c.id + ' games ' + t.from + '-' + (t.from + t.games - 1) + (code ? ' CRASHED' : '') + '          ');
        if (done === tasks.length) { process.stderr.write('\n'); resolve({results, crashes}); } else launch();
      });
    };
    for (let i = 0; i < Math.min(a.jobs, tasks.length); i++) launch();
    if (!tasks.length) resolve({results, crashes});
  });
}

// ------------------------------------------------------------------ statistics
const CATEGORIES = ['ending', 'route'];
// the numbers for one config: each numeric field, each ending and route as a 0/1 field, and the config's own path
function rowsToValues(rows, cfg) {
  return rows.map(r => {
    const v = {};
    for (const k in r) if (typeof r[k] === 'number' && k !== 'g') v[k] = r[k];
    for (const k of CATEGORIES) v[k + ':' + r[k]] = 1;
    if (cfg.path) v.good_own_path = r.good && r['path_' + cfg.path] ? 1 : 0;
    return v;
  });
}
function summarise(rows, cfg) {
  const vals = rowsToValues(rows, cfg), keys = new Set(), metrics = {};
  for (const v of vals) for (const k in v) keys.add(k);
  for (const k of keys) {
    let s = 0, s2 = 0;
    for (const v of vals) { const x = v[k] || 0; s += x; s2 += x * x; }
    const n = vals.length, mean = n ? s / n : 0, sd = n > 1 ? Math.sqrt(Math.max(0, (s2 - n * mean * mean) / (n - 1))) : 0;
    metrics[k] = {mean: +mean.toFixed(5), sd: +sd.toFixed(5)};
  }
  return {n: rows.length, metrics};
}
// the metrics that are a yes or no for each game, shown as a share of games
const RATES = new Set(['good', 'beaten', 'restored', 'finale', 'first_win', 'rc_chancellor_ever', 'rc_chancellor_end', 'pal_chancellor', 'war',
  'path_done', 'good_without_path', 'good_own_path', 'charges_ok', 'case_ready_seen', 'stuck']);
const isRate = (m, k) => RATES.has(k) || /^(ending:|route:|path_|led_|ours_)/.test(k);
// a 95% interval: Wilson's for a rate, the normal one for a mean
function interval(m, n, rate) {
  if (!n) return [0, 0];
  if (rate) {
    const z = 1.96, p = m.mean, d = 1 + z * z / n, c = p + z * z / (2 * n), h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
    return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)];
  }
  const h = 1.96 * m.sd / Math.sqrt(n);
  return [m.mean - h, m.mean + h];
}
// Welch's z for the difference of two means
function zScore(a, na, b, nb) {
  const d = a.mean - b.mean, se = Math.sqrt(a.sd * a.sd / na + b.sd * b.sd / nb);
  if (se === 0) return d === 0 ? 0 : (d > 0 ? Infinity : -Infinity);
  return d / se;
}

// ------------------------------------------------------------------ rules and comparison
function evaluate(summaries, cfgs, mode) {
  const out = [];
  for (const rule of TARGETS.rules) {
    for (const c of cfgs) {
      if (!matches(c.id, rule.configs)) continue;
      const s = summaries[c.id];
      if (!s) continue;
      const m = s.metrics[rule.metric] || {mean: 0, sd: 0};
      const ok = (rule.min === undefined || m.mean >= rule.min - 1e-9) && (rule.max === undefined || m.mean <= rule.max + 1e-9);
      const level = rule.level === 'fail-full' ? (mode === 'full' ? 'fail' : 'warn') : rule.level;
      out.push({rule: rule.id, why: rule.why, config: c.id, metric: rule.metric, min: rule.min, max: rule.max, n: s.n,
        value: m.mean, ci: interval(m, s.n, isRate(m, rule.metric)), result: ok ? 'pass' : level});
    }
  }
  return out;
}
// the base summary to compare a config with: the same games if the base has them, else the base's full run
function baseFor(base, id, mode, n) {
  const b = base && base.configs && base.configs[id];
  if (!b) return null;
  if (b[mode] && b[mode].n === n) return {s: b[mode], same: true};
  if (b.full) return {s: b.full, same: b.full.n === n};
  return null;
}
function compare(summaries, base, mode) {
  const out = {};
  for (const id in summaries) {
    const s = summaries[id], bb = baseFor(base, id, mode, s.n);
    if (!bb) continue;
    const rows = [], keys = new Set(Object.keys(s.metrics).concat(Object.keys(bb.s.metrics)));
    for (const k of keys) {
      const a = s.metrics[k] || {mean: 0, sd: 0}, b = bb.s.metrics[k] || {mean: 0, sd: 0};
      rows.push({k, now: a.mean, was: b.mean, z: zScore(a, s.n, b, bb.s.n)});
    }
    out[id] = {sameGames: bb.same, baseN: bb.s.n, rows};
  }
  return out;
}

// ------------------------------------------------------------------ the report
const pct = x => (100 * x).toFixed(1) + '%';
const fmt = (k, x) => (isRate(null, k) ? pct(x) : (Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(2)));
const zText = z => (!isFinite(z) ? (z > 0 ? '+∞' : '−∞') : (z >= 0 ? '+' : '−') + Math.abs(z).toFixed(1));
const flagOf = z => (Math.abs(z) >= 3 ? 'shift' : Math.abs(z) >= 2 ? 'possible' : '');

function funnel(cfg, rows) {
  const n = rows.length, count = f => rows.filter(f).length, sum = f => rows.reduce((a, r) => a + f(r), 0);
  const line = (label, k, note) => '| ' + label + ' | ' + k + ' | ' + pct(n ? k / n : 0) + ' | ' + (note || '') + ' |';
  const out = ['| Stage | Games | Share | Notes |', '|---|---|---|---|'];
  if (cfg.path === 'unmask') {
    out.push(line('the Sith Lord named', count(r => r.sith_named)));
    out.push(line('the case briefed in the Senate', count(r => r.case_briefed), 'investigations per game: ' + (n ? (sum(r => r.investigations) / n).toFixed(1) : 0)));
    out.push(line('the case was ready', count(r => r.case_ready_seen)));
    out.push(line('charges laid', count(r => r.charges_laid > 0), 'charges laid in all: ' + sum(r => r.charges_laid)));
    out.push(line('charges stuck', count(r => r.charges_ok)));
  } else {
    const f = cfg.path;
    out.push(line('the wing led the Caucus', count(r => r['led_' + f])));
    out.push(line('its road was ours', count(r => r['ours_' + f])));
    out.push(line('its road card was played', count(r => r['card_' + f] > 0), 'plays per game: ' + (n ? (sum(r => r['card_' + f]) / n).toFixed(1) : 0)));
    for (let s = 1; s <= 3; s++) {
      const tried = sum(r => r['try_' + f + s]), failed = sum(r => r['fail_' + f + s]), locked = sum(r => r['locked_' + f + s] || 0);
      const at = count(r => r['at_' + f + s]), met = count(r => r['met_' + f + s]);
      const notes = [at ? 'waited at in ' + at + ' games, its condition met in ' + met : '', locked ? 'shown locked ' + locked + ' times in ' + count(r => r['locked_' + f + s] > 0) + ' games' : '', tried ? 'tried ' + tried + ' times, failed ' + failed : ''].filter(Boolean);
      out.push(line('step ' + s + ' taken', count(r => r['road_' + f] >= s), notes.join('; ')));
    }
  }
  out.push(line('Sidious beaten', count(r => r.beaten)));
  out.push(line('a good ending', count(r => r.good)));
  out.push(line('a good ending through this path', count(r => r.good && r['path_' + cfg.path])));
  return out.join('\n');
}

function report(res) {
  const L = [], fails = res.rules.filter(r => r.result === 'fail'), warns = res.rules.filter(r => r.result === 'warn');
  const verdict = res.crashes.length || fails.length ? 'FAIL' : 'PASS';
  L.push('# Balance report: ' + verdict, '');
  L.push('- Mode: ' + res.mode + ', ' + Object.values(res.summaries).reduce((a, s) => a + s.n, 0) + ' games in ' + Object.keys(res.summaries).length +
    ' configs, ' + Math.round(res.seconds / 60 * 10) / 10 + ' minutes on ' + res.jobs + ' processes.');
  L.push('- Code: ' + res.commit + (res.dirty ? ' with uncommitted changes' : '') + '. Base: ' + (res.baseName || 'none') + '.');
  L.push('- Rules: ' + fails.length + ' failed, ' + warns.length + ' warnings, ' + res.rules.filter(r => r.result === 'pass').length + ' passed.' +
    (res.crashes.length ? ' Crashed shards: ' + res.crashes.length + '.' : ''), '');
  if (res.crashes.length) {
    L.push('## Crashed shards', '');
    for (const c of res.crashes.slice(0, 10)) L.push('- ' + c.id + ' from game ' + c.from + ' (exit ' + c.code + '):', '', '```', c.err, '```', '');
  }
  // failures in play: errors, stuck games, NaN, premises and text
  const hard = [];
  for (const id in res.details) {
    const d = res.details[id];
    for (const k in d.errors) hard.push('- ' + id + ': ' + d.errors[k] + '× script error: `' + k.slice(0, 140) + '`');
    for (const k in d.stuck) hard.push('- ' + id + ': ' + d.stuck[k] + '× stuck: ' + k);
    for (const k in d.nan) hard.push('- ' + id + ': ' + d.nan[k] + '× NaN quality `' + k + '`');
    for (const k in d.premises) hard.push('- ' + id + ': ' + d.premises[k] + '× ' + k);
  }
  L.push('## Failures in play', '', hard.length ? hard.slice(0, 40).join('\n') + (hard.length > 40 ? '\n- … and ' + (hard.length - 40) + ' more' : '') : 'None: no script errors, stuck games, NaN qualities, broken premises or broken text.', '');
  // the rules
  L.push('## Rules', '', '| Result | Rule | Config | Value (95% interval) | Target |', '|---|---|---|---|---|');
  const order = {fail: 0, warn: 1, pass: 2};
  const rules = res.rules.slice().sort((x, y) => order[x.result] - order[y.result] || x.rule.localeCompare(y.rule));
  // passing hard-failure rules are summarised in the section above, not listed one by one
  for (const r of rules) {
    if (r.result === 'pass' && /^no-(script|stuck|nan|premise|broken)/.test(r.rule)) continue;
    const target = r.min !== undefined && r.max !== undefined ? fmt(r.metric, r.min) + ' to ' + fmt(r.metric, r.max) : (r.min !== undefined ? 'at least ' + fmt(r.metric, r.min) : 'at most ' + fmt(r.metric, r.max));
    L.push('| ' + r.result.toUpperCase() + ' | ' + r.rule + ' | ' + r.config + ' | ' + fmt(r.metric, r.value) + ' (' + fmt(r.metric, r.ci[0]) + '–' + fmt(r.metric, r.ci[1]) + ', n ' + r.n + ') | ' + target + ' |');
  }
  L.push('');
  const why = {};
  for (const r of res.rules) why[r.rule] = r.why;
  L.push('<details><summary>What each rule means</summary>', '', Object.keys(why).map(k => '- **' + k + '**: ' + why[k]).join('\n'), '', '</details>', '');
  // the headline numbers, with the base beside them
  const head = TARGETS.headline;
  L.push('## Headline numbers', '', 'Each cell is this run, then the base in brackets, marked ▲ or ▼ when the change is a shift (|z| ≥ 3) and △ or ▽ when it is possible (|z| ≥ 2).', '');
  L.push('| Config | n | ' + head.join(' | ') + ' |', '|---|---|' + head.map(() => '---').join('|') + '|');
  for (const id in res.summaries) {
    const s = res.summaries[id], cmp = res.comparison[id];
    const cells = head.map(k => {
      const m = s.metrics[k] || {mean: 0};
      const c = cmp && cmp.rows.find(x => x.k === k);
      if (!c) return fmt(k, m.mean);
      const mark = Math.abs(c.z) >= 3 ? (c.z > 0 ? ' ▲' : ' ▼') : Math.abs(c.z) >= 2 ? (c.z > 0 ? ' △' : ' ▽') : '';
      return fmt(k, m.mean) + ' (' + fmt(k, c.was) + ')' + mark;
    });
    L.push('| ' + id + ' | ' + s.n + ' | ' + cells.join(' | ') + ' |');
  }
  L.push('');
  // the paths
  const routeCfgs = res.configs.filter(c => c.path && res.rows[c.id]);
  if (routeCfgs.length) {
    L.push('## Paths', '', 'How far each committed player got along its path, and where it stopped.', '');
    for (const c of routeCfgs) L.push('### ' + c.id, '', funnel(c, res.rows[c.id]), '');
  }
  // the changes from the base
  if (Object.keys(res.comparison).length) {
    let tests = 0;
    const shifts = [], possibles = [];
    for (const id in res.comparison) {
      const cmp = res.comparison[id];
      for (const r of cmp.rows) {
        tests++;
        const f = flagOf(r.z);
        if (f) (f === 'shift' ? shifts : possibles).push({id, r});
      }
    }
    const table = list => ['| Config | Metric | Now | Base | z |', '|---|---|---|---|---|']
      .concat(list.sort((x, y) => Math.abs(y.r.z) - Math.abs(x.r.z)).slice(0, 60).map(({id, r}) => '| ' + id + ' | ' + r.k + ' | ' + fmt(r.k, r.now) + ' | ' + fmt(r.k, r.was) + ' | ' + zText(r.z) + ' |')).join('\n');
    L.push('## Changes from the base', '');
    L.push(tests + ' comparisons. By chance alone, about 1 in 370 is a shift (|z| ≥ 3) and 1 in 22 is a possible change (|z| ≥ 2), so expect about ' +
      Math.round(tests / 370) + ' shifts and ' + Math.round(tests / 22) + ' possible changes even when nothing has changed.' +
      (Object.values(res.comparison).every(c => c.sameGames) ? ' Each config is compared with the base\'s run of the same games.' : ' Some configs are compared with a base that played a different number of games.'), '');
    L.push('### Shifts', '', shifts.length ? table(shifts) : 'None.', '');
    L.push('<details><summary>Possible changes (' + possibles.length + ')</summary>', '', possibles.length ? table(possibles) : 'None.', '', '</details>', '');
  }
  return L.join('\n') + '\n';
}

// ------------------------------------------------------------------ commands
function gitInfo() {
  try {
    return {commit: execSync('git rev-parse --short HEAD', {cwd: ROOT}).toString().trim(), dirty: !!execSync('git status --porcelain -- out source tools', {cwd: ROOT}).toString().trim()};
  } catch (e) { return {commit: 'unknown', dirty: false}; }
}
function loadBase(file) {
  if (!file) return null;
  if (!fs.existsSync(file)) { process.stderr.write('No base at ' + file + ': comparing with nothing.\n'); return null; }
  const p = fs.statSync(file).isDirectory() ? path.join(file, 'results.json') : file;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}
function stamp() { return new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15); }

function finish(res, a) {
  res.rules = evaluate(res.summaries, res.configs, res.mode);
  res.comparison = compare(res.summaries, res.baseData, res.mode);
  const md = report(res);
  const dir = a.out || path.join(ROOT, 'reports', 'balance', stamp() + '-' + res.mode);
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(path.join(dir, 'report.md'), md);
  const keep = Object.assign({}, res, {baseData: undefined, rows: undefined});
  keep.configs = {};
  for (const c of res.configs) keep.configs[c.id] = {[res.mode]: res.summaries[c.id]};
  fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(keep, null, 1));
  fs.writeFileSync(path.join(dir, 'rows.json'), JSON.stringify(res.rows));
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  const fails = res.rules.filter(r => r.result === 'fail');
  console.log(md.split('\n').slice(0, 6).join('\n'));
  for (const r of fails) console.log('FAIL ' + r.rule + ' ' + r.config + ': ' + fmt(r.metric, r.value));
  console.log('Report: ' + path.relative(process.cwd(), path.join(dir, 'report.md')));
  return fails.length || res.crashes.length ? 1 : 0;
}

async function run(a) {
  if (!fs.existsSync(path.join(ROOT, 'out', 'game.json'))) { console.error('out/game.json is missing: run npm run build first.'); return 2; }
  const cfgs = selectConfigs(a);
  if (!cfgs.length) { console.error('No configs match.'); return 2; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'balance-'));
  const t0 = Date.now();
  const {results, crashes} = await runShards(cfgs, a, tmp);
  fs.rmSync(tmp, {recursive: true, force: true});
  const rows = {}, details = {}, summaries = {};
  for (const c of cfgs) { rows[c.id] = []; details[c.id] = {premises: {}, errors: {}, stuck: {}, nan: {}}; }
  for (const {task, data} of results) {
    rows[task.c.id].push(...data.rows);
    for (const k of ['premises', 'errors', 'stuck', 'nan']) for (const x in data[k]) details[task.c.id][k][x] = (details[task.c.id][k][x] || 0) + data[k][x];
  }
  for (const c of cfgs) { rows[c.id].sort((x, y) => x.g - y.g); summaries[c.id] = summarise(rows[c.id], c); }
  const base = a.cmd === 'baseline' ? null : loadBase(a.base);
  const res = Object.assign({mode: a.mode, seed: TARGETS.seed, jobs: a.jobs, seconds: (Date.now() - t0) / 1000, made: new Date().toISOString(),
    configs: cfgs, summaries, details, rows, crashes, baseData: base, baseName: base ? path.relative(ROOT, a.base) + (base.commit ? ' (' + base.commit + ')' : '') : ''}, gitInfo());
  if (a.cmd === 'baseline') {
    if (crashes.length) { console.error('Shards crashed: the baseline was not written.'); for (const c of crashes) console.error(c.id, c.from, c.err); return 1; }
    const out = {about: 'Summaries of a full balance run, for tools/balance.js to compare with. Regenerate with npm run balance:baseline.',
      made: res.made, commit: res.commit, dirty: res.dirty, seed: res.seed, configs: {}};
    for (const c of cfgs) {
      out.configs[c.id] = {full: summaries[c.id]};
      if (c.quick > 0 && c.quick <= rows[c.id].length) out.configs[c.id].quick = summarise(rows[c.id].slice(0, c.quick), c);
    }
    fs.writeFileSync(BASELINE, JSON.stringify(out, null, 1) + '\n');
    console.log('Wrote ' + path.relative(process.cwd(), BASELINE));
  }
  return finish(res, a);
}

function recompare(a) {
  const src = a.rest[0];
  if (!src) { console.error('Usage: node tools/balance.js compare <run dir or results.json> [--base file]'); return 2; }
  const dir = fs.statSync(src).isDirectory() ? src : path.dirname(src);
  const res = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
  res.rows = fs.existsSync(path.join(dir, 'rows.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'rows.json'), 'utf8')) : {};
  res.configs = TARGETS.matrix.filter(c => res.summaries[c.id]);
  res.baseData = loadBase(a.base);
  res.baseName = res.baseData ? a.base + (res.baseData.commit ? ' (' + res.baseData.commit + ')' : '') : '';
  return finish(res, Object.assign({}, a, {out: a.out || path.join(dir, 'compared-' + stamp())}));
}

(async function () {
  const a = parseArgs(process.argv);
  let code;
  if (a.cmd === 'run' || a.cmd === 'baseline') code = await run(a);
  else if (a.cmd === 'compare') code = recompare(a);
  else { console.error('Unknown command ' + a.cmd + '. Use run, baseline or compare.'); code = 2; }
  process.exitCode = code;
})();
