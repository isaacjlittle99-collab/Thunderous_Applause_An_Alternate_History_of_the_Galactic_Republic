/*
 * history.js - how a later episode begins: history plays itself.
 *
 * Attack of the Clones and Revenge of the Sith start years into the story. Rather than invent the galaxy
 * at that date, a second copy of the game plays the years before it behind a stub interface, as a passive
 * Caucus would (the same engine calls tools/sim.js makes: drawCard, playCard, choose). Every flag the
 * earlier acts set is set the way a played game sets it. The run must reach the episode's start true to
 * the films (Palpatine in office, the Separatist crisis or the war, his powers, Sidious undiscovered);
 * otherwise it is played again, up to five times, and the last fallback forces the missing facts.
 *
 * Works in the browser (window.SW, called from game.js) and in Node (tools/sim.js and the test suites).
 * No DOM access in here.
 */
(function (g) {
  'use strict';
  var SW = g.SW || (typeof require === 'function' ? require('./sw.js') : null);

  SW.HISTORY_TRIES = 5;

  // a user interface that shows nothing
  SW.historyUI = function () {
    var ui = {over: false};
    ['beginGame', 'displayContent', 'displayDecks', 'displayHand', 'displayPinnedCards', 'displayChoices',
      'removeChoices', 'beginOutput', 'endOutput', 'newPage', 'setStyle', 'signal', 'setBg', 'setSprites',
      'setSpriteStyle', 'audio'].forEach(function (k) { ui[k] = function () {}; });
    ui.displayGameOver = function () { ui.over = true; };
    return ui;
  };

  // The canon each episode starts from. Returns the facts that do not hold.
  SW.historyMissing = function (Q, ep, over) {
    var miss = [];
    if (over || Q.game_ending || Q.ending || Q.finale) miss.push('the story ended');
    if (Q.sidious_known || Q.sidious_defeated || Q.sidious_fled || Q.pal_disgraced || Q.pal_arrested) miss.push('Sidious undiscovered');
    if (!(Q.chancellor_bloc === 'pal' && Q.chancellor === 'Palpatine')) miss.push('Palpatine in office');
    if (ep === 2) {
      if (!Q.dooku_movement) miss.push("Dooku's movement");
      if (Q.war || Q.geonosis_seen) miss.push('no war yet');
    }
    if (ep === 3) {
      if (!(Q.war && Q.geonosis_seen)) miss.push('the war');
      if (!(Q.kamino_army && Q.clones > 0)) miss.push('the clone army');
      if ((Q.emergency_powers || 0) < 4) miss.push('four emergency powers');
    }
    return miss;
  };

  // One way through the choices: a Caucus that keeps its head down (never courts, campaigns or spends).
  var CHEAP_SKIP = /court|attack|_run$|el_run|campaign|\.hard$|\.pl_|el_pledge|eb_pledge|mandate|apologise|amends/;
  SW.historyPick = function (choices, rnd) {
    var tally = choices.filter(function (x) { return x.c.id.indexOf('el_tally') >= 0; })[0];
    if (tally) return tally;
    // nor does it redraw the standing budget: it tables the bill unchanged, or backs the government's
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

  // Plays one history from 33 BBY to the episode's start. Returns {eng, Q, ok, missing, reason}.
  SW.historyRun = function (Engine, game, ep, opts) {
    opts = opts || {};
    var rnd = opts.random || Math.random;
    var target = SW.EPISODES[ep].date;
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
    var Q = eng.state.qualities;
    if (!Q.started) return {eng: eng, Q: Q, ok: false, missing: ['the start'], reason: 'menu'};
    // the leaders' storylines belong to the player's own Caucus, not to the history before it
    Q.in_history = 1;
    var steps = 0, lastTime = -1, same = 0;
    while (!eng.isGameOver() && steps++ < 8000) {
      var sc = eng.getCurrentScene();
      if (sc.isHand && Q.date >= target) break;
      if (Q.time === lastTime) same++; else { same = 0; lastTime = Q.time; }
      if (same > 400) return {eng: eng, Q: Q, ok: false, missing: ['a stuck history'], reason: 'loop at ' + eng.state.sceneId};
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
        return {eng: eng, Q: Q, ok: false, missing: ['a stuck history'], reason: 'empty hand'};
      }
      var choices = (eng.getCurrentChoices() || []).map(function (c, i) { return {c: c, i: i}; }).filter(function (x) { return x.c.canChoose; });
      if (!choices.length) return {eng: eng, Q: Q, ok: false, missing: ['a stuck history'], reason: 'no choices at ' + eng.state.sceneId};
      var pool = choices.filter(function (x) { return x.c.id !== 'easy_discard' && x.c.id !== 'go_back'; });
      eng.choose(SW.historyPick(pool.length ? pool : choices, rnd).i);
    }
    var missing = SW.historyMissing(Q, ep, eng.isGameOver());
    return {eng: eng, Q: Q, ok: !missing.length, missing: missing, reason: missing.join(', ')};
  };

  // Forces what a history left out. Only used when five histories in a row went astray, and only on
  // one that did not end the story.
  SW.historyForce = function (Q, ep) {
    var forced = [];
    if (!(Q.chancellor_bloc === 'pal' && Q.chancellor === 'Palpatine')) {
      SW.installChancellor(Q, 'pal');
      Q.chancellor = 'Palpatine';
      Q.pal_was_chancellor = 1;
      if (!(Q.pal_terms >= 1)) Q.pal_terms = 1;
      SW.recomputeGovt(Q);
      forced.push('Palpatine in office');
    }
    if (ep === 2 && !Q.dooku_movement) {
      Q.dooku_movement = 1; Q.cis_formed = 1;
      if (Q.parties.indexOf('cis') < 0) Q.parties.push('cis');
      forced.push("Dooku's movement");
    }
    if (ep === 3) {
      if (!Q.kamino_army) { Q.kamino_army = 1; Q.kamino_known = 1; forced.push('the clone army'); }
      if (!(Q.clones > 0)) Q.clones = 3;
      if ((Q.emergency_powers || 0) < 4) { Q.emergency_powers = 4; forced.push('four emergency powers'); }
    }
    SW.everyVisit(Q);
    return forced;
  };

  // Plays history to the episode's start, up to five times, and returns the engine state to continue from.
  // {state, tries, forced, missing}; state is null only if no history reached the date at all.
  SW.playHistory = function (Engine, game, ep, opts) {
    opts = opts || {};
    var tries = opts.tries || SW.HISTORY_TRIES, best = null, log = [];
    for (var t = 0; t < tries; t++) {
      var run = SW.historyRun(Engine, game, ep, opts);
      log.push(run.reason || 'ok');
      if (run.ok) { best = run; break; }
      // keep the closest history that did not end the story or stall
      var usable = run.missing.indexOf('the story ended') < 0 && run.missing.indexOf('a stuck history') < 0 &&
        run.missing.indexOf('Sidious undiscovered') < 0 && run.missing.indexOf('the war') < 0 && run.missing.indexOf('no war yet') < 0 && run.Q.started;
      if (usable && (!best || run.missing.length < best.missing.length)) best = run;
    }
    if (!best) return {state: null, tries: log.length, forced: [], log: log};
    var forced = best.ok ? [] : SW.historyForce(best.Q, ep);
    var state = JSON.parse(JSON.stringify(best.eng.getExportableState()));
    state.currentHands = {};
    state.lastPlayedCard = null;
    state.lastDrawnCard = null;
    var Q = state.qualities;
    Q.episode = ep;
    Q.in_history = 0;
    Q.history_tries = log.length;
    Q.history_forced = forced.length ? forced.join(', ') : '';
    Q.turn_actions = 0;
    // a Caucus that kept its head down for years has hoarded capital; the player starts with a working purse
    Q.capital = Math.min(Q.capital, ep === 2 ? 4 : 3);
    return {state: state, tries: log.length, forced: forced, log: log};
  };

  // Called once the title menu has chosen a later episode (Q.history_pending): plays history in a second
  // engine and continues the real game from it, at the episode's opening crawl. Must run outside the
  // engine's own scene processing (game.js calls it from a timer; the simulator between steps).
  SW.historyHandoff = function (eng, opts) {
    var Q = eng.state.qualities, ep = Q.history_pending;
    if (!ep || !eng.game) return null;
    var res = SW.playHistory(eng.constructor, eng.game, ep, opts);
    if (!res.state) {
      // no history reached the episode at all (it should not happen): begin at the beginning instead
      Q.history_pending = 0; Q.episode = 1; Q.history_failed = ep;
      eng.goToScene('root.setup');
      return res;
    }
    eng.setState(res.state);
    eng.goToScene('episode_crawl');
    return res;
  };

  g.SW = SW;
  if (typeof module !== 'undefined' && module.exports) module.exports = SW;
})(typeof window !== 'undefined' ? window : globalThis);
