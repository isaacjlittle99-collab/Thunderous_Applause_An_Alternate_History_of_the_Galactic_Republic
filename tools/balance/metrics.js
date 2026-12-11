// One flat record per simulated game, for tools/balance.js.
// Every field is a number or a short string, so that runs can be summed, compared and stored as JSON.
'use strict';

const WINGS = ['inst', 'rimward', 'pacifist', 'hawk'];
// The paths to victory: each wing's road carried to its end, or charges against him that stick.
// The game's own list (SW.PATHS) is used when it has one.
const PATH_IDS = ['inst', 'rimward', 'pacifist', 'hawk', 'unmask'];
const PATHS_FALLBACK = {
  inst: Q => Q.charter_ratified, rimward: Q => (Q.road_rimward || 0) >= 3, pacifist: Q => (Q.road_pacifist || 0) >= 3,
  hawk: Q => (Q.road_hawk || 0) >= 3, unmask: Q => Q.charges_ok
};
function pathsDone(SW, Q) {
  if (SW.PATHS) return Object.keys(SW.PATHS).filter(p => SW.PATHS[p].done(Q));
  return PATH_IDS.filter(p => PATHS_FALLBACK[p](Q));
}

// which way through the crisis a game took
function route(Q, visits) {
  if (Q.gambit_kind === 'exposed') return 'unmasked in the Senate';
  if (Q.gambit_kind === 'coup') return 'coup from outside office';
  if (Q.gambit_kind === 'decree') return Q.peace_achieved ? 'decree after peace' : 'decree after victory';
  if (visits && visits.fin_coruscant) return 'Jedi arrest (' + (Q.known_by || 'none') + ')';
  return 'lost before the finale';
}

const num = v => (typeof v === 'number' && isFinite(v) ? Math.round(v * 100) / 100 : 0);
const flag = v => (v ? 1 : 0);

// SW: the game's script module; Q: the final qualities; r: what the simulator returned for the game;
// extra: the simulator's per-game counters (failures, road steps tried and taken)
function gameRow(SW, Q, r, extra) {
  const t = r.trace || {};
  const visits = r.visits || {};
  const chancellors = (t.chancellors || []).filter(c => !c.startsWith('33:'));
  const done = pathsDone(SW, Q);
  const good = flag(SW.goodEnding(Q));
  const row = {
    g: extra.g,
    ending: Q.ending || (r.stuck ? 'STUCK' : 'none'),
    good,
    path: done.join('+'),
    path_done: flag(done.length),
    good_without_path: flag(good && !done.length),
    beaten: flag(Q.sidious_defeated),
    restored: flag(Q.restoration_passed),
    finale: flag(Q.finale),
    route: route(Q, visits),
    first_win: flag(chancellors.length && chancellors[0].endsWith(':rc')),
    rc_chancellor_ever: flag(Q.rc_was_chancellor),
    rc_chancellor_end: flag(Q.chancellor_bloc === 'rc'),
    pal_chancellor: flag(Q.pal_was_chancellor),
    war: flag(Q.geonosis_seen),
    debt: num(Q.debt || 0),
    crises_bacta: num(Q.bacta_crises || 0),
    crises_tibanna: num(Q.tibanna_crises || 0),
    crises_spice: num(Q.spice_crises || 0),
    worlds_lost: num(Q.worlds_lost || 0),
    budget_defeats: num(Q.budget_defeats_total || 0),
    budget_falls: num(Q.budget_falls || 0),
    core_revolts: num(Q.core_revolts || 0),
    faith: num(Q.faith),
    fear: num(Q.fear),
    corruption: num(Q.corruption),
    emergency_powers: num(Q.emergency_powers),
    evidence: num(Q.evidence),
    turns: num(Q.time),
    capital: num(Q.capital),
    rc_seats: num(Q.rc_r || 0),
    safeguards: num(SW.safeguardCount ? SW.safeguardCount(Q) : 0),
    // the case against him: named, briefed to friends in the Senate, worked on, ready, laid and stuck
    sith_named: flag(Q.sith_named),
    case_briefed: flag(Q.case_briefed),
    investigations: num(visits.ca_investigate || 0),
    case_ready_seen: flag(visits.rec_case_ready),
    charges_laid: num(visits.fin_charges || 0),
    charges_ok: flag(Q.charges_ok),
    hunt_routes: flag(Q.hunt_routes),
    hunted: num(visits.ca_hunt || 0),
    // the finale's verdicts: the Jedi's arrest, our own forces' arrest, and the fight for the capital
    arrest_score: num(Q.arrest_score || 0),
    cha_score: num(Q.cha_arrest_score || 0),
    gb_ratio: num(Q.gb_ratio || 0),
    anakin_fall: num(Q.anakin_fall),
    // how the war stood at the end (the war score is 9 in peacetime)
    war_balance: num(Q.war_balance || 0),
    war_score: num(SW.warScore ? SW.warScore(Q) : 0),
    // failures, counted for this game alone
    errors: extra.errors || 0,
    stuck: flag(r.stuck),
    nan: extra.nan || 0,
    premise: extra.premise || 0,
    text: extra.text || 0
  };
  for (const p of PATH_IDS) row['path_' + p] = flag(done.indexOf(p) >= 0);
  // each wing's road: whether the wing ever led the Caucus, whether its road was ever ours, how often its card was played, the level reached, and for each
  // step how often it was shown but locked, tried, and failed
  for (const f of WINGS) {
    row['led_' + f] = flag(t.led && t.led[f]);
    row['ours_' + f] = flag(t.ours && t.ours[f]);
    row['card_' + f] = num(visits['ca_road_' + f] || 0);
    row['road_' + f] = num(Q['road_' + f] || 0);
    for (let s = 1; s <= 3; s++) {
      row['locked_' + f + s] = num((extra.roadLocked || {})[f + s] || 0);
      row['try_' + f + s] = num((extra.roadTry || {})[f + s] || 0);
      row['fail_' + f + s] = num((extra.roadFail || {})[f + s] || 0);
      // whether the wing, leading, ever waited at this step, and whether the step's own condition was ever met then
      row['at_' + f + s] = flag((extra.roadAt || {})[f + s]);
      row['met_' + f + s] = flag((extra.roadMet || {})[f + s]);
    }
  }
  return row;
}

module.exports = {gameRow, route, WINGS, PATH_IDS};
