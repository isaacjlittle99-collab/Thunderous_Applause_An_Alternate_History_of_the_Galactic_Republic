// Scenario checks: crafted states and short real playthroughs that check the rules do what the
// How to play and the Holocron say they do. Covers the wings' ideas, the three episodes (with the
// set history the later two start from), the epilogues and old saves, with a short regression set
// for the politics between blocs, Coruscant's government and Palpatine's circle, and the Caucus's leaders.
// Usage: node tools/scenarios.js [repo]   (build first: npm run build). Exits 1 if any check fails.
const fs = require('fs');
const path = require('path');
const repo = path.resolve(process.argv[2] || path.join(__dirname, '..'));
globalThis.window = undefined;
const SW = require(path.join(repo, 'out/html/sw.js')); globalThis.SW = SW;
require(path.join(repo, 'out/html/sw_ui.js'));
require(path.join(repo, 'out/html/history.js'));
const STATES_FILE = path.join(repo, 'out/html/history_states.js');
if (fs.existsSync(STATES_FILE)) require(STATES_FILE);
const E = require(path.join(repo, 'node_modules/dendrynexus/lib/engine.js'));
const json = fs.readFileSync(path.join(repo, 'out/game.json'), 'utf8');

const engineErrors = [];
console.log = function () { const s = Array.from(arguments).map(String).join(' '); if (/^Error|TypeError|ReferenceError/.test(s)) engineErrors.push(s.slice(0, 200)); };
let fails = 0, n = 0;
const out = (...a) => process.stdout.write(a.join(' ') + '\n');
const expect = (label, got, want) => {
  n++; const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++;
  out((ok ? 'PASS ' : 'FAIL ') + label + ' -> ' + JSON.stringify(got) + (ok ? '' : ' (wanted ' + JSON.stringify(want) + ')'));
};
const section = t => out('\n# ' + t);
function UI() {} E.UserInterface.makeParentOf(UI);
const flatEl = el => Array.isArray(el) ? el.map(flatEl).join('') : (typeof el === 'string' ? el : (el && el.content !== undefined ? flatEl(el.content) : ''));
const text = eng => (eng.state.currentContent || []).map(p => flatEl(p).replace(/<[^>]+>/g, '').trim()).join(' ').replace(/\s+/g, ' ');
const bad = t => /undefined|NaN|\[object|\[\+|\+\]/.test(t);
const r1 = x => Math.round(10 * x) / 10;
const nanIn = Q => Object.keys(Q).filter(k => typeof Q[k] === 'number' && !isFinite(Q[k]));
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const seeded = s => { Math.random = mulberry(s); SW.rnd = () => Math.random(); };
const fixed = () => { SW.rnd = () => 0.1; Math.random = () => 0.5; };
let GAME;

// a game already under way in 24 BBY, for checks on crafted states
function fresh(setup) {
  const eng = new E.DendryEngine(new UI(), GAME); eng.beginGame([5]);
  const Q = eng.state.qualities; SW.newGame(Q, 0); Q.started = 1; Q.time = 20; Q.months_per_turn = 3; Q.elections_held = 1;
  Q.bby = 24; Q.month = 1; SW.updateDate(Q); Q.capital = 5; Q.next_election_date = Q.date + 30;
  for (const x of SW.CONGRESS_BLOCS) Q[x + '_congress_due'] = Q.date + 100;
  Q.rc_congress_elections = Q.elections_held;
  if (setup) setup(Q);
  SW.everyVisit(Q);
  return {eng, Q};
}
const viewable = (eng, id) => { const sc = GAME.scenes[id]; return sc.viewIf ? !!sc.viewIf.call(eng, eng.state, eng.state.qualities) : true; };
const chooseable = (eng, id) => { const sc = GAME.scenes[id]; return sc.chooseIf ? !!sc.chooseIf.call(eng, eng.state, eng.state.qualities) : true; };
const choiceIds = eng => (eng.getCurrentChoices() || []).map(c => c.id);
function chooseId(eng, re) {
  const cs = eng.getCurrentChoices() || [];
  for (let i = 0; i < cs.length; i++) if (re.test(cs[i].id) && cs[i].canChoose !== false) { eng.choose(i); return true; }
  return false;
}
// a new game from the title menu, as a player would start it
function fromMenu(epId, seed) {
  const eng = new E.DendryEngine(new UI(), GAME); eng.achieve = () => {}; eng._loadAchievements = () => {};
  eng.beginGame([seed || 11]);
  chooseId(eng, /(^|\.)new_game$/);
  const menu = choiceIds(eng);
  chooseId(eng, new RegExp('(^|\\.)' + epId + '$'));
  return {eng, menu};
}
// plays on passively for a number of steps (the history's own way through the choices)
function playOn(eng, steps, rnd) {
  let Q = eng.state.qualities;
  for (let s = 0; s < steps && !eng.isGameOver(); s++) {
    const sc = eng.getCurrentScene();
    if (sc.isHand) {
      const hand = eng.state.currentHands[eng.state.sceneId] || [];
      const decks = (eng.getCurrentChoices() || []).filter(c => GAME.scenes[c.id].isDeck && c.canChoose);
      if (hand.length < sc.maxCards && decks.length) { const r = eng.drawCard(decks[0].id); if (r && r.id) continue; }
      if (hand.length) { eng.playCard(hand[0].id); continue; }
      return 'empty hand at ' + eng.state.sceneId;
    }
    const cs = (eng.getCurrentChoices() || []).map((c, i) => ({c, i})).filter(x => x.c.canChoose && x.c.id !== 'easy_discard' && x.c.id !== 'go_back');
    if (!cs.length) return 'no choices at ' + eng.state.sceneId;
    eng.choose(SW.historyPick(cs, rnd).i);
    Q = eng.state.qualities;
  }
  return '';
}

E.convertJSONToGame(json, (err, G) => {
  if (err) { out('could not load the game: ' + err); process.exit(1); }
  GAME = G;
  fixed();

  // ------------------------------------------------------------------ ideas
  section('Ideas: pools and feeds');
  {
    const {Q} = fresh(Q => { Q.war_weariness = 50; Q.debt = 24; Q.adv_organa = 0; });
    for (const id of SW.IDEA_IDS) expect('a new game starts ' + id + ' unheard, its pool empty', [SW.ideaStage(Q, id), Q['idea_' + id + '_pool']], [0, 0]);
    Q.pacifist_strength = 25; Q.faith = 60;   // after setup, which renormalises the wings
    SW.ideasTick(Q, 1);
    expect('the Recovery Plan grows by weariness/4 + (debt-8)/2.5 at a quarter wing', r1(Q.idea_recovery_pool), 18.9);
    Q.bacta_crises = (Q.bacta_crises || 0) + 1; SW.ideasTick(Q, 1);
    expect('a new crisis adds 25 more', r1(Q.idea_recovery_pool), r1(18.9 * 2 + 25));
    Q.faith = 40; const before = Q.idea_recovery_pool; SW.ideasTick(Q, 1);
    expect('and lost faith (60-faith)/4 more', r1(Q.idea_recovery_pool - before), r1(18.9 + 5));
    const g = fresh(Q => { Q.war_weariness = 50; Q.debt = 24; Q.adv_organa = 0; }).Q;
    g.pacifist_strength = 60; g.faith = 60; SW.ideasTick(g, 1);
    expect('a big wing pushes its idea harder (weight capped at 1.6)', r1(g.idea_recovery_pool), r1(18.9 * 1.6));
    const h = fresh(Q => { Q.war_weariness = 50; Q.debt = 24; Q.adv_organa = 0; }).Q;
    h.pacifist_strength = 1; h.faith = 60; SW.ideasTick(h, 1);
    expect('a small wing still carries it (weight floored at 0.4)', r1(h.idea_recovery_pool), r1(18.9 * 0.4));
    const s = fresh(Q => { Q.hawks_split = 1; Q.fear = 80; Q.war = 1; }).Q;
    SW.ideasTick(s, 1);
    expect('an idea does not grow while its wing is out of the Caucus', s.idea_warboard_pool, 0);
  }

  section('Ideas: heard at 100, ripe at 200, and the event');
  {
    const zero = Q => { Q.war_weariness = 0; Q.debt = 0; Q.faith = 70; Q.adv_organa = 0; for (const id of SW.IDEA_IDS) Q['idea_' + id + '_pool'] = 0; Q.rim_hardship = 0; Q.fear = 0; Q.corruption = 0; Q.evidence_public = 0; Q.mil_invest = 0; Q.war_balance = 0; };
    const {eng, Q} = fresh(Q => { zero(Q); Q.idea_recovery_pool = 99.9; });
    SW.ideasTick(Q, 1); SW.everyVisit(Q);
    expect('below 100 nobody has heard of it', [Q.idea_news_ready, Q.idea_news_ok, viewable(eng, 'rec_idea_shapes')], [0, 0, false]);
    Q.idea_recovery_pool = 100; SW.ideasTick(Q, 1); SW.everyVisit(Q);
    expect('at 100 the news is ready and the event can fire', [Q.idea_news_ready, Q.idea_news, Q.idea_news_ok, viewable(eng, 'rec_idea_shapes')], [1, 'recovery', 1, true]);
    Q.capital = 3; Q.rad_pacifist = 20;
    eng.goToScene('rec_idea_shapes');
    const t = text(eng);
    expect('the event names the idea and its committee', [/Recovery Plan/.test(t), /Finance/.test(t), bad(t)], [true, true, false]);
    expect('hearing it makes it stage 1 and clears the news', [SW.ideaStage(Q, 'recovery'), Q.idea_news_ready], [1, 0]);
    expect('the event offers champion and let it grow', choiceIds(eng).filter(x => /champion|let_grow/.test(x)).length, 2);
    chooseId(eng, /\.champion$/);
    expect('championing costs 1 capital, adds 40 and calms its wing by 4', [Q.capital, r1(Q.idea_recovery_pool), Q.rad_pacifist], [2, 140, 16]);
    Q.capital = 0; eng.goToScene('rec_idea_shapes.champion');
    expect('championing needs capital', chooseable(eng, 'rec_idea_shapes.champion'), false);
    Q.idea_recovery_pool = 199.9; SW.ideasTick(Q, 1);
    expect('below 200 it is still taking shape', SW.ideaStage(Q, 'recovery'), 1);
    Q.idea_recovery_pool = 200; SW.ideasTick(Q, 1);
    expect('at 200 it is ripe', SW.ideaStage(Q, 'recovery'), 2);
    const r = fresh(Q => { zero(Q); Q.idea_devbank_pool = 230; Q.idea_news_ready = 1; Q.idea_news = 'devbank'; });
    SW.ideaHeard(r.Q);
    expect('an idea heard late, already past 200, is ripe at once', SW.ideaStage(r.Q, 'devbank'), 2);
  }

  section('Ideas: the news waits for a wing that is gone');
  {
    const {eng, Q} = fresh(Q => { Q.idea_news_ready = 1; Q.idea_news = 'warboard'; Q.idea_warboard_pool = 120; Q.hawks_split = 1; });
    expect('no event for a wing that has split away', [Q.idea_news_ok, viewable(eng, 'rec_idea_shapes')], [0, false]);
    SW.ideasTick(Q, 1);
    expect('the tick clears its news', Q.idea_news_ready, 0);
  }

  section('Ideas: the committee cards and the floor');
  {
    const {eng, Q} = fresh(Q => { Q.idea_opensenate_stage = 2; Q.idea_opensenate_pool = 210; Q.chair_judiciary = 'rc'; Q.capital = 3; });
    expect('a ripe idea is offered on its card while we hold the chair', [Q.idea_opensenate_ok, Q.idea_opensenate_floor, viewable(eng, 'sa_judiciary.idea_opensenate')], [1, 0, true]);
    Q.capital = 0;
    expect('the card vote needs capital', chooseable(eng, 'sa_judiciary.idea_opensenate'), false);
    Q.idea_opensenate_stage = 1; SW.everyVisit(Q);
    expect('an idea still taking shape is not offered', [Q.idea_opensenate_ok, viewable(eng, 'sa_judiciary.idea_opensenate')], [0, false]);
    Q.idea_opensenate_stage = 2; Q.chair_judiciary = 'mod'; Q.idea_timer = 0; Q.capital = 3; SW.everyVisit(Q);
    const caId = 'ca_idea';
    expect('without the chair it goes to the floor card', [Q.idea_opensenate_floor, Q.ideas_floor, viewable(eng, caId)], [1, 1, true]);
    expect('the floor card offers only the ready idea', [viewable(eng, caId + '.floor_opensenate'), viewable(eng, caId + '.floor_recovery')], [true, false]);
    expect('and names it', Q.ideas_floor_html, 'the Open Senate Act');
    Q.capital = 1;
    expect('a floor bill needs 2 capital', chooseable(eng, caId + '.floor_opensenate'), false);
    Q.idea_timer = 2; SW.everyVisit(Q);
    expect('the floor card rests after use', viewable(eng, caId), false);
    const w = fresh(Q => { Q.idea_warboard_stage = 2; Q.idea_warboard_pool = 210; Q.war = 0; Q.chair_security = 'rc'; });
    expect('the War Production Board waits for a war', [w.Q.idea_warboard_ok, /ready, in wartime/.test(w.Q.ideas_html)], [0, true]);
    w.Q.war = 1; SW.everyVisit(w.Q);
    expect('in wartime it is offered', [w.Q.idea_warboard_ok, viewable(w.eng, 'sa_security.idea_warboard')], [1, true]);
  }

  section('Ideas: the vote');
  {
    const vote = SW.vote;
    SW.vote = function () { return 60; };
    const a = fresh(Q => { Q.idea_opensenate_stage = 2; Q.capital = 5; Q.corruption = 50; Q.faith = 50; Q.rad_inst = 20; Q.ideas_enacted = 0; }).Q;
    SW.ideaVote(a, 'opensenate');
    expect('a card vote costs 1 capital', a.capital, 4);
    expect('passing makes it law, with its effects and a calmer wing', [SW.ideaStage(a, 'opensenate'), a.ideas_enacted, a.open_senate, r1(a.corruption), r1(a.faith), a.rad_inst], [3, 1, 1, 42, 54, 15]);
    expect('a law grows no more', [SW.ideaLive(a, 'opensenate'), SW.ideaReady(a, 'opensenate')], [false, false]);
    const b = fresh(Q => { Q.idea_recovery_stage = 2; Q.capital = 5; }).Q;
    SW.ideaVote(b, 'recovery', 1);
    expect('a floor bill costs 2 capital and is counted', [b.capital, b.idea_floor_bills], [3, 1]);
    SW.vote = function () { return 40; };
    const c = fresh(Q => { Q.idea_devbank_stage = 2; Q.idea_devbank_pool = 260; Q.capital = 5; Q.rad_rimward = 20; }).Q;
    SW.ideaVote(c, 'devbank');
    expect('failing sends it back to stage 1 at 140, and its wing grows restless', [SW.ideaStage(c, 'devbank'), c.idea_devbank_pool, c.rad_rimward, c.idea_devbank_votes], [1, 140, 23, 1]);
    SW.vote = vote;
    // the stance the vote is cast with: a following of +0.07 off the floor, +0.03 on it, never for the Chancellor's bloc or the Separatists
    const d = fresh().Q; let seen = null;
    SW.vote = function (Q, st) { seen = st; return 60; };
    SW.ideaVote(d, 'warboard');
    const base = SW.stance(d, SW.IDEAS.warboard.stance, SW.IDEAS.warboard.reform);
    expect('the idea carries a following, but not the Chancellor\'s bloc', [r1(100 * (seen.mod - base.mod)) / 100, seen.pal === base.pal], [0.07, true]);
    SW.vote = vote;
  }

  section('Ideas: the Open Senate Act and the Development Bank');
  {
    const q = fresh(Q => { Q.corruption = 90; Q.grand_plan = 60; Q.integrity_office = 0; Q.hunt_frozen = 0; Q.open_senate = 0; }).Q;
    SW.vote(q, {pal: 1}, 0, ['powers']);
    expect('a corrupt Senate sells votes on the Chancellor\'s powers', SW._notes.indexOf('bought votes') >= 0, true);
    q.open_senate = 1; SW.vote(q, {pal: 1}, 0, ['powers']);
    expect('after the Open Senate Act it cannot', SW._notes.indexOf('bought votes') >= 0, false);
    const b = fresh(Q => { Q.rim_hardship = 50; Q.outer_sep = 40; Q.midrim_sep = 30; }).Q;
    SW.IDEAS.devbank.apply(b);
    expect('the Bank lends for twelve quarters', [b.devbank, b.devbank_left], [1, 12]);
    const h0 = b.rim_hardship, o0 = b.outer_sep, m0 = b.midrim_sep;
    SW.ideasTick(b, 1);
    expect('each quarter: hardship -1, Outer Rim separatism -0.6, Mid Rim -0.3', [b.devbank_left, r1(h0 - b.rim_hardship), r1(o0 - b.outer_sep), r1(m0 - b.midrim_sep)], [11, 1, 0.6, 0.3]);
    b.devbank_left = 0; const h1 = b.rim_hardship; SW.ideasTick(b, 1);
    expect('and then stops', r1(h1 - b.rim_hardship), 0);
  }

  // ------------------------------------------------------------------ episodes
  section('Episodes: the menu and The Phantom Menace');
  {
    expect('the episodes start in 33, 24 and 20 BBY', [1, 2, 3].map(e => [SW.EPISODES[e].date, SW.EPISODES[e].bby]), [[0, 33], [108, 24], [156, 20]]);
    const {eng, menu} = fromMenu('ep_tpm');
    expect('the new-game menu offers the three episodes', menu.filter(x => /ep_(tpm|aotc|rots)$/.test(x)).length, 3);
    expect('no difficulties are left on the menu', menu.filter(x => /diff_/.test(x)).length, 0);
    const Q = eng.state.qualities;
    expect('The Phantom Menace begins in 33 BBY as episode 1', [Q.episode, Q.date, Q.history_pending], [1, 0, 0]);
    expect('undo is allowed', viewable(eng, 'easy_discard'), true);
  }

  const later = {}, starts = {};
  expect('the build saved both histories, from one seed', [!!(SW.HISTORY_STATES && SW.HISTORY_STATES[2] && SW.HISTORY_STATES[3]), SW.HISTORY_STATES && SW.HISTORY_STATES[2].seed === SW.HISTORY_STATES[3].seed], [true, true]);
  for (const [ep, id] of [[2, 'ep_aotc'], [3, 'ep_rots']]) {
    section('Episodes: ' + SW.EPISODES[ep].name);
    seeded(100 + ep);
    const {eng} = fromMenu(id, 40 + ep);
    let Q = eng.state.qualities;
    expect('choosing it waits for history', [eng.state.sceneId, Q.history_pending, Q.episode], ['root.history_wait', ep, ep]);
    const t0 = Date.now();
    const res = SW.historyHandoff(eng);
    Q = eng.state.qualities;
    expect('the game continues at the crawl at once, from the set history', [res.ok, eng.state.sceneId, Date.now() - t0 < 1000], [true, 'episode_crawl', true]);
    expect('as episode ' + ep + ', from ' + SW.EPISODES[ep].bby + ' BBY', [Q.episode, Q.date, Q.history_pending, Q.in_history], [ep, SW.EPISODES[ep].date, 0, 0]);
    expect('the history meets every check of docs/HISTORY.md', SW.historyMissing(Q, ep, eng.state.visits), []);
    expect('capital is capped at ' + (ep === 2 ? 4 : 3), Q.capital <= (ep === 2 ? 4 : 3), true);
    const t = text(eng);
    expect('the crawl names the episode and reads cleanly', [t.indexOf(SW.EPISODES[ep].name.toUpperCase()) >= 0, /The Ruusan Caucus holds \d+%/.test(t), /Bail Organa of the Institutionalists/.test(t), bad(t)], [true, true, true, false]);
    expect(ep === 3 ? 'no undo in Revenge of the Sith' : 'undo is allowed', viewable(eng, 'easy_discard'), ep !== 3);
    expect('the Holocron has The years before', viewable(eng, 'library.lib_years_before'), true);
    starts[ep] = {qualities: JSON.stringify(Q), visits: JSON.stringify(eng.state.visits), dice: JSON.stringify(eng.random.getState())};
    chooseId(eng, /take_seat$/);
    const d0 = Q.date, why = playOn(eng, 250, mulberry(ep));
    Q = eng.state.qualities;
    expect('play goes on from there without trouble', [why, Q.date > d0, nanIn(Q)], ['', true, []]);
    later[ep] = Q;
    fixed();
  }

  section('Episodes: one history, every game');
  {
    for (const [ep, id] of [[2, 'ep_aotc'], [3, 'ep_rots']]) {
      seeded(200 + ep);
      const {eng} = fromMenu(id, 90 + ep);
      SW.historyHandoff(eng);
      expect(SW.EPISODES[ep].name + ': another game starts from the same Senate and the same past', [JSON.stringify(eng.state.qualities) === starts[ep].qualities, JSON.stringify(eng.state.visits) === starts[ep].visits], [true, true]);
      expect('with dice of its own', JSON.stringify(eng.random.getState()) !== starts[ep].dice, true);
      fixed();
    }
    const q2 = SW.HISTORY_STATES[2].state.qualities, q3 = SW.HISTORY_STATES[3].state.qualities;
    expect('Revenge of the Sith\'s past is Attack of the Clones\'', [q3.chancellor_since === q2.chancellor_since, q3.valorum_fell_date === q2.valorum_fell_date, q3.padme_senator === q2.padme_senator], [true, true, true]);
    // the record the player reads is the list the build checked
    const lines = ep => SW.HISTORY_CANON[ep].filter(c => c.line);
    const rec3 = SW.historyRecordHtml({episode: 3});
    expect('The years before lists every beat of the timeline', [(SW.historyRecordHtml({episode: 2}).match(/<li>/g) || []).length, (rec3.match(/<li>/g) || []).length, lines(3).every(c => rec3.indexOf(c.line.replace(/'/g, '\'')) >= 0)], [lines(2).length, lines(3).length, true]);
    expect('and is not offered in The Phantom Menace', [SW.historyRecordHtml({episode: 1}), viewable(fromMenu('ep_tpm').eng, 'library.lib_years_before')], ['', false]);
    // a history that strays fails the checks: here, 19 BBY arriving early
    const stray = JSON.parse(JSON.stringify(q3)); stray.temple_bombing_seen = 1; stray.farr_dead = 0;
    expect('a history that strays is caught', SW.historyMissing(stray, 3, SW.HISTORY_STATES[3].state.visits).filter(m => /19 BBY|Farr/.test(m)).length, 2);
    // the pins act only while the history plays
    const play = {in_history: 0}, hist = {in_history: 1};
    expect('SW.historyFix: unchanged in play, canon in the history', [SW.historyFix(play, 'mca_vote', 62), SW.historyFix(hist, 'mca_vote', 62), SW.historyFix(hist, 'tl_vote', 30), SW.historyFix(hist, 'tl_vote', 80), SW.historyFix(hist, 'chancellor', 'mod'), SW.historyFix(hist, 'no_such_pin', 7)], [62, 45, 55, 80, 'pal', 7]);
    // the build is reproducible: the same game gives the same file
    const tmp = path.join(require('os').tmpdir(), 'history_states_check_' + process.pid + '.js');
    require('child_process').execFileSync(process.execPath, [path.join(repo, 'tools/build_history.js'), '--quiet', '--out', tmp], {cwd: repo});
    expect('build_history writes the same file twice', fs.readFileSync(tmp, 'utf8') === fs.readFileSync(STATES_FILE, 'utf8'), true);
    fs.unlinkSync(tmp);
  }

  section('Episodes: without the saved history');
  {
    const saved = SW.HISTORY_STATES;
    SW.HISTORY_STATES = undefined;
    const fb = fromMenu('ep_rots', 13);
    const r = SW.historyHandoff(fb.eng);
    SW.HISTORY_STATES = saved;
    const Q = fb.eng.state.qualities;
    expect('the game begins at the beginning', [r.ok, fb.eng.state.sceneId, Q.episode, Q.history_failed, Q.history_pending, Q.date], [false, 'root.setup', 1, 3, 0, 0]);
  }

  section('Episodes: the crawl\'s words');
  {
    const a = fresh(Q => { Q.episode = 2; Q.chancellor_bloc = 'pal'; Q.chancellor = 'Palpatine'; Q.chancellor_since = Q.date - 96; }).Q;
    const h = SW.crawlHtml(a).replace(/<[^>]+>/g, ' ');
    expect('Attack of the Clones: his years in office, his term nearly over, the rumoured army', [/for eight years, and his second term is nearly over/.test(h), /There are rumours/.test(h), / in opposition/.test(h), bad(h)], [true, true, true, false]);
    const b = fresh(Q => { Q.episode = 3; Q.war = 1; Q.war_began = Q.date - 24; Q.war_balance = 2; Q.chancellor_bloc = 'pal'; Q.chancellor = 'Palpatine'; Q.emergency_powers = 5; }).Q;
    const k = SW.crawlHtml(b).replace(/<[^>]+>/g, ' ');
    expect('Revenge of the Sith: the war\'s years, how it goes, his powers', [/raged for two years/.test(k), /gaining ground/.test(k), /long past the end of his term/.test(k), /five emergency powers/.test(k), bad(k)], [true, true, true, true, false]);
    b.war_balance = 0.5;
    expect('a war at a standstill holds the line', /holding the line, no more/.test(SW.crawlHtml(b)), true);
  }

  // ------------------------------------------------------------------ epilogues and achievements
  section('Epilogues');
  {
    const shape = setup => SW.epilogueShape(fresh(Q => { Q.ending = 'endures'; Q.govt_fell_now = 0; Q.coalition_dissent = 0; setup(Q); }).Q);
    expect('a Caucus majority', shape(Q => { Q.rc_r = 55; }), 'dominant');
    expect('a small Caucus, little faith, strong edges', shape(Q => { Q.rc_r = 15; Q.faith = 30; if (Q.parties.indexOf('rfc') < 0) Q.parties.push('rfc'); Q.rfc_r = 35; }), 'unstable');
    expect('a working coalition, faith, and his bloc a rump', shape(Q => { Q.rc_r = 30; Q.faith = 60; Q.govt_blocs = ['rc', 'mod']; if (Q.parties.indexOf('pal') < 0) Q.parties.push('pal'); Q.pal_r = 10; }), 'blocs');
    expect('or his bloc large but in opposition', shape(Q => { Q.rc_r = 30; Q.faith = 60; Q.govt_blocs = ['rc', 'mod']; if (Q.parties.indexOf('pal') < 0) Q.parties.push('pal'); Q.pal_r = 25; }), 'blocs');
    expect('a government of one is not a Senate of blocs', shape(Q => { Q.rc_r = 30; Q.faith = 60; Q.govt_blocs = ['rc']; }), 'weak');
    expect('a coalition in turmoil is weak', shape(Q => { Q.rc_r = 30; Q.faith = 60; Q.govt_blocs = ['rc', 'mod']; Q.coalition_dissent = 6; }), 'weak');
    expect('no epilogue for an ending where the Republic falls', SW.epilogueShape(fresh(Q => { Q.ending = 'empire'; Q.rc_r = 55; }).Q), '');
  }

  section('The ending slides: epilogues and the episode achievements');
  {
    const end = (ep, ending, setup) => {
      const {eng, Q} = fresh(Q => { Q.episode = ep; Q.ending = ending; Q.ending_title = SW.ENDING_TITLES[ending]; Q.game_ending = 1; if (setup) setup(Q); });
      const got = []; eng.achieve = a => got.push(a);
      eng.goToScene('ending_slides');
      return {got, t: text(eng), Q};
    };
    const a = end(2, 'endures', Q => { Q.rc_r = 55; });
    expect('a good ending in Attack of the Clones earns its achievement', [a.got.indexOf('episode_aotc') >= 0, a.got.indexOf('episode_rots') >= 0], [true, false]);
    expect('and its slide carries the epilogue', [a.Q.epilogue_shape, a.t.indexOf(SW.EPILOGUE_TITLES.dominant) >= 0, bad(a.t)], ['dominant', true, false]);
    const b = end(3, 'reborn');
    expect('a good ending in Revenge of the Sith earns its own', b.got.indexOf('episode_rots') >= 0, true);
    const c = end(3, 'empire');
    expect('a bad ending earns neither, and has no epilogue', [c.got.filter(x => /^episode_/.test(x)), c.Q.epilogue_shape, Object.values(SW.EPILOGUE_TITLES).some(x => c.t.indexOf(x) >= 0)], [[], '', false]);
    const d = end(1, 'reborn');
    expect('The Phantom Menace has no episode achievement', d.got.filter(x => /^episode_/.test(x)), []);
    expect('the achievements are listed', ['episode_aotc', 'episode_rots'].map(x => SW.ACHIEVEMENTS.some(y => y[0] === x)), [true, true]);
  }

  section('Victory needs a path');
  {
    const PATH_FLAGS = {inst: Q => { Q.road_inst = 3; Q.charter_ratified = 1; }, rimward: Q => { Q.road_rimward = 3; }, pacifist: Q => { Q.road_pacifist = 3; },
      hawk: Q => { Q.road_hawk = 3; Q.sword_success = 1; }, unmask: Q => { Q.charges_ok = 1; }};
    expect('no path is done at the start', SW.pathDone(fresh().Q), '');
    expect('each path is done once carried through', Object.keys(PATH_FLAGS).map(p => SW.pathDone(fresh(PATH_FLAGS[p]).Q)), Object.keys(PATH_FLAGS));
    expect('two steps of a road are not a path', SW.pathDone(fresh(Q => { Q.road_rimward = 2; Q.road_hawk = 2; Q.road_inst = 2; Q.charter_passed = 1; }).Q), '');
    // Sidious beaten and tried after the war, with the Restoration Act passed: everything the best ending needs but a path
    const beaten = Q => { Q.war = 0; Q.sidious_defeated = 1; Q.sidious_gone = 1; Q.sidious_method = 'trial'; Q.restoration_passed = 1; Q.emergency_powers = 1;
      Q.faith = 70; Q.corruption = 30; Q.term_limits_protected = 1; Q.emergency_sunset = 1; Q.army_oversight = 1; };
    const ending = (...setups) => { const {Q} = fresh(Q => setups.forEach(s => s(Q))); return [SW.routeEnding(Q), SW.goodEnding(Object.assign({}, Q, {ending: SW.routeEnding(Q)}))]; };
    expect('beating Sidious with no path leaves the Republic unchanged', ending(beaten), ['unchanged', false]);
    expect('with a path, the same game is reborn', ending(beaten, PATH_FLAGS.unmask), ['reborn', true]);
    const noRest = Q => { Q.restoration_passed = 0; };
    expect('each road gives its own ending when the Republic is not reborn',
      ['inst', 'rimward', 'pacifist', 'hawk', 'unmask'].map(p => ending(beaten, noRest, PATH_FLAGS[p])[0]),
      ['second_reformation', 'republic_whole', 'long_peace', 'senate_sword', 'endures']);
    const contained = Q => { Q.war = 0; Q.emergency_powers = 2; Q.evidence_public = 4; Q.term_limits_protected = 1; };
    const c0 = fresh(contained).Q, e0 = SW.routeEnding(c0);
    expect('a contained Sith Lord with no path leaves the Republic unchanged, with a shadow over it', [e0, c0.shadow_remains], ['unchanged', 1]);
    expect('with a path, the Republic endures', ending(contained, PATH_FLAGS.rimward)[0], 'endures');
    expect('an unstopped Sith Lord is still the Empire, path or not', [ending()[0], ending(PATH_FLAGS.inst)[0]], ['empire', 'empire']);
    // the slide
    for (const shadow of [0, 1]) {
      const {eng, Q} = fresh(Q => { Q.episode = 2; Q.ending = 'unchanged'; Q.ending_title = SW.ENDING_TITLES.unchanged; Q.game_ending = 1; Q.shadow_remains = shadow;
        Q.sidious_defeated = shadow ? 0 : 1; Q.emergency_powers = shadow ? 2 : 6; Q.corruption = 70; });
      const got = []; eng.achieve = a => got.push(a);
      eng.goToScene('ending_slides');
      const t = text(eng);
      expect('the unchanged slide' + (shadow ? ', with a shadow,' : '') + ' reads cleanly, earns its own achievement, and has no epilogue',
        [t.indexOf('The Republic Unchanged') >= 0, t.indexOf(shadow ? 'retires to Naboo' : 'Darth Sidious is gone') >= 0, bad(t), got.indexOf('ending_unchanged') >= 0, got.indexOf('episode_aotc') >= 0, Q.epilogue_shape],
        [true, true, false, true, false, '']);
    }
    expect('the unchanged ending is listed among the achievements', SW.ACHIEVEMENTS.some(y => y[0] === 'ending_unchanged'), true);
    // the powers he leaves behind: admirals take them, unless officers are sworn to the Senate or a ratified Charter outlaws them
    const left = Q => { Q.emergency_powers = 6; };
    expect('admirals take the powers he leaves, unless officers are sworn to the Senate or the Charter is ratified',
      [ending(beaten, noRest, left, PATH_FLAGS.unmask)[0], ending(beaten, noRest, left, PATH_FLAGS.unmask, Q => { Q.officer_oath = 1; })[0], ending(beaten, noRest, left, PATH_FLAGS.inst)[0]],
      ['admirals', 'endures', 'second_reformation']);
    expect('after the Homecoming no admirals rise, since the powers stop at two', ending(beaten, noRest, left, PATH_FLAGS.rimward)[0], 'republic_whole');
    // a war going badly when he falls: the Republic falls, unless its worlds have just ratified the Charter
    const ws = SW.warScore, atWar = Q => { Q.war = 1; Q.war_balance = 0; };
    SW.warScore = () => -3;
    const badly = [ending(beaten, atWar, PATH_FLAGS.unmask)[0], ending(beaten, atWar, PATH_FLAGS.inst)[0]];
    SW.warScore = () => -5;
    badly.push(ending(beaten, atWar, PATH_FLAGS.inst)[0]);
    SW.warScore = ws;
    expect('a ratified Charter holds the Republic through a war going badly, though not through one lost badly', badly, ['republic_falls', 'reborn', 'republic_falls']);
    // the Jedi arrest weighs a path carried through above everything else
    fixed();
    const arrest = setup => { const {eng, Q} = fresh(Q => { Q.finale = 1; Q.finale_day = 6; Q.arrest_planned = 1; if (setup) setup(Q); }); eng.goToScene('fin_arrest'); return Q; };
    const a0 = arrest(), a1 = arrest(PATH_FLAGS.rimward);
    expect('a path adds three and a half to the Jedi arrest, and its absence is named', [r1(a1.arrest_score - a0.arrest_score), a0.arrest_missing.indexOf('neither a wing') >= 0, a1.arrest_missing.indexOf('neither a wing') >= 0], [3.5, true, false]);
  }

  section('Roads: the platform, groundwork and neglect');
  {
    const PLATFORM = {inst: 'clean', rimward: 'rim', pacifist: 'peace', hawk: 'defence'};
    const onRoad = (f, setup) => fresh(Q => { Q.platform = PLATFORM[f]; if (setup) setup(Q); }).Q;
    expect('the road follows the platform\'s wing', Object.keys(PLATFORM).map(f => onRoad(f).road_lead), Object.keys(PLATFORM));
    const none = fresh(Q => { Q.platform = ''; }).Q;
    expect('before a platform, the road is the leading wing\'s', none.road_lead, SW.rcLead(none) || '');
    // three seasons before the first step
    const r = onRoad('rimward');
    expect('the first step needs three seasons of groundwork', [r.road_gw_goal_rimward, r.road_laid_rimward, r.road_gw_open_rimward, r.road_gw_left_rimward], [3, 0, 1, 'three more seasons']);
    for (let i = 0; i < 3; i++) SW.roadGroundwork(r, 'rimward');
    expect('three seasons lay it, and each takes the turn', [r.road_laid_rimward, r.road_gw_open_rimward, r.turn_actions >= 1, r.wroad_timer], [1, 0, true, 1]);
    // a missing condition: two more seasons stand in for it
    const n = onRoad('inst');
    for (let i = 0; i < 3; i++) SW.roadGroundwork(n, 'inst');
    const before = [SW.instReforms(n) >= 2, n.road_gw_goal_inst, n.road_laid_inst, n.road_gw_open_inst, n.road_inst_ok, n.road_gw_togo_inst];
    SW.roadGroundwork(n, 'inst'); SW.roadGroundwork(n, 'inst');
    expect('without its reforms the Convention needs two seasons more, which then stand in for them', [before, [n.road_gw_open_inst, n.road_inst_ok]], [[false, 5, 1, 1, 0, 'two more seasons'], [0, 1]]);
    // the step clears the groundwork for the next one, which needs four
    const st = onRoad('rimward', Q => { Q.road_gw_rimward = 3; });
    SW.roadStep(st, 'rimward', 1); SW.roadConditions(st);
    expect('a step taken starts the next one\'s groundwork from nothing, and the next needs four', [st.road_rimward, st.road_gw_rimward, st.road_gw_left_rimward], [1, 0, 'four more seasons']);
    // neglect: a wing left waiting loses a season, but not in a turn we acted on the road or while it rests after a step
    const g = onRoad('pacifist', Q => { Q.road_gw_pacifist = 2; });
    g.wroad_timer = 0; g.road_acted = 1; SW.roadNeglect(g);
    const acted = [g.road_gw_pacifist, g.road_gw_lost];
    g.wroad_timer = 1; SW.roadNeglect(g);
    const resting = [g.road_gw_pacifist, g.road_gw_lost];
    g.wroad_timer = 0; SW.roadNeglect(g);
    expect('a wing left waiting loses a season of groundwork, unless we acted on the road or it is resting', [acted, resting, [g.road_gw_pacifist, g.road_gw_lost]], [[2, 0], [2, 0], [1, 1]]);
    // a new platform: a new road, and the old road's groundwork is lost
    const c = onRoad('rimward', Q => { Q.road_gw_rimward = 2; });
    c.platform = 'peace'; SW.everyVisit(c);
    expect('changing the platform changes the road and loses its groundwork', [c.road_lead, c.road_gw_rimward], ['pacifist', 0]);
    // the Homecoming caps the emergency powers
    expect('after the Homecoming the emergency powers stop at two, or four in wartime',
      [false, true].map(w => fresh(Q => { Q.road_rimward = 3; Q.emergency_powers = 6; Q.war = w ? 1 : 0; }).Q.emergency_powers), [2, 4]);
    // the Disarmament Accord: a war ends with it, and before the war it stops the war being fought
    const rv = SW.roadVote; SW.roadVote = () => true;
    const dw = fresh(Q => { Q.road_pacifist = 2; Q.war = 1; }).Q; SW.roadStep(dw, 'pacifist', 3);
    const dp = fresh(Q => { Q.road_pacifist = 2; Q.war = 0; }).Q; SW.roadStep(dp, 'pacifist', 3);
    SW.roadVote = rv;
    expect('the Accord ends a war, or before one stops it being fought', [[dw.road_pacifist, dw.war, dw.disarm_peace], [dp.road_pacifist, dp.disarm_peace]], [[3, 0, 1], [3, 2]]);
    const {eng: ge} = fresh(Q => { Q.date = 150; Q.dooku_movement = 1; Q.seceded_total = 12; });
    const open = viewable(ge, 'a3_geonosis'); ge.state.qualities.disarm_peace = 2;
    expect('after the Accord, Geonosis never comes', [open, viewable(ge, 'a3_geonosis')], [true, false]);
    // the Hawks' strike: the Sith Lord named, or a Chancellor of his holding three powers
    expect('the Hawks can strike once he is named, or once his Chancellor holds three powers',
      [fresh(Q => { Q.sith_named = 1; }).Q.road_strike_ok, fresh(Q => { Q.chancellor = 'Palpatine'; Q.emergency_powers = 3; }).Q.road_strike_ok, fresh(Q => { Q.chancellor = 'Palpatine'; Q.emergency_powers = 2; }).Q.road_strike_ok], [1, 1, 0]);
    // the investigation can watch the ways off Coruscant once he is named, while the investigators rest
    { const {eng, Q} = fresh(Q => { Q.sith_named = 1; Q.sith_stage = 4; Q.evidence = 12; Q.investigate_timer = 2; Q.capital = 3; });
      const before = [Q.cardok_investigate, viewable(eng, 'ca_investigate.watch'), chooseable(eng, 'ca_investigate.watch')];
      eng.goToScene('ca_investigate.watch');
      expect('once he is named, the investigation can watch the ways off Coruscant, leaving the investigators free', [before, Q.hunt_routes, Q.investigate_timer, Q.capital, bad(text(eng))], [[1, true, true], 1, 2, 2, false]);
      SW.everyVisit(Q);
      expect('and then the option, and the Hunt\'s, are gone', [viewable(eng, 'ca_investigate.watch'), viewable(eng, 'ca_hunt.routes')], [false, false]); }
    // the case: briefed to friends in the Senate and worked on once
    expect('the case is built once briefed and worked on', [SW.caseBuilt(fresh(Q => { Q.case_briefed = 1; }).Q), SW.caseBuilt(fresh(Q => { Q.case_briefed = 1; Q.case_work = 1; }).Q)], [false, true]);
  }

  // ------------------------------------------------------------------ the Caucus's leaders
  section('Leaders: the chair stands, and acting leaders');
  {
    const {Q} = fresh();
    const lead = SW.rcLead(Q), chair = Q.rc_chair_id;
    expect('the chair leads the leading wing', [!!chair, SW.LEADERS[chair].group === lead, Q.rc_chair === SW.LEADERS[chair].name], [true, true, true]);
    SW.ensureStandingChair(Q);
    expect('the chair is our candidate', [Q.el_cand_id === chair, Q.el_acting], [true, 0]);
    SW.installChancellor(Q, 'rc'); SW.everyVisit(Q);
    Q['terms_' + chair] = 2; SW.ensureStandingChair(Q);
    const act = Q.rc_acting_id;
    expect('after two terms our Chancellor gives way to an acting leader, and the page says why', [!!act && act !== chair, Q.el_cand_id === act, /two terms/.test(Q.el_acting_text)], [true, true, true]);
    SW.installChancellor(Q, 'rc'); SW.everyVisit(Q);
    expect('an acting leader who wins takes the chair', [Q.rc_chancellor_id, Q.rc_chair_id, SW.rcLead(Q)], [act, act, SW.LEADERS[act] && SW.LEADERS[act].group]);
  }
  section('Leaders: in office, the ouster');
  {
    const {Q} = fresh();
    const chair = Q.rc_chair_id, f = SW.LEADERS[chair].group;
    SW.installChancellor(Q, 'rc'); SW.everyVisit(Q);
    expect('our Chancellor is the chair', [Q.rc_chancellor_id, SW.chairInOffice(Q)], [chair, true]);
    Q.elections_held = (Q.rc_congress_elections || 0) + 1; SW.caucusCongressCheck(Q);
    expect('no congress after an election while our Chancellor sits', Q.rc_congress_ready, 0);
    const other = SW.FACTIONS.find(x => x !== f && SW.factionActive(Q, x));
    Q['rad_' + other] = 95; Q.rc_congress_hold = -99; SW.caucusCongressCheck(Q);
    expect('a wing on the brink revolts instead', [Q.rc_congress_ready, Q.chair_revolt_ready, Q.chair_revolt_f], [0, 1, other]);
    const s0 = Q[f + '_strength'];
    Q.govt_fell_now = 1; Q.chancellor_bloc = 'rc'; Q.fall_reason = 'budget';
    SW.ousterPenalty(Q);
    expect('a Chancellor forced out costs the wing a third of its strength', [r1(Q[f + '_strength']), Q['ousted_' + f] > 0], [r1(s0 * 2 / 3), true]);
    const cut = Q['ousted_' + f];
    for (let i = 0; i < 4; i++) SW.caucusWingTick(Q, 1);
    expect('the loss lingers and fades a tenth a quarter', [r1(Q['ousted_' + f]), Q[f + '_strength'] < s0 - cut / 3], [r1(cut * Math.pow(0.9, 4)), true]);
    const q2 = fresh().Q; SW.installChancellor(q2, 'rc'); q2.govt_fell_now = 1; q2.chancellor_bloc = 'rc'; q2.fall_reason = 'election';
    const s2 = q2[f + '_strength']; SW.ousterPenalty(q2);
    expect('losing an election costs nothing of the kind', r1(q2[f + '_strength']), r1(s2));
  }
  section('Leaders: pledges and rivals');
  {
    const {Q} = fresh(Q => { SW.setLeader(Q, 'inst', 'antilles'); Q.rc_lead = 'inst'; });
    SW.renewChairPledge(Q);
    expect('Antilles pledges no loans from the Banking Clan', [SW.chairPledge(Q), Q.cp_state], ['no_loan', 'kept']);
    Q.treasury = 0; const lp = SW.budgetPlan(Q, 'relief+');
    expect('a budget that needs a loan warns that it breaks the pledge', /chair's congress pledge: no loans/.test(SW.pledgesBrokenBy(Q, lp)), true);
    const r0 = Q.rad_inst || 0; SW.checkBudgetPledges(Q, lp);
    expect('backing it turns his own wing on him', [Q.cp_state, Q.cpb_ready, Q.rad_inst >= r0 + 15, Q.cp_broken_antilles > Q.date], ['broken', 1, true, true]);
    const k = fresh(Q => { SW.setLeader(Q, 'inst', 'antilles'); Q.rc_lead = 'inst'; }).Q;
    const rv = SW.chairRival(k), rg = SW.LEADERS[rv].group, rr0 = k['rad_' + rg] || 0;
    for (let i = 0; i < 4; i++) SW.rivalTick(k, 1);
    expect('the chair\'s rival is in another wing, which grows restless', [rv !== '' && rg !== 'inst', k['rad_' + rg] > rr0, k.rival_ready], [true, true, 1]);
    const u = fresh(Q => { Q.antilles_gone = 1; SW.leaderLeaves(Q, 'antilles'); SW.setLeader(Q, 'inst', 'organa'); Q.rc_lead = 'inst'; Q.rad_hawk = 40; }).Q;
    SW.rivalTick(u, 1);
    expect('a unifier has no rival and calms the other wings', [u.rc_chair_id, u.rival_id, u.rad_hawk < 40], ['organa', '', true]);
  }
  section('Leaders: storylines and abilities');
  {
    const {eng, Q} = fresh(Q => { SW.setLeader(Q, 'inst', 'antilles'); Q.rc_lead = 'inst'; Q.ls_antilles_next = -99; Q.ls_chair_prev = 'antilles'; });
    expect('a storyline step comes for the chair, and its event can be seen', [Q.ls_ready, viewable(eng, 'ls_antilles_1'), viewable(eng, 'ls_organa_1')], ['antilles_1', true, false]);
    Q.rc_lead = Q.rc_lead === 'inst' ? 'hawk' : 'inst'; SW.syncChair(Q); SW.everyVisit(Q);
    expect('and lapses when the chair changes', Q.ls_ready, '');
    SW.chancelleryStrings(Q);
    expect('no ability without a Chancellor of ours', Q.ab_ok, 0);
    const c = fresh().Q; SW.installChancellor(c, 'rc'); c.capital = 5; SW.everyVisit(c); SW.chancelleryStrings(c);
    const id = c.rc_chancellor_id, A = SW.ABILITIES[id];
    expect('our Chancellor has an ability of their own', [c.ab_ok, c.ab_can, c.ab_label], [1, 1, A.label]);
    if (A.ok && !A.ok(c)) c.govt_blocs = ['rc', 'mod'];
    SW.useAbility(c);
    expect('it costs political capital and takes the turn', [c.capital, c.turn_actions >= 1, c.ab_can], [5 - A.cost, true, 0]);
  }
  section('Leaders: advisors and departures');
  {
    const {Q} = fresh(Q => { Q.antilles_gone = 1; SW.leaderLeaves(Q, 'antilles'); SW.setLeader(Q, 'inst', 'organa'); Q.rc_lead = 'inst'; Q.adv_organa = 1; });
    SW.installChancellor(Q, 'rc'); SW.everyVisit(Q);
    expect('a leader who becomes Chancellor leaves the advisors', [Q.rc_chancellor_id, Q.adv_organa, Q.adv_away], ['organa', 0, 'organa']);
    Q.rc_chancellor = 0; Q.chancellor_bloc = 'mod'; SW.everyVisit(Q);
    expect('and returns afterwards', Q.adv_organa, 1);
    const d = fresh(Q => { SW.setLeader(Q, 'inst', 'antilles'); Q.rc_lead = 'inst'; }).Q;
    d.antilles_gone = 1; SW.leaderLeaves(d, 'antilles'); SW.everyVisit(d);
    expect('Antilles leaves, and another Institutionalist takes the chair', [d.left_antilles, d.inst_leader_id !== 'antilles' && !!d.inst_leader_id, d.rc_chair_id === d.inst_leader_id], [1, true, true]);
    const fr = fresh(Q => { SW.setLeader(Q, 'rimward', 'farr'); }).Q;
    fr.farr_dead = 1; SW.leaderLeaves(fr, 'farr'); SW.everyVisit(fr);
    expect('Farr dies, and the Rimward wing has a new leader', [fr.rimward_leader_id !== 'farr' && !!fr.rimward_leader_id, SW.caucusLeaderOk(fr, 'farr')], [true, false]);
  }

  // ------------------------------------------------------------------ the Jedi Council
  section('Jedi: warmth fades, grudges stay');
  {
    fixed();
    const {Q} = fresh(Q => { Q.war = 0; Q.jedi_generals = 0; });
    const base = SW.jediBase(Q);
    Q.jedi_relation = 80; Q.jedi_standing = 70; SW.jediTick(Q, 1);
    expect('warmth fades towards the Council\'s reserve, faster when close', SW.round1(Q.jedi_relation), SW.round1(80 + (base - 80) * SW.JEDI_DRIFT.wary));
    Q.jedi_relation = 60; SW.jediTick(Q, 1);
    expect('and more slowly when only warm', SW.round1(Q.jedi_relation), SW.round1(60 + (base - 60) * SW.JEDI_DRIFT.rate));
    Q.jedi_relation = 30; SW.jediTick(Q, 1);
    expect('a grudge does not fade on its own', Q.jedi_relation, 30);
    Q.jedi_independence = 1; const ind = SW.jediBase(Q); Q.jedi_generals = 1;
    expect('the Independence Amendment raises the reserve, and Jedi generals lower it', [ind - base, SW.jediBase(Q) - ind], [10, -8]);
    Q.war = 1; Q.jedi_standing = 70; SW.jediTick(Q, 1);
    expect('public trust falls towards its wartime level while the Jedi are generals', SW.round1(Q.jedi_standing), SW.round1(70 + (40 - 70) * SW.JEDI_DRIFT.trust));
    const v = fresh().Q; v.jedi_relation = 55; v.jedi_why = '';
    SW.vote(v, {mod: 0.5, guild: 0.5, rim: 0.5, sec: 0.5, ind: 0.5, pal: 0.5, cis: 0.5, rfc: 0.5}, 1, 'powers');
    expect('our vote for emergency powers costs us with the Council, and says why', [v.jedi_relation, v.jedi_why], [53, 'our votes for emergency powers']);
  }
  section('Jedi: the price of closeness');
  {
    const {eng, Q} = fresh(Q => { Q.war = 1; Q.jedi_generals = 1; });
    Q.jedi_relation = 75; Q.jedi_standing = 70;
    expect('no exposure while the public trusts the Order', SW.jediExposure(Q), 0);
    Q.jedi_standing = 30;
    expect('full exposure when we are close and it does not', SW.jediExposure(Q), 1);
    Q.jedi_relation = 50;
    expect('and none while we are merely cordial', SW.jediExposure(Q), 0);
    Q.jedi_relation = 70; Q.jedi_standing = 35; Q.jedi_taint_date = -99; Q.finale = 0;
    const mo = Q.rc_momentum, sec = Q.sec_relation; SW.jediTick(Q, 1);
    expect('closeness to an unpopular Order costs momentum and the hawks\' goodwill', [Q.rc_momentum < mo, Q.sec_relation < sec, Q.jedi_taint_ready], [true, true, 1]);
    expect('and the HoloNet\'s attack on our ties can come', viewable(eng, 'rec_jedi_tainted'), true);
    SW.jediTaintOpen(Q); SW.jediTick(Q, 1);
    expect('but not again for two years', [Q.jedi_taint_ready, viewable(eng, 'rec_jedi_tainted')], [0, false]);
    const r0 = Q.jedi_relation; SW.jediTaintResolve(Q, 'distance');
    expect('keeping our distance cools the Council, and says why', [SW.round1(r0 - Q.jedi_relation), Q.jedi_why], [10, 'our silence when the Order needed friends']);
    const o = fresh(Q => { Q.finale = 1; Q.finale_day = 7; Q.sidious_free = 1; Q.contingency = 0; Q.clones = 5; Q.chips_removed = 0; Q.jedi_relation = 65; Q.rc_r = 20; });
    o.eng.goToScene('fin_order66');
    expect('when Order 66 lands, the Order\'s close friends are named with it', [o.Q.o66_friends, o.Q.rc_r], [1, 19]);
    const p = fresh(Q => { Q.finale = 1; Q.finale_day = 7; Q.sidious_free = 1; Q.contingency = 0; Q.clones = 5; Q.chips_removed = 0; Q.jedi_relation = 55; Q.rc_r = 20; });
    p.eng.goToScene('fin_order66');
    expect('and merely cordial friends are not', [p.Q.o66_friends, p.Q.rc_r], [0, 20]);
  }
  section('Jedi: Palpatine takes note');
  {
    const a = fresh(Q => { Q.jedi_relation = 50; Q.jedi_suspicion = 0; }).Q, b = fresh(Q => { Q.jedi_relation = 75; Q.jedi_suspicion = 0; }).Q;
    a.jedi_relation = 50; b.jedi_relation = 75;
    expect('his bloc warms less to a Caucus close to the Temple', SW.round1(SW.affinity(a, 'pal', 'rc') - SW.affinity(b, 'pal', 'rc')), 15);
    expect('and his schemes come sooner', SW.round1(SW.threat(b) - SW.threat(a)), 5);
    expect('he is likelier to frame the Order', SW.round1(SW.SCHEMES.frame_jedi.weight(b) - SW.SCHEMES.frame_jedi.weight(a)), 0.5);
    a.pal_relation = 38; b.pal_relation = 38; SW.advanceTurn(a); SW.advanceTurn(b);
    expect('and his bloc\'s view of us settles lower', a.pal_relation > b.pal_relation, true);
    const ma = a.rc_momentum, mb = b.rc_momentum;
    const ta = SW.SCHEMES.frame_jedi.apply(a), tb = SW.SCHEMES.frame_jedi.apply(b);
    expect('framing the Order names its friends in the Senate', [ma - a.rc_momentum, SW.round1(mb - b.rc_momentum), /the Caucus as the Order's friends/.test(ta), /the Caucus as the Order's friends/.test(tb)], [0, 0.5, false, true]);
  }
  section('Jedi: the Council\'s requests');
  {
    fixed();
    const {eng, Q} = fresh(Q => { Q.war = 0; Q.jedi_generals = 0; Q.rim_hardship = 30; Q.finale = 0; });
    Q.jedi_relation = 50; Q.jedi_ask_ready = ''; Q.jedi_ask_date = -99; SW.jediAskTick(Q);
    expect('the Council asks a friend for a favour', [Q.jedi_ask_ready, viewable(eng, 'rec_jedi_ask_hearing')], ['hearing', true]);
    Q.jedi_relation = 40; SW.jediAskTick(Q);
    expect('and withdraws the request once we are no longer friends', [Q.jedi_ask_ready, viewable(eng, 'rec_jedi_ask_hearing')], ['', false]);
    Q.jedi_relation = 50; SW.jediAskTick(Q); SW.jediAskOpen(Q); SW.jediAskResolve(Q, 'hearing', 0);
    expect('a refusal costs us, and says why', [Q.jedi_ask_hearing, Q.jedi_relation, Q.jedi_why], [-1, 44, 'our hearings into a Jedi mission']);
    Q.jedi_relation = 50; SW.jediAskTick(Q);
    expect('no new request for eighteen months', Q.jedi_ask_ready, '');
    Q.date += 18; Q.rim_hardship = 50; SW.jediAskTick(Q);
    expect('each request comes once', Q.jedi_ask_ready, 'corps');
    const tr = Q.treasury; SW.jediAskResolve(Q, 'corps', 1);
    expect('granting one costs us elsewhere', [Q.jedi_ask_corps, Q.jedi_relation, Q.treasury], [1, 55, tr - 1]);
  }

  // ------------------------------------------------------------------ the standing budget
  // the Senate's verdict, fixed for a check; a standing budget of relief, defence, subsidies and the Core levy
  const voteAs = (pct, fn) => { const v0 = SW.vote; SW.vote = () => pct; try { fn(); } finally { SW.vote = v0; } };
  const lineStr = Q => SW.BL_IDS.map(id => Q['bl_' + id] || 0).join('');
  const standing = Q => {
    Object.assign(Q, {bl_relief: 1, bl_defence: 1, bl_subsidies: 1, bl_repay: 0, bl_tariffs: 0, bl_levy: 1, bl_spice: 0, treasury: 10, debt: 5, war: 0, rim_relief_act: 0});
    for (const id of SW.BL_IDS) Q['bly_' + id] = Q['bl_' + id] ? 2 : 0;
  };
  section('The standing budget: the year, the forecast, two changes');
  {
    fixed();
    const a = fresh(standing).Q, before = lineStr(a), b0 = a.budgets || 0;
    voteAs(30, () => SW.budgetPropose(a, 'relief+,levy-', 1, 1, 0));
    expect('a defeated budget leaves last year\'s lines standing, and their year still runs', [a.bd_failed, lineStr(a) === before, a.budgets, a.bly_relief, a.budget_defeats], [1, true, b0 + 1, 3, 1]);
    voteAs(70, () => SW.budgetPropose(a, 'relief+,levy-', 1, 1, 0));
    expect('one that passes changes them, and the change stands', [a.bl_relief, a.bl_levy, a.bly_levy, a.budget_defeats], [2, 0, 0, 0]);
    const f = fresh(standing).Q, fc = SW.budgetForecast(f), t0 = f.treasury;
    SW.budgetYear(f);
    expect('the forecast is the year\'s money when nothing else happens', r1(f.treasury - t0), fc.money);
    const w = fresh(standing).Q; w.bd_write = 1; w.bd_amend = 0; w.bd_pend = 'relief+,levy-';
    expect('a third change is refused', [SW.budgetBlock(w, 'tariffs+'), SW.budgetAdd(w, 'tariffs+'), w.bd_pend], ['This budget already makes two changes.', 0, 'relief+,levy-']);
    const c1 = fresh(Q => { standing(Q); Q.bly_relief = 1; }).Q, c4 = fresh(Q => { standing(Q); Q.bly_relief = 4; }).Q;
    const rr1 = c1.rim_relation, rr4 = c4.rim_relation;
    SW.budgetEnact(c1, SW.budgetPlan(c1, 'relief-'), 1, 1); SW.budgetEnact(c4, SW.budgetPlan(c4, 'relief-'), 1, 1);
    expect('cutting relief after four years hurts more than after one', [SW.cutWeight(c1, 'relief'), SW.cutWeight(c4, 'relief'), rr4 - c4.rim_relation > rr1 - c1.rim_relation], [1.25, 2, true]);
    const dp = fresh(standing).Q, dg = fresh(standing).Q, dw = fresh(standing).Q;
    dg.bl_defence = 2; dw.bl_defence = 2; dw.war = 1;
    for (const q of [dp, dg, dw]) { q.corruption = 40; q._jf = q.judicial_forces; q._tib = q.tibanna; SW.BUDGET_LINES.defence.year(q, q.bl_defence, SW.budgetEff(q)); }
    expect('a modest defence keeps the cruisers flying, a generous one builds the forces in peace', [r1(dp.judicial_forces - dp._jf), r1(dg.judicial_forces - dg._jf), r1(dw.judicial_forces - dw._jf), r1(dp.tibanna - dp._tib), r1(dg.tibanna - dg._tib)], [0, 0.3, 0, 1, 2]);
    const du = fresh(standing).Q, jf0 = du.judicial_forces, tb0 = du.tibanna;
    SW.budgetEnact(du, SW.budgetPlan(du, 'defence+'), 1, 1);
    expect('raising defence strengthens the forces once, and Tibanna grows dearer', [du.bl_defence, Math.round(100 * (du.judicial_forces - jf0)) / 100, r1(du.tibanna - tb0)], [2, 0.35, 3]);
    const dwr = fresh(standing).Q; dwr.war = 1; const jw0 = dwr.judicial_forces, tw0 = dwr.tibanna;
    SW.budgetEnact(dwr, SW.budgetPlan(dwr, 'defence+'), 1, 1);
    expect('in wartime the raise goes to the Grand Army\'s contracts, and the war sets the price of Tibanna', [dwr.bl_defence, dwr.judicial_forces - jw0, dwr.tibanna - tw0], [2, 0, 0]);
    const rp = fresh(standing).Q; rp.bl_repay = 1; rp.bly_repay = 3; rp.debt = 1; rp._reactions = [];
    SW.budgetYear(rp);
    expect('once the debt is repaid in full, the repayments end, and a new one waits for a new debt', [rp.debt, rp.bl_repay, rp.bly_repay, SW.budgetBlock(rp, 'repay+', '')], [0, 0, 0, 'The Republic owes the Banking Clan almost nothing.']);
    const ra = fresh(standing).Q; ra.rim_relief_act = 1; ra.bd_write = 1; ra.bd_pend = '';
    expect('the Rim Relief Act keeps relief funded', [SW.budgetBlock(ra, 'relief-'), SW.budgetCard(ra, 'relief-'), ra.bl_relief], ['The Rim Relief Act requires it.', 0, 1]);
  }
  section('The standing budget: waste, debt and corruption');
  {
    const clean = fresh(standing).Q, dirty = fresh(standing).Q;
    clean.corruption = 40; dirty.corruption = 85; clean.rim_hardship = dirty.rim_hardship = 50;
    const cc = SW.lineCost(clean, 'relief', 1), cd = SW.lineCost(dirty, 'relief', 1);
    SW.BUDGET_LINES.relief.year(clean, 1, SW.budgetEff(clean)); SW.BUDGET_LINES.relief.year(dirty, 1, SW.budgetEff(dirty));
    expect('corruption wastes what relief does, not what it costs', [SW.budgetEff(clean), SW.budgetEff(dirty), r1(50 - clean.rim_hardship), r1(50 - dirty.rim_hardship), cc === cd], [1, 0.6, 2, 1.2, true]);
    const d1 = fresh().Q, d2 = fresh().Q, d3 = fresh().Q;
    d1.debt = 40; d2.debt = 15; d3.debt = 40; d3.banking_dereg = 1;
    for (const q of [d1, d2, d3]) { q.debt_corruption = 0; SW.economyTick(q, 1); }
    expect('debt above 20 breeds corruption, faster once the banks are deregulated', [r1(d1.debt_corruption), r1(d2.debt_corruption), r1(d3.debt_corruption)], [0.2, 0, 0.3]);
    const i0 = fresh().Q, i1 = fresh().Q;
    i0.inflation = 0; i1.inflation = 15;
    const inc0 = SW.baseIncome(i0), inc1 = SW.baseIncome(i1);
    SW.economyTick(i0, 1); SW.economyTick(i1, 1);
    expect('one printing of credits costs from the first: income buys less, trade slows, the Rim and the Core\'s patrons suffer',
      [inc1 < inc0, i1.trade < i0.trade, i1.rim_hardship > i0.rim_hardship, i1.patrons_goodwill < i0.patrons_goodwill], [true, true, true, true]);
    for (let t = 0; t < 11; t++) SW.economyTick(i1, 1);
    expect('and it fades within three years', i1.inflation, 0);
  }
  section('The standing budget: partners\' demands and projects');
  {
    const dm = fresh(standing).Q;
    for (const b of ['rim', 'mod']) if (dm.parties.indexOf(b) < 0) dm.parties.push(b);
    dm.rc_in_govt = 1; dm.govt_blocs = ['rc', 'rim', 'mod']; dm.bl_levy = 0; dm.coalition_dissent = 0;
    const lp = SW.budgetPlan(dm, 'levy+'), cut = SW.budgetPlan(dm, 'relief-');
    expect('partners in government make demands, and a draft can break them', [SW.demandsBroken(dm, lp), SW.demandsBroken(dm, cut), SW.demandsBroken(dm, SW.budgetPlan(dm, 'defence+'))], [['mod'], ['rim'], []]);
    const sIn = SW.budgetStance(dm, cut).rim; dm.rc_in_govt = 0; const sOut = SW.budgetStance(dm, cut).rim; dm.rc_in_govt = 1;
    expect('breaking one costs that partner\'s votes', r1(sOut - sIn), 0.3);
    const mr = dm.mod_relation;
    voteAs(70, () => SW.budgetPropose(dm, 'levy+', 1, 1, 0));
    expect('and backing it strains the coalition', [dm.coalition_dissent, dm.mod_relation <= mr - 6], [1, true]);
    const em = fresh(standing).Q; em.bl_subsidies = 0; em.bd_write = 1; em.bd_amend = 0; em.bd_pend = '';
    for (const b of ['sec', 'rim', 'mod', 'guild']) { if (em.parties.indexOf(b) < 0) em.parties.push(b); em[b + '_relation'] = 40; }
    voteAs(70, () => SW.budgetPropose(em, 'em_sec+', 1, 1, 0));
    const c0 = em.corruption, sp = r1(SW.budgetForecast(em).spend - SW.budgetForecast(em, SW.budgetPlan(em, 'em_sec-')).spend);
    SW.budgetYear(em);
    expect('a project stands, costs 0.5 every year and breeds a little corruption', [em.bl_em_sec, sp, r1(em.corruption - c0), em.bly_em_sec], [1, 0.5, 0.2, 2]);
    em.bl_em_rim = 1; em.bl_em_mod = 1;
    expect('three projects at most', SW.budgetBlock(em, 'em_guild+'), 'Three projects already stand.');
    em.bl_em_mod = 0; em.guild_relation = 5;
    expect('and none for a bloc that dislikes us', /too poor/.test(SW.budgetBlock(em, 'em_guild+')), true);
  }
  section('The standing budget: emergency budgets');
  {
    const e = fresh(standing).Q; SW.installChancellor(e, 'rc'); e.month = 6; e.budget_due = 0; e.bd_emerg_date = -99;
    expect('our Chancellor can call an emergency budget', SW.emergencyWhy(e), '');
    SW.emergencyCall(e);
    expect('it opens the budget for us to write, and cannot be called again for a year', [e.bd_emerg, e.bd_write, SW.emergencyWhy(e)], [1, 1, 'The Senate sat for an emergency budget less than a year ago.']);
    const t0 = e.treasury, nb = e.budgets || 0;
    voteAs(70, () => SW.budgetPropose(e, 'levy+', 1, 1, 1));
    expect('a levy raised in the sixth month brings in seven months of its yield at once', [r1(e.treasury - t0), e.budgets || 0, e.bl_levy, e.bd_emerg_ok], [r1(1.5 * 7 / 12), nb, 2, 1]);
    const e2 = fresh(standing).Q; SW.installChancellor(e2, 'rc'); e2.month = 6; e2.budget_due = 0; e2.bd_emerg_date = -99; e2.budget_defeats = 1; e2.election_due = 0; e2.constructive_vonc = 0;
    const m0 = e2.rc_momentum || 0;
    SW.emergencyCall(e2);
    voteAs(30, () => SW.budgetPropose(e2, 'levy+', 1, 1, 1));
    expect('a defeated emergency budget costs momentum and counts towards the two defeats that bring a government down', [e2.budget_defeats, e2.govt_fell_now, e2.fall_reason, e2.rc_momentum <= m0 - 0.5, e2.bl_levy], [2, 1, 'budget', true, 1]);
    const ai = fresh(standing).Q;
    Object.assign(ai, {chancellor_bloc: 'pal', rc_chancellor: 0, chair_finance: 'mod', war: 1, treasury: 0, month: 6, budget_due: 0, budgets: 3, bd_emerg_date: -99, bd_emerg_due: 0, finale: 0});
    SW.emergencyCheck(ai);
    expect('Palpatine at war calls a supplementary appropriation for the army', [ai.bd_emerg_due, SW.govBudget(ai, 1).indexOf('defence+') >= 0], [1, true]);
    const called = ai.date;
    ai.date += 3; SW.budgetOpen(ai, 1);
    expect('its year runs from the day it sits, not the day it was called', [ai.bd_emerg_date, ai.bd_emerg_due], [called + 3, 0]);
    ai.date = called + 12; ai.treasury = 0; SW.emergencyCheck(ai);
    expect('so none is called again within a year of the last sitting', [ai.bd_emerg_due, SW.emergencyWhy(ai)], [0, 'The Senate sat for an emergency budget less than a year ago.']);
  }
  section('The standing budget: cards and pledges');
  {
    const r = fresh(Q => { standing(Q); Q.bl_relief = 0; Q.bly_relief = 0; Q.rim_hardship = 40; Q.treasury = 6; Q.month = 1; });
    const rb = r.Q.blr_relief || 0;
    r.eng.goToScene('sa_rimaffairs.relief');
    expect('the Rim Relief Programme raises relief in the standing budget, and pays its year now', [r.Q.bl_relief, r.Q.card_line_raised, (r.Q.blr_relief || 0) - rb, r1(6 - r.Q.treasury)], [1, 1, 1, 1.5]);
    const j = fresh(Q => { standing(Q); Q.judicial_forces = 3; });
    j.eng.goToScene('sa_security.judicials');
    expect('expanding the Judicial Forces raises defence', [j.Q.bl_defence, j.Q.card_line_raised], [2, 1]);
    const p = fresh(standing).Q; p.cp_state = ''; p.pl_no_tariffs = 1; p.pl_rim_relief = 1;
    expect('campaign pledges are judged on the budget left standing', [SW.pledgesBrokenBy(p, SW.budgetPlan(p, 'tariffs+')), SW.pledgesBrokenBy(p, SW.budgetPlan(p, 'relief-')), SW.pledgesBrokenBy(p, SW.budgetPlan(p, 'levy+'))],
      ['Breaks our pledge of no trade-route tariffs.', 'Breaks our pledge of Rim relief in every budget.', '']);
    p.rc_chair_id = p.rc_chair_id || 'antilles';
    const cp = (pid, pend) => { p.cp_state = 'kept'; p.cp_by = p.rc_chair_id; p.cp_active = pid; return SW.chairPledgeBudgetBreak(p, SW.budgetPlan(p, pend)); };
    expect('chair pledges: a tax left standing, a programme raised, one left unfunded, a one-off measure',
      [cp('no_levy', ''), cp('no_tariffs', ''), cp('no_tariffs', 'tariffs+'), cp('no_defence', ''), cp('no_defence', 'defence+'), cp('relief', 'relief-'), cp('no_print', 'm:print')],
      [true, false, true, false, true, true, true]);
  }

  // ------------------------------------------------------------------ old saves
  section('Old saves');
  for (const diff of [-1, 1]) {
    seeded(30 + diff);
    const {eng} = fromMenu('ep_tpm', 21);
    chooseId(eng, /take_your_seat|take_seat|begin$/);
    playOn(eng, 40, mulberry(5));
    const st = JSON.parse(JSON.stringify(eng.getExportableState()));
    const Q0 = st.qualities;
    for (const k of Object.keys(Q0)) if (/^idea|^ideas_|^devbank|^epilogue_|^crawl_html$|^history_|^episode$|^war_began$|^chancellor_since$|^open_senate$|^scandals_n$|^ls_|^lsg_|^apx_|^cp_|^terms_|^left_|^ousted_|^rival_|^ab_|^advok_|^rc_chair_id$|^rc_chancellor_id$|^rc_acting_id$|^corvane_sway$|^in_history$|^jedi_why|^jedi_exposure$|^jedi_taint|^jedi_ask|^o66_friends$|^bl_|^bly_|^blr_|^bd_|^em_count$|^debt_corruption$|^aus_|^card_line_|^profiteering_unchecked$/.test(k)) delete Q0[k];
    // an old save's last budget: relief first, paid for by a levy, with Valorum's tariffs in force
    Object.assign(Q0, {budget_pri: 'relief', budget_rev: 'levy', trade_tax: 1, pri_n_relief: 2});
    // an old save's Rimward wing led by Corvane, who no longer leads it
    Q0.rimward_leader_id = 'corvane'; Q0.rimward_leader = 'Jessa Corvane';
    Q0.difficulty = diff;
    const e2 = new E.DendryEngine(new UI(), GAME); e2.achieve = () => {}; e2._loadAchievements = () => {};
    e2.beginGame([1]); e2.setState(st); e2.goToScene('post_event');
    const Q = e2.state.qualities;
    expect('a save from before the episodes (difficulty ' + diff + ') becomes The Phantom Menace', [Q.episode, Q.idea_recovery_pool >= 0, Q.idea_recovery_stage, Q.war_began], [1, true, 0, -1]);
    expect('its undo follows its old difficulty', viewable(e2, 'easy_discard'), diff <= 0);
    expect('its last budget becomes the standing budget', [Q.bl_relief, Q.bl_levy, Q.bl_tariffs, Q.bl_defence, Q.bl_subsidies, Q.blr_relief], [1, 1, 1, 0, 0, 2]);
    expect('Corvane gives way to a leader of the wing, and speaks for its radicals', [SW.LEADERS[Q.rimward_leader_id].group, Q.corvane_sway, Q.rc_chair_id === Q[SW.rcLead(Q) + '_leader_id']], ['rimward', 1, true]);
    const why = playOn(e2, 120, mulberry(6));
    expect('and plays on', [why, nanIn(e2.state.qualities)], ['', []]);
    fixed();
  }

  // ------------------------------------------------------------------ regressions: the earlier PRs
  section('Regressions: politics between blocs, Coruscant, his circle');
  {
    expect('24 ripples between wings', Object.keys(SW.RIPPLES).length, 24);
    const Q = fresh().Q;
    expect('no coalition terms and no union at the start', [SW.termsOpen(Q), SW.unionPossible(Q)], [[], false]);
    const c = fresh(Q => { Q.bby = 33; Q.month = 1; SW.updateDate(Q); Q.csc_next = 18; Q.csc_election_ready = 0; }).Q;
    expect('the Core Moderates govern Coruscant at the start, its Force mostly loyal', [c.csc_govt, SW.csfWord(0.55)], [['mod'], 'mostly loyal']);
    SW.cscTick(c, 1);
    expect('Coruscant does not vote before 32 BBY', c.csc_election_ready, 0);
    c.date = 18; SW.cscTick(c, 1);
    expect('and votes from then', c.csc_election_ready, 1);
    const p = fresh(Q => { if (Q.parties.indexOf('pal') < 0) Q.parties.push('pal'); Q.csc_govt = ['pal']; Q.csf_loyalty = 0.55; Q.csc_federal_until = -99; }).Q;
    SW.cscTick(p, 1);
    const r = fresh(Q => { Q.csc_govt = ['rc']; Q.csf_loyalty = 0.55; Q.csc_federal_until = -99; }).Q;
    SW.cscTick(r, 1);
    expect('the Force drifts down under his bloc and up under ours', [p.csf_loyalty < 0.55, r.csf_loyalty > 0.55], [true, true]);
    const k = fresh(Q => { Q.chancellor_bloc = 'pal'; Q.chancellor = 'Palpatine'; Q.emergency_powers = 3; Q.circle_formed = 0; }).Q;
    SW.circleTick(k, 1);
    expect('his circle forms at three powers, each figure steady', [k.circle_formed, SW.CIRCLE_IDS.map(x => k['cir_' + x])], [1, [3.5, 3.5, 3.5, 3.5]]);
    k.cir_tarkin = 4.5; k.cir_hill = 0.5;
    expect('an unwavering ally counts for him, a lost one for us', SW.circleForces(k), {his: 0.5, ours: 0.5});
    const ok = fresh().Q, bad = fresh().Q;
    for (const q of [ok, bad]) { q.war = 0; q.chancellor_bloc = 'pal'; q.chancellor = 'Palpatine'; }
    ok.csf_loyalty = 0.8; bad.csf_loyalty = 0.2;
    fixed(); SW.chancellorArrest(ok); fixed(); SW.chancellorArrest(bad);
    expect('Coruscant\'s Security Force holds the streets in an arrest', [r1(ok.cha_arrest_score - bad.cha_arrest_score), /Security Force/.test(bad.cha_arrest_missing)], [1, true]);
  }

  out('\n' + (n - fails) + '/' + n + ' checks pass' + (engineErrors.length ? '; engine errors: ' + engineErrors.length : ''));
  [...new Set(engineErrors)].slice(0, 10).forEach(e => out('  ' + e));
  process.exit(fails || engineErrors.length ? 1 : 0);
});
