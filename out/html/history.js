/*
 * history.js - how a later episode begins: the set history.
 *
 * Attack of the Clones and Revenge of the Sith start years into the story, and the years before them are the
 * same in every game (docs/HISTORY.md). tools/build_history.js plays those years once, at build time, through
 * the game's own engine behind a stub interface (the same engine calls tools/sim.js makes): the Caucus takes
 * the canon option at each story event (SW.HISTORY_SCRIPT), the votes and rolls the films settle take their
 * canon result (SW.HISTORY_PINS, read by SW.historyFix in sw.js), and the run must meet every check in
 * SW.HISTORY_CANON. The state it reaches is saved in history_states.js, and every later-episode game starts
 * from it with its own dice.
 *
 * Works in the browser (window.SW, called from game.js) and in Node (tools/build_history.js, tools/sim.js and
 * the test suites). No DOM access in here.
 */
(function (g) {
  'use strict';
  var SW = g.SW || (typeof require === 'function' ? require('./sw.js') : null);

  // The option the Caucus takes at each story event, in order of preference: the first one it can choose.
  // Events not listed get the passive choice below.
  SW.HISTORY_SCRIPT = {
    a1_trade_taxation_1: ['support'],
    a1_tf_droids: ['accept'],
    a1_yinchorri: ['jedi'],
    a1_bureaucrats: ['thank'],
    a1_valorum_scandal: ['silent'],
    a1_eriadu_summit: ['rally'],
    a1_naboo_blockade: ['session'],
    a1_naboo_invasion: ['wait'],
    a1_amidala_plea: ['yes'],
    a1_battle_of_naboo: ['trial'],
    a1_sith_returned: ['confide'],
    a1_dooku_leaves: ['ignore'],
    a2_first_term: ['cooperate'],
    a2_gunray_trial: ['drop'],
    a2_bureaucracy: ['accept'],
    a2_damask_trail: ['leave'],
    a2_hutt_report: ['quiet'],
    a2_tarkin: ['ignore'],
    a2_tf_sanctions: ['oppose'],
    a2_satine: ['welcome'],
    a2_palpatine_anakin: ['nothing'],
    a2_ruusan_day: ['celebrate'],
    a3_term_limit: ['oppose'],
    a3_dooku_raxus: ['dialogue'],
    a3_mca: ['oppose'],
    a3_bonteri: ['answer'],
    a3_padme_attack: ['jedi'],
    a3_geonosis: ['powers_no', 'judicials'],
    a3_wedding: ['secret'],
    a4_war_begins: ['generals', 'suspend'],
    a4_war_aims: ['peace'],
    a4_loyalist_committee: ['join'],
    a4_farr_famine: ['deal'],
    a4_banking: ['peace'],
    a4_hostage_crisis: ['measured', 'crackdown'],
    a4_security_act: ['oppose'],
    a4_indefinite_term: ['oppose'],
    a4_dooku_doubt: ['refuse'],
    // the Caucus runs nobody for Chancellor and stays out of Palpatine's government
    rec_chancellor_election: ['el_tally', 'el_oppose'],
    rec_caucus_congress: ['stay_out']
  };

  // The votes and rolls the films settle. A range clamps a vote's share; any other value replaces the result.
  SW.HISTORY_PINS = {
    vonc_vote: [70, 100],        // a1_vonc: the Senate removes Valorum, and by a wide margin
    chancellor: 'pal',           // SW.electionFinish: Palpatine in 32 BBY, and again in 28 BBY
    vc_vote: [0, 45],            // rec_vonc_chancellor: no motion against him carries
    rc_lead: 'inst',             // SW.caucusCongressApply: the Institutionalists lead, with Organa in the chair
    quigon_alive: 0,             // a1_battle_of_naboo
    tl_vote: [55, 100],          // a3_term_limit: his term is extended
    mca_vote: [0, 45],           // a3_mca: the Military Creation Act never passes
    geo_oversight: [0, 45],      // a3_geonosis: the Senate does not command the clones itself...
    geo_powers: [55, 100],       // ...it gives the Chancellor emergency powers
    farr_murder: true,           // a4_farr_murder: Lolo Purs's poison works
    sa_vote: [55, 100],          // a4_security_act
    it_vote: [55, 100]           // a4_indefinite_term
  };

  // a user interface that shows nothing
  SW.historyUI = function () {
    var ui = {over: false};
    ['beginGame', 'displayContent', 'displayDecks', 'displayHand', 'displayPinnedCards', 'displayChoices',
      'removeChoices', 'beginOutput', 'endOutput', 'newPage', 'setStyle', 'signal', 'setBg', 'setSprites',
      'setSpriteStyle', 'audio'].forEach(function (k) { ui[k] = function () {}; });
    ui.displayGameOver = function () { ui.over = true; };
    return ui;
  };

  function seen(V, id) { return (V && V[id]) > 0; }
  var SIDIOUS_HIDDEN = function (Q) { return !(Q.sidious_known || Q.sidious_defeated || Q.sidious_fled || Q.pal_disgraced || Q.pal_arrested); };
  var PAL_IN_OFFICE = function (Q) { return Q.chancellor_bloc === 'pal' && Q.chancellor === 'Palpatine'; };
  var PAL_LARGEST = function (Q) {
    var pal = Q.pal_r || 0;
    return (Q.parties || []).every(function (b) { return b === 'pal' || (Q[b + '_r'] || 0) <= pal; });
  };
  var NO_LATER = function (Q) {
    return !(Q.banking_seizure_seen || Q.delegation_formed || Q.temple_bombing_seen || Q.fives_seen || Q.governors ||
      Q.sector_seen || Q.sifo_seen || Q.labyrinth_seen || Q.false_flag_seen);
  };

  // The record each later episode starts from: its timeline (the entries with a line, which the player reads in
  // the Holocron) and the conditions the films imply (the entries with only a label). test(Q, visits).
  var BEFORE_24 = [
    {when: '33 BBY', line: 'The Senate debated a tax on the trade routes to the outlying systems.',
      test: function (Q) { return Q.trade_tax_proposed > 0; }},
    {when: '33 BBY', line: 'The Senate let the Trade Federation arm itself against pirates.',
      test: function (Q) { return Q.tf_droids > 0 && !Q.tf_droids_limited; }},
    {when: '33 BBY', line: 'Radicals of the Nebula Front tried to kill Chancellor Valorum at Eriadu.',
      test: function (Q, V) { return seen(V, 'a1_eriadu_summit'); }},
    {when: '33 BBY', line: 'The Jedi put down the Yinchorri uprising.',
      test: function (Q, V) { return seen(V, 'a1_yinchorri'); }},
    {when: '32 BBY', line: 'The Trade Federation blockaded and then invaded Naboo, while the Senate argued over procedure.',
      test: function (Q, V) { return seen(V, 'a1_naboo_invasion'); }},
    {when: '32 BBY', line: 'Queen Amidala moved a Vote of No Confidence in Chancellor Valorum, and it carried.',
      test: function (Q) { return Q.vonc_passed > 0 && Q.valorum_fallen > 0; }},
    {when: '32 BBY', line: 'The Senate elected Senator Palpatine of Naboo Supreme Chancellor over Bail Antilles and Ainlee Teem.',
      test: function (Q) { return PAL_IN_OFFICE(Q) && Q.chancellor_since >= 12 && Q.chancellor_since < 24; }},
    {when: '32 BBY', line: 'The Naboo took back their world. Qui-Gon Jinn fell in the battle, and Viceroy Gunray was sent to Coruscant for trial.',
      test: function (Q) { return Q.naboo_free > 0 && !Q.quigon_alive && Q.anakin_found > 0 && Q.gunray_stage >= 1; }},
    {when: '32 BBY', line: 'Bail Organa took Bail Antilles\'s seat for Alderaan. He has led the Caucus ever since.',
      test: function (Q) { return Q.antilles_gone > 0 && Q.rc_lead === 'inst' && Q.rc_chair === 'Bail Organa'; }},
    {when: '32 to 28 BBY', line: 'Nute Gunray stood trial four times before the Supreme Court and kept his title and his fortune.',
      test: function (Q) { return !Q.gunray_convicted && !Q.gunray_testified && Q.gunray_stage >= 5; }},
    {when: '28 BBY', line: 'Padmé Amidala, her reign as Queen over, came to the Senate as the senator for Naboo.',
      test: function (Q) { return Q.padme_senator > 0 && Q.padme_alive > 0; }},
    {when: '28 BBY', line: 'Palpatine won a second four-year term.',
      test: function (Q) { return Q.pal_terms >= 2; }},
    {when: '24 BBY', line: 'Count Dooku called on the neglected worlds to leave the Republic, and the Separatist Crisis began.',
      test: function (Q) { return Q.dooku_movement > 0; }},
    {what: 'the story goes on', test: function (Q) { return !(Q.game_ending || Q.ending || Q.finale); }},
    {what: 'Sidious is undiscovered', test: SIDIOUS_HIDDEN},
    {what: 'the Caucus sits in opposition', test: function (Q) { return !Q.rc_in_govt && !Q.rc_chancellor; }},
    {what: 'Palpatine\'s bloc is the largest', test: PAL_LARGEST}
  ];
  var BEFORE_20 = [
    {when: '24 BBY', line: 'Palpatine\'s second term ran out, and the Senate let him stay in office for the duration of the crisis. Organa voted against.',
      test: function (Q) { return Q.term_extended > 0; }},
    {when: '24 to 22 BBY', line: 'Senator Amidala led the opposition to the Military Creation Act, and it never passed.',
      test: function (Q) { return Q.mca_result === 'failed'; }},
    {when: '23 BBY', line: 'Amidala kept up a quiet friendship with Mina Bonteri of Onderon, who had gone over to the Separatists.',
      test: function (Q) { return Q.bonteri_contact > 0; }},
    {when: '22 BBY', line: 'Assassins tried twice to kill Senator Amidala on Coruscant, and the Jedi took over her protection.',
      test: function (Q) { return Q.padme_attack_seen > 0 && Q.padme_jedi_guard > 0; }},
    {when: '22 BBY', line: 'Obi-Wan Kenobi found a clone army on Kamino, a world missing from the Jedi Archives.',
      test: function (Q) { return Q.kamino_known > 0 && Q.kamino_army > 0; }},
    {when: '22 BBY', line: 'On the motion of Representative Jar Jar Binks, the Senate gave the Chancellor emergency powers, and he raised the Grand Army of the Republic.',
      test: function (Q) { return Q.geo_outcome === 'powers' && Q.clones > 0; }},
    {when: '22 BBY', line: 'The war began at Geonosis, and the Separatist senators left the Senate.',
      test: function (Q) { return Q.war > 0 && Q.geonosis_seen > 0 && (Q.parties || []).indexOf('cis') < 0; }},
    {when: '22 BBY', line: 'The Jedi took command in the Grand Army.',
      test: function (Q) { return Q.jedi_generals > 0; }},
    {when: '22 BBY', line: 'The Caucus took seats on the Chancellor\'s Loyalist Committee.',
      test: function (Q) { return Q.loyalist_member > 0; }},
    {when: '21 BBY', line: 'Onaconda Farr of Rodia, with his world starving, came to terms with the Separatists. His own aide poisoned him later that year.',
      test: function (Q) { return Q.farr_compromised > 0 && Q.farr_dead > 0; }},
    {when: '21 BBY', line: 'Mina Bonteri was killed on Raxus after she moved for peace.',
      test: function (Q) { return Q.bonteri_dead > 0; }},
    {when: '21 BBY', line: 'The Senate debated a bill to deregulate the banks and pay for more clones. Amidala and Organa spoke against it.',
      test: function (Q) { return Q.banking_bill_seen > 0; }},
    {when: '21 BBY', line: 'After bombings on Coruscant, the Senate passed the Enhanced Security and Enforcement Act over the Caucus\'s objections.',
      test: function (Q) { return Q.security_act > 0; }},
    {when: '21 BBY', line: 'The Senate continued the Chancellor\'s mandate for as long as the war lasts.',
      test: function (Q) { return Q.election_suspended > 0; }},
    {what: 'Padmé is married, in secret', test: function (Q) { return Q.padme_married > 0 && Q.padme_alive > 0; }},
    {what: 'nothing from 19 BBY has happened yet', test: NO_LATER},
    {what: 'Dooku has not turned or died', test: function (Q) { return !Q.dooku_turned && !Q.dooku_dead; }},
    {what: 'nobody has found the clones\' chips', test: function (Q) { return !Q.chips_found; }},
    {what: 'at least 35% of the Senate has seceded', test: function (Q) { return (Q.seceded_total || 0) >= 35; }},
    {what: 'most of the Outer Rim\'s delegations have left', test: function (Q) { return (Q.outer_seceded || 0) >= 0.5; }},
    {what: 'the war stands close to even, the Republic slightly ahead', test: function (Q) { return Q.war_balance >= 0 && Q.war_balance <= 4; }},
    {what: 'four emergency powers or more', test: function (Q) { return (Q.emergency_powers || 0) >= 4; }}
  ];
  SW.HISTORY_CANON = {
    2: BEFORE_24.concat([
      {what: 'no war yet, and the Senate knows nothing of Kamino', test: function (Q) { return !Q.war && !Q.geonosis_seen && !Q.kamino_known; }},
      {what: 'nothing from after 24 BBY has happened yet', test: function (Q) { return !Q.mca_seen && NO_LATER(Q); }}
    ]),
    3: BEFORE_24.concat(BEFORE_20)
  };

  // The checks a history fails, by line or label.
  SW.historyMissing = function (Q, ep, visits, over) {
    var miss = [];
    if (over) miss.push('the story goes on');
    (SW.HISTORY_CANON[ep] || []).forEach(function (c) { if (!c.test(Q, visits || {})) miss.push(c.what || c.when + ': ' + c.line); });
    return miss;
  };

  // One way through the choices: the script's option where it has one; otherwise a Caucus that keeps its head
  // down (never courts, campaigns or spends), and leaves the standing budget as it is.
  var CHEAP_SKIP = /court|attack|_run$|el_run|campaign|\.hard$|\.pl_|el_pledge|eb_pledge|mandate|apologise|amends/;
  SW.historyPick = function (choices, rnd, sceneId) {
    var top = String(sceneId || '').split('.')[0], prefs = SW.HISTORY_SCRIPT[top] || [];
    for (var p = 0; p < prefs.length; p++) {
      var hit = choices.filter(function (x) { return x.c.id === top + '.' + prefs[p]; })[0];
      if (hit) return hit;
    }
    var budget = choices.filter(function (x) { return /^rec_budget\.(table|support)$/.test(x.c.id); })[0];
    if (budget) return budget;
    var cheap = choices.filter(function (x) { return !CHEAP_SKIP.test(x.c.id); });
    var pool = cheap.length ? cheap : choices;
    return pool[Math.floor(rnd() * pool.length)];
  };

  function chooseMatching(eng, re) {
    var cs = eng.getCurrentChoices() || [];
    for (var i = 0; i < cs.length; i++) if (re.test(cs[i].id) && cs[i].canChoose !== false) { eng.choose(i); return true; }
    return false;
  }

  // Plays the years from 33 BBY to each episode's start in turn (eps: 2, 3 or [2, 3]), so the later episode's
  // past is the earlier one's. At each start the run must meet that episode's checks; it stops at the first
  // that fails. Returns {eng, Q, ok, ep, missing, reason, states: {ep: state}}.
  // opts: {seeds, random, onStep}. tools/build_history.js seeds Math.random as well.
  SW.historyRun = function (Engine, game, eps, opts) {
    opts = opts || {};
    eps = [].concat(eps);
    var rnd = opts.random || Math.random;
    var ui = SW.historyUI();
    var eng = new Engine(ui, game);
    eng.achieve = function () {};
    eng._loadAchievements = function () {};
    eng.beginGame(opts.seeds);
    // the title menu, as a player would: a new game in The Phantom Menace
    var guard = 0;
    while (!eng.state.qualities.started && guard++ < 20) {
      if (!(chooseMatching(eng, /(^|\.)new_game$/) || chooseMatching(eng, /(^|\.)ep_tpm$/) || chooseMatching(eng, /(^|\.)begin$/))) break;
    }
    var Q = eng.state.qualities, states = {};
    var fail = function (ep, missing) { return {eng: eng, Q: Q, ok: false, ep: ep, missing: missing, reason: missing.join('; '), states: states}; };
    if (!Q.started) return fail(eps[0], ['the start']);
    // the pins apply, and the leaders' storylines wait for the player's own Caucus
    Q.in_history = 1;
    var steps = 0, lastTime = -1, same = 0;
    for (var e = 0; e < eps.length; e++) {
      var ep = eps[e], target = SW.EPISODES[ep].date;
      while (!eng.isGameOver() && steps++ < 12000) {
        var sc = eng.getCurrentScene();
        if (sc.isHand && Q.date >= target) break;
        if (Q.time === lastTime) same++; else { same = 0; lastTime = Q.time; }
        if (same > 400) return fail(ep, ['a stuck history at ' + eng.state.sceneId]);
        if (opts.onStep) opts.onStep(eng, Q);
        if (sc.isHand) {
          var hand = eng.state.currentHands[eng.state.sceneId] || [];
          var all = eng.getCurrentChoices() || [];
          var decks = all.filter(function (c) { return game.scenes[c.id].isDeck && c.canChoose; });
          var routine = hand.filter(function (c) { return c.id === 'ca_routine'; })[0];
          if (routine) { eng.playCard('ca_routine'); continue; }
          var dk = decks.filter(function (d) { return d.id.indexOf('caucus') >= 0; })[0] || decks[0];
          if (hand.length < sc.maxCards && dk) { var res = eng.drawCard(dk.id); if (res && res.id) continue; }
          if (hand.length) { eng.playCard(hand[0].id); continue; }
          return fail(ep, ['a stuck history with an empty hand']);
        }
        var choices = (eng.getCurrentChoices() || []).map(function (c, i) { return {c: c, i: i}; }).filter(function (x) { return x.c.canChoose; });
        if (!choices.length) return fail(ep, ['a stuck history at ' + eng.state.sceneId]);
        var pool = choices.filter(function (x) { return x.c.id !== 'easy_discard' && x.c.id !== 'go_back'; });
        eng.choose(SW.historyPick(pool.length ? pool : choices, rnd, eng.state.sceneId).i);
      }
      var missing = SW.historyMissing(Q, ep, eng.state.visits, eng.isGameOver());
      if (missing.length) return fail(ep, missing);
      states[ep] = SW.historyState(eng, ep);
    }
    return {eng: eng, Q: Q, ok: true, ep: eps[eps.length - 1], missing: [], reason: '', states: states};
  };

  // The state a history reached, made ready to save: the player's turn begins at the episode's crawl.
  SW.historyState = function (eng, ep) {
    var state = JSON.parse(JSON.stringify(eng.getExportableState()));
    state.currentHands = {};
    state.lastPlayedCard = null;
    state.lastDrawnCard = null;
    state.currentRandomState = null;
    var Q = state.qualities;
    Q.episode = ep;
    Q.in_history = 0;
    Q.turn_actions = 0;
    // a Caucus that kept its head down for years has hoarded capital; the player starts with a working purse
    Q.capital = Math.min(Q.capital, ep === 2 ? 4 : 3);
    return state;
  };

  // Called once the title menu has chosen a later episode (Q.history_pending): continues the game from the
  // set history (SW.HISTORY_STATES, from history_states.js), at the episode's opening crawl, with this game's
  // own dice. Must run outside the engine's own scene processing (game.js calls it from a timer; the
  // simulator between steps). Returns {ok, seed}, or null when no later episode is pending.
  SW.historyHandoff = function (eng) {
    var Q = eng.state.qualities, ep = Q.history_pending;
    if (!ep || !eng.game) return null;
    var saved = SW.HISTORY_STATES && SW.HISTORY_STATES[ep];
    if (!saved || !saved.state) {
      // the build always writes both histories; without them, begin at the beginning
      Q.history_pending = 0; Q.episode = 1; Q.history_failed = ep;
      eng.goToScene('root.setup');
      return {ok: false, seed: 0};
    }
    var state = JSON.parse(JSON.stringify(saved.state));
    state.currentRandomState = eng.random.getState();
    eng.setState(state);
    eng.goToScene('episode_crawl');
    return {ok: true, seed: saved.seed};
  };

  // The Holocron's record of the years before a later episode: its timeline, as checked.
  SW.historyRecordHtml = function (Q) {
    var ep = Q && Q.episode;
    var lines = (SW.HISTORY_CANON[ep] || []).filter(function (c) { return c.line; });
    if (!lines.length) return '';
    return '<ul class="history-record">' + lines.map(function (c) { return '<li><b>' + c.when + '.</b> ' + c.line + '</li>'; }).join('') + '</ul>';
  };

  g.SW = SW;
  if (typeof module !== 'undefined' && module.exports) module.exports = SW;
})(typeof window !== 'undefined' ? window : globalThis);
