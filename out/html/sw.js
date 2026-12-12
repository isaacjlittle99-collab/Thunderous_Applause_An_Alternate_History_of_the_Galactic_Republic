/*
 * sw.js - shared game logic for "Thunderous Applause".
 *
 * Plain functions over the qualities object (Q), so the same code runs in the
 * browser (window.SW) and in Node test harnesses (require('./sw.js')).
 * No DOM access in here.
 */
(function (g) {
  'use strict';

  var SW = {};
  // test-only switches for the simulator (SW_OFF=gavel,bought,...); always empty in the browser
  SW.OFF = (typeof process !== 'undefined' && process.env && process.env.SW_OFF) ? process.env.SW_OFF.split(',') : [];
  SW.off = function (k) { return SW.OFF.indexOf(k) >= 0; };
  SW.SAVE_VERSION = 1;

  // ---------------------------------------------------------------- metadata
  SW.REGIONS = ['core', 'colonies', 'midrim', 'outer', 'corporate'];
  SW.REGION_NAMES = {
    core: 'Core Worlds', colonies: 'Colonies & Inner Rim', midrim: 'Mid Rim & Expansion Region',
    outer: 'Outer Rim Territories', corporate: 'Corporate holdings'
  };
  SW.BASE_WEIGHTS = {core: 18, colonies: 17, midrim: 22, outer: 27, corporate: 16};

  SW.BLOCS = ['rc', 'mod', 'pal', 'guild', 'rim', 'sec', 'ind', 'cis', 'rfc'];
  SW.BLOC_COLORS = {
    rc: '#3b82c4', mod: '#cfc7a4', pal: '#b3141b', guild: '#c58b2b', rim: '#d9661f',
    sec: '#6d7a84', ind: '#6b9e78', cis: '#8a5cb8', rfc: '#e8b84a'
  };
  SW.BLOC_DEFAULT_NAMES = {
    rc: 'Ruusan Caucus', mod: 'Core Moderates', pal: 'Chommell Circle', guild: 'Commerce Guilds',
    rim: 'Rimward Coalition', sec: 'Security Bloc', ind: 'Independents', cis: 'Separatist Caucus',
    rfc: 'Rim Freedom Caucus'
  };
  SW.BLOC_SHORT = {rc: 'RC', mod: 'CM', pal: 'CC', guild: 'CG', rim: 'RW', sec: 'SB', ind: 'IND', cis: 'SEP', rfc: 'RFC'};

  SW.FACTIONS = ['inst', 'rimward', 'pacifist', 'hawk'];
  SW.FACTION_NAMES = {inst: 'Institutionalists', rimward: 'Rimward wing', pacifist: 'Pacifists', hawk: 'Hawks'};

  SW.COMMITTEES = ['finance', 'judiciary', 'security', 'rimaffairs', 'constitution', 'jedi'];
  SW.COMMITTEE_NAMES = {
    finance: 'Finance & Commerce', judiciary: 'Judiciary & Intelligence',
    security: 'Security & Defence', rimaffairs: 'Outer Rim Affairs',
    constitution: 'Constitutional Affairs', jedi: 'Jedi Affairs'
  };
  // what each chair is worth in leverage when a government shares them out
  SW.COMMITTEE_COST = {finance: 20, judiciary: 20, security: 10, rimaffairs: 10, constitution: 5, jedi: 5};
  // Patronage: each committee's own way of buying friends, until the Senate's corruption reforms are complete.
  // region: where it buys support; act: what a bloc's ministry is said to have done.
  // Patronage: six kinds for each of four committees, each boosting one region. A card offers one, picked afresh
  // whenever the card is drawn; the ministries rotate through them too. Variant k is SW.PORK[c][k - 1], and the
  // card's option @patronage_k shows it. act: how The Committees Report puts it.
  SW.PORK = {
    finance: [
      {region: 'midrim', act: 'handed out hyperlane subsidies to friendly sectors'},
      {region: 'core', act: 'let friendly Core banks underwrite the Republic\'s bonds'},
      {region: 'colonies', act: 'handed the Corellian Run\'s customs posts to friendly sectors'},
      {region: 'midrim', act: 'paid price supports to friendly agriworlds'},
      {region: 'outer', act: 'paid friendly Rim worlds to rebuild their spaceports'},
      {region: 'colonies', act: 'gave the Republic\'s freight contracts to friendly haulers'}
    ],
    judiciary: [
      {region: 'core', act: 'filled Coruscant\'s judgeships with friends'},
      {region: 'colonies', act: 'quietly closed the investigations into friendly senators'},
      {region: 'midrim', act: 'leased listening posts from friendly worlds at inflated rents'},
      {region: 'outer', act: 'appointed friendly sector magistrates on the Rim'},
      {region: 'midrim', act: 'dropped the charges against friendly shipping magnates'},
      {region: 'core', act: 'gave the Bureau of Intelligence\'s contracts to friendly firms'}
    ],
    security: [
      {region: 'colonies', act: 'steered warship contracts to the yards of Fondor'},
      {region: 'midrim', act: 'built new Judicial bases on friendly worlds'},
      {region: 'core', act: 'bought the Judicial Forces\' blasters from friendly armsmakers'},
      {region: 'outer', act: 'put friendly sector militias on the Republic\'s payroll'},
      {region: 'outer', act: 'bought the Judicial Forces\' fuel from friendly refineries'},
      {region: 'colonies', act: 'handed Judicial commissions to friendly families'}
    ],
    rimaffairs: [
      {region: 'outer', act: 'routed relief contracts through friendly governors'},
      {region: 'outer', act: 'built hyperspace beacons in friendly sectors'},
      {region: 'midrim', act: 'granted colonisation charters in the Expansion Region to friends'},
      {region: 'outer', act: 'recognised friendly claimants in disputed Rim systems'},
      {region: 'core', act: 'sold Rim mining charters to friendly Core firms'},
      {region: 'midrim', act: 'paid friendly Mid Rim worlds to resettle Rim refugees'}
    ]
  };
  SW.porkOk = function (Q) { return !Q.senators_expelled; };
  // a random kind other than the last one offered (q: the quality that remembers it)
  SW.porkRoll = function (Q, c, q) {
    var n = (SW.PORK[c] || []).length, cur = Q[q] || 0, k;
    if (!n) return 0;
    if (cur < 1 || cur > n || n < 2) k = 1 + Math.floor(SW.rnd() * n);
    else { k = 1 + Math.floor(SW.rnd() * (n - 1)); if (k >= cur) k++; }
    Q[q] = Math.min(n, Math.max(1, k));
    return Q[q];
  };
  // run when a committee card is drawn: which kind of patronage it offers this time
  SW.porkPick = function (Q, c) { return SW.porkRoll(Q, c, 'pork_v_' + c); };
  // b: 'rc' for the Caucus's own card, or the bloc whose ministry hands it out; k: which kind (a ministry picks its own)
  SW.porkBarrel = function (Q, c, b, k) {
    if (!SW.PORK[c] || !SW.porkOk(Q)) return;
    if (!k) k = SW.porkRoll(Q, c, 'pork_mv_' + c);
    var P = SW.PORK[c][k - 1] || SW.PORK[c][0];
    Q.pork_said = P.act;
    if (b === 'rc') {
      Q.capital += 1; Q[P.region + '_rc'] = (Q[P.region + '_rc'] || 0) + 1.5; Q.corruption += 1.5; Q.faith -= 1;
    } else {
      Q[P.region + '_' + b] = (Q[P.region + '_' + b] || 0) * 1.04; Q.corruption += 1; Q.faith -= 0.5;
    }
    Q.pork_count = (Q.pork_count || 0) + 1;
    SW.computeSupport(Q);
  };

  // Every card / event timer named here is decremented by one each turn.
  SW.TIMERS = [
    'advisor_action', 'shuffle', 'contributions', 'campaign', 'media', 'relations', 'platform',
    'enemy', 'confront', 'pact', 'investigate', 'hunt', 'jedi', 'rim_outreach', 'peace', 'disunity', 'wroad', 'circle', 'idea',
    'civil', 'routine', 'leader_moment', 'bacta_crisis', 'tibanna_crisis', 'spice_crisis', 'banking_clan', 'debt_crisis', 'core_revolt', 'credits',
    'finance', 'judiciary', 'security', 'rimaffairs', 'constitution', 'jedi_affairs', 'diplomacy', 'clone_oversight',
    'coalition', 'shuffle_committees', 'emergency_measures',
    'corruption_scandal', 'piracy', 'famine', 'embargo', 'secession', 'profiteering', 'protest',
    'assassination', 'leak', 'unease', 'sunset', 'battle', 'gunray', 'pal_media', 'faction_crisis',
    'last_days', 'coalition_strain', 'leadership', 'faction_leader', 'bureau_reform', 'scheme',
    'trail', 'world_election', 'referendum', 'recall', 'case', 'congress', 'hutt_offer', 'hutt_rep', 'militia', 'lead_event', 'chan_peace', 'ability'
  ];

  // Initial pairwise affinity of each bloc for each potential partner/candidate bloc (0-100).
  SW.AFFINITY = {
    rc:    {rc: 100, mod: 60, pal: 40, guild: 10, rim: 45, sec: 25, ind: 50, cis: 5,  rfc: 60},
    mod:   {rc: 55, mod: 100, pal: 45, guild: 45, rim: 20, sec: 45, ind: 55, cis: 10, rfc: 20},
    pal:   {rc: 35, mod: 45, pal: 100, guild: 30, rim: 25, sec: 60, ind: 40, cis: 5,  rfc: 15},
    guild: {rc: 10, mod: 45, pal: 40, guild: 100, rim: 20, sec: 35, ind: 35, cis: 45, rfc: 5},
    rim:   {rc: 45, mod: 15, pal: 30, guild: 15, rim: 100, sec: 10, ind: 45, cis: 40, rfc: 70},
    sec:   {rc: 25, mod: 45, pal: 60, guild: 30, rim: 5,  sec: 100, ind: 30, cis: 0,  rfc: 5},
    ind:   {rc: 45, mod: 50, pal: 45, guild: 35, rim: 40, sec: 30, ind: 100, cis: 20, rfc: 35},
    cis:   {rc: 5,  mod: 10, pal: 5,  guild: 50, rim: 40, sec: 0,  ind: 20, cis: 100, rfc: 20},
    rfc:   {rc: 50, mod: 15, pal: 15, guild: 5,  rim: 70, sec: 5,  ind: 35, cis: 25, rfc: 100}
  };

  // Regional support (raw, normalised later) for each bloc at the start.
  var START_SUPPORT = {
    core:      {rc: 22, mod: 34, pal: 5, guild: 10, rim: 1,  sec: 14, ind: 14},
    colonies:  {rc: 22, mod: 24, pal: 6, guild: 9,  rim: 6,  sec: 19, ind: 14},
    midrim:    {rc: 15, mod: 16, pal: 9, guild: 14, rim: 20, sec: 8,  ind: 18},
    outer:     {rc: 8,  mod: 8,  pal: 4, guild: 12, rim: 42, sec: 6,  ind: 20},
    corporate: {rc: 2,  mod: 10, pal: 2, guild: 70, rim: 4,  sec: 6,  ind: 6}
  };

  // ------------------------------------------------------------------ helpers
  SW.clamp = function (v, lo, hi) {
    v = +v;
    if (isNaN(v)) v = lo;
    return Math.max(lo, Math.min(hi, v));
  };
  SW.rnd = function () { return Math.random(); };
  SW.name = function (Q, b) { return (Q && Q[b + '_name']) || SW.BLOC_DEFAULT_NAMES[b] || b; };
  SW.color = function (b) { return SW.BLOC_COLORS[b] || '#888'; };
  SW.span = function (Q, b, text) {
    return '<span class="bloc" style="color:' + SW.color(b) + '">' + (text || SW.name(Q, b)) + '</span>';
  };
  SW.round1 = function (x) { return Math.round(x * 10) / 10; };

  // ------------------------------------------------------------------ defaults
  SW.DEFAULTS = function () {
    var D = {
      started: 1, save_version: SW.SAVE_VERSION, difficulty: 0,
      time: 1, bby: 33, month: 1, day: 0, months_per_turn: 3, date: 0, date_label: 'Q1, 33 BBY',
      act: 1, finale: 0, turn_actions: 0, new_session: 0, last_session_bby: 34,
      game_ending: 0, ending: '', force_end: 0,

      // senate
      chancellor: 'Valorum', chancellor_bloc: 'mod', chancellor_title: 'Supreme Chancellor',
      vice_chair: 'Mas Amedda', puppet_chancellor: 0,
      rc_leader: 'Bail Antilles', mod_leader: 'Finis Valorum', pal_leader: 'Palpatine',
      guild_leader: 'Lott Dod', rim_leader: 'Orn Free Taa', sec_leader: 'Orvos Hask',
      ind_leader: 'Tamsar Vell', cis_leader: 'Count Dooku', rfc_leader: 'Mira Tandeth',
      pal_name: 'Chommell Circle',
      cis_formed: 0, rfc_formed: 0,
      govt_blocs: ['mod', 'guild', 'sec', 'ind'], coalition_name: 'Commerce Coalition',
      rc_in_govt: 0, rc_toleration: 0, coalition_dissent: 0, minority_govt: 0,
      chair_finance: 'guild', chair_judiciary: 'mod', chair_security: 'sec', chair_rimaffairs: 'ind', chair_constitution: 'mod', chair_jedi: 'ind',
      leverage: 0, election_due: 0, next_election_date: 0, elections_held: 0,
      seceded_total: 0,

      // caucus
      inst_strength: 40, rimward_strength: 25, pacifist_strength: 20, hawk_strength: 15,
      rad_inst: 0, rad_rimward: 0, rad_pacifist: 0, rad_hawk: 0,
      caucus_unrest: 0, unrest_percent: 0,
      hawks_split: 0, rimward_split: 0, pacifists_resigned: 0,
      capital: 3, base_contrib: 2, treasury: 4, rc_momentum: 0,
      platform: '', main_enemy: '',

      // threat model
      grand_plan: 5, emergency_powers: 0, evidence: 0, jedi_suspicion: 0, senate_resolve: 0,
      corruption: 60, faith: 50, fear: 20, rim_hardship: 30, guild_embargo: 0,
      outer_sep: 15, midrim_sep: 8, corporate_sep: 20, sep_total: 0,
      dooku_movement: 0, war: 0, war_balance: 0, war_weariness: 0, war_turns: 0,
      anakin_found: 0, anakin_fall: 0, anakin_jedi: 0, shmi_freed: 0, shmi_dead: 0,
      quigon_alive: 0, padme_alive: 1, padme_senator: 0, padme_married: 0,
      dooku_turned: 0, dooku_doubt: 0, dooku_dead: 0, dooku_left: 0,
      kamino_army: 1, kamino_known: 0, kamino_secret_found: 0, chips_found: 0,
      sidious_known: 0, sidious_defeated: 0, sidious_method: '', evidence_public: 0,
      premature_accusations: 0, investigators_lost: 0,

      // key reforms (door-closers)
      emergency_sunset: 0, term_limits_protected: 0, army_oversight: 0, senate_guard_reformed: 0,
      jedi_independence: 0, banking_independent: 0, chips_removed: 0, rim_enfranchised: 0,
      anti_corruption: 0, constructive_vonc: 0,

      // policies / legacy
      slavery_abolished: 0, tf_broken_up: 0, banking_reformed: 0, clone_citizenship: 0,
      jedi_reformed: 0, rim_relief: 0, trade_tax: 0, holonet_free: 1, peace_talks: 0,
      federal_compact: 0, recognized_cis: 0, judicial_expansion: 0,

      // forces
      jedi_strength: 8, jedi_standing: 60, jedi_generals: 0, jedi_relation: 48, jedi_why: '', jedi_why_date: -99, jedi_exposure: 0, jedi_taint_ready: 0, jedi_taint_date: -99, jedi_taints: 0, o66_friends: 0, jedi_ask_ready: '', jedi_ask_date: -99, jedi_ask_hearing: 0, jedi_ask_corps: 0, jedi_ask_refusal: 0,
      judicial_forces: 3, member_forces: 1, pact_formed: 0, clones: 0, navy_loyalty: 50,
      governors: 0, droid_armies: 0,

      // finale state
      finale_day: 0, petition: 0, petition_signatures: 0, warrant: 0, arrest_result: '',
      order66: 0, empire_declared: 0, civil_war_result: '', restoration_passed: 0,
      jedi_coup: 0, hollow_crown: 0, admirals: 0, cis_victory: 0, dissolved: 0,
      free_republic: 0, sidious_contingency: 0, trial_held: 0,

      // advisors
      n_advisors: 0, max_advisors: 3,
      adv_antilles: 0, adv_organa: 0, adv_bel_iblis: 0, adv_farr: 0, adv_mothma: 0,
      adv_amidala: 0, adv_valorum: 0, adv_chuchi: 0, adv_breemu: 0, adv_bendon: 0, adv_papanoida: 0, adv_darsana: 0, adv_tills: 0, adv_away: '',
      farr_dead: 0, valorum_fallen: 0, valorum_scandal: 0, valorum_fell_date: -1, valorum_leads_mod: 0,

      // records
      support_records: [], senate_records: [],

      // misc ui
      pinnedCardsDescription: ''
    };
    // runtime flags and counters used by scenes (all start at zero)
    var ZERO = ["ab_vote", "ahsoka_saved", "anakin_fallen", "anakin_helped", "antilles_chancellor", "antilles_gone", "archive_gap_known", "arrest_delay", "arrest_plan_seen", "arrest_planned", "arrest_score", "arrest_seen", "assassin_hit", "banking_audit", "banking_bill_seen", "banking_dereg", "banking_seizure_seen", "banks_seized", "battle_idx", "battle_won", "bi_vote", "bk_vote", "blood_liberty", "bonteri_contact", "bonteri_dead", "bs_vote", "cc_vote", "charges_ok", "chip_removal", "civil_war_pending", "civil_war_seen", "clear_hand", "clone_trust", "contingency", "council_blocked", "council_seat_seen", "cr_vote", "crisis_months", "cw_ratio", "damask_seen", "deal_pct", "delegation_formed", "dooku_contact", "dooku_failed", "dooku_offer_seen", "el_active", "el_attack_ok", "el_attacked", "el_courted_guild", "el_courted_ind", "el_courted_mod", "el_courted_rim", "el_courted_sec", "el_has_mod", "el_has_pal", "el_has_rc", "el_has_rim", "el_has_sec", "el_invited", "el_pal_won", "election_suspended", "embargo_severe", "en_vote", "ep_cost", "eth_vote", "ethics_push", "false_flag_seen", "farr_compromised", "farr_famine_seen", "farr_foiled", "farr_murder_seen", "farr_protected", "farr_relation_broken", "fc_passed", "fc_sabotaged", "fc_vote", "ff_exposed", "ff_vote", "fives_alive", "fives_dead", "fives_result", "fives_seen", "free_press", "gambit", "gambit_bonus", "gambit_resolved", "gambit_response_seen", "game_over_reached", "gb_ratio", "geo_outcome", "geonosis_seen", "govt_fell", "guard_turned", "guild_grievance", "guild_money", "gunray_bonus", "gunray_chance", "gunray_convicted", "gunray_pct", "gunray_stage", "gunray_testified", "indefinite_seen", "inspect_found", "inst_crisis", "intel_runs", "investigators_protected", "it_vote", "jedi_reform", "kamino_early", "kamino_hunt", "kd_vote", "knows_wedding", "ko_vote", "ld_anakin_used_today", "ld_delegation_used_today", "ld_evidence_used_today", "ld_forces_used_today", "ld_guard_used_today", "ld_jedi_used_today", "ld_navy_used_today", "leak_pending", "leak_severity", "mca_seen", "mca_vote", "mothma_joined", "naboo_aid", "naboo_crisis", "naboo_free", "naboo_sympathy", "new_order_seen", "new_ruusan", "new_session_seen", "no_vote", "order66_failed", "order66_seen", "organa_funds", "ov_vote", "padme_attack_seen", "padme_hidden", "padme_jedi_guard", "padme_joined", "padme_trust", "pal_disgraced", "pal_terms", "pal_was_chancellor", "peace_achieved", "petition_possible", "petition_seen", "quigon_killed", "rc_chancellor_count", "rc_emergency_taken", "rc_terms", "rc_was_chancellor", "rec_vote", "regency_seen", "relief_fleet", "rest_vote", "restoration_seen", "rim_grievance", "sa_amended", "sa_vote", "satine_friend", "satine_mediation", "scandal_ours", "secession_shown", "sector_blocked", "sector_seen", "security_act", "security_act_seen", "security_audits", "seeds", "senate_jedi_pact", "sg_vote", "shuffle_changed", "sidious_free", "sidious_gone", "sifo_seen", "sith_told", "slavery_campaign", "sr_vote", "strike_seen", "sunset_lapsed", "tax_passed", "tax_stance", "tax_vote", "temple_bombing_seen", "term_crisis_seen", "term_extended", "tf_droids", "tf_droids_limited", "tf_inspections", "tf_probe", "tf_talks", "tfb_vote", "tl_vote", "trade_tax_proposed", "truth_seen", "unease_level", "valorum_leads", "vc_passed", "vc_vote", "vonc_failed", "vonc_passed", "vonc_rc", "vonc_vote", "war_begins_seen", "war_won", "war_won_seen", "wedding_accepted"];
    for (var z = 0; z < ZERO.length; z++) if (D[ZERO[z]] === undefined) D[ZERO[z]] = 0;
    var STR = ["all_ach_html", "arrest_mode", "battle_desc", "battle_name", "conceded_to", "el_backing", "el_incumbent", "el_sec_leader", "el_text", "el_winner", "ending_title", "gambit_kind", "game_ach_html", "geo_choice", "gunray_result", "inv_result", "known_by", "last_card_timer", "legacy_html", "lib_legend", "lost_chair", "mca_result", "petition_region", "scandal_bloc", "scandal_name", "session_changes", "session_legend", "split_kind", "strain_bloc", "strain_name", "sub_reborn", "summary_html", "vote_html"];
    for (var y = 0; y < STR.length; y++) if (D[STR[y]] === undefined) D[STR[y]] = '';
    var CZ = ['bloc_contest_ready', 'faction_contest_ready', 'contest_chance', 'contest_cost', 'contest_inc_out', 'contest_changed',
      'contest_backed_won', 'contest_backed_lost', 'contest_adv', 'contest_can_pay', 'tarkin_rising', 'leader_changes', 'leadership_contests', 'rim_sep_high',
      'inst_split_ready', 'rimward_split_ready', 'pacifist_split_ready', 'hawk_split_ready'];
    for (var cz = 0; cz < CZ.length; cz++) D[CZ[cz]] = 0;
    var CS = ['contest_kind', 'contest_group', 'contest_group_name', 'contest_inc_id', 'contest_ch_id', 'contest_inc', 'contest_inc_tag',
      'contest_inc_blurb', 'contest_ch', 'contest_ch_tag', 'contest_ch_blurb', 'contest_soft_id', 'contest_soft', 'contest_offer',
      'contest_adv_name', 'contest_winner', 'contest_winner_tag', 'contest_odds', 'contest_inc_demand', 'contest_ch_demand', 'contest_effect'];
    for (var cs = 0; cs < CS.length; cs++) D[CS[cs]] = '';
    for (var lg in SW.LEADER_START) {
      D[lg + '_leader_id'] = SW.LEADER_START[lg];
      D[lg + '_leader'] = SW.LEADERS[SW.LEADER_START[lg]].name;
      D[lg + '_favour'] = 0; D[lg + '_grudge'] = 0; D[lg + '_asked'] = -99; D['vote_boost_' + lg] = 0;
      if (SW.FACTIONS.indexOf(lg) >= 0) D[lg + '_leader_since'] = 0;
    }
    D.rc_lead_was = ''; D.rc_lead_since = 0; D.rcg_tired = '';
    for (var ak = 0; ak < SW.CAUCUS_IDS.length; ak++) D['advok_' + SW.CAUCUS_IDS[ak]] = 0;
    // party wings and congresses
    D.wings_seeded = 0; D.congresses_quiet = 0; D.congress_go = 0; D.pork_count = 0; D.pork_said = '';
    D.pork_v_finance = 0; D.pork_v_judiciary = 0; D.pork_v_security = 0; D.pork_v_rimaffairs = 0;
    D.pork_mv_finance = 0; D.pork_mv_judiciary = 0; D.pork_mv_security = 0; D.pork_mv_rimaffairs = 0;
    // what the ruling wings do
    var WBN = ['hutt_rules', 'hutt_terms', 'hutt_turned', 'hutt_offer_ok', 'hutt_turned_ready', 'hutt_offers', 'hutt_reprisals', 'hutt_gutted', 'hutt_joined',
      'militias', 'repeal_tried', 'repealed', 'repeal_vote', 'farr_return_ready', 'farr_returned', 'ld_hawks_used', 'hawks_fleets', 'no_purge', 'no_crowd', 'no_militias',
      'rim_obstruct', 'guilds_split', 'gs_split', 'lo_synd_seen', 'lo_raids_seen', 'radicals_steps_seen', 'hutt_slavery0', 'hutt_synd0', 'hutt_regs0', 'hutt_ryloth0', 'rc_lead_pacifist',
      'hutt_terms_seen', 'petition_lost', 'hawks_called', 'militia_events'];
    for (var wbn = 0; wbn < WBN.length; wbn++) D[WBN[wbn]] = 0;
    D.radicals_steps0 = -1; D.hutt_rep_kind = ''; D.hutt_turned_why = ''; D.rc_lead = '';
    // the Caucus's leaders
    D.rc_chair_id = ''; D.rc_chancellor_id = ''; D.rfc_founder = ''; D.corvane_sway = 0;
    for (var cli = 0; cli < SW.CAUCUS_IDS.length; cli++) { D['left_' + SW.CAUCUS_IDS[cli]] = 0; D['terms_' + SW.CAUCUS_IDS[cli]] = 0; D['ousted_n_' + SW.CAUCUS_IDS[cli]] = 0; D['cp_broken_' + SW.CAUCUS_IDS[cli]] = -99; D['stood_' + SW.CAUCUS_IDS[cli]] = 0; }
    // the leaders' storylines
    D.ls_ready = ''; D.ls_chair_prev = ''; D.ls_done = 0; D.in_history = 0; D.ls_title = 'Senator'; D.ls_office = 0; D.ls_amidala_lc = 0;
    // our Chancellor's ability
    D.ab_ok = 0; D.ab_can = 0; D.ab_label = ' '; D.ab_sub = ' '; D.ab_locked = ' '; D.ab_text = ' '; D.ab_breemu_budget = 0; D.ab_uses = 0;
    for (var abi = 0; abi < SW.CAUCUS_IDS.length; abi++) { D['ab_term_' + SW.CAUCUS_IDS[abi]] = 0; D['ab_n_' + SW.CAUCUS_IDS[abi]] = 0; }
    for (var lsi = 0; lsi < SW.CAUCUS_IDS.length; lsi++) { var lsk = 'ls_' + SW.CAUCUS_IDS[lsi]; D[lsk] = 0; D[lsk + '_road'] = ''; D[lsk + '_next'] = -99; }
    var LSF = ['ls_antilles_leverage', 'ls_organa_network', 'ls_breemu_approp', 'ls_papanoida_commission', 'ls_bendon_double', 'ls_mothma_open', 'ls_mothma_seats',
      'ls_amidala_inside', 'ls_bel_iblis_patrol', 'ls_farr_defiant', 'ls_farr_deal', 'ls_tills_unifier', 'ls_tills_double',
      'lsg_inst', 'lsg_rimward', 'lsg_pacifist', 'lsg_hawk', 'apx_antilles_ind', 'apx_organa_mod', 'apx_darsana_rim', 'apx_farr_rim', 'apx_farr_guild', 'apx_chuchi_ind', 'apx_amidala_ind'];
    for (var lsf = 0; lsf < LSF.length; lsf++) D[LSF[lsf]] = 0;
    // a wing in revolt while our Chancellor sits
    D.chair_revolt_ready = 0; D.chair_revolt_f = ''; D.chair_revolts = 0; D.crv_name = ''; D.crv_label = ''; D.crv_grv = ''; D.crv_own = 0; D.crv_odds = ' ';
    D.crv_base = 50; D.crv_for = 0; D.crv_against = 0; D.crv_won = 0; D.crv_how = ''; D.crv_walk = 0; D.cw_revolt = 0;
    // the chair's congress pledge
    D.cp_by = ''; D.cp_active = ''; D.cp_state = ''; D.cp_since = 0; D.cp_name = ''; D.cp_breaks = 0; D.cp_dec_seen = 0; D.cp_pow_seen = 0; D.cp_ept_seen = 0; D.cp_cuts_seen = 0;
    D.rival_id = ''; D.rival_name = ''; D.rival_heat = 0; D.rival_ready = 0; D.rival_events = 0; D.rv_ok = 0; D.rv_name = ''; D.rv_chair = ''; D.rv_f = ''; D.rv_wing = '';
    D.rv_wing_label = ''; D.rv_can_seat = 0; D.rcg_stew = '';
    for (var rsi = 0; rsi < SW.FACTIONS.length; rsi++) D['rival_stew_' + SW.FACTIONS[rsi]] = 0;
    D.cpb_ready = 0; D.cpb_who = ''; D.cpb_what = ''; D.cpb_how = ''; D.cpb_wing = ''; D.cpb_wing_label = ''; D.cpb_f = ''; D.rcg_kept = 0; D.rcg_kept_who = ''; D.crv_have = 'have'; D.crv_leader = '';
    // walkouts
    var WDS = ['walkout_ready', 'wk_wing', 'wk_wing_name', 'wk_bloc', 'wk_bloc_name', 'wk_leader', 'wk_leader_id', 'wk_winner', 'wk_winner_leader', 'wk_found', 'wk_join', 'wk_join_name', 'wk_grievance'];
    for (var wds = 0; wds < WDS.length; wds++) D[WDS[wds]] = '';
    var WDN = ['walkout_go', 'walkouts', 'splinters', 'wk_us', 'wk_cis', 'wk_govt', 'wk_govt_w'];
    for (var wdn = 0; wdn < WDN.length; wdn++) D[WDN[wdn]] = 0;
    D.wk_motive = ' '; D.wk_creed = ' '; D.lm_creed = ' ';
    // radicalism: per wing, and the unrest it causes
    for (var rdw in SW.WINGS) { D['rad_' + rdw] = 0; D['rad_why_' + rdw] = ''; D['rad_why2_' + rdw] = ''; D['rad_warned_' + rdw] = -99; }
    for (var rdb = 0; rdb < SW.CONGRESS_BLOCS.length; rdb++) D[SW.CONGRESS_BLOCS[rdb] + '_rad_crisis'] = -99;
    D.rr_go = 0; D.reforms_repealed = 0; D.rr_name = ' '; D.rr_line = ' '; D.rr_bloc = ' '; D.rr_minister = ' '; D.rr_committee = ' ';
    for (var rpf in SW.REPEALS) { D['since_' + rpf] = -1; D['repealed_' + rpf] = 0; }
    D.stoke_target = '';
    for (var cwf = 0; cwf < SW.FACTIONS.length; cwf++) { var cwx = SW.FACTIONS[cwf]; D['rad_why_' + cwx] = ''; D['rad_why2_' + cwx] = ''; D['cpush_' + cwx] = 0; D['cstr_prev_' + cwx] = -1; D['ousted_' + cwx] = 0; }
    D.el_ousted = 0; D.el_ousted_f = ''; D.el_ousted_text = ' '; D.ousters = 0;
    D.road_inst = 0; D.road_rimward = 0; D.road_pacifist = 0; D.road_hawk = 0; D.road_ok = 0; D.road_lead = ''; D.road_card_ok = 0; D.road_inst_ok = 0; D.road_satine_ok = 0; D.road_accord_ok = 0; D.road_strike_ok = 0; D.road_rim_charter_ok = 0; D.road_rim_home_ok = 0; D.road_acted = 0; D.road_gw_lost = 0; D.disarm_peace = 0; D.road_gw_inst = 0; D.road_gw_goal_inst = 0; D.road_laid_inst = 0; D.road_gw_open_inst = 0; D.road_gw_left_inst = ''; D.road_gw_togo_inst = ''; D.road_gw_rimward = 0; D.road_gw_goal_rimward = 0; D.road_laid_rimward = 0; D.road_gw_open_rimward = 0; D.road_gw_left_rimward = ''; D.road_gw_togo_rimward = ''; D.road_gw_pacifist = 0; D.road_gw_goal_pacifist = 0; D.road_laid_pacifist = 0; D.road_gw_open_pacifist = 0; D.road_gw_left_pacifist = ''; D.road_gw_togo_pacifist = ''; D.road_gw_hawk = 0; D.road_gw_goal_hawk = 0; D.road_laid_hawk = 0; D.road_gw_open_hawk = 0; D.road_gw_left_hawk = ''; D.road_gw_togo_hawk = '';
    D.road_wait_inst = -99; D.road_wait_rimward = -99; D.road_wait_pacifist = -99; D.road_wait_hawk = -99; D.road_event_ready = ''; D.road_events = 0; D.road_event_timer = 0;
    D.charter_passed = 0; D.charter_ratified = 0; D.charter_lapse = 0; D.charter_lapsed = 0; D.rim_charter = 0; D.homecoming = 0; D.homecoming_from = -1; D.worlds_home = 0; D.rim_home_peace = 0;
    D.disarm_date = -1; D.disarm_cap = 0; D.officer_oath = 0; D.sword_strike = 0; D.sword_success = 0; D.w_review_done = 0; D.w_council_done = 0; D.w_navy_done = 0;
    D.cw_furious = 0; D.cw_divided = ' '; D.caucus_walkout = ''; D.caucus_walkout_go = 0; D.cw_winner = ' '; D.cw_grievance = ' '; D.rcg_revolt_f = ''; D.rc_powers_votes = 0; D.mil_cuts = 0; D.rim_card_acts = 0;
    D.cmom_talks = 0; D.cmom_powers = 0; D.caucus_walkouts = 0; D.contest_rigged_bloc = ''; D.cg_rigged = ''; D.cg_guild_wing = ''; D.guild_bankrolls = 0;
    D.unrest_go = 0; D.unrest_events = 0; D.unrest_has_dest = 0; D.revolts = 0; D.unrest_wing = ''; D.cg_revolt_wing = '';
    D.unrest_wing_name = ' '; D.unrest_bloc_name = ' '; D.unrest_mood = ' '; D.unrest_grievance = ' '; D.unrest_dest = ' '; D.unrest_title = ' ';
    // the Caucus congress and its programme
    var WCN = ['rc_congress_ready', 'rc_congress_elections', 'rc_congress_hold', 'rc_congresses', 'rcg_adv_ok', 'rcg_can_pay', 'rcg_deadlock', 'rcg_changed',
      'rcg_c1', 'rcg_c2', 'rcg_c3', 'rcg_c4', 'lead_events', 'committee_smooth', 'chan_ceasefire', 'chan_peace_stage', 'chan_peace_ok', 'cp_vote', 'cp_passed',
      'cp_sabotaged', 'chancellors_peace', 'chan_ceasefire_failed'];
    for (var wcn = 0; wcn < WCN.length; wcn++) D[WCN[wcn]] = 0;
    var WCS = ['rc_congress_why', 'rcg_why', 'rcg_intro', 'rcg_lead', 'rcg_table', 'rcg_result', 'rcg_round2', 'rcg_analysis', 'rcg_box', 'rcg_effect', 'rcg_far',
      'rc_chair', 'rc_lead_name', 'rc_lead_programme', 'lead_event_ready'];
    for (var wcs = 0; wcs < WCS.length; wcs++) D[WCS[wcs]] = '';
    for (var wck = 1; wck <= 4; wck++) { D['rcg_c' + wck + '_f'] = ''; D['rcg_c' + wck + '_name'] = ''; D['rcg_c' + wck + '_cand'] = ''; D['rcg_c' + wck + '_adv'] = ''; }
    for (var wbb = 0; wbb < SW.CONGRESS_BLOCS.length; wbb++) { D[SW.CONGRESS_BLOCS[wbb] + '_wing_name'] = ''; D[SW.CONGRESS_BLOCS[wbb] + '_wing'] = ''; } D.congress_ready = ''; D.congress_why = ''; D.congress_timer = 0; D.congresses = 0; D.pal_lieutenant = ''; D.pal_lieutenant_id = '';
    var CGN = ['cg_pal', 'cg_pal_free', 'cg_cost', 'cg_can_pay', 'cg_adv', 'cg_adv_ok', 'cg_deadlock', 'cg_changed', 'cg_backed_won', 'cg_backed_lost', 'cg_c1', 'cg_c2', 'cg_c3', 'cg_c4'];
    for (var cgn = 0; cgn < CGN.length; cgn++) D[CGN[cgn]] = 0;
    var CGS = ['cg_cost_txt', 'cg_bloc', 'cg_why', 'cg_bloc_name', 'cg_ruling', 'cg_ruling_name', 'cg_old_leader', 'cg_intro', 'cg_adv_name', 'cg_adv_wing', 'cg_adv_wing_name', 'cg_offer', 'cg_soft_wing', 'cg_soft',
      'cg_table', 'cg_backed', 'cg_result', 'cg_analysis', 'cg_round2', 'cg_effect', 'cg_box', 'cg_winner', 'cg_winner_id', 'cg_winner_wing', 'cg_winner_wing_name'];
    for (var cgs = 0; cgs < CGS.length; cgs++) D[CGS[cgs]] = '';
    for (var cgk = 1; cgk <= 4; cgk++) { D['cg_c' + cgk + '_wing'] = ''; D['cg_c' + cgk + '_name'] = ''; D['cg_c' + cgk + '_cand'] = ''; }
    D.cg_chart = [];
    D.treasury_txt = 4; D.debt_txt = 8; D.debt_label = ''; D.trade_label = '';
    D.cm_region = 'core'; D.cm_effect = 0; D.cm_backfired = 0; D.cm_word = ''; D.cm_msg_name = ''; D.cm_region_name = ''; D.scandal_ours_until = -99; D.campaigns_run = 0;
    D.cm_word_clean = ''; D.cm_word_relief = ''; D.cm_word_security = ''; D.cm_word_peace = ''; D.cm_word_republic = '';
    D.cm_msg = ''; D.cm_disrupted = 0; D.cm_protect_won = 0; D.cm_disruptor = ''; D.cm_threat = 0; D.cm_local = 0; D.cm_force_note = 0; D.jf_txt = 0; D.el_mom_note = 0; D.el_mom_text = ''; D.force_uses = 0; D.disruptions = 0; D.protects_won = 0; D.protects_lost = 0;
    D.momentum_why = ''; D.momentum_why_sign = 0; D.momentum_reforms_seen = 0; D.election_season = 0;
    // the Chancellor race
    D.el_cand_id = ''; D.el_acting = 0; D.acting_stood = 0; D.el_acting_text = ' '; D.el_appeal_done = 0; D.rc_acting_id = ''; D.el_bought_amt = 0; D.el_exposed = 0; D.el_pledges_made = 0; D.el_deal = ''; D.el_deal_chair = ''; D.el_deal_chair_name = '';
    D.el_deal_won = 0; D.el_done = 0; D.el_whip = ''; D.el_backing_name = ''; D.el_proj_share = 0; D.el_act_share = 0; D.el_proj_exact = 0; D.el_res1 = []; D.el_top = [];
    D.el_switch_note = ''; D.el_whip_note = ''; D.el_join_pledge = ''; D.el_join_price = ' '; D.el_text = ''; D.el_cands = [];
    D.eb_a = ''; D.eb_b = ''; D.eb_a_name = ''; D.eb_b_name = ''; D.eb_ours_in = 0; D.eb_ours_out = 0; D.eb_backing_name = ''; D.eb_out = []; D.eb_out_main = ''; D.eb_out_name = ''; D.eb_out_cand = '';
    D.eb_has_out = 0; D.eb_pledge = ''; D.eb_pledge_ok = 0; D.eb_pledge_name = ''; D.eb_a_chair = ''; D.eb_b_chair = ''; D.eb_a_chair_name = ''; D.eb_b_chair_name = ''; D.eb_a_rc = 0; D.eb_b_rc = 0; D.eb_rc_seats = 0;
    D.whip_seed = 0; D.whip_for = 0; D.el_proj_for = ''; D.second_ballots = 0; D.kingmaker_deals = 0; D.debates_won = 0; D.endorsements = 0; D.mothma_out_until = -99; D.bel_iblis_out_until = -99;
    for (var ec = 0; ec < SW.BLOCS.length; ec++) D['el_trait_' + SW.BLOCS[ec]] = '';
    for (var pl in SW.PLEDGES) { D['pledge_' + pl] = ''; D['pl_' + pl] = 0; D['plo_' + pl] = 0; D['pledge_' + pl + '_name'] = ''; }
    D.pledge_count = 0; D.pledge_text = ''; D.pledges_made = 0; D.pledges_broken = 0; D.ep_seen = 0; D.ret_seen = 0; D.powers_rc_yes = 0;
    D.pb_ready = 0; D.pb_bloc = ''; D.pb_name = ''; D.pb_what = ''; D.pb_how = ''; D.pb_leader = ''; D.pb_partner = 0;
    D.bdw_tariffs = 0; D.bdw_levy = 0; D.bdw_relief = 0; D.bdw_defence = 0; D.bd_gov_breaks = ''; D.bd_gov_breaks_n = 0;
    // the standing budget: levels, years each line has run, and the budget screens' strings for every possible change
    D.bl_relief = 0; D.bl_defence = 1; D.bl_subsidies = 1; D.bl_repay = 0; D.bl_tariffs = 0; D.bl_levy = 0; D.bl_spice = 0;
    D.bly_relief = 0; D.bly_defence = 2; D.bly_subsidies = 2; D.bly_repay = 0; D.bly_tariffs = 0; D.bly_levy = 0; D.bly_spice = 0;
    D.bd_pend = ''; D.bd_changes = 0; D.bd_amend = 0; D.bd_base = ''; D.bd_emerg = 0; D.bd_gov_pend = ''; D.bd_gov_fc = ''; D.bd_lines_html = ' '; D.bd_fc_text = ''; D.bd_pend_text = '';
    D.bd_pend_breaks = ''; D.bd_pend_breaks_n = 0; D.bd_first = 0; D.bd_draft = 0; D.bd_limit = 2; D.bd_can_restart = 0; D.bd_gov_n = 0; D.bd_pass_text = ''; D.bd_last_n = 0; D.bd_last_cuts = ''; D.bd_last_text = ''; D.budget_shape = ''; D.bd_spend = 0; D.bd_taxes = 0; D.pri_n_relief = 0; D.pri_n_defence = 0;
    for (var bde = 0; bde < SW.BL_EM.length; bde++) { D['bl_' + SW.BL_EM[bde]] = 0; D['bly_' + SW.BL_EM[bde]] = 0; D['bd_bname_' + SW.EM_BLOCS[bde]] = ''; D['bd_em_name_' + SW.EM_BLOCS[bde]] = ''; }
    D.bd_emerg_date = -99; D.bd_emerg_due = 0; D.bd_emerg_n = 0; D.bd_emerg_ok = 0; D.bd_emerg_ai = 0; D.bd_emerg_can = 0; D.bd_emerg_why = ' ';
    D.aus_cuts = 0; D.aus_cut_text = ''; D.card_line_raised = 0; D.card_line_cut = 0;
    D.bd_notes = ''; D.bd_notes_n = 0; D.profiteering_unchecked = 0;
    D.em_count = 0; D.debt_corruption = 0; D.bd_waste = 0; D.bd_demands = ''; D.bd_dem_n = 0;
    var bdk = [];
    for (var bdr = 0; bdr < SW.BL_IDS.length; bdr++) D['blr_' + SW.BL_IDS[bdr]] = 0;
    for (var bdi = 0; bdi < SW.BL_IDS.length; bdi++) { bdk.push(SW.BL_IDS[bdi] + '_up', SW.BL_IDS[bdi] + '_down'); D['bd_c_' + SW.BL_IDS[bdi]] = 0; }
    for (var bdm = 0; bdm < SW.BL_MEASURE_IDS.length; bdm++) { bdk.push('m_' + SW.BL_MEASURE_IDS[bdm]); D['bd_c_m_' + SW.BL_MEASURE_IDS[bdm]] = 0; }
    for (var bdj = 0; bdj < bdk.length; bdj++) { var bk = bdk[bdj]; D['bd_v_' + bk] = 0; D['bd_ok_' + bk] = 0; D['bd_why_' + bk] = ' '; D['bd_f_' + bk] = ''; D['bd_o_' + bk] = 0; D['bd_b_' + bk] = ''; D['bd_bn_' + bk] = 0; }
    for (var chd = 0; chd < SW.COMMITTEES.length; chd++) { D['chair_res_' + SW.COMMITTEES[chd]] = 0; D['chair_res_' + SW.COMMITTEES[chd] + '_name'] = ''; }
    // the campaign trail
    D.trail_ready = 0; D.trail_kind = ''; D.trail_timer = 0; D.tr_title = ''; D.tr_speaker = ''; D.tr_rival = ''; D.tr_rival_name = ''; D.tr_rival_bloc = ''; D.tr_rival_pal = 0; D.tr_has_rival = 0;
    D.tr_result = ''; D.tr_won = 0; D.tr_endorser = ''; D.tr_endorser_name = ''; D.tr_pitch = ''; D.tr_price = ''; D.tr_jedi = 0;
    D.tr_gaffe_region = 'core'; D.tr_gaffe_text = ''; D.tr_gaffe_bloc = 'mod'; D.tr_gaffe_bloc_name = ''; D.tr_gaffe_region_name = '';
    // world elections, referendums, recalls, confidence votes
    D.wv_ready = 0; D.wv_id = ''; D.wv_name = ''; D.wv_world = ''; D.wv_region = 'core'; D.wv_region_name = ''; D.wv_ours = ''; D.wv_theirs = ''; D.wv_stakes = ''; D.wv_lost_adv = '';
    D.wv_chance = 0.5; D.wv_boost = 0; D.wv_adv = ''; D.wv_adv_name = ''; D.wv_has_adv = 0; D.wv_poll = 50; D.wv_heading = ''; D.wv_won = 0; D.wv_ours_pct = 50; D.world_election_timer = 4; D.world_wins = 0; D.world_losses = 0;
    for (var we in SW.WORLD_ELECTIONS) D['we_done_' + we] = 0;
    D.ref_ready = 0; D.ref_id = ''; D.ref_world = ''; D.ref_region = 'outer'; D.ref_region_name = ''; D.ref_chance = 0.5; D.ref_poll = 50; D.ref_poll_word = ''; D.ref_boost = 0; D.referendum_timer = 0;
    D.ref_bonteri = 0; D.ref_fig = ''; D.ref_fig_name = ''; D.ref_heading = ''; D.ref_campaign_ok = 0; D.ref_stayed = 0; D.ref_stay_pct = 50; D.ref_leave_pct = 50; D.we_rally = 0; D.referendums_won = 0; D.referendums_lost = 0;
    for (var rf in SW.REFERENDUMS) D['ref_done_' + rf] = 0;
    for (var gd = 0; gd < SW.REGIONS.length; gd++) { D['grievance_' + SW.REGIONS[gd]] = 0; D['cm_presence_' + SW.REGIONS[gd]] = 0; }
    D.recall_ready = 0; D.recall_region = 'core'; D.recall_region_name = ''; D.recall_why = ''; D.recall_lost = 0; D.recall_timer = 0; D.recalls = 0;
    D.cv_outlook = 0; D.cv_vote = 0; D.cv_won = 0; D.mandate_term = -1; D.mandates_won = 0; D.mandates_lost = 0; D.mandate_ok = 0;
    for (var ra = 0; ra < SW.REL_BLOCS.length; ra++) for (var rb2 = ra + 1; rb2 < SW.REL_BLOCS.length; rb2++)
      D['rel_' + SW.relKey(SW.REL_BLOCS[ra], SW.REL_BLOCS[rb2])] = SW.relBase(D, SW.REL_BLOCS[ra], SW.REL_BLOCS[rb2]);
    D.govt_minority_formed = 0; D.govt_bad_pair = 0; D.broken_now = 0; D.broken_why = ''; D.broken_swings = 0; D.broken_minority = 0; D.broken_collapse = 0; D.broken_bureau = 0;
    D.coal_all_blocked = 0; D.deliver_note = ''; D.delivered = 0; D.bk_ok = 0; D.bk_a = ''; D.bk_b = ''; D.bk_a_name = ''; D.bk_b_name = ''; D.bk_rel = '';
    D.sm_ok = 0; D.sm_label = ''; D.sm_blocs = []; D.el_rc_needed = 0; D.pledges_kept = 0; D.coal_blocked_games = 0; D.el_broken = 0; D.gov_minority_swing = 0;
    for (var jb = 0; jb < SW.REL_BLOCS.length; jb++) { D['jm_' + SW.REL_BLOCS[jb]] = ''; D['st_' + SW.REL_BLOCS[jb]] = ''; }
    D.pal_office_months = 0; D.pal_reach_low = 0; D.case_ready = 0; D.case_timer = 0; D.case_odds = 0; D.case_briefed = 0;
    D.trail_debate_for = -1; D.trail_endorse_for = -1; D.trail_research_for = -1; D.trail_gaffe_for = -1; D.trail_smear_for = -1;
    D.guild_patience = 60; D.guild_hurt_turn = -99; D.guild_patience_why = ''; D.guild_lobby = 0; D.guild_lobby_halved = 0; D.guild_step_ready = 0;
    D.guild_step_1 = 0; D.guild_step_2 = 0; D.guild_step_3 = 0; D.guild_step_4 = 0; D.guild_step_5 = 0; D.gs_step = 0; D.gs_heading = ''; D.gs_world = 'Rodia'; D.gs_leader = ''; D.gs_why = ''; D.gs_open = 0; D.gs_senate_ok = 0; D.gs_vote = 0;
    D.guild_step_count_1 = 0; D.guild_step_count_2 = 0; D.guild_step_count_3 = 0; D.guild_step_count_4 = 0; D.guild_step_count_5 = 0;
    D.guild_steps_total = 0; D.guild_blockades = 0; D.guild_defections = 0; D.patrons_goodwill = 60; D.patron_adj = 0; D.rim_donors = 0; D.inflation = 0;
    D.rev_streak_bonds = 0; D.rev_streak_print = 0;
    D.budget_defeats = 0; D.budget_defeats_total = 0; D.budget_falls = 0; D.bd_reactions = ''; D.bd_stances = ''; D.bd_outlook = 0; D.el_warchest_text = ''; D.el_warchest = 0; D.levy_ban_until = -99;
    D.core_revolt_timer = 0; D.credits_timer = 0; D.core_revolts = 0; D.credit_refusals = 0;
    D.gp_label = ''; D.pg_label = ''; D.bd_gov_outlook = 0;
    D.budget_due = 0; D.budgets = 0; D.spice_legal = 0; D.bacta_crises = 0; D.tibanna_crises = 0; D.spice_crises = 0; D.lost_finance = 0; D.debt_refinanced = 0; D.debt_premium_until = -99;
    D.bd_write = 0; D.bd_gov_text = ''; D.bd_income_base = 0; D.bd_upkeep = 0; D.bd_interest = 0;
    D.bd_borrowed = 0; D.bd_income = 0; D.bd_cost = 0; D.bd_net = 0; D.bd_summary = ''; D.bd_failed = 0; D.bd_vote = 0;
    D.bacta_crisis_timer = 4; D.tibanna_crisis_timer = 4; D.spice_crisis_timer = 4; D.banking_clan_timer = 0; D.debt_crisis_timer = 0;
    D.war_off_outer = 0; D.war_off_mid = 0; D.war_off_core = 0; D.front_outer = 0; D.front_mid = 0; D.front_core = 0; D.war_aim = ''; D.war_aim_text = ''; D.war_priority = ''; D.wa_overruled = 0; D.wa_vote = 0;
    D.wc_command = 0; D.wc_gov_plan = ''; D.wc_gov_text = ''; D.wc_plan_text = ''; D.wc_lobby_failed = 0; D.wc_fronts = ''; D.battle_front = ''; D.battles_fought = 0;
    D.wd_id = ''; D.wd_has = 0; D.wd_heading = ''; D.wd_title = ''; D.wd_text = ''; D.wd_a_label = ''; D.wd_a_sub = ''; D.wd_b_label = ''; D.wd_b_sub = ''; D.wd_def = ''; D.wd_def_label = ''; D.wd_overruled = 0; D.wd_result = ''; D.dilemmas_decided = 0;
    D.front_ev_ready = 0; D.front_ev = ''; D.front_ev_kind = ''; D.fe_name = ''; D.fe_heading = ''; D.fe_lib = 0; D.fe_front = ''; D.front_ev_outer = -99; D.front_ev_mid = -99; D.front_ev_core = -99;
    D.free_ryloth = 0; D.citadel = 0; D.fleet_levy = 0; D.mandalore_pressed = 0; D.krell_backed = 0; D.trade = 60; D.bacta = 10; D.tibanna = 10; D.spice = 15; D.debt = 10; D.leaders_html = ''; D.caucus_leaders_html = ''; D.chancellery_abilities_html = '';
    D.lm_ready = 0; D.lm_group = ''; D.lm_ultimatum = 0; D.lm_leader = ''; D.lm_group_name = ''; D.lm_reason = ''; D.lm_motive = ''; D.lm_title = ''; D.lm_ask = ''; D.lm_label = ''; D.lm_cost = 0; D.lm_accept_sub = ''; D.lm_refuse_sub = ''; D.lm_offer = '';
    D.leader_moment_timer = 8; D.ultimatums_met = 0; D.ultimatums_refused = 0; D.guild_regulations = 0; D.sanctions_lifted = 0; D.tariff_ban_until = -99;
    D.tf_lead_used = 0;
    // ripples, coalition terms and mergers
    D.ripples = 0; D.terms_set = 0; D.terms_met = 0; D.terms_missed = 0; D.terms_extended = 0; D.terms_news = ' '; D.terms_report_ready = 0; D.terms_extend_note = ' ';
    D.terms_html = ' '; D.terms_open = 0; D.terms_can_extend = 0;
    for (var tmk in SW.COALITION_TERMS) { D['tm_' + tmk] = 0; D['tm_due_' + tmk] = 0; D['tm_more_' + tmk] = 0; D['tm_base_' + tmk] = 0; }
    D.mod_name_now = 'Core Moderates'; D.ind_name_now = 'Independents'; D.rfc_name_now = ' ';
    D.rfc_since = 0; D.reunion_home_ok = 0;
    // Coruscant's government: the Moderates hold it at the start
    D.csc_govt = ['mod']; D.csc_govt_name = 'the Core Moderates alone'; D.csc_next = 18; D.csc_election_ready = 0; D.csc_elections = 0; D.csc_ours = 0;
    D.csc_fails = 0; D.csc_falls = 0; D.csc_fell = 0; D.csc_fell_note = ' '; D.csc_federal_until = -99; D.csc_federal_times = 0; D.csc_outcome = '';
    D.csc_opt_n = 0; D.csc_opt1 = ''; D.csc_opt2 = ''; D.csc_opt3 = ''; D.csc_opt1_label = ' '; D.csc_opt2_label = ' '; D.csc_opt3_label = ' '; D.csc_alt = '';
    D.csc_result_html = ' '; D.csc_parties = []; D.csf_loyalty = 0.55; D.csf_word = 'mostly loyal'; D.csc_lead_name = ' ';
    for (var cscb in SW.CSC_WEIGHTS) D['csc_' + cscb] = 0;
    // his circle
    D.circle_formed = 0; D.circle_phase = 0; D.circle_formed_date = 0; D.circle_news_ready = 0; D.circle_news = ''; D.circle_clash_timer = 0; D.circle_clash_ready = 0;
    D.circle_clashes = 0; D.circle_lost_n = 0; D.circle_fall_ready = 0; D.circle_fall_who = ' '; D.circle_fall_id = ''; D.circle_leaks = 0; D.circle_courted = 0; D.circle_exposed = 0;
    D.cl_win = ' '; D.cl_lose = ' '; D.cl_over = ' '; D.cl_lose_id = ''; D.cl_win_id = ''; D.cl_lose_word = ' '; D.cl_target = ' '; D.cl_target_word = ' '; D.circle_html = ' ';
    D.circle_timer = 0; D.circle_live = 0; D.circle_leak_ok = 0; D.circle_court_ok = 0; D.circle_court_name = ' '; D.circle_leak_name = ' '; D.circle_fall_text = ' ';
    for (var cid in SW.CIRCLE) { D['cir_' + cid] = 0; D['cir_lost_' + cid] = 0; D['cir_out_' + cid] = 0; D['cir_courted_' + cid] = 0; }
    D.reunion_parent = 'rim'; D.reunion_parent_name = 'Rimward Coalition'; D.reunion_wing_name = ' ';
    // ideas to imagine
    D.idea_news_ready = 0; D.idea_news = ''; D.idea_news_html = ' '; D.idea_news_name = ' '; D.idea_news_wing = ' '; D.idea_news_card = ' '; D.idea_result = ' '; D.idea_vote_name = ' '; D.idea_passed = 0;
    D.ideas_enacted = 0; D.devbank = 0; D.devbank_left = 0; D.open_senate = 0; D.scandals_n = 0; D.ideas_html = ' ';
    for (var idk in SW.IDEAS) { D['idea_' + idk + '_pool'] = 0; D['idea_' + idk + '_stage'] = 0; D['idea_' + idk + '_ok'] = 0; D['idea_' + idk + '_votes'] = 0; D['idea_' + idk + '_floor'] = 0; }
    D.ideas_floor = 0; D.ideas_floor_html = ' '; D.idea_floor_bills = 0; D.idea_timer = 0;
    D.idea_news_ok = 0;
    // episodes
    D.episode = 1; D.history_pending = 0; D.crawl_html = ' '; D.war_began = -1; D.chancellor_since = -12;
    D.epilogue_shape = ''; D.epilogue_html = ' ';
    D.union_ready = 0; D.union_done = 0; D.union_passed = 0; D.reunion_ready = 0; D.reunion_done = 0; D.reunion_to = ''; D.mergers = 0;
    D.card_stuck = 0; D.cards_set_aside = 0;
    D.pal_standin_title = 'Vice Chair <b>Mas Amedda</b>'; D.pal_cand_title = 'Senator Palpatine';
    D.pal_title = 'Senator Palpatine'; D.pal_office = 'Palpatine\'s office'; D.pal_people = 'Palpatine\'s people'; D.chair_cap = 6; D.chair_partners = 0; D.walkout_bloc = ''; D.walkout_until = -99; D.cc_dropped = 0; D.cc_kept = 0; D.el_walkout_blocks = 0; D.walkout_name = ''; D.govt_fell_now = 0; D.fall_reason = ''; D.war_name = 'Clone Wars';
    D.trial_cleanup = 0; D.force_war = SW.off('war') ? 0 : 1; D.amend_threshold = 66.7; D.gavel_date = -99; D.gavels = 0; D.vote_tabled = 0;
    D.scheme_pending = ''; D.scheme_due = 0; D.scheme_countered = 0; D.scheme_warned = 0; D.scheme_foreseen = 0;
    D.scheme_foresee = ''; D.scheme_counter = ''; D.scheme_text = ''; D.scheme_was_foiled = 0; D.schemes_total = 0; D.schemes_foiled = 0;
    D.scheme_timer = 4; D.misfortunes = []; D.investigated_at = -99; D.case_work = 0; D.case_built = 0; D.contest_rigged = 0;
    D.empire_warned = 0; D.early_empire = 0; D.arrests_warned = 0; D.arrests_tamed = 0; D.arrests_hedged = 0; D.arrests_done = 0;
    D.arrests_survived = 0; D.arrests_broke = 0; D.coup_warned = 0; D.coup_done = 0;
    D.rfc_kind = ''; D.split_own = 0; D.split_dest_name = ''; D.split_faction_name = ''; D.split_leader = ''; D.split_seats = 0;
    D.split_senators = 0; D.split_share_pct = 0; D.split_share_total = 0;
    D.loyalist_seen = 0; D.loyalist_member = 0; D.hostage_seen = 0; D.security_fast = 0; D.labyrinth_seen = 0; D.labyrinth_result = 0;
    D.arrest_missing = ''; D.cis_negotiated = 0; D.shadow_remains = 0; D.admirals_coup = 0;
    D.bp_gov = 0; D.bp_walkout = 0; D.bp_chancellor = 0; D.bp_vote = 0; D.bp_fell = 0; D.bp_saved = 0; D.bp_survived = 0;
    D.bureau_relation = 45; D.bureau_reforms_seen = 0; D.bureau_captured = 0; D.bureau_warn_cold = 0; D.bureau_warn_hostile = 0; D.bureau_dossier = 0;
    D.bureau_purges = 0; D.bureau_purge_kind = ''; D.bureau_vote = 0; D.bureau_fell = 0; D.el_join_bureau = '';
    for (var bo = 0; bo < 8; bo++) { D['el_opt' + bo + '_bureau'] = ''; D['el_opt' + bo] = 0; D['el_opt' + bo + '_ok'] = 0; D['el_opt' + bo + '_label'] = ''; D['el_opt' + bo + '_why'] = ''; }
    D.pal_can_run = 1; D.naboo_jedi = 1; D.unease_next = 40; D.secession_next = 10; D.next_election_date = 21;
    // regions
    for (var i = 0; i < SW.REGIONS.length; i++) {
      var r = SW.REGIONS[i];
      D[r] = SW.BASE_WEIGHTS[r];
      D[r + '_seceded'] = 0;
      for (var j = 0; j < SW.BLOCS.length; j++) {
        var b = SW.BLOCS[j];
        D[r + '_' + b] = (START_SUPPORT[r][b] !== undefined) ? START_SUPPORT[r][b] : 0;
      }
    }
    D.classes = SW.REGIONS.slice();
    D.parties = ['rc', 'mod', 'pal', 'guild', 'rim', 'sec', 'ind'];
    // relations (player caucus with each bloc)
    D.mod_relation = 55; D.pal_relation = 55; D.guild_relation = 25; D.rim_relation = 35;
    D.sec_relation = 30; D.ind_relation = 45; D.cis_relation = 10; D.rfc_relation = 50;
    for (var k = 0; k < SW.BLOCS.length; k++) {
      var bb = SW.BLOCS[k];
      D[bb + '_r'] = 0; D[bb + '_votes'] = 0; D[bb + '_seats'] = 0;
      D[bb + '_in_govt'] = 0;
      if (!D[bb + '_name']) D[bb + '_name'] = SW.BLOC_DEFAULT_NAMES[bb];
    }
    // the Separatist threat, reform tracks, guild money and blocs that bleed
    D.sep_momentum = 0; D.rim_addressed = 0; D.sep_growing = 0;
    D.war_rep = 0; D.war_cis = 0; D.war_ratio = 2; D.war_strength_label = '';
    D.lost_outer = 0; D.lost_mid = 0; D.lost_core = 0; D.worlds_lost = 0; D.worlds_liberated = 0; D.worlds_lost_list = '';
    D.world_fall_ready = 0; D.world_fall_front = 'outer'; D.world_fall_name = ''; D.world_fall_region = ''; D.world_fall_front_name = '';
    D.world_lib_ready = 0; D.world_lib_front = 'outer'; D.world_lib_name = ''; D.world_lib_front_name = ''; D.coruscant_falls = 0;
    D.sidious_fled = 0; D.sidious_flee_ready = 0; D.admirals_strike_ready = 0; D.admirals_strike = 0;
    for (var tb = 0; tb < SW.BLOCS.length; tb++) D['merged_' + SW.BLOCS[tb]] = '';
    ['rim', 'rfc', 'rimward', 'sec'].forEach(function (t) {
      D[t + '_threat'] = 0; D[t + '_threat_until'] = 0; D[t + '_threat_steps'] = 0; D[t + '_threat_dissent'] = 0;
      D[t + '_threat_rival'] = 0; D[t + '_threat_cool'] = 0; D[t + '_done'] = 0; D[t + '_threat_leader_name'] = '';
    });
    D.threat_warn_ready = 0; D.threat_warn_id = ''; D.threat_due_ready = 0; D.threat_due_id = ''; D.threat_id = '';
    D.threat_group_name = ''; D.threat_leader = ''; D.threat_old_leader = ''; D.threat_how = ''; D.threat_averted = 0; D.threat_left_senate = 0;
    D.threat_motive = ' '; D.threat_demand = ' ';
    D.threats_seen = 0; D.threats_averted = 0; D.threats_happened = 0;
    D.rim_defected = 0; D.rfc_defected = 0; D.rimward_defected = 0; D.sec_folded = 0;
    for (var tk in SW.TRACKS) D['track_' + tk] = 0;
    D.track_total = 0; D.mil_invest = 0;
    D.bureau_reviewed = 0; D.bureau_reformed = 0; D.amedda_arrested = 0;
    D.rim_relief_act = 0; D.rim_assembly = 0; D.integrity_office = 0; D.powers_review = 0; D.senate_command = 0;
    D.new_jedi_order = 0; D.anakin_light = 0; D.anakin_choice_seen = 0;
    D.slavery_report = 0; D.slavery_enforced = 0; D.shmi_freed_now = 0;
    D.patrol_fleets = 0; D.pirates_crushed = 0; D.pirate_humiliation = 0; D.syndicates_broken = 0; D.syndicate_tries = 0; D.syndicates_ok = 0;
    D.navy_vetted = 0; D.evidence_secured = 0;
    D.sith_presence = 0; D.sith_stage = 0; D.sith_stage_max = 0; D.sith_stage_name = 'Rumours'; D.sith_named = 0; D.sith_named_by = ''; D.sith_name_ready = 0;
    D.suspect_amedda = 0; D.suspect_pestage = 0; D.suspect_free_taa = 0; D.suspect_dod = 0; D.suspects_open = 4;
    D.suspect_last = ''; D.suspect_last_name = ''; D.suspect_last_finding = ''; D.kamino_traced = 0; D.valorum_networks_used = 0; D.money_trail = 0; D.slicer_runs = 0;
    D.amedda_files_ready = 0; D.amedda_removed = 0; D.amedda_files_seen = 0;
    D.sith_alarm = 0; D.sith_alarm_word = 'He suspects nothing'; D.sith_forward = 0; D.sith_moving = 0; D.sith_alarm_ready = 0; D.finale_date = 171;
    D.hunt_informant = 0; D.hunt_frozen = 0; D.hunt_mapped = 0; D.hunt_chips = 0; D.hunt_routes = 0; D.hunt_jedi = 0; D.hunt_witnesses = 0;
    D.hunt_anakin_told = 0; D.hunt_anakin_turned = 0; D.hunt_case_runs = 0; D.hunt_timer = 0; D.hunt_result = ''; D.hunt_alarmed = 0; D.intel_cleared = '';
    D.suspects_open_text = '';
    D.cha_arrest_done = 0; D.cha_arrest_result = ''; D.cha_arrest_score = 0; D.cha_arrest_missing = ''; D.cha_flee_odds = 0;
    D.anti_cartel = 0; D.republic_bonds = 0; D.senators_expelled = 0; D.intel_oversight = 0; D.compor = 0; D.judicial_charter = 0;
    D.minority_support = []; D.minority_support_names = ''; D.minority_defeats = 0; D.collapse_at = 4; D.coalition_mood_v = 0; D.el_min_support_names = ''; D.el_min_support_n = 0; D.minority_support_n = 0; D.cc_minority = 0; D.cc_noone = 0; D.cc_supporter_left = 0; D.lost_chair_to = '';
    D.independent_speaker = 0; D.jedi_service_act = 0; D.jedi_compact = 0; D.jedi_service_suspended = 0; D.js_had_generals = 0; D.ws_vote = 0; D.ws_held = 0;
    D.ac_vote = 0; D.rb_vote = 0; D.ex_vote = 0; D.io_act_vote = 0; D.cp_vote = 0; D.jc_charter_vote = 0; D.sp_vote = 0; D.js_vote = 0; D.jc_vote = 0;
    for (var mc = 0; mc < SW.COMMITTEES.length; mc++) { var mk = SW.COMMITTEES[mc]; D['minister_' + mk] = ''; D['minister_' + mk + '_name'] = ''; D['minister_' + mk + '_bloc'] = ''; D['ministry_act_' + mk] = ''; D['ministry_act_by_' + mk] = ''; }
    D.appoint_queue = ''; D.appoint_ready = 0; D.reappoint_all = 0; D.ap_com = ''; D.ap_com_name = ''; D.ap_chosen_name = ''; D.ap_chosen_faction = '';
    D.ap_a = ''; D.ap_b = ''; D.ap_c = ''; D.ap_c_name = ''; D.ap_c_ok = 0; D.ap_a_ok = 0; D.ap_b_ok = 0; D.ap_a_name = ''; D.ap_b_name = ''; D.ap_a_world = ''; D.ap_b_world = ''; D.ap_c_world = ''; D.ap_a_faction = ''; D.ap_b_faction = ''; D.ap_c_faction = '';
    D.ministry_next = 0; D.ministry_report = ''; D.ministry_report_ready = 0; D.ministry_acts_total = 0;
    for (var mcm in SW.MINISTRY_ACTS) for (var mai = 0; mai < SW.MINISTRY_ACTS[mcm].length; mai++) D['mfail_' + SW.MINISTRY_ACTS[mcm][mai].id] = 0;
    D.dereg_count = 0; D.corp_donors_ready = 0; D.corporate_security = 0; D.corporate_forces = 0; D.ld_corporate_used_today = 0;
    D.rim_story_ready = 0; D.rim_story = ''; D.rim_story_heading = ''; D.rim_story_region = ''; D.rim_story_cause = ''; D.rim_story_next = 0; D.rim_stories = 0;
    for (var rsid in SW.RIM_STORIES) D['rim_story_done_' + rsid] = 0;
    D.rim_radical = 0; D.rim_radical_ready = 0; D.rim_radical_word = ''; D.rr_level = 0; D.rr_heading = ''; D.rr_wing = 0; D.rr_coalition = 0; D.rr_rfc = 0;
    D.rr_corvane_new = 0; D.rr_ardana_new = 0; D.rr_tandeth_new = 0;
    D.anakin_anchor = ''; D.anakin_anchor_name = 'Nothing'; D.anakin_warned = 0; D.anakin_floor = 0; D.arrest_forces_score = 0; D.arrest_forces_note = '';
    D.as_vote = 0; D.cs_vote = 0; D.io_vote = 0; D.pr_vote = 0; D.ra_vote = 0; D.sc_vote = 0;
    D.sidious_escaped = 0; D.fell_divided = 0; D.war_turning_ready = 0; D.war_turning_armed = 0; D.war_turning_count = 0; D.war_state = ''; D.hutt_deal = 0; D.hutt_deal_seen = 0; D.hutt_deal_vote = 0; D.hutt_deal_forced = 0;
    D.pirates_ready = 0; D.pirate_next = 0; D.pirate_route = ''; D.pirate_gang = ''; D.pirate_raids = 0;
    D.sentience_rights = 0; D.officer_corps = 0; D.hhc_investigated = 0; D.hhc_discredited = 0;
    D.hhc_ready = 0; D.hhc_next = 0; D.hhc_kind = 'core'; D.hhc_heat = 0; D.hhc_events = 0;
    for (var cpd = 0; cpd < SW.CHANCELLERY_POWERS.length; cpd++) { var cpk = 'chp_' + SW.CHANCELLERY_POWERS[cpd].id; D[cpk] = 0; D[cpk + '_by'] = ''; D[cpk + '_state'] = 'none'; }
    D.chan_powers = 0; D.chan_scale = 'First among equals'; D.chan_held_text = ''; D.chan_decrees = 0; D.chan_can_decree = 0; D.chan_holder = ''; D.chan_months = 0;
    D.chan_bureau = 0; D.chan_holonet = 0; D.bureau_moves_ready = 0; D.bureau_moves_seen = 0; D.public_info_ready = 0; D.public_info_seen = 0;
    D.war_shadows_seen = 0; D.war_shadows_choice = ''; D.bureau_moles = 1; D.bureau_moles_until = 9999;
    D.decrees_used = 0; D.decrees_reform = 0; D.decree_mode = 0; D.decree_step = ''; D.decree_step_name = ''; D.decree_last = ''; D.decree_rival_name = '';
    D.precedent_inherited = 0; D.powers_returned_by_us = 0; D.returned_name = ''; D.hc_decrees = 0;
    D.by_decree_next = 0; D.by_decree_ready = 0; D.by_decree_heading = ''; D.by_decree_text = ''; D.by_decree_kind = ''; D.by_decrees = 0;
    for (var dsi = 0; dsi < SW.DECREE_STEPS.length; dsi++) D['dok_' + SW.DECREE_STEPS[dsi][0]] = 0;
    D.dok_any = 0;
    D.chan_office_html = ''; D.chan_powers_html = ''; D.chan_govt_html = ''; D.chan_record_html = ''; D.chan_record = 0; D.war_shadows_ready = 0;
    for (var rvb = 0; rvb < SW.BLOCS.length; rvb++) { D['rv_' + SW.BLOCS[rvb] + '_ok'] = 0; D['rv_' + SW.BLOCS[rvb] + '_name'] = ''; }
    for (var scb = 0; scb < SW.BLOCS.length; scb++) D[SW.BLOCS[scb] + '_scandal'] = 0;
    D.guild_hold = 0; D.guild_breaks = 0; D.guild_leak = 0; D.el_chest_offer = 0; D.el_chest_taken = 0;
    D.timers = SW.TIMERS.slice();
    for (var t = 0; t < SW.TIMERS.length; t++) D[SW.TIMERS[t] + '_timer'] = 0;
    return D;
  };

  SW.newGame = function (Q, difficulty) {
    var D = SW.DEFAULTS();
    for (var key in D) Q[key] = D[key];
    Q.difficulty = difficulty || 0;
    if (Q.difficulty < 0) {          // Story
      Q.capital = 5; Q.base_contrib = 3; Q.treasury = 6; Q.mod_relation = 62; Q.rim_relation = 42; Q.bureau_relation = 52;
      Q.rad_inst = 0; Q.rad_hawk = 0;
    } else if (Q.difficulty > 0) {   // Jedi Master
      Q.capital = 0; Q.base_contrib = 1; Q.treasury = 3; Q.mod_relation = 44; Q.rim_relation = 28; Q.bureau_relation = 38;
      Q.guild_relation = 20; Q.sec_relation = 25; Q.ind_relation = 40;
      Q.rad_inst = 20; Q.rad_rimward = 25; Q.rad_pacifist = 20; Q.rad_hawk = 20; Q.grand_plan = 10;
    }
    SW.setGovt(Q, ['mod', 'guild', 'sec', 'ind'], 'Commerce Coalition');
    SW.seedWings(Q);
    SW.computeSupport(Q);
    SW.senateSession(Q, true);
    SW.updateDate(Q);
    SW.everyVisit(Q);
    return Q;
  };

  // Fill in anything missing (old saves, new qualities).
  SW.migrate = function (Q) {
    if (!Q.started) return;
    // leaders: map an old save's leader names to leader ids before defaults fill the gaps
    for (var lg in SW.LEADER_START) {
      if (Q[lg + '_leader_id'] === undefined && Q[lg + '_leader']) {
        for (var lid in SW.LEADERS) if (SW.LEADERS[lid].group === lg && SW.LEADERS[lid].name === Q[lg + '_leader']) Q[lg + '_leader_id'] = lid;
      }
    }
    // the wings' old leaders have retired: an old save's wing leader who is no longer one of that wing's leaders gives way
    for (var cwi = 0; cwi < SW.FACTIONS.length; cwi++) {
      var cwf = SW.FACTIONS[cwi], cwl = Q[cwf + '_leader_id'];
      if (cwl && (!SW.LEADERS[cwl] || SW.LEADERS[cwl].group !== cwf)) {
        if (cwl === 'corvane') Q.corvane_sway = 1;
        Q[cwf + '_leader_id'] = ''; Q[cwf + '_leader'] = '';
      }
    }
    if (Q.rfc_leader_id && !SW.LEADERS[Q.rfc_leader_id]) {
      var rfx = {hawk: 'bel_iblis', pacifist: 'mothma', inst: 'organa', rimward: 'farr'}[Q.rfc_kind] || 'tandeth';
      Q.rfc_leader_id = rfx; Q.rfc_leader = SW.LEADERS[rfx].name; if (Q.rfc_formed && rfx !== 'tandeth') Q.rfc_founder = rfx;
    }
    if (!Q.rfc_formed && Q.rfc_leader_id === 'farr') { Q.rfc_leader_id = 'tandeth'; Q.rfc_leader = 'Mira Tandeth'; }
    if (Q.timers && Q.timers.length !== undefined) {
      for (var ti = 0; ti < SW.TIMERS.length; ti++) if (Q.timers.indexOf(SW.TIMERS[ti]) < 0) Q.timers.push(SW.TIMERS[ti]);
    }
    if (Q.pl_no_probe || Q.pledge_no_probe) { Q.pl_no_probe = 0; Q.pledge_no_probe = ''; Q.pledge_no_probe_name = ''; var pls = SW.pledgeList(Q); Q.pledge_count = pls.length; Q.pledge_text = pls.join('; '); }
    if (Q.sith_named === undefined && (Q.evidence >= 8 || Q.finale || Q.sidious_known)) { Q.sith_named = 1; Q.sith_named_by = 'migrated'; for (var si = 0; si < SW.SUSPECT_IDS.length; si++) Q['suspect_' + SW.SUSPECT_IDS[si]] = 1; }
    // coalition terms set before the standing budget counted budgets that put relief or defence first
    if (Q.blr_relief === undefined) { Q.blr_relief = Q.pri_n_relief || 0; Q.blr_defence = Q.pri_n_defence || 0; }
    // the standing budget: an old save's last budget becomes its standing lines
    if (Q.bl_defence === undefined) {
      Q.bl_relief = Q.budget_pri === 'relief' ? 1 : 0; Q.bl_defence = Q.budget_pri === 'defence' ? 1 : (Q.budget_pri ? 0 : 1);
      Q.bl_subsidies = Q.budget_pri === 'subsidies' ? 1 : (Q.budget_pri ? 0 : 1); Q.bl_repay = Q.budget_pri === 'repay' ? 1 : 0;
      Q.bl_tariffs = (Q.trade_tax || Q.budget_rev === 'tariffs') ? 1 : 0; Q.bl_levy = Q.budget_rev === 'levy' ? 1 : 0; Q.bl_spice = (Q.budget_rev === 'spice' && Q.spice_legal) ? 1 : 0;
    }
    var newChairs = SW.COMMITTEES.filter(function (c) { return Q['chair_' + c] === undefined; });
    var D = SW.DEFAULTS();
    for (var key in D) {
      if (Q[key] === undefined || Q[key] === null || (typeof D[key] === 'number' && typeof Q[key] === 'number' && isNaN(Q[key]))) {
        Q[key] = D[key];
      }
    }
    // committees an old save never had go to the government partner that wants them most
    if (newChairs.length && Q.govt_blocs) {
      var ps = Q.govt_blocs.filter(function (b) { return b !== 'rc'; });
      for (var nc = 0; nc < newChairs.length; nc++) {
        var pl = SW.CHAIR_PREFS[newChairs[nc]], pick = ps[0] || 'ind';
        for (var pk = 0; pk < pl.length; pk++) if (ps.indexOf(pl[pk]) >= 0) { pick = pl[pk]; break; }
        Q['chair_' + newChairs[nc]] = pick;
      }
    }
    if (!Q.wings_seeded) SW.seedWings(Q);
    if (Q.chancellor_bloc === 'rc' && !Q.rc_chancellor_id) {
      for (var oci = 0; oci < SW.CAUCUS_IDS.length; oci++) if (SW.LEADERS[SW.CAUCUS_IDS[oci]].name === Q.chancellor) {
        Q.rc_chancellor_id = SW.CAUCUS_IDS[oci]; Q['terms_' + Q.rc_chancellor_id] = Math.max(Q['terms_' + Q.rc_chancellor_id] || 0, Math.min(2, Q.rc_terms || 1));
      }
    }
    for (var ok2 in Q) if (/^(nom_ok_|nom_sub_|nominated_)/.test(ok2) || ok2 === 'el_nominee' || ok2 === 'el_nominees' || ok2 === 'el_nominee_default') delete Q[ok2];
    Q.save_version = SW.SAVE_VERSION;
  };

  // ------------------------------------------------------------------ calendar
  SW.updateDate = function (Q) {
    Q.date = (33 - Q.bby) * 12 + (Q.month - 1);
    Q.date_label = SW.dateLabel(Q);
    if (Q.finale) Q.act = 5;
    else if (Q.date < 24) Q.act = 1;
    else if (Q.date < 108) Q.act = 2;
    else if (Q.war || Q.war_won || Q.geonosis_seen) Q.act = 4;
    else Q.act = 3;
  };

  SW.dateLabel = function (Q) {
    if (Q.finale) return 'Day ' + Q.finale_day + ', ' + Q.bby + ' BBY';
    if (Q.months_per_turn === 1) return 'Month ' + Q.month + ', ' + Q.bby + ' BBY';
    if (Q.months_per_turn === 6) return (Q.month <= 6 ? 'Early ' : 'Late ') + Q.bby + ' BBY';
    return 'Q' + Math.ceil(Q.month / 3) + ', ' + Q.bby + ' BBY';
  };

  SW.tickLabel = function (t) {
    return (33 - Math.floor(t / 12)) + ' BBY';
  };

  // Decide how many months the next turn covers.
  SW.pace = function (Q) {
    if (Q.finale) return 0;
    if (Q.crisis_months > 0) return 1;
    if (Q.date >= 24 && Q.date < 96) return 6;
    return 3;
  };

  SW.advanceCalendar = function (Q) {
    var mpt = SW.pace(Q);
    Q.months_per_turn = mpt;
    if (mpt === 0) {
      Q.finale_day += 1;
      Q.day = Q.finale_day;
    } else {
      Q.month += mpt;
      if (Q.crisis_months > 0) Q.crisis_months -= 1;
      // snap to a turn boundary when leaving month mode
      var next = SW.pace(Q);
      if (next === 3 && (Q.month - 1) % 3 !== 0) Q.month += 3 - ((Q.month - 1) % 3);
      if (next === 6 && (Q.month - 1) % 6 !== 0) Q.month += 6 - ((Q.month - 1) % 6);
      while (Q.month > 12) {
        Q.month -= 12;
        Q.bby -= 1;
        Q.new_session = 1;
        SW.yearly(Q);
      }
      Q.months_per_turn = SW.pace(Q);
    }
    Q.time += 1;
    SW.updateDate(Q);
  };

  SW.yearly = function (Q) {
    var bonus = 0;
    if ((Q.caucus_unrest || 0) < 0.08) bonus += 1;
    if ((Q.caucus_unrest || 0) > 0.25) bonus -= 1;
    if (Q.rc_in_govt) bonus += 1;
    // a seat on the Loyalist Committee lets documents cross the table
    if (Q.loyalist_member && Q.pal_chancellor) Q.evidence += 0.4;
    // half-year turns cover two turns per year; quarters four; income is per year either way
    // our patrons pay according to how we treat them; Rim grassroots donors follow relief
    Q.patron_adj = Math.round(((Q.patrons_goodwill === undefined ? 60 : Q.patrons_goodwill) - 50) / 25);
    Q.capital += Math.max(0, Q.base_contrib + bonus + Q.patron_adj + Math.floor(Q.rim_donors || 0));
    if (!SW.lineOn(Q, 'relief')) Q.rim_donors = Math.max(0, (Q.rim_donors || 0) - 0.5);
    // the treasury is set by the standing budget (rec_budget); Valorum's trade tax is its tariffs line
    Q.budget_due = 1;
    // the Separatists gain ground every year the Rim is left to them, and the Rim's politicians radicalise
    SW.separatistYear(Q);
    SW.rimRadicalYear(Q);
    // under the Powers Review Act the Senate takes back one emergency power a year
    if (Q.powers_review && Q.emergency_powers > 0 && !Q.finale) { Q.emergency_powers -= 1; Q.powers_returned = (Q.powers_returned || 0) + 1; }
  };

  // ------------------------------------------------------------------ factions
  // our wings' strengths, normalised to 100, and the Caucus's unrest: the delegates' average radicalism
  SW.normCaucus = function (Q) {
    var total = 0, weighted = 0, act = 0;
    for (var i = 0; i < SW.FACTIONS.length; i++) {
      var f = SW.FACTIONS[i];
      Q[f + '_strength'] = SW.clamp(Q[f + '_strength'] || 0, 0, 100);
      Q['rad_' + f] = SW.clamp(Q['rad_' + f] || 0, 0, 100);
      total += Q[f + '_strength'];
      if (!SW.factionActive || SW.factionActive(Q, f)) { weighted += Q[f + '_strength'] * Q['rad_' + f]; act += Q[f + '_strength']; }
    }
    if (total <= 0) total = 1;
    for (var j = 0; j < SW.FACTIONS.length; j++) {
      var ff = SW.FACTIONS[j];
      Q[ff + '_strength'] = Math.round(1000 * Q[ff + '_strength'] / total) / 10;
    }
    Q.caucus_unrest = act > 0 ? weighted / act / 100 : 0;
    Q.unrest_percent = Math.round(Q.caucus_unrest * 100);
  };

  SW.strongestFaction = function (Q) {
    var best = 'inst', v = -1;
    for (var i = 0; i < SW.FACTIONS.length; i++) {
      var f = SW.FACTIONS[i];
      if (Q[f + '_strength'] > v) { v = Q[f + '_strength']; best = f; }
    }
    return best;
  };

  // gain multiplier dampened by unrest
  SW.unity = function (Q) { return 1 - (Q.caucus_unrest || 0); };

  // ------------------------------------------------------------------ leaders
  // Every Senate bloc (except the Sith-run blocs) and every Caucus faction has a leader.
  // firm: 0 = pragmatist, 1 = hardliner. 0.5 reproduces the game's baseline behaviour.
  // views: shift in a bloc's chance of voting yes, by vote topic (rim, regulate, powers, army,
  //   oversight, peace, vonc). likes: affinity for other blocs. refuses: blocs it won't govern with.
  // rise(Q): how strongly the galaxy favours this leader (used for leadership contests).
  var on = function (x) { return x ? 1 : 0; };
  SW.LEADERS = {
    // Rimward Coalition
    teem: {group: 'rim', name: 'Ainlee Teem', tag: 'populist', firm: 0.5, relBase: 32,
      views: {rim: 0.05}, blurb: 'Malastare\'s senator, and the Rim\'s loudest populist. He wants Rim seats in the Senate and an end to slavery and to the Core\'s humancentrism, and he will bargain to get them.',
      rise: function (Q) { return 0.35 + 0.1 * on(Q.rim_enfranchised) + 0.15 * on(Q.rim_hardship < 45); }},
    orn_free_taa: {group: 'rim', name: 'Orn Free Taa', tag: 'dealmaker', firm: 0.2, relBase: 36,
      views: {regulate: -0.12, powers: 0.05, oversight: -0.05}, likes: {guild: 12, mod: 6}, rimGriev: -0.15, rimSep: -0.15,
      blurb: 'Ryloth\'s senator. He trades votes for favours, and the guilds pay well.',
      rise: function (Q) { return 0.15 + 0.2 * on(Q.corruption > 62) + 0.1 * on(Q.rim_relief >= 1) + 0.15 * on(Q.rim_enfranchised); }},
    ardana: {group: 'rim', name: 'Tal Ardana', tag: 'radical', firm: 0.9, relBase: 20,
      views: {rim: 0.15, regulate: 0.2, powers: -0.1, army: -0.15, peace: 0.15, vonc: 0.15},
      likes: {mod: -15, guild: -20, sec: -15, cis: 15, rfc: 10}, refuses: ['mod', 'guild', 'sec'],
      rimGriev: 0.15, rimSep: 0.2, pull: function (Q) { return Q.rim_hardship > 40 ? 0.1 : -0.05; },
      blurb: 'A firebrand from Ord Mantell who has had enough of talk. She wants reform for the Rim now, and no longer much cares whether the Senate gives it or the Rim takes it.',
      rise: function (Q) {
        var lostRim = (Q.secession_where || '').indexOf('outer') >= 0 || (Q.secession_where || '').indexOf('midrim') >= 0;
        return 0.05 + Math.max(0, Q.rim_hardship - 45) / 30 + 0.2 * on(lostRim) + 0.1 * on(Q.dooku_movement) + 0.3 * on((Q.rim_radical || 0) >= 2) -
          0.3 * on(Q.rim_enfranchised) - Math.min(Q.rim_relief || 0, 3) * 0.05;
      }},
    // Commerce Guilds
    dod: {group: 'guild', name: 'Lott Dod', tag: 'Trade Federation', firm: 0.6, relBase: 22,
      views: {regulate: -0.05, rim: -0.05}, likes: {pal: 5},
      blurb: 'The Trade Federation\'s senator. He defends its monopolies clause by clause.',
      rise: function (Q) { return 0.35 - 0.2 * on(Q.tf_broken_up) + 0.05 * on(Q.guild_relation < 30); }},
    san_hill: {group: 'guild', name: 'San Hill', tag: 'hardliner', firm: 0.85, relBase: 14,
      views: {regulate: -0.2, peace: 0.1, army: -0.1, powers: -0.05}, likes: {cis: 20, rc: -10}, refuses: ['rim', 'rfc'],
      guildGriev: 0.25,
      blurb: 'Chairman of the InterGalactic Banking Clan, and already halfway out of the Republic.',
      rise: function (Q) {
        return 0.1 + (Q.guild_embargo || 0) * 0.05 + 0.25 * on(Q.tf_broken_up) + 0.2 * on(Q.dooku_movement) +
          0.1 * on(Q.trade_tax) + 0.1 * on(Q.guild_relation < 20);
      }},
    clovis: {group: 'guild', name: 'Rush Clovis', tag: 'pragmatist', firm: 0.3, relBase: 34,
      views: {regulate: 0.1, oversight: 0.05}, likes: {rc: 8, mod: 6}, guildGriev: -0.15,
      blurb: 'A banker from Scipio who thinks the guilds would do better inside a reformed Republic than outside it.',
      available: function (Q) { return Q.date >= 96 && !Q.banking_seizure_seen; },
      rise: function (Q) { return 0.15 + 0.15 * on(Q.banking_reformed) + 0.15 * on(Q.guild_relation > 35) + 0.1 * on(Q.war && Q.war_weariness > 30); }},
    // Core Moderates
    valorum: {group: 'mod', name: 'Finis Valorum', tag: 'establishment reformer', firm: 0.5, relBase: 42,
      views: {regulate: 0.05, oversight: 0.05}, blurb: 'A decent Core patrician who has spent his life inside the Senate\'s procedures, and still believes in them.',
      // fallen as Chancellor, he can stand again for the Moderates' leadership a year on (three, if we pursued his scandal), unless he works for us
      available: function (Q) { return !Q.valorum_fallen || (!Q.adv_valorum && Q.valorum_fell_date >= 0 && Q.date >= Q.valorum_fell_date + (Q.valorum_scandal ? 36 : 12)); },
      rise: function (Q) { return 0.4; }},
    quill: {group: 'mod', name: 'Davan Quill', tag: 'establishment', firm: 0.6, relBase: 38,
      views: {regulate: -0.05, powers: 0.05, rim: -0.05}, likes: {guild: 6},
      blurb: 'The Core establishment\'s safe pair of hands. He distrusts anything new.',
      available: function (Q) { return Q.valorum_fallen || Q.date >= 21; },
      rise: function (Q) { return 0.35 + 0.1 * on(Q.corruption > 60) + 0.1 * on(Q.fear > 35); }},
    fang_zar: {group: 'mod', name: 'Fang Zar', tag: 'reformist', firm: 0.3, relBase: 50,
      views: {oversight: 0.12, powers: -0.12, rim: 0.05}, likes: {rc: 10}, pull: 0.05,
      blurb: 'Sern Prime\'s senator. He believes the Senate must take its authority back.',
      available: function (Q) { return Q.date >= 60; },
      rise: function (Q) {
        return 0.2 + 0.15 * on(Q.faith < 45) + 0.2 * on(Q.senate_resolve >= 3) + 0.15 * on(Q.emergency_powers >= 3) + 0.2 * on(Q.delegation_formed);
      }},
    // Security Bloc
    hask: {group: 'sec', name: 'Orvos Hask', tag: 'law and order', firm: 0.5, relBase: 28,
      blurb: 'A moderate from the Colonies. He will back anyone who clears the lanes of pirates and pays for the Republic\'s defence.',
      rise: function (Q) { return 0.35 + 0.1 * on(Q.fear < 35); }},
    tarkin: {group: 'sec', name: 'Wilhuff Tarkin', tag: 'hardliner', firm: 0.85, relBase: 20,
      views: {powers: 0.08, army: 0.1, oversight: -0.05, peace: -0.12, rim: -0.1}, likes: {pal: 15, rim: -15, rfc: -15},
      refuses: ['rim', 'rfc'], pull: function (Q) { return Q.fear > 35 ? 0.08 : 0; },
      blurb: 'Eriadu\'s rising star. He believes in rule through the fear of force.',
      available: function (Q) { return Q.tarkin_rising > 0; },
      rise: function (Q) { return 0.1 + 0.15 * Q.tarkin_rising + Math.max(0, Q.fear - 35) / 40 + 0.2 * on(Q.war && Q.war_balance < 0) + 0.1 * on(Q.dooku_movement); }},
    danu: {group: 'sec', name: 'Giddean Danu', tag: 'constitutional hawk', firm: 0.3, relBase: 40,
      views: {oversight: 0.12, powers: -0.1, army: 0.05}, likes: {rc: 8, mod: 6},
      blurb: 'Kuat\'s senator. He wants a strong defence, under the Senate\'s control.',
      available: function (Q) { return Q.date >= 36; },
      rise: function (Q) {
        return 0.25 + 0.1 * on(Q.army_oversight) + 0.15 * on(Q.senate_resolve >= 3) + 0.15 * on(Q.emergency_powers >= 4) +
          0.1 * on(Q.evidence_public > 0) + 0.1 * on(Q.fear < 30);
      }},
    // Independents
    vell: {group: 'ind', name: 'Tamsar Vell', tag: 'broker', firm: 0.4, relBase: 40,
      blurb: 'The voice of the unaligned worlds. He wants the Senate reformed and its quarrels settled at the table, and he stands by the Republic when it has to fight.',
      rise: function (Q) { return 0.35; }},
    satine: {group: 'ind', name: 'Satine Kryze', tag: 'neutralist', firm: 0.6, relBase: 42,
      views: {peace: 0.2, army: -0.15, powers: -0.1}, likes: {sec: -10, pal: -5, cis: 5},
      blurb: 'Duchess of Mandalore and voice of the Council of Neutral Systems. She puts peace above everything.',
      available: function (Q) { return Q.dooku_movement || Q.war; },
      rise: function (Q) { return 0.15 + Q.war_weariness / 100 + 0.1 * on(Q.peace_talks >= 1) + 0.1 * on(Q.satine_friend); }},
    shale: {group: 'ind', name: 'Corwin Shale', tag: 'isolationist', firm: 0.7, relBase: 30,
      views: {army: -0.1, rim: -0.1, regulate: -0.05, peace: 0.05}, likes: {rc: -5},
      blurb: 'He wants Coruscant\'s hands off his worlds. He backs seats and rights for the Rim, and opposes every new tax and every new power for the Republic.',
      rise: function (Q) { return 0.15 + 0.1 * on(Q.treasury < 2) + 0.1 * on(Q.rim_hardship > 45) + 0.1 * on(Q.war_weariness > 40); }},
    // Rim Freedom Caucus (only if the Rimward wing splits away)
    corvane: {group: 'rfc', name: 'Jessa Corvane', tag: 'radical', firm: 0.8, relBase: 30,
      views: {rim: 0.15, regulate: 0.1, peace: 0.05}, likes: {guild: -15, mod: -8, cis: 6}, refuses: ['guild'],
      rimGriev: 0.1, rimSep: 0.15,
      blurb: 'A firebrand from Dantooine who thinks the Caucus has made too many excuses to the Rim.',
      rise: function (Q) { return 0.05 + Math.max(0, (Q.rim_hardship || 0) - 42) / 30 + 0.3 * on((Q.rim_radical || 0) >= 2); }},
    tandeth: {group: 'rfc', name: 'Mira Tandeth', tag: 'radical', firm: 0.8, relBase: 28,
      views: {rim: 0.15, regulate: 0.15, army: -0.1, peace: 0.1}, likes: {mod: -10, guild: -15, cis: 10}, refuses: ['guild'],
      rimGriev: 0.1, rimSep: 0.15,
      blurb: 'A Mid Rim organiser who thinks the Caucus betrayed the Rim.',
      rise: function (Q) { return 0.1 + Math.max(0, Q.rim_hardship - 40) / 30 + (Q.farr_dead ? 1 : 0) + 0.3 * on((Q.rim_radical || 0) >= 2); }},
    // the leaders of the wings that have none of the original leaders
    doran: {group: 'mod', name: 'Tessaly Doran', tag: 'old family', firm: 0.7, relBase: 30,
      views: {rim: -0.1, powers: 0.08, oversight: -0.05}, likes: {pal: 12, rim: -10, rfc: -10},
      blurb: 'The head of an old Corulag house. She speaks for the Core\'s ancient human families, and thinks the Republic was better run when they ran it.',
      rise: function (Q) { return 0.15 + 0.04 * Math.min(5, Q.hhc_heat || 0) + 0.1 * on(Q.fear > 45) + 0.1 * on(Q.pal_chancellor || (Q.pal_relation || 0) > 50) - 0.3 * on(Q.hhc_discredited); }},
    brask: {group: 'guild', name: 'Aldo Brask', tag: 'war industrialist', firm: 0.75, relBase: 26,
      views: {army: 0.15, powers: 0.1, peace: -0.15, oversight: -0.1, regulate: -0.1}, likes: {pal: 15, sec: 10, rim: -5},
      blurb: 'Fondor\'s senator, and the voice of the yards and foundries that build the Republic\'s warships.',
      available: function (Q) { return SW.wingActive(Q, 'mic'); },
      rise: function (Q) { return 0.25 + 0.03 * Math.min(15, Q.war_turns || 0) + 0.04 * Math.min(5, Q.clones || 0) + 0.1 * on((Q.debt || 0) >= 20) + 0.1 * on(Q.banking_dereg) - 0.15 * on(Q.peace_talks >= 1); }},
    // Palpatine's lieutenants: each speaks for a wing of his bloc, and one of them succeeds him if he falls
    amedda: {group: 'pal', name: 'Mas Amedda', tag: 'centralist', firm: 0.6, relBase: 30,
      views: {powers: 0.15, oversight: -0.1}, likes: {mod: 6, sec: 6},
      blurb: 'The Senate\'s Vice Chair. He runs the rotunda\'s procedure, and the bloc\'s machine behind it.',
      available: function (Q) { return !Q.amedda_arrested && !Q.amedda_removed; },
      rise: function (Q) { return 0.4; }},
    pestage: {group: 'pal', name: 'Sate Pestage', tag: 'centralist', firm: 0.6, relBase: 28,
      views: {powers: 0.15, oversight: -0.1}, likes: {mod: 4, sec: 6},
      blurb: 'A fixer from Palpatine\'s years on Naboo, who has run his appointments ever since.',
      available: function (Q) { return !!(Q.amedda_arrested || Q.amedda_removed); },
      rise: function (Q) { return 0.4; }},
    greejatus: {group: 'pal', name: 'Janus Greejatus', tag: 'new order', firm: 0.9, relBase: 15,
      views: {powers: 0.2, army: 0.15, rim: -0.2, peace: -0.1, oversight: -0.15}, likes: {sec: 10, rim: -20, rfc: -20, rc: -10},
      blurb: 'A Coruscant ideologue who wants a human Republic, ruled by one man and guarded by the young.',
      rise: function (Q) { return 0.1 + 0.04 * Math.min(6, Q.hhc_heat || 0) + 0.12 * on(Q.rim_enfranchised) + 0.08 * on(Q.rim_assembly) + 0.1 * on(Q.sentience_rights) - 0.3 * on(Q.hhc_discredited); }},
    dangor: {group: 'pal', name: 'Ars Dangor', tag: 'devotee', firm: 0.85, relBase: 20,
      views: {powers: 0.25, oversight: -0.2}, likes: {rc: -5},
      blurb: 'Palpatine\'s most devoted adviser. His loyalty is to the man, and the Republic comes second.',
      rise: function (Q) {
        if (Q.sidious_known || Q.pal_disgraced) return -0.45;
        return 0.1 + Math.min(0.25, (Q.pal_office_months || 0) / 200) + 0.6 * on(Q.pal_chancellor) + (Q.pal_chancellor ? 0.1 * Math.min(6, Q.emergency_powers || 0) : 0);
      }},

    // The Caucus's own leaders: senators of each wing. The leader of the leading wing chairs the Caucus and is its only
    // candidate for Chancellor. ok(Q): in the Senate and free to lead. appeal: how each bloc takes to them as our
    // candidate. rivals: the first of these still in the Caucus is their rival in another wing (unifiers have none).
    // pledge and ability: their congress pledge and their power as Chancellor. founds: a wing that walks out under them
    // forms its own party. orator: wins debates more often. gap and start: months between and before their storyline's steps.
    antilles: {group: 'inst', name: 'Bail Antilles', note: 'A steady Core statesman, strong with the Moderates and the Independents and cool with the Rim.', world: 'Alderaan', tag: 'Core statesman', firm: 0.5,
      demand: 'an honest Senate, free of the guilds\' money',
      blurb: 'Alderaan\'s senator and a prince of its royal house, who has spent his career working against the guilds\' money in the Senate.',
      ok: function (Q) { return !Q.antilles_gone; },
      appeal: {mod: 6, ind: 3, rim: -6}, rivals: ['farr', 'tills'], pledge: 'no_loan', ability: 'antilles', gap: 6, start: 3,
      rise: function (Q) { return 0.4 + 0.1 * on(Q.corruption > 62); }},
    organa: {group: 'inst', name: 'Bail Organa', note: 'Trusted across the floor and in the Jedi Temple, with a modest appeal to every bloc.', world: 'Alderaan', tag: 'conciliator', firm: 0.4, founds: 1, orator: 1, unifier: 1,
      demand: 'clean government, and trust between the Senate and the Jedi',
      blurb: 'Alderaan\'s senator after Antilles. The other blocs and the Jedi Temple both trust him, and he would rather build a majority than win an argument.',
      ok: function (Q) { return Q.antilles_gone; }, advOk: function (Q) { return Q.date >= 18 || Q.antilles_gone; },
      appeal: {mod: 3, ind: 3, rim: 2, sec: -2}, pledge: 'relief', ability: 'organa',
      rise: function (Q) { return 0.35 + 0.1 * on((Q.jedi_relation || 0) >= 58) + 0.1 * on((Q.evidence || 0) >= 2); }},
    breemu: {group: 'inst', name: 'Bana Breemu', note: 'A committee chair the Core Moderates trust with money. The Rim and its parties trust her less.', world: 'Humbarine', tag: 'dealmaker', firm: 0.25,
      demand: 'a say in the committees, and budgets that add up',
      blurb: 'Humbarine\'s senator, from a Core world of foundries. She knows the committees better than anyone in the Caucus, and prefers a passed bill to a good speech.',
      appeal: {mod: 5, guild: 2, rim: -4, rfc: -3}, rivals: ['farr', 'chuchi', 'tills'], pledge: 'no_levy', ability: 'breemu',
      rise: function (Q) { return 0.15 + 0.2 * on(Q.rc_in_govt) + Math.max(0, 25 - (Q.rad_inst || 0)) / 60; }},

    bendon: {group: 'pacifist', name: 'Tendau Bendon', note: 'An Ithorian peacemaker. The Independents like him, and the Security Bloc thinks him naive.', world: 'Ithor', tag: 'peacemaker', firm: 0.75,
      demand: 'talks before arms, and no standing army for the Republic',
      blurb: 'Ithor\'s senator, from a people who settle their quarrels by talking. He wants the Republic to keep no army it does not need.',
      appeal: {ind: 5, rim: 2, sec: -7, guild: -2}, rivals: ['darsana', 'bel_iblis'], pledge: 'no_defence', ability: 'bendon',
      rise: function (Q) { return 0.36 + (Q.war_weariness || 0) / 120 + 0.1 * on((Q.peace_talks || 0) >= 1) - 0.1 * on(Q.war); }},
    papanoida: {group: 'pacifist', name: 'Chi Eekway Papanoida', note: 'A stickler for the constitution, respected by the Independents and disliked by the hawks and Palpatine\'s bloc.', world: 'Pantora', tag: 'constitutionalist', firm: 0.7,
      demand: 'no emergency powers without a sunset, and no army above the law',
      blurb: 'A Pantoran senator for whom the constitution is not negotiable. She opposes every war power the Chancellery asks for, whoever holds it.',
      appeal: {ind: 4, mod: 2, sec: -4, pal: -3}, rivals: ['chuchi', 'tills'], pledge: 'no_print', ability: 'papanoida',
      rise: function (Q) { return 0.26 + 0.05 * Math.min(5, Q.emergency_powers || 0) + 0.1 * on((Q.emergency_powers || 0) >= 3 && !Q.emergency_sunset) + Math.max(0, (Q.rad_pacifist || 0) - 40) / 60; }},
    mothma: {group: 'pacifist', name: 'Mon Mothma', note: 'The Senate\'s finest speaker. The Core and the peace-minded admire her, and the hawks do not.', world: 'Chandrila', tag: 'orator', firm: 0.6, founds: 1, orator: 1,
      demand: 'fewer emergency powers, and every one of them used in the open',
      blurb: 'Chandrila\'s senator and the best speaker in the chamber. She believes the Republic\'s strength is in its laws, and distrusts every army raised in a hurry.',
      ok: function (Q) { return (Q.mothma_joined || Q.date >= 36) && !(Q.mothma_out_until > Q.date); },
      appeal: {mod: 3, ind: 5, sec: -9, guild: -4}, rivals: ['bel_iblis', 'darsana'], pledge: 'no_powers', ability: 'mothma', home: 'chandrila',
      rise: function (Q) { return 0.32 + 0.02 * Math.min(5, Q.emergency_powers || 0) + 0.08 * on((Q.fear || 0) > 45) + 0.06 * on(Q.war); }},
    amidala: {group: 'pacifist', name: 'Padmé Amidala', note: 'A former Queen of Naboo, popular in the Mid Rim, who can take the sympathy vote away from Palpatine.', world: 'Naboo', tag: 'reformer', firm: 0.5, orator: 1,
      demand: 'a peace the Senate makes itself, and no army raised without a vote',
      blurb: 'Naboo\'s senator and its former Queen. She saw her world occupied while the Senate argued, and holds that an army is the last thing the Republic should reach for.',
      ok: function (Q) { return Q.padme_senator && Q.padme_alive; },
      appeal: {rim: 5, ind: 2, guild: -4, sec: -2}, sympathy: 1, rivals: ['bel_iblis', 'darsana'], pledge: 'no_bonds', ability: 'amidala',
      rise: function (Q) { return 0.26 + 0.1 * on(Q.naboo_sympathy) + 0.1 * on(Q.war) + 0.03 * Math.min(4, Q.emergency_powers || 0); }},

    bel_iblis: {group: 'hawk', name: 'Garm Bel Iblis', note: 'A Corellian hawk. The Senate\'s hawks respect him, and the guilds loathe him.', world: 'Corellia', tag: 'independent hawk', firm: 0.75, founds: 1,
      demand: 'a strong defence, with the Senate in command of it',
      blurb: 'Corellia\'s senator. He wants the Republic able to defend itself, and trusts no Chancellor with the command.',
      ok: function (Q) { return !(Q.bel_iblis_out_until > Q.date); },
      appeal: {sec: 9, mod: 1, guild: -9, ind: -2}, rivals: ['mothma', 'bendon'], pledge: 'defence', ability: 'bel_iblis', home: 'corellia',
      rise: function (Q) { return 0.33 + Math.max(0, (Q.fear || 0) - 35) / 120; }},
    darsana: {group: 'hawk', name: 'Darsana', note: 'A Mid Rim hawk the Security Bloc trusts. The Independents and the Core Moderates think Darsana too quick to send ships.', world: 'Glee Anselm', tag: 'Mid Rim hawk', firm: 0.6,
      demand: 'protection for the Mid Rim, and a fleet that can give it',
      blurb: 'Glee Anselm\'s senator, a Nautolan. Raiders reach Glee Anselm sooner than the Judicial Forces do, and Darsana wants that changed.',
      appeal: {sec: 6, rim: 2, mod: -2, ind: -4}, rivals: ['bendon', 'mothma'], pledge: 'no_cuts', ability: 'darsana',
      rise: function (Q) { return 0.24 + 0.1 * on((Q.midrim_sep || 0) >= 10) + 0.03 * Math.min(4, Q.pirate_raids || 0) + 0.12 * on(Q.war && (Q.war_balance || 0) < 0) + 0.04 * Math.min(3, Q.worlds_lost || 0); }},

    farr: {group: 'rimward', name: 'Onaconda Farr', note: 'The Rim\'s oldest friend in the Senate. The Rimward Coalition and the Rim Freedom Caucus will vote for him, and the Core will not.', world: 'Rodia', tag: 'pragmatist', firm: 0.35, founds: 1, relBase: 45,
      views: {rim: 0.05}, likes: {rc: 8},
      demand: 'food and relief for the Rim before anything else',
      blurb: 'Rodia\'s senator and one of the oldest hands in the chamber. His world eats what the Trade Federation chooses to ship it.',
      ok: function (Q) { return !Q.farr_dead && !Q.farr_relation_broken; }, available: function (Q) { return !Q.farr_dead; },
      appeal: {rim: 8, rfc: 6, mod: -5, guild: -3}, rivals: ['breemu', 'antilles'], pledge: 'no_tariffs', ability: 'farr', home: 'rodia',
      rise: function (Q) { return 0.33 + 0.1 * on((Q.rim_hardship || 0) > 45); }},
    tills: {group: 'rimward', name: 'Meena Tills', note: 'Popular on the Rim, and respected by the hawks for the shipyards she fights for. The Core is cooler.', world: 'Mon Cala', tag: 'mainstream', firm: 0.5,
      demand: 'relief for the Rim, an end to slavery and Rim seats in the Senate',
      blurb: 'Mon Cala\'s senator. She wants the Rim treated as part of the Republic, and its shipyards given Republic work.',
      appeal: {rim: 5, sec: 3, mod: -3, guild: -2}, rivals: ['bel_iblis', 'darsana'], pledge: 'no_spice', ability: 'tills',
      rise: function (Q) { return 0.27 + 0.08 * on((Q.rim_relief || 0) >= 1) + 0.06 * on(Q.rim_enfranchised) + 0.1 * on(Q.war); }},
    chuchi: {group: 'rimward', name: 'Riyo Chuchi', note: 'Young and well liked across the Rim and among the Independents. The guilds and the Core think her too green.', world: 'Pantora', tag: 'conciliator', firm: 0.45, unifier: 1,
      demand: 'fair treatment for the Rim\'s smaller peoples',
      blurb: 'Pantora\'s youngest senator. She is new to the chamber, and the one Rimward leader the other wings trust.',
      ok: function (Q) { return Q.date >= 132; },
      appeal: {rim: 4, ind: 4, rfc: 3, mod: -2, guild: -3}, pledge: 'no_subsidies', ability: 'chuchi',
      rise: function (Q) { return 0.25 + 0.12 * on(Q.war) + 0.1 * on(Q.rim_enfranchised) + 0.05 * on(Q.sentience_rights); }}
  };
  // ------------------------------------------------------------------ what leaders want
  // Each leader has a motive (why they hold or bend) and things they care about. What they care
  // about, plus what they remember of the Caucus, sets their mood; an angry leader digs in, a
  // pleased one bends. mc(test, weight, phrase): weight < 0 angers them, > 0 pleases them.
  var mc = function (test, weight, phrase) { return [test, weight, phrase]; };
  var inGovt = function (Q, b) { return (Q.govt_blocs || []).indexOf(b) >= 0; };
  var tariffsOn = function (Q) { return Q.trade_tax || Q.bl_tariffs >= 1; };
  var frontLosing = function (Q, f) { return Q.war && (Q.war_balance + (Q['war_off_' + f] || 0)) < -2; };
  SW.LEADER_MINDS = {
    teem: {motive: 'Ainlee Teem built his career on Malastare\'s grievances. He wants the Rim inside the Republic as an equal, not a colony. He bargains because a deal that feeds his worlds beats a principle that starves them, but he never forgets a broken promise.',
      cares: [mc(function (Q) { return SW.reliefOn(Q); }, 2, 'relief for the Rim'), mc(function (Q) { return Q.rim_enfranchised; }, 2, 'Rim seats in the Senate'),
        mc(function (Q) { return Q.rim_hardship > 45; }, -2, 'hunger on the Rim'), mc(function (Q) { return inGovt(Q, 'rim'); }, 1, 'a seat in government'),
        mc(function (Q) { return frontLosing(Q, 'outer'); }, -2, 'the sieges of the Rim')]},
    orn_free_taa: {motive: 'Ryloth is poor and its senator is not. Orn Free Taa trades votes for favours because the favours keep him rich and his rivals at home quiet. He bends to whoever pays, and digs in against anyone who looks at his accounts.',
      cares: [mc(function (Q) { return inGovt(Q, 'rim'); }, 2, 'a share of power'), mc(function (Q) { return Q.guild_relation > 35; }, 1, 'the guilds\' generosity'),
        mc(function (Q) { return Q.anti_corruption; }, -2, 'the Ethics Commission'), mc(function (Q) { return tariffsOn(Q); }, -1, 'the trade tariffs'),
        mc(function (Q) { return Q.free_ryloth; }, -2, 'arming Cham Syndulla\'s rebels')]},
    ardana: {motive: 'Tal Ardana watched Ord Mantell starve while Coruscant debated. Every compromise the Rim has made has been broken, so she makes none. She takes her seat to stop the Senate working, and only reform that actually passes will change her mind.',
      cares: [mc(function (Q) { return Q.rim_hardship > 40; }, -2, 'the Rim\'s suffering'), mc(function (Q) { return Q.rim_enfranchised; }, 2, 'Rim enfranchisement'),
        mc(function (Q) { return inGovt(Q, 'guild'); }, -2, 'guild ministers in government'), mc(function (Q) { return Q.date >= 60 && !Q.slavery_abolished; }, -1, 'the slave markets'),
        mc(function (Q) { return frontLosing(Q, 'outer'); }, -2, 'the sieges of the Rim')]},
    dod: {motive: 'Neimoidian fortunes rest on the Trade Federation\'s monopolies. Lott Dod defends them line by line, because a single concession invites the next.',
      cares: [mc(tariffsOn, -2, 'the trade-route tariffs'), mc(function (Q) { return Q.tf_broken_up; }, -3, 'the break-up of the Federation'),
        mc(function (Q) { return Q.guild_regulations >= 1; }, -1, 'guild regulation'), mc(function (Q) { return Q.sanctions_lifted; }, 1, 'the lifting of sanctions'),
        mc(function (Q) { return inGovt(Q, 'guild'); }, 1, 'a seat at the table'), mc(function (Q) { return Q.gunray_convicted; }, -2, 'Viceroy Gunray\'s conviction')]},
    san_hill: {motive: 'San Hill lends to everyone and owes loyalty to no one. A Republic in debt is a Republic he can lean on; a Republic that audits him is one he will leave.',
      cares: [mc(function (Q) { return (Q.debt || 0) >= 15; }, 2, 'the Republic\'s debts to his Clan'), mc(function (Q) { return Q.banking_audit; }, -2, 'the audit of the Banking Clan'),
        mc(function (Q) { return Q.banking_independent; }, -1, 'limits on the Clan\'s charter'), mc(tariffsOn, -1, 'the trade tariffs'),
        mc(function (Q) { return Q.tf_broken_up; }, -2, 'the break-up of the Federation')]},
    clovis: {motive: 'Rush Clovis thinks the guilds would be richer inside a lawful Republic than outside it. He compromises easily, unless the banks he wants to save are being looted.',
      cares: [mc(function (Q) { return Q.banking_independent; }, 2, 'an independent Banking Clan'), mc(function (Q) { return Q.anti_corruption; }, 1, 'a cleaner Senate'),
        mc(function (Q) { return (Q.debt || 0) >= 25; }, -2, 'a Republic drowning in debt'), mc(function (Q) { return Q.banks_seized; }, -3, 'the seizure of the banks')]},
    valorum: {motive: 'Finis Valorum believes the Senate can still be made to work, by procedure and patience. He holds firm on his reforms and gives way on almost everything else.',
      cares: [mc(tariffsOn, 2, 'his trade-route tax'), mc(function (Q) { return Q.valorum_scandal; }, -1, 'the shipping scandal'),
        mc(function (Q) { return Q.corruption > 65; }, -1, 'the Senate\'s corruption')]},
    quill: {motive: 'Davan Quill speaks for the Core worlds that have done well out of the Republic as it is. He is not against reform, only against anything that moves faster than a committee.',
      cares: [mc(function (Q) { return SW.reformCount(Q) >= 3; }, -2, 'the pace of reform'), mc(function (Q) { return inGovt(Q, 'mod'); }, 2, 'a stable government'),
        mc(function (Q) { return inGovt(Q, 'rim') && Q.rc_in_govt; }, -1, 'Rim radicals in government'), mc(function (Q) { return Q.fear > 45; }, -1, 'the disorder'),
        mc(function (Q) { return Q.bl_levy >= 1; }, -2, 'the levy on the Core')]},
    fang_zar: {motive: 'Fang Zar has watched the Senate hand away its powers one emergency at a time. He will work with anyone who wants them back, and with no one who wants more.',
      cares: [mc(function (Q) { return Q.emergency_powers >= 3 && !Q.rc_chancellor; }, -2, 'the Chancellor\'s emergency powers'), mc(function (Q) { return Q.emergency_sunset; }, 2, 'sunset clauses'),
        mc(function (Q) { return Q.term_limits_protected; }, 1, 'entrenched term limits'), mc(function (Q) { return Q.delegation_formed; }, 1, 'the Delegation of 2,000')]},
    hask: {motive: 'Orvos Hask wants order, and a Republic able to keep it. He is a moderate who will deal with anyone serious about the pirates and the Republic\'s defence, and he grows fiercer when the lanes are unsafe.',
      cares: [mc(function (Q) { return Q.judicial_forces >= 5; }, 2, 'a stronger Judicial Force'), mc(function (Q) { return Q.pact_formed; }, 1, 'the Defence Pact'),
        mc(function (Q) { return Q.rim_hardship > 45 || (Q.trade || 60) < 35; }, -1, 'piracy on the lanes'), mc(function (Q) { return Q.fear > 45; }, -1, 'the disorder')]},
    tarkin: {motive: 'Wilhuff Tarkin learned on Eriadu that order comes from fear of force. He holds his line because he thinks compromise is weakness, and he has Palpatine\'s ear.',
      cares: [mc(function (Q) { return Q.war && Q.war_balance < 0; }, -2, 'a war being lost'), mc(function (Q) { return Q.war && Q.peace_talks >= 2; }, -2, 'talk of peace'),
        mc(function (Q) { return Q.emergency_powers >= 4; }, 2, 'a strong executive'), mc(function (Q) { return Q.army_oversight; }, -1, 'the Senate meddling in the army'),
        mc(function (Q) { return inGovt(Q, 'rim'); }, -2, 'Rim agitators in government'), mc(function (Q) { return Q.citadel; }, 1, 'the Citadel')]},
    danu: {motive: 'Giddean Danu builds warships at Kuat and wants them commanded by the Senate. He bends on budgets and never on who holds the leash.',
      cares: [mc(function (Q) { return Q.army_oversight || !Q.kamino_army; }, 2, 'Senate command of the forces'), mc(function (Q) { return Q.judicial_forces >= 5; }, 1, 'the Judicial Forces'),
        mc(function (Q) { return Q.emergency_powers >= 5; }, -2, 'a Chancellor with an army of his own'), mc(function (Q) { return Q.fleet_levy; }, 1, 'the member-world fleets')]},
    vell: {motive: 'Tamsar Vell speaks for worlds that joined the Republic for trade and protection. He would end any war at the negotiating table, but he will not abandon the Republic once it is fighting, and he believes it can be reformed.',
      cares: [mc(function (Q) { return Q.bl_levy >= 1 || tariffsOn(Q); }, -1, 'new taxes on unaligned worlds'), mc(function (Q) { return inGovt(Q, 'ind'); }, 1, 'being consulted'),
        mc(function (Q) { return Q.peace_talks >= 1; }, 1, 'the peace talks'), mc(function (Q) { return Q.fleet_levy; }, -2, 'the fleet levy')]},
    satine: {motive: 'Duchess Satine rebuilt Mandalore on the promise that it would never go to war again. She compromises on everything but that.',
      cares: [mc(function (Q) { return Q.peace_talks >= 1; }, 2, 'the peace talks'), mc(function (Q) { return Q.war; }, -1, 'the war'),
        mc(function (Q) { return Q.mandalore_pressed; }, -3, 'pressure on Mandalore\'s neutrality'), mc(function (Q) { return Q.satine_friend; }, 1, 'the Caucus\'s friendship')]},
    shale: {motive: 'Corwin Shale\'s worlds pay their dues and ask for nothing. He will vote to give the Rim its seats and its rights, but against anything that makes Coruscant stronger, and he treats every levy as a betrayal.',
      cares: [mc(tariffsOn, -2, 'Coruscant\'s taxes'), mc(function (Q) { return Q.bl_levy >= 1; }, -2, 'the Core levy'),
        mc(function (Q) { return Q.war; }, -1, 'the war'), mc(function (Q) { return Q.fleet_levy; }, -2, 'the fleet levy')]},
    farr: {motive: 'Onaconda Farr has kept Rodia fed through hard years by bargaining with whoever had the ships. He bargains warmly, and remembers betrayal for ever.',
      cares: [mc(function (Q) { return SW.reliefOn(Q); }, 2, 'relief for the Rim'), mc(function (Q) { return Q.farr_relation_broken; }, -3, 'the Caucus\'s betrayal'),
        mc(function (Q) { return Q.rim_hardship > 45; }, -2, 'hunger on Rodia')]},
    tandeth: {motive: 'Mira Tandeth thinks the Caucus sold the Rim for committee seats. She sets the price of her votes high, and in public.',
      cares: [mc(function (Q) { return Q.rim_hardship > 40; }, -2, 'the Rim\'s suffering'), mc(function (Q) { return inGovt(Q, 'guild'); }, -2, 'guild ministers in government'),
        mc(function (Q) { return Q.rim_enfranchised; }, 2, 'Rim enfranchisement'), mc(function (Q) { return Q.farr_dead; }, -2, 'Farr\'s murder')]},
    doran: {motive: 'The Dorans have sat in the Senate since before Ruusan. Tessaly Doran believes the Republic was built by humans for humans, and that the Rim\'s new rights are the beginning of the end. She bends for order and for Palpatine, and for nothing else.',
      cares: [mc(function (Q) { return Q.rim_enfranchised; }, -2, 'Rim enfranchisement'), mc(function (Q) { return Q.sentience_rights; }, -2, 'the Rights of Sentience'),
        mc(function (Q) { return Q.hhc_investigated; }, -2, 'the investigation of the human-first groups'), mc(function (Q) { return Q.fear > 45; }, 1, 'the call for order'),
        mc(function (Q) { return inGovt(Q, 'mod'); }, 1, 'a seat in government')]},
    brask: {motive: 'Aldo Brask\'s yards at Fondor have never been busier. Every warship the Republic orders is another reason for the war to go on, and he will not let the Senate forget who builds them.',
      cares: [mc(function (Q) { return Q.war; }, 2, 'the war orders'), mc(function (Q) { return Q.peace_talks >= 1; }, -2, 'talk of peace'),
        mc(function (Q) { return Q.army_oversight; }, -1, 'the Senate meddling in procurement'), mc(function (Q) { return (Q.debt || 0) >= 25; }, -1, 'a Republic too deep in debt to pay')]},
    amedda: {motive: 'Mas Amedda manages the Senate for the Chancellor. He believes order needs a strong hand, and that his is the hand that holds the gavel.',
      cares: [mc(function (Q) { return Q.emergency_powers >= 3; }, 2, 'the Chancellor\'s powers'), mc(function (Q) { return Q.independent_speaker; }, -2, 'the independent Speaker')]},
    pestage: {motive: 'Sate Pestage has served Palpatine since Naboo. He sells appointments, keeps the files, and wants the machine to go on running.',
      cares: [mc(function (Q) { return Q.emergency_powers >= 3; }, 2, 'the Chancellor\'s powers'), mc(function (Q) { return Q.integrity_office; }, -2, 'the Office of Public Integrity')]},
    greejatus: {motive: 'Janus Greejatus wants a human Republic under one man. He regards every right granted to the Rim as a wrong to be undone.',
      cares: [mc(function (Q) { return Q.rim_enfranchised; }, -3, 'the Rim\'s seats'), mc(function (Q) { return Q.sentience_rights; }, -2, 'the Rights of Sentience'),
        mc(function (Q) { return Q.fear > 45; }, 2, 'the fear in the streets')]},
    dangor: {motive: 'Ars Dangor believes in Palpatine, not in the Republic. Whatever serves the Chancellor is right.',
      cares: [mc(function (Q) { return Q.pal_chancellor; }, 3, 'the Chancellor in his rightful place'), mc(function (Q) { return Q.anti_corruption; }, -2, 'the ethics law')]},
    // the Caucus's leaders
    antilles: {motive: 'Bail Antilles came to the Senate to break the guilds\' hold on it. He works with anyone who will vote against them, and forgives little in those who take their money.',
      cares: [mc(function (Q) { return Q.corruption > 62; }, -2, 'the guilds\' money in the Senate'), mc(function (Q) { return Q.anti_corruption; }, 2, 'the Ethics Commission'),
        mc(function (Q) { return Q.rc_in_govt && inGovt(Q, 'guild'); }, -2, 'governing beside the guilds')]},
    organa: {motive: 'Bail Organa believes the Republic is held together by trust, between the Senate and the Jedi as much as between the blocs. He keeps every door open, and notices who closes one.',
      cares: [mc(function (Q) { return (Q.jedi_relation || 0) >= 60; }, 1, 'trust between the Senate and the Jedi'), mc(function (Q) { return Q.corruption > 65; }, -1, 'the Senate\'s corruption'),
        mc(function (Q) { return (Q.emergency_powers || 0) >= 4; }, -2, 'the Chancellery\'s powers')]},
    breemu: {motive: 'Bana Breemu has sat on the Appropriations committee for twenty years. She wants the Caucus in government, where its votes buy something.',
      cares: [mc(function (Q) { return Q.rc_in_govt; }, 2, 'being in government'), mc(function (Q) { return (Q.debt || 0) >= 25; }, -1, 'the Republic\'s debt'),
        mc(function (Q) { return Q.corruption > 70; }, -1, 'runaway corruption')]},
    bendon: {motive: 'Tendau Bendon speaks for a people who have kept no army for generations. He will accept almost any compromise that stops the Republic building one.',
      cares: [mc(function (Q) { return Q.war; }, -2, 'the war'), mc(function (Q) { return (Q.peace_talks || 0) >= 1; }, 2, 'the peace talks'),
        mc(function (Q) { return (Q.clones || 0) > 0; }, -1, 'the clone army')]},
    papanoida: {motive: 'Chi Eekway Papanoida believes a constitution bent for one war will break for the next. She will not trade procedure for advantage, even her own side\'s.',
      cares: [mc(function (Q) { return Q.emergency_powers >= 3 && !Q.emergency_sunset; }, -2, 'emergency powers without a sunset'), mc(function (Q) { return Q.emergency_sunset; }, 2, 'the sunset clause'),
        mc(function (Q) { return Q.war && (Q.peace_talks || 0) < 1; }, -1, 'a war without talks')]},
    mothma: {motive: 'Mon Mothma believes every emergency ends except the powers granted for it. She will work with anyone who will vote those powers down.',
      cares: [mc(function (Q) { return (Q.emergency_powers || 0) >= 3; }, -2, 'the emergency powers'), mc(function (Q) { return (Q.peace_talks || 0) >= 1; }, 1, 'the peace talks'),
        mc(function (Q) { return (Q.faith || 0) >= 55; }, 1, 'a Senate the public still trusts')]},
    amidala: {motive: 'Padmé Amidala watched Naboo occupied while the Senate debated procedure. She wants a Senate that acts, and a peace it makes itself.',
      cares: [mc(function (Q) { return Q.war && (Q.peace_talks || 0) < 1; }, -2, 'a war without talks'), mc(function (Q) { return SW.reliefOn(Q); }, 1, 'Rim relief'),
        mc(function (Q) { return (Q.clones || 0) > 0 && !Q.army_oversight; }, -1, 'an army answerable to no one')]},
    bel_iblis: {motive: 'Garm Bel Iblis wants a Republic that can defend itself and a Senate that commands its defence. He bends on money and never on who holds command.',
      cares: [mc(function (Q) { return Q.pact_formed; }, 2, 'the Defence Pact'), mc(function (Q) { return (Q.clones || 0) > 0 && !Q.army_oversight; }, -2, 'an army answerable to no one'),
        mc(function (Q) { return (Q.emergency_powers || 0) >= 5; }, -1, 'the Chancellor\'s powers')]},
    darsana: {motive: 'Darsana counts the raids on Glee Anselm\'s shipping lanes every quarter, and judges the Republic by whether the number falls.',
      cares: [mc(function (Q) { return (Q.midrim_sep || 0) >= 12; }, -1, 'unrest in the Mid Rim'), mc(function (Q) { return Q.pact_formed || (Q.member_forces || 0) >= 3; }, 2, 'ships to guard the Mid Rim'),
        mc(function (Q) { return Q.war && Q.war_balance < 0; }, -2, 'defeats at the front')]},
    tills: {motive: 'Meena Tills wants the Rim treated as part of the Republic. She is patient while it improves and hard to calm when it does not.',
      cares: [mc(function (Q) { return Q.rim_hardship > 40; }, -2, 'hardship on the Rim'), mc(function (Q) { return SW.reliefOn(Q); }, 1, 'Rim relief'),
        mc(function (Q) { return Q.rim_enfranchised; }, 2, 'Rim representation'), mc(function (Q) { return Q.slavery_abolished; }, 1, 'abolition')]},
    chuchi: {motive: 'Riyo Chuchi is new enough to the Senate to believe what she is told, and quick to learn when she should not. She wants the Rim\'s smaller peoples counted.',
      cares: [mc(function (Q) { return Q.rim_enfranchised; }, 2, 'Rim representation'), mc(function (Q) { return Q.sentience_rights; }, 1, 'the Rights of Sentience'),
        mc(function (Q) { return (Q.rim_hardship || 0) > 45; }, -1, 'hardship on the Rim')]},
    corvane: {motive: 'Jessa Corvane grew up on Dantooine hearing that help was coming. She has stopped believing it, and wants the Caucus to stop promising it.',
      cares: [mc(function (Q) { return Q.rim_enfranchised; }, 2, 'enfranchisement'), mc(function (Q) { return Q.rc_in_govt && inGovt(Q, 'guild'); }, -3, 'governing with the guilds'),
        mc(function (Q) { return Q.rim_hardship > 36; }, -2, 'the Rim\'s hunger'), mc(function (Q) { return Q.slavery_abolished; }, 2, 'abolition')]}
  };

  // A leader's mood: what they care about, plus what they remember of the Caucus.
  SW.leaderMood = function (Q, group) {
    var id = Q[group + '_leader_id'];
    var mind = SW.LEADER_MINDS[id];
    var score = (Q[group + '_favour'] || 0) - (Q[group + '_grudge'] || 0);
    var best = null, bestW = 0;
    if ((Q[group + '_grudge'] || 0) >= 1.5) { best = 'remembers how we crossed them'; bestW = -(Q[group + '_grudge']); }
    if ((Q[group + '_favour'] || 0) >= 1.5 && Q[group + '_favour'] > -bestW) { best = 'grateful for our help'; bestW = Q[group + '_favour']; }
    if (mind) {
      for (var i = 0; i < mind.cares.length; i++) {
        var cr = mind.cares[i];
        var on;
        try { on = cr[0](Q); } catch (e) { on = false; }
        if (!on) continue;
        score += cr[1];
        if (Math.abs(cr[1]) > Math.abs(bestW)) {
          bestW = cr[1];
          best = (cr[1] <= -3 ? 'furious about ' : (cr[1] <= -2 ? 'angry about ' : (cr[1] < 0 ? 'uneasy about ' : (cr[1] >= 2 ? 'pleased with ' : 'content with ')))) + cr[2];
        }
      }
    }
    return {score: SW.clamp(score, -6, 6), reason: best || 'giving nothing away'};
  };
  // How firmly a group holds its line: the leader's temperament, hardened by anger, softened by goodwill.
  SW.firm = function (Q, group) {
    var base = SW.leader(Q, group).firm;
    if (!Q || !Q[group + '_leader_id']) return base;
    return SW.clamp(base - SW.clamp(0.07 * SW.leaderMood(Q, group).score, -0.25, 0.25), 0.05, 0.95);
  };
  SW.stanceWord = function (f) {
    return f >= 0.8 ? 'uncompromising' : (f >= 0.62 ? 'hardline' : (f >= 0.45 ? 'firm' : (f >= 0.3 ? 'pragmatic' : 'accommodating')));
  };
  SW.leaderLine = function (Q, group) {
    return SW.stanceWord(SW.firm(Q, group)) + ' · ' + SW.leaderMood(Q, group).reason;
  };


  // ------------------------------------------------------------------ ultimatums and offers
  // An angry bloc leader with poor relations makes demands; a pleased one with good relations offers help.
  SW.LEADER_DEMANDS = {
    guild: {ask: function (Q) { return tariffsOn(Q) ? 'Drop the trade-route tariffs, or the guilds\' credit lines close.' : 'Stop regulating the guilds, or the credit lines close.'; },
      label: 'Give the guilds what they want.', cost: 0, acceptSub: 'The guilds ease the embargo, and our Rimward wing will be furious.',
      accept: function (Q) { Q.trade_tax = 0; Q.bl_tariffs = 0; Q.tariff_ban_until = Q.date + 24; Q.guild_regulations = 0; SW.guildPatience(Q, 15); Q.guild_embargo = Math.max(0, Q.guild_embargo - 2); Q.corruption += 1; Q.rad_rimward += 5; },
      refuseSub: 'The guild embargo tightens.', refuse: function (Q) { Q.guild_embargo += 1; }},
    rim: {ask: function () { return 'Relief for the Rim, now, or our votes go to whoever will feed our worlds.'; },
      label: 'Send relief convoys.', cost: 2, acceptSub: 'A heavy cost to the treasury. Less hardship on the Rim.',
      accept: function (Q) { Q.treasury -= 2; Q.rim_hardship -= 3; Q.rim_relief += 0.5; },
      refuseSub: 'Separatist feeling grows on the Rim.', refuse: function (Q) { Q.outer_sep += 2; Q.midrim_sep += 1; }},
    sec: {ask: function () { return 'Money for the fleet, or we vote against every bill the Caucus puts its name to.'; },
      label: 'Fund the fleet.', cost: 2, acceptSub: 'A heavy cost to the treasury, and our Pacifists will object.',
      accept: function (Q) { Q.treasury -= 2; Q.judicial_forces += 0.5; Q.rad_pacifist += 4; if (Q.war) SW.pushFront(Q, SW.weakestFront(Q), 1); },
      refuseSub: 'Fear rises, and our Hawks grow restless.', refuse: function (Q) { Q.fear += 2; Q.rad_hawk += 3; }},
    mod: {ask: function () { return 'Slow down. Give the Senate a year without another fight over the constitution.'; },
      label: 'Agree to a pause.', cost: 0, acceptSub: 'Reform of the constitution and the courts waits a year, and our Rimward wing will object.',
      accept: function (Q) { Q.constitution_timer = Math.max(Q.constitution_timer || 0, 4); Q.judiciary_timer = Math.max(Q.judiciary_timer || 0, 4); Q.rad_inst -= 3; Q.rad_rimward += 3; },
      refuseSub: 'The Core Moderates will be harder to work with.', refuse: function () {}},
    ind: {ask: function () { return 'Exempt the unaligned worlds from your levies, or find your majorities somewhere else.'; },
      label: 'Grant the exemption.', cost: 1, acceptSub: 'A cost to the treasury.',
      accept: function (Q) { Q.treasury -= 1; },
      refuseSub: 'The unaligned worlds drift further from Coruscant.', refuse: function (Q) { Q.corporate_sep += 1; Q.midrim_sep += 1; }}
  };
  SW.LEADER_DEMANDS.rfc = SW.LEADER_DEMANDS.rim;
  SW.LEADER_OFFERS = {
    guild: 'The guilds are prepared to be helpful, for as long as it pays them.', rim: 'The Rimward Coalition remembers who stood by it when the convoys stopped.',
    sec: 'The Security Bloc has decided that the Caucus takes defence seriously.', mod: 'The Core Moderates are ready to do business with us.',
    ind: 'The unaligned worlds are inclined, this season, to be friendly.', rfc: 'Our old Rimward friends want to work with us again.'
  };
  SW.leaderMomentCheck = function (Q) {
    if (Q.lm_ready || Q.leader_moment_timer > 0 || Q.finale || Q.game_ending || Q.date < 24) return;
    var pick = null, pickScore = 0, kind = '';
    for (var i = 0; i < SW.CONTEST_BLOCS.length; i++) {
      var g = SW.CONTEST_BLOCS[i];
      if (Q.parties.indexOf(g) < 0 || !Q[g + '_leader_id'] || Q.date - (Q[g + '_asked'] || -99) < 36) continue;
      // a partner whose coalition terms are still open does not also issue an ultimatum
      if (SW.termsOpenFor && SW.termsOpenFor(Q, g).length) continue;
      var m = SW.leaderMood(Q, g).score, rel = Q[g + '_relation'] || 0;
      if (m <= -3 && rel < 35 && m < pickScore) { pick = g; pickScore = m; kind = 'ultimatum'; }
      else if (!kind && m >= 2 && rel >= 50 && m > pickScore) { pick = g; pickScore = m; kind = 'offer'; }
    }
    if (pick) { Q.lm_ready = 1; Q.lm_group = pick; Q.lm_ultimatum = kind === 'ultimatum' ? 1 : 0; }
  };
  SW.leaderMomentOpen = function (Q) {
    var g = Q.lm_group, L = SW.leader(Q, g), mind = SW.LEADER_MINDS[Q[g + '_leader_id']] || {}, d = SW.LEADER_DEMANDS[g] || SW.LEADER_DEMANDS.ind;
    Q.lm_ready = 0; Q[g + '_asked'] = Q.date; Q.leader_moment_timer = 6;
    Q.lm_leader = L.name || Q[g + '_leader']; Q.lm_group_name = SW.name(Q, g);
    Q.lm_reason = SW.leaderMood(Q, g).reason; Q.lm_motive = mind.motive || L.blurb || '';
    // which of the bloc's wings the leader comes from, and what that wing wants
    var lw = SW.LEADER_WING[Q[g + '_leader_id']];
    Q.lm_creed = lw && SW.WINGS[lw] && SW.WINGS[lw].creed ? 'In the bloc\'s own quarrels its leader sides with the ' + SW.wingSpan(lw) + ', who want ' + SW.WINGS[lw].creed + '.' : ' ';
    Q.lm_title = (Q.lm_ultimatum ? 'An Ultimatum from ' : 'An Offer from ') + Q.lm_leader;
    Q.lm_ask = d.ask(Q); Q.lm_label = d.label; Q.lm_cost = d.cost; Q.lm_accept_sub = d.acceptSub; Q.lm_refuse_sub = d.refuseSub;
    Q.lm_offer = SW.LEADER_OFFERS[g] || '';
  };
  SW.leaderMomentResolve = function (Q, choice) {
    var g = Q.lm_group, d = SW.LEADER_DEMANDS[g] || SW.LEADER_DEMANDS.ind;
    if (choice === 'accept') { d.accept(Q); SW.deliver(Q, g, 15, 'what its leader asked for'); Q.ultimatums_met = (Q.ultimatums_met || 0) + 1; }
    else if (choice === 'refuse') { d.refuse(Q); Q[g + '_grudge'] = (Q[g + '_grudge'] || 0) + 2; Q[g + '_relation'] -= 6; Q.ultimatums_refused = (Q.ultimatums_refused || 0) + 1; }
    else if (choice === 'vote') { Q['vote_boost_' + g] = 0.15; }
    else if (choice === 'capital') { Q.capital += 1; }
    else { Q[g + '_relation'] += 4; Q[g + '_favour'] = (Q[g + '_favour'] || 0) + 1; }
  };

  SW.LEADER_START = {
    rim: 'orn_free_taa', guild: 'dod', mod: 'valorum', sec: 'hask', ind: 'vell', rfc: 'tandeth',
    inst: 'antilles', rimward: 'farr', pacifist: 'bendon', hawk: 'bel_iblis'
  };
  SW.CONTEST_BLOCS = ['mod', 'guild', 'rim', 'sec', 'ind', 'rfc'];
  SW.NEUTRAL_LEADER = {firm: 0.5, views: {}, likes: {}, refuses: [], tag: '', blurb: ''};

  SW.leader = function (Q, group) {
    var id = Q && Q[group + '_leader_id'];
    return (id && SW.LEADERS[id]) || SW.NEUTRAL_LEADER;
  };
  SW.leaderPool = function (Q, group) {
    var out = [], caucus = SW.FACTIONS.indexOf(group) >= 0;
    for (var id in SW.LEADERS) {
      var L = SW.LEADERS[id];
      if (L.group !== group) continue;
      if (caucus ? SW.caucusLeaderOk(Q, id) : (!L.available || L.available(Q))) out.push(id);
    }
    var fd = Q && Q.rfc_founder;
    if (group === 'rfc' && fd && SW.LEADERS[fd] && out.indexOf(fd) < 0 && !(fd === 'farr' && Q.farr_dead)) out.push(fd);
    return out;
  };
  // ------------------------------------------------------------------ the Caucus's leaders
  SW.CAUCUS_IDS = ['antilles', 'organa', 'breemu', 'bendon', 'papanoida', 'mothma', 'amidala', 'bel_iblis', 'darsana', 'farr', 'tills', 'chuchi'];
  // in the Senate, free to lead, and not leading another bloc (a sitting Chancellor of ours always counts)
  SW.caucusLeaderOk = function (Q, id) {
    var L = SW.LEADERS[id];
    if (!Q || !L || SW.FACTIONS.indexOf(L.group) < 0 || !SW.factionActive(Q, L.group) || Q['left_' + id]) return false;
    if (Q.rc_chancellor && Q.rc_chancellor_id === id) return true;
    if ((Q['terms_' + id] || 0) >= 2) return false;
    for (var i = 0; i < SW.CONTEST_BLOCS.length; i++) if (Q[SW.CONTEST_BLOCS[i] + '_leader_id'] === id && (Q.parties || []).indexOf(SW.CONTEST_BLOCS[i]) >= 0) return false;
    try { return !L.ok || !!L.ok(Q); } catch (e) { return false; }
  };
  // every wing keeps a leader who can lead; the chair is the leading wing's leader
  SW.syncChair = function (Q) {
    if (!Q || !Q.started) return;
    for (var i = 0; i < SW.FACTIONS.length; i++) {
      var f = SW.FACTIONS[i], id = Q[f + '_leader_id'];
      if (!SW.factionActive(Q, f)) continue;
      if (!id || !SW.caucusLeaderOk(Q, id)) {
        SW.caucusLeaderPick(Q, f);
        // nobody left who can lead the wing
        if (Q[f + '_leader_id'] && !SW.caucusLeaderOk(Q, Q[f + '_leader_id'])) { Q[f + '_leader_id'] = ''; Q[f + '_leader'] = ''; }
      }
    }
    // a leaderless wing cannot lead the Caucus: the congress chooses again
    if (Q.rc_lead && !Q[Q.rc_lead + '_leader_id'] && !SW.chairInOffice(Q)) Q.rc_lead = '';
    // how long the leading wing has led (an election won for the Chancellery restarts the count)
    if ((Q.rc_lead || '') !== (Q.rc_lead_was || '')) { Q.rc_lead_was = Q.rc_lead || ''; Q.rc_lead_since = Q.date || 0; }
    var lead = SW.rcLead(Q), cid = lead ? (Q[lead + '_leader_id'] || '') : '';
    Q.rc_chair_id = cid && SW.LEADERS[cid] ? cid : '';
    if (Q.rc_chair_id) Q.rc_chair = SW.LEADERS[cid].name;
    if (!Q.rc_chancellor) Q.rc_chancellor_id = '';
    // our candidate's name: an acting leader during an election, our Chancellor in office, otherwise the chair
    var fig = Q.rc_acting_id || SW.rcFigure(Q);
    if (fig && SW.LEADERS[fig]) Q.rc_leader = SW.LEADERS[fig].name;
    SW.syncAdvisorSeats(Q);
  };
  // A leader leaves the story: for good (dead, or gone with a wing), or for a while (temporary: a lost seat, a broken
  // friendship, which their own availability already reads). They leave our circle and any ministry, and the wing and
  // the chair choose again.
  SW.leaderLeaves = function (Q, id, temporary) {
    if (!SW.LEADERS[id]) return;
    if (!temporary) Q['left_' + id] = 1;
    Q['adv_' + id] = 0;
    if (Q.adv_away === id) Q.adv_away = '';
    for (var c = 0; c < SW.COMMITTEES.length; c++) {
      var mk = SW.COMMITTEES[c];
      if (Q['minister_' + mk] === id) { Q['minister_' + mk] = ''; Q['minister_' + mk + '_name'] = ''; Q['minister_' + mk + '_bloc'] = ''; }
    }
    SW.countAdvisors(Q);
    SW.syncChair(Q);
  };
  // Our Chancellor leaves the circle of advisors and any ministry, and returns to the circle afterwards if there is room.
  // A senator who has left the Caucus for good, or whose wing has gone, leaves the circle and any ministry.
  SW.syncAdvisorSeats = function (Q) {
    for (var i = 0; i < SW.CAUCUS_IDS.length; i++) {
      var ai = SW.CAUCUS_IDS[i], AL = SW.LEADERS[ai];
      Q['advok_' + ai] = SW.advisorOk(Q, ai) ? 1 : 0;
      if (Q['adv_' + ai] && (Q['left_' + ai] || !SW.factionActive(Q, AL.group))) Q['adv_' + ai] = 0;
    }
    for (var m = 0; m < SW.COMMITTEES.length; m++) {
      var mm = SW.COMMITTEES[m], who = Q['minister_' + mm];
      if (who && Q['minister_' + mm + '_bloc'] === 'rc' && !SW.ministerFree(Q, who)) { Q['minister_' + mm] = ''; Q['minister_' + mm + '_name'] = ''; Q['minister_' + mm + '_bloc'] = ''; }
    }
    SW.countAdvisors(Q);
    var cz = (Q.rc_chancellor && Q.rc_chancellor_id) || '';
    if (Q.adv_away && Q.adv_away !== cz) {
      var aw = Q.adv_away; Q.adv_away = '';
      if (Q['advok_' + aw] && SW.countAdvisors(Q) < (Q.max_advisors || 3)) { Q['adv_' + aw] = 1; SW.countAdvisors(Q); }
    }
    if (cz && Q['adv_' + cz]) { Q['adv_' + cz] = 0; Q.adv_away = cz; SW.countAdvisors(Q); }
    if (cz) for (var c = 0; c < SW.COMMITTEES.length; c++) {
      var mk = SW.COMMITTEES[c];
      if (Q['minister_' + mk] === cz) { Q['minister_' + mk] = ''; Q['minister_' + mk + '_name'] = ''; Q['minister_' + mk + '_bloc'] = ''; }
    }
  };
  // the Caucus's leading figure: our Chancellor while we hold the office, otherwise the chair
  SW.rcFigure = function (Q) { return (Q.rc_chancellor && Q.rc_chancellor_id) ? Q.rc_chancellor_id : (Q.rc_chair_id || ''); };
  // a leader can stand for Chancellor while able to lead and short of two terms
  SW.canStand = function (Q, id) { return !!id && SW.caucusLeaderOk(Q, id) && (Q['terms_' + id] || 0) < 2; };
  // Only the chair stands for Chancellor. A chair who cannot stand gives way to an acting leader: first the best of
  // the chair's own wing, otherwise the leader of the largest other wing.
  SW.ensureStandingChair = function (Q) {
    SW.syncChair(Q);
    var chair = Q.rc_chair_id, cand = chair;
    Q.rc_acting_id = ''; Q.el_acting = 0; Q.el_acting_text = ' ';
    if (!SW.canStand(Q, chair)) {
      var sh = SW.caucusShares(Q), own = chair ? SW.LEADERS[chair].group : SW.rcLead(Q);
      var order = Object.keys(sh).filter(function (w) { return w !== own; }).sort(function (x, y) { return sh[y] - sh[x]; });
      if (own && sh[own] !== undefined) order.unshift(own);
      cand = '';
      for (var i = 0; i < order.length && !cand; i++) {
        var w = order[i], pool = SW.leaderPool(Q, w), bs = -99;
        for (var j = 0; j < pool.length; j++) {
          var id = pool[j];
          if (id === chair || !SW.canStand(Q, id)) continue;
          var r = 0.3;
          try { r = SW.LEADERS[id].rise ? SW.LEADERS[id].rise(Q) : 0.3; } catch (e) { r = 0.3; }
          r += Q[w + '_leader_id'] === id ? 0.08 : 0;
          if (r > bs) { bs = r; cand = id; }
        }
      }
      if (cand) {
        var C = SW.LEADERS[cand], ch = chair ? SW.LEADERS[chair].name : '';
        Q.rc_acting_id = cand; Q.el_acting = 1; Q.acting_stood = (Q.acting_stood || 0) + 1;
        Q.el_acting_text = (ch ? ch + ((Q['terms_' + chair] || 0) >= 2 ? ' has served two terms as Chancellor and may not stand again. ' : ' cannot stand this time. ') :
          'The Caucus has no leader to put up. ') + C.name + ' of our ' + SW.FACTION_LABEL[C.group] + ' stands for the Caucus as acting leader, and will take the party\'s chair on winning.';
      }
    }
    Q.el_cand_id = cand || '';
    if (cand) Q.rc_leader = SW.LEADERS[cand].name;
  };
  // an acting leader who wins the Chancellery takes the chair, and their wing leads the Caucus
  SW.takeChair = function (Q, id) {
    var L = SW.LEADERS[id];
    if (!L || SW.FACTIONS.indexOf(L.group) < 0) return;
    var f = L.group;
    if (Q[f + '_leader_id'] !== id) SW.setLeader(Q, f, id);
    if (Q.rc_lead !== f) {
      Q.rc_lead = f; Q.rc_lead_name = SW.FACTION_NAMES[f]; Q.rc_lead_programme = SW.PROGRAMME_TEXT[f]; Q.lead_event_ready = '';
    }
    SW.syncChair(Q);
  };
  // a candidate who can take the sympathy vote away from Palpatine
  SW.applyCandidateAppeal = function (Q) {
    var C = SW.LEADERS[Q.el_cand_id];
    if (!C || Q.el_appeal_done) return;
    Q.el_appeal_done = 1;
    if (C.sympathy && Q.naboo_sympathy) for (var i = 0; i < Q.parties.length; i++) Q['bonus_' + Q.parties[i] + '_for_pal'] = (Q['bonus_' + Q.parties[i] + '_for_pal'] || 0) - 8;
  };
  SW.setLeader = function (Q, group, id) {
    var L = SW.LEADERS[id];
    if (!L) return;
    Q[group + '_leader_id'] = id;
    Q[group + '_leader'] = L.name;
    if (SW.FACTIONS.indexOf(group) >= 0) Q[group + '_leader_since'] = Q.date || 0;
    // a new leader starts from today's figures: earlier changes are not rescaled
    if (SW.FACTIONS.indexOf(group) < 0) Q[group + '_relation_prev'] = Q[group + '_relation'];
    Q.leader_changes = (Q.leader_changes || 0) + 1;
    Q[group + '_favour'] = 0; Q[group + '_grudge'] = 0;
    if (id === 'ardana') Q.rim_was_radical = 1;
    var lw = SW.LEADER_WING && SW.LEADER_WING[id];
    if (lw && SW.WINGS[lw].bloc === group && Q[group + '_wing'] !== lw) {
      Q[group + '_wing'] = lw;
      if (SW.wingActive(Q, lw)) SW.wingShift(Q, lw, 8);
      Q[group + '_congress_hold'] = Q.date + 12;
    }
    if (group === 'mod') Q.valorum_leads_mod = (Q.valorum_fallen && id === 'valorum') ? 1 : 0;
  };
  SW.leaderRefuses = function (Q, a, b) {
    var r = SW.leader(Q, a).refuses || [];
    return r.indexOf(b) >= 0;
  };
  // Whether a set of blocs can govern together; returns '' or the reason.
  SW.coalitionBlock = function (Q, blocs) {
    if (Q.walkout_bloc && Q.date < Q.walkout_until && blocs.indexOf('rc') >= 0 && blocs.indexOf(Q.walkout_bloc) >= 0) {
      return 'The ' + SW.name(Q, Q.walkout_bloc) + ' walked out of our last government and will not serve with us yet.';
    }
    for (var i = 0; i < blocs.length; i++) {
      for (var j = 0; j < blocs.length; j++) {
        if (i !== j && SW.leaderRefuses(Q, blocs[i], blocs[j])) {
          return Q[blocs[i] + '_leader'] + ' will not govern with the ' + SW.name(Q, blocs[j]) + '.';
        }
      }
    }
    return '';
  };
  // ------------------------------------------------------------------ relations between the blocs
  // Every pair of blocs has a relation (0-100, the same scale as the Caucus's: hostile <10, cold <25, cool, cordial 40+, warm 55+, close 70+).
  // The Caucus's own relations stay in <bloc>_relation; other pairs live in rel_<a>_<b>, ids in alphabetical order.
  SW.REL_BLOCS = ['mod', 'pal', 'guild', 'rim', 'sec', 'ind', 'cis', 'rfc'];
  SW.relKey = function (a, b) { return a < b ? a + '_' + b : b + '_' + a; };
  // where a pair's relation settles: their natural affinity, and what their leaders think of each other
  SW.relBase = function (Q, a, b) {
    var pa = a, pb = b;
    if (Q && Q.rfc_kind && Q.rfc_kind !== 'rimward') { if (a === 'rfc') pa = SW.RFC_PROXY[Q.rfc_kind]; if (b === 'rfc') pb = SW.RFC_PROXY[Q.rfc_kind]; }
    var v;
    if (pa === pb) v = 65;
    else {
      var ab = (SW.AFFINITY[pa] && SW.AFFINITY[pa][pb] !== undefined) ? SW.AFFINITY[pa][pb] : 20;
      var ba = (SW.AFFINITY[pb] && SW.AFFINITY[pb][pa] !== undefined) ? SW.AFFINITY[pb][pa] : 20;
      v = (ab + ba) / 2;
    }
    if (Q) {
      var La = SW.leader(Q, a), Lb = SW.leader(Q, b);
      v += (((La.likes && La.likes[b]) || 0) + ((Lb.likes && Lb.likes[a]) || 0)) / 2;
      if (SW.leaderRefuses(Q, a, b) || SW.leaderRefuses(Q, b, a)) v -= 30;
    }
    return SW.clamp(v, 0, 100);
  };
  SW.rel = function (Q, a, b) {
    if (a === b) return 100;
    if (a === 'rc') return Q[b + '_relation'] || 0;
    if (b === 'rc') return Q[a + '_relation'] || 0;
    var k = 'rel_' + SW.relKey(a, b);
    if (typeof Q[k] !== 'number' || isNaN(Q[k])) Q[k] = SW.relBase(Q, a, b);
    return Q[k];
  };
  SW.relAdd = function (Q, a, b, v) {
    if (a === b) return;
    if (a === 'rc') { Q[b + '_relation'] = (Q[b + '_relation'] || 0) + v; return; }
    if (b === 'rc') { Q[a + '_relation'] = (Q[a + '_relation'] || 0) + v; return; }
    Q['rel_' + SW.relKey(a, b)] = SW.clamp(SW.rel(Q, a, b) + v, 0, 100);
  };
  // how warm a relationship a bloc's leader needs before governing with a partner:
  // hardliners need cordial ties, firm leaders cool ones, flexible leaders will even sit with a bloc they are cold toward
  SW.joinMin = function (Q, b) {
    if (b === 'rc') return 0;
    var f = SW.firm(Q, b);
    return f >= 0.62 ? 40 : (f >= 0.45 ? 25 : 10);
  };
  SW.relWord = function (v) { return v < 10 ? 'hostile' : (v < 25 ? 'cold' : (v < 40 ? 'cool' : (v < 55 ? 'cordial' : (v < 70 ? 'warm' : 'close')))); };
  SW.joinWord = function (Q, b) { var m = SW.joinMin(Q, b); return m >= 40 ? 'cordial' : (m >= 25 ? 'cool' : 'cold'); };
  SW.relOk = function (Q, a, b) {
    // half of our leader's appeal counts when a bloc weighs governing with us
    var ap = a === 'rc' ? SW.chairAppeal(Q, b) / 2 : (b === 'rc' ? SW.chairAppeal(Q, a) / 2 : 0);
    return SW.rel(Q, a, b) + ap >= Math.max(SW.joinMin(Q, a), SW.joinMin(Q, b));
  };
  // how a bloc takes to our leading figure: the candidate in an election, otherwise our Chancellor or the chair.
  // A storyline can shift it for good (apx_<leader>_<bloc>).
  SW.chairAppeal = function (Q, b) {
    if (!Q || b === 'rc') return 0;
    var id = (Q.el_active && Q.el_cand_id) ? Q.el_cand_id : (Q.rc_acting_id || SW.rcFigure(Q)), L = SW.LEADERS[id];
    if (!L || !L.appeal) return 0;
    var v = L.appeal[b] || 0;
    if (b === 'rfc' && L.appeal.rfc === undefined && Q.rfc_kind && Q.rfc_kind !== 'rimward') v = L.appeal[SW.RFC_PROXY[Q.rfc_kind]] || 0;
    return v + (Q['apx_' + id + '_' + b] || 0);
  };
  SW.coalitionMin = function (Q, b) { return SW.joinMin(Q, b); };
  // the first pair in a set of blocs that will not sit together, or null
  SW.coldPair = function (Q, blocs) {
    for (var i = 0; i < blocs.length; i++) for (var j = i + 1; j < blocs.length; j++) if (!SW.relOk(Q, blocs[i], blocs[j])) return [blocs[i], blocs[j]];
    return null;
  };
  SW.coldPairText = function (Q, p) {
    if (p[0] === 'rc' || p[1] === 'rc') {
      var o = p[0] === 'rc' ? p[1] : p[0];
      return 'The ' + SW.name(Q, o) + ' under ' + (Q[o + '_leader'] || 'their leader') + ' need ' + SW.joinWord(Q, o) + ' relations to govern with us.';
    }
    return 'The ' + SW.name(Q, p[0]) + ' and the ' + SW.name(Q, p[1]) + ' are too cold to sit together.';
  };
  // each quarter every pair drifts toward its natural level; governing together warms a pair
  SW.relTick = function (Q, rf) {
    var bl = SW.REL_BLOCS.filter(function (b) { return Q.parties.indexOf(b) >= 0; });
    var gov = Q.govt_blocs || [];
    for (var i = 0; i < bl.length; i++) for (var j = i + 1; j < bl.length; j++) {
      var a = bl[i], b = bl[j], v = SW.rel(Q, a, b);
      v += (SW.relBase(Q, a, b) - v) * 0.05 * rf;
      if (gov.indexOf(a) >= 0 && gov.indexOf(b) >= 0) v += rf;
      Q['rel_' + SW.relKey(a, b)] = SW.clamp(v, 0, 100);
    }
  };
  // When the Senate cannot form a majority, or a government falls apart, voters lose faith in the system itself:
  // Palpatine, who promises order, and the Separatists, who promise a way out, both gain. A one-off swing that fades with time.
  SW.brokenSystem = function (Q, why) {
    var pal = !Q.pal_disgraced && !Q.sidious_defeated, cis = Q.parties.indexOf('cis') >= 0;
    for (var i = 0; i < SW.REGIONS.length; i++) {
      var r = SW.REGIONS[i];
      if (pal) Q[r + '_pal'] = (Q[r + '_pal'] || 0) * 1.12;
      if (cis) Q[r + '_cis'] = (Q[r + '_cis'] || 0) * 1.15;
    }
    Q.outer_sep += 4; Q.midrim_sep += 4; Q.corporate_sep += 4;
    Q.faith -= 1.5;
    Q.broken_why = why; Q.broken_swings = (Q.broken_swings || 0) + 1;
    Q['broken_' + why] = (Q['broken_' + why] || 0) + 1;
    SW.computeSupport(Q);
  };
  // Delivering for a bloc: the Caucus gave it what it wanted, and it remembers
  SW.deliver = function (Q, b, amount, why) {
    if (!b || b === 'rc' || Q.parties.indexOf(b) < 0) return;
    Q[b + '_relation'] = (Q[b + '_relation'] || 0) + amount;
    Q[b + '_favour'] = (Q[b + '_favour'] || 0) + (amount >= 10 ? 2 : 1);
    Q.delivered = (Q.delivered || 0) + 1;
    Q.deliver_note = 'The ' + SW.name(Q, b) + ' will remember that the Caucus delivered ' + why + '.';
    if (Q._reactions) SW.react(Q, Q.deliver_note);
  };
  // What the Inter-bloc Relations card can do: broker talks between two blocs, or host a summit for a whole coalition
  SW.relationsOpen = function (Q) {
    var opts = SW.rcCoalitionOptions(Q), best = null, sum = null;
    for (var i = 0; i < opts.length; i++) {
      var o = opts[i];
      if (o.seats < 50 || o.block || !o.coldPair) continue;
      var p = o.coldPair;
      if (p[0] !== 'rc' && p[1] !== 'rc') {
        var gap = Math.max(SW.joinMin(Q, p[0]), SW.joinMin(Q, p[1])) - SW.rel(Q, p[0], p[1]);
        if (!best || gap < best.gap) best = {a: p[0], b: p[1], gap: gap};
      }
      if (!sum || o.seats > sum.seats) sum = o;
    }
    Q.bk_ok = best ? 1 : 0; Q.bk_a = best ? best.a : ''; Q.bk_b = best ? best.b : '';
    Q.bk_a_name = best ? SW.name(Q, best.a) : ''; Q.bk_b_name = best ? SW.name(Q, best.b) : '';
    Q.bk_rel = best ? SW.relWord(SW.rel(Q, best.a, best.b)) : '';
    Q.sm_ok = sum ? 1 : 0; Q.sm_blocs = sum ? sum.blocs : [];
    Q.sm_label = sum ? sum.name + ' (' + sum.blocs.filter(function (b) { return b !== 'rc'; }).map(function (b) { return SW.name(Q, b); }).join(', ') + ')' : '';
    for (var k = 0; k < SW.REL_BLOCS.length; k++) {
      var b = SW.REL_BLOCS[k];
      Q['jm_' + b] = SW.joinWord(Q, b);
      Q['st_' + b] = SW.stanceWord(SW.firm(Q, b));
    }
  };
  SW.broker = function (Q) { if (Q.bk_a && Q.bk_b) SW.relAdd(Q, Q.bk_a, Q.bk_b, 15); };
  SW.summit = function (Q) { var b = Q.sm_blocs || []; SW.relBond(Q, b, 8); };
  SW.relBond = function (Q, blocs, v) {
    for (var i = 0; i < blocs.length; i++) for (var j = i + 1; j < blocs.length; j++) SW.relAdd(Q, blocs[i], blocs[j], v);
  };
  SW.leaderPull = function (Q, b) {
    var p = SW.leader(Q, b).pull;
    return typeof p === 'function' ? p(Q) : (p || 0);
  };
  SW.leaderSum = function (Q, key, groups) {
    var s = 0;
    for (var i = 0; i < groups.length; i++) {
      if (groups[i] === 'rfc' && Q.parties.indexOf('rfc') < 0) continue;
      s += SW.leader(Q, groups[i])[key] || 0;
    }
    return s;
  };
  SW.firmLabel = function (Q, group) {
    var L = SW.leader(Q, group);
    return L.tag || (L.firm >= 0.75 ? 'hardliner' : (L.firm <= 0.35 ? 'pragmatist' : 'mainstream'));
  };

  // Scale relation changes made since the last visit by the leader's firmness:
  // pragmatists are easier to win over and quicker to forgive; hardliners hold grudges.
  SW.scaleChanges = function (Q) {
    for (var i = 0; i < SW.BLOCS.length; i++) {
      var b = SW.BLOCS[i];
      if (b === 'rc') continue;
      var k = b + '_relation', pk = k + '_prev';
      if (typeof Q[pk] !== 'number' || isNaN(Q[pk])) { Q[pk] = Q[k]; continue; }
      var d = Q[k] - Q[pk];
      if (d !== 0) {
        var fm = SW.firm(Q, b);
        Q[k] = Q[pk] + d * (d > 0 ? 1.3 - 0.6 * fm : 0.7 + 0.6 * fm);
      }
      Q[k] = SW.clamp(Q[k], 0, 100);
      Q[pk] = Q[k];
    }
  };

  // Which leadership contest the galaxy is pushing hardest for, if any.
  SW.contestFor = function (Q, groups) {
    var best = null;
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      var incId = Q[g + '_leader_id'];
      var inc = SW.LEADERS[incId];
      if (!inc) continue;
      var incAvail = !inc.available || inc.available(Q);
      var hold = incAvail ? inc.rise(Q) + 0.15 - (Q[g + '_scandal'] || 0) : -1;
      var push = SW.hhcPush(Q);
      if (incAvail && inc.firm >= 0.7) hold += push;
      // a looming defection under a hardliner brings a challenge against them
      if (incAvail && inc.firm >= 0.7 && SW.threatOnGroup(Q, g)) hold -= 0.3;
      var pool = SW.leaderPool(Q, g);
      for (var j = 0; j < pool.length; j++) {
        if (pool[j] === incId) continue;
        var press = SW.LEADERS[pool[j]].rise(Q) + (SW.LEADERS[pool[j]].firm >= 0.7 ? push : 0) - hold;
        if (press > 0.15 && (!best || press > best.press)) best = {group: g, challenger: pool[j], press: press};
      }
    }
    return best;
  };
  SW.leaderPressure = function (Q) {
    var blocs = SW.CONTEST_BLOCS.filter(function (b) { return Q.parties.indexOf(b) >= 0 && (b !== 'rfc' || !Q.rfc_kind || Q.rfc_kind === 'rimward'); });
    Q.rim_sep_high = (Q.outer_sep > 45 || Q.midrim_sep > 45) ? 1 : 0;
    var bc = SW.contestFor(Q, blocs);
    // our wings' leaders are chosen at the Caucus congress, not in contests of their own
    var fc = null;
    Q.bloc_contest_ready = (bc && Q.leadership_timer <= 0 && Q.time >= 3 && !Q.finale && Q.months_per_turn > 0) ? 1 : 0;
    Q.faction_contest_ready = (fc && Q.faction_leader_timer <= 0 && Q.time >= 4 && !Q.finale && Q.months_per_turn > 0) ? 1 : 0;
    return {bloc: bc, faction: fc};
  };

  // Set up the strings and odds for a contest scene. kind: 'bloc' or 'faction'.
  SW.prepareContest = function (Q, kind) {
    var p = SW.leaderPressure(Q)[kind];
    if (!p) { Q.contest_group = ''; return; }
    var g = p.group, inc = SW.LEADERS[Q[g + '_leader_id']], ch = SW.LEADERS[p.challenger];
    Q.contest_kind = kind;
    Q.contest_group = g;
    Q.contest_group_name = kind === 'bloc' ? SW.name(Q, g) : SW.FACTION_NAMES[g];
    Q.contest_inc_id = Q[g + '_leader_id'];
    Q.contest_ch_id = p.challenger;
    Q.contest_inc = inc.name; Q.contest_inc_tag = SW.firmLabel(Q, g); Q.contest_inc_blurb = inc.blurb;
    Q.contest_ch = ch.name; Q.contest_ch_tag = ch.tag; Q.contest_ch_blurb = ch.blurb;
    Q.contest_inc_out = (inc.available && !inc.available(Q)) ? 1 : 0;
    Q.contest_chance = SW.clamp(0.35 + p.press, 0.2, 0.85);
    Q.contest_cost = (kind === 'bloc' && (Q[g + '_r'] || 0) >= 18) ? 2 : 1;
    // the softer of the two candidates is the one an offer helps
    Q.contest_soft_id = ch.firm < inc.firm ? p.challenger : Q.contest_inc_id;
    Q.contest_soft = SW.LEADERS[Q.contest_soft_id].name;
    var OFFERS = {
      rim: 'Promise the Rimward Coalition our votes for Rim relief',
      guild: 'Promise the guilds we will go easy on regulation',
      mod: 'Promise to back the establishment\'s budget',
      sec: 'Promise support for defence spending',
      ind: 'Offer the Independents a voice in our peace efforts',
      rfc: 'Offer the Rim Freedom Caucus a joint Rim platform'
    };
    Q.contest_offer = OFFERS[g] || '';
    Q.contest_can_pay = Q.capital >= Q.contest_cost ? 1 : 0;
    Q.contest_odds = Q.contest_inc_out ? 'The succession is all but settled.' :
      (Q.contest_chance >= 0.62 ? 'The challenger is favoured.' : (Q.contest_chance <= 0.42 ? 'The incumbent should hold on.' : 'It is too close to call.'));
    Q.contest_inc_demand = inc.demand || '';
    Q.contest_ch_demand = ch.demand || '';
    Q.contest_adv = 0;
    if (kind === 'faction') for (var a in SW.ADVISOR_FACTION) if (Q['adv_' + a] && SW.ADVISOR_FACTION[a] === g) { Q.contest_adv = 1; Q.contest_adv_name = SW.ADVISOR_NAMES[a]; break; }
  };

  // backing: '' (stay out), 'inc', 'ch' or 'offer'. Returns 1 if the challenger won.
  SW.resolveContest = function (Q, backing) {
    var g = Q.contest_group;
    if (!g) return 0;
    var chance = Q.contest_chance;
    if (backing === 'ch') chance += 0.25;
    if (backing === 'inc') chance -= 0.25;
    if (backing === 'offer') chance += (Q.contest_soft_id === Q.contest_ch_id ? 0.2 : -0.2);
    if (Q.contest_rigged && Q.contest_kind === 'bloc') {
      if (SW.LEADERS[Q.contest_ch_id].firm >= 0.7) chance += 0.3;
      else if (SW.LEADERS[Q.contest_inc_id].firm >= 0.7) chance -= 0.3;
      Q.contest_rigged = 0;
    }
    if (Q.contest_inc_out) chance = 1;
    var won = SW.rnd() < SW.clamp(chance, 0.05, 0.95) ? 1 : 0;
    var winId = won ? Q.contest_ch_id : Q.contest_inc_id;
    if (won) SW.setLeader(Q, g, Q.contest_ch_id);
    Q.contest_winner = SW.LEADERS[winId].name;
    Q.contest_winner_tag = SW.LEADERS[winId].tag;
    Q.contest_changed = won;
    var ours = backing === 'ch' || backing === 'inc';
    var backedWon = (backing === 'ch' && won) || (backing === 'inc' && !won);
    Q.contest_backed_won = ours && backedWon ? 1 : 0;
    Q.contest_backed_lost = ours && !backedWon ? 1 : 0;
    if (Q.contest_backed_won) Q[g + '_favour'] = (Q[g + '_favour'] || 0) + 2;
    // backing the rival who unseats a hardliner heads off the defection they were threatening
    var tid = SW.threatOnGroup(Q, g);
    if (tid && won && (backing === 'ch' || (backing === 'offer' && Q.contest_soft_id === Q.contest_ch_id)) && SW.THREATS[tid].hard.indexOf(Q.contest_inc_id) >= 0) Q[tid + '_threat_rival'] = 1;
    if (Q.contest_backed_lost) Q[g + '_grudge'] = (Q[g + '_grudge'] || 0) + 2;
    if (Q.contest_kind === 'bloc') {
      if (Q.contest_backed_won) Q[g + '_relation'] += 6;
      if (Q.contest_backed_lost) Q[g + '_relation'] -= 8;
    }
    Q.contest_effect = SW.leaderEffect(Q, g, winId);
    Q.leadership_contests = (Q.leadership_contests || 0) + 1;
    return won;
  };

  // One or two sentences on what a leader means for play.
  SW.leaderEffect = function (Q, g, id) {
    var L = SW.LEADERS[id], t = [];
    var isFaction = SW.FACTIONS.indexOf(g) >= 0;
    if (isFaction) {
      if (L.firm >= 0.7) t.push('Expect the ' + SW.FACTION_NAMES[g] + ' to lose patience quickly and forgive slowly. They will break away sooner than before.');
      else if (L.firm <= 0.35) t.push('Expect the ' + SW.FACTION_NAMES[g] + ' to be patient, and to accept compromises they would once have refused.');
      else t.push('The ' + SW.FACTION_NAMES[g] + ' should be no more or less patient than before.');
      t.push('They want ' + L.demand + '.');
    } else {
      var nm = SW.name(Q, g);
      if (L.firm >= 0.7) t.push('The ' + nm + ' will vote as one and hold grudges, and they will be hard to court.');
      else if (L.firm <= 0.35) t.push('The ' + nm + ' will be open to bargains and quick to forgive, and good relations will sway them.');
      else t.push('The ' + nm + ' will be no harder or easier to deal with than before.');
      var ref = (L.refuses || []).filter(function (b) { return Q.parties.indexOf(b) >= 0; });
      if (ref.length) t.push(L.name + ' will not govern alongside the ' + ref.map(function (b) { return SW.name(Q, b); }).join(' or the ') + '.');
      if (L.rimSep > 0.2) t.push('Their speeches will feed separatist feeling on the Rim.');
      if (L.rimSep < 0) t.push('They will take some of the heat out of separatism on the Rim.');
      if (L.guildGriev > 0.2) t.push('They will push the guilds towards the Confederacy.');
    }
    return t.join(' ');
  };

  // The policy price of an offer in a bloc's leadership contest.
  SW.contestOffer = function (Q) {
    var g = Q.contest_group;
    if (g === 'rim') { Q.treasury -= 1; Q.rad_rimward -= 2; Q.rad_inst += 3; }
    else if (g === 'guild') { Q.rad_inst += 3; Q.rad_rimward += 4; Q.corruption += 0.5; }
    else if (g === 'mod') { Q.rad_rimward += 3; Q.rad_pacifist += 1; }
    else if (g === 'sec') { Q.rad_pacifist += 4; Q.rad_hawk -= 2; }
    else if (g === 'ind') { Q.rad_hawk += 3; }
    else if (g === 'rfc') { Q.rad_inst += 3; }
  };

  // ------------------------------------------------------------------ party wings and congresses
  // Every bloc is a coalition of wings with their own ideology. Delegates drift between the wings with the times;
  // a congress decides which wing leads the bloc, and the ruling wing's candidate becomes the bloc's leader.
  // Palpatine stays at the head of his own bloc while he is free: its congress picks the wing that sets its line.
  SW.WINGS = {
    // the Core Moderates
    ruusan: {bloc: 'mod', name: 'Ruusan Republicans', leaders: ['valorum', 'fang_zar'], color: '#6fa8d6', ink: '#2f6fae', lit: '#8cbbe3', base: 44,
      home: {colonies: 1, midrim: 0.3}, creed: 'clean government, and reform at the Senate\'s own pace',
      grow: function (Q) { return 0.35 + 0.04 * SW.TRACKS.hhc.level(Q) + 0.1 * on(Q.rim_enfranchised) + 0.06 * on(Q.rim_assembly); }},
    establishment: {bloc: 'mod', name: 'Core Establishment', leaders: ['quill'], color: '#d8cb8c', ink: '#7a6a2e', lit: '#d8cb8c', base: 34,
      home: {core: 1}, creed: 'order and trade, and change only when it cannot be avoided',
      grow: function (Q) { return 0.3 + 0.1 * on(Q.fear > 45) + 0.1 * on(SW.reformCount(Q) >= 3); }},
    old_families: {bloc: 'mod', name: 'Old Families', leaders: ['doran'], color: '#8c7b4e', ink: '#6b5a2e', lit: '#b8a46e', base: 12,
      home: {core: 1.5}, creed: 'the old human houses of the Core kept at the head of the Republic, and listen gladly to Palpatine'},
    // the Commerce Guilds
    corporatists: {bloc: 'guild', name: 'Corporatists', leaders: ['dod'], color: '#d08f2a', ink: '#9a6312', lit: '#e0a548', base: 46,
      home: {corporate: 1, midrim: 0.6}, creed: 'the Trade Federation\'s monopolies left alone and its taxes kept low',
      grow: function (Q) {
        return 0.45 - 0.08 * on(Q.naboo_crisis || Q.naboo_free) - 0.04 * Math.min(4, Q.gunray_stage || 0) - 0.05 * on(Q.tf_probe) -
          0.35 * on(Q.gunray_convicted) - 0.15 * on(Q.suspect_dod) - 0.2 * on(Q.tf_broken_up) + 0.05 * on(Q.guild_relation < 30);
      }},
    confederates: {bloc: 'guild', name: 'Confederates', leaders: ['san_hill'], color: '#7d4e9e', ink: '#6a3f8a', lit: '#b48ad6', base: 30,
      home: {corporate: 1.2, outer: 0.4}, creed: 'the Techno Union and the Banking Clan out of a Republic they believe means to seize their wealth',
      grow: function (Q) {
        return SW.LEADERS.san_hill.rise(Q) + 0.12 * on(tariffsOn(Q)) + 0.05 * Math.min(3, Q.guild_regulations || 0) + 0.03 * Math.min(5, Q.hhc_heat || 0) - 0.1 * on(Q.hhc_discredited);
      }},
    free_traders: {bloc: 'guild', name: 'Free Traders', leaders: ['clovis'], color: '#e6c46a', ink: '#8f7410', lit: '#e6c46a', base: 10,
      home: {colonies: 0.8, midrim: 0.8}, creed: 'commerce inside a lawful Republic, with honest courts and a navy to guard the hyperlanes',
      grow: function (Q) {
        return 0.05 + 0.1 * Math.min(3, Q.dereg_count || 0) + 0.15 * on(Q.anti_cartel) + 0.15 * on(Q.tf_broken_up) + 0.15 * on(Q.pirates_crushed) + 0.15 * on(Q.syndicates_broken);
      }},
    mic: {bloc: 'guild', name: 'Military-Industrial Complex', leaders: ['brask'], color: '#5e6670', ink: '#4a525b', lit: '#9aa3ad', base: 14,
      home: {core: 0.8, colonies: 1}, creed: 'the war contracts to keep coming, and with them a clone army and a strong Chancellor',
      hidden: function (Q) { return !(Q.war || (Q.corporate_seceded || 0) >= 0.3); },
      grow: function (Q) { return SW.LEADERS.brask.rise(Q) + 0.5 * on(SW.wingGone(Q, 'confederates') && SW.wingGone(Q, 'corporatists')); }},
    // the Rimward Coalition
    // the Rim starts in the Hutt-space Machine's hands; the Populists win it as the Rim's grievances are answered
    populists: {bloc: 'rim', name: 'Rim Populists', leaders: ['teem'], color: '#e8843f', ink: '#c4520f', lit: '#f0985a', base: 30,
      home: {midrim: 1, outer: 0.7}, creed: 'the Rim inside the Republic as an equal, with seats of its own and an end to slavery',
      grow: function (Q) {
        return 0.1 + 0.1 * on(Q.rim_relief_act) + 0.1 * on(Q.rim_enfranchised) + 0.08 * on(Q.slavery_report) + 0.08 * on(Q.slavery_abolished) +
          0.06 * on(Q.sentience_rights) + 0.08 * on(Q.corruption < 50) + 0.05 * on(Q.rim_hardship < 45);
      }},
    hutt_machine: {bloc: 'rim', name: 'Hutt-space Machine', leaders: ['orn_free_taa'], color: '#a06a38', ink: '#86552a', lit: '#c99260', base: 44,
      home: {outer: 1.2}, creed: 'their share of the deals and the patronage, and the cartels\' goodwill',
      grow: function (Q) {
        return 0.35 + 0.15 * on(Q.corruption > 55) + 0.1 * on(Q.hutt_deal) - 0.15 * on(Q.slavery_abolished) - 0.1 * on(Q.anti_corruption) - 0.5 * on(Q.syndicates_broken);
      }},
    radicals: {bloc: 'rim', name: 'Rim Radicals', leaders: ['ardana'], color: '#b63d1c', ink: '#9c3214', lit: '#e0603c', base: 16,
      home: {outer: 1.2}, creed: 'reform at once, though many no longer believe the Republic will grant it and listen to Dooku instead'},
    // the Security Bloc
    law_order: {bloc: 'sec', name: 'Law and Order Moderates', leaders: ['hask'], color: '#8aa0b4', ink: '#4f6578', lit: '#a8bccd', base: 48,
      home: {colonies: 1, core: 0.4}, creed: 'order, and a Republic that pays for its own defence and clears its hyperlanes of pirates'},
    human_first: {bloc: 'sec', name: 'Human-Firsters', leaders: ['tarkin'], color: '#56606b', ink: '#3c4650', lit: '#b0a99b', base: 22,
      home: {outer: 0.8, core: 0.6}, creed: 'order by force, and the High Human Culture above every other',
      grow: function (Q) { return SW.LEADERS.tarkin.rise(Q) + 0.03 * Math.min(5, Q.hhc_heat || 0) - 0.2 * on(Q.hhc_discredited); }},
    const_hawks: {bloc: 'sec', name: 'Constitutional Hawks', leaders: ['danu'], color: '#5b8fc0', ink: '#2f5f8f', lit: '#8ab6de', base: 20,
      home: {core: 0.9, colonies: 0.6}, creed: 'a strong defence, kept under the Senate\'s control'},
    // the Independents
    brokers: {bloc: 'ind', name: 'Brokers', leaders: ['vell'], color: '#6ea07a', ink: '#4c8459', lit: '#8cbc97', base: 46,
      home: {midrim: 1}, creed: 'a negotiated peace and a reformed Republic, and stay loyal to it while the war goes on'},
    neutralists: {bloc: 'ind', name: 'Neutralists', leaders: ['satine'], color: '#acd2a2', ink: '#4f8a43', lit: '#acd2a2', base: 22,
      home: {outer: 0.9, midrim: 0.4}, creed: 'Mandalore\'s kind of peace, and no part in the war'},
    isolationists: {bloc: 'ind', name: 'Isolationists', leaders: ['shale'], color: '#3e6c4b', ink: '#3e6c4b', lit: '#7fae8b', base: 22,
      home: {midrim: 0.8, outer: 0.5}, creed: 'the member worlds left alone, with seats and rights for the Rim but no new powers for Coruscant',
      grow: function (Q) {
        return SW.LEADERS.shale.rise(Q) + 0.05 * Math.min(6, Q.emergency_powers || 0) + 0.1 * on(Q.fleet_levy) + 0.1 * on(Q.bl_levy >= 1 || tariffsOn(Q)) +
          0.03 * Math.min(6, Q.chan_powers || 0) + 0.1 * on(Q.kamino_army && !Q.army_oversight);
      }},
    // the Rim Freedom Caucus, when it exists
    rfc_pragmatists: {bloc: 'rfc', name: 'Pragmatists', leaders: ['farr'], color: '#e8b84a', ink: '#a07410', lit: '#e8b84a', base: 55,
      home: {outer: 0.8, midrim: 0.6}, creed: 'a Rim party that can still do business with the Caucus'},
    rfc_radicals: {bloc: 'rfc', name: 'Radicals', leaders: ['tandeth'], color: '#c27e26', ink: '#8f5a14', lit: '#d99a4c', base: 35,
      home: {outer: 1, midrim: 0.4}, creed: 'the Rim first, and no more bargains'},
    // Palpatine's bloc
    centralists: {bloc: 'pal', name: 'Centralists', leaders: ['amedda', 'pestage'], color: '#b3141b', ink: '#b3141b', lit: '#e0474f', base: 55,
      home: {core: 0.8, midrim: 0.5}, creed: 'a strong executive, which they see as the only way to restore order and clean up the Senate',
      // the respectable face of his bloc wears thin as the years pass: its extremes grow around it
      grow: function (Q) { return 0.45 - 0.0028 * Math.min(140, Q.date || 0); }},
    new_order: {bloc: 'pal', name: 'New Order', leaders: ['greejatus'], color: '#7a1218', ink: '#5e0a0f', lit: '#c0505a', base: 15,
      home: {core: 1, colonies: 0.6}, creed: 'a human Republic ruled from above, with the Rim\'s rights undone and human militias in the streets',
      // it grows over the years, and fastest while Palpatine is kept from the Chancellery
      grow: function (Q) { return SW.LEADERS.greejatus.rise(Q) + 0.005 * Math.min(140, Q.date || 0) + (Q.pal_chancellor || Q.puppet_chancellor ? 0 : 0.2 * on((Q.date || 0) >= 24)); }},
    cult: {bloc: 'pal', name: 'Personality Cult', leaders: ['dangor'], color: '#e0646e', ink: '#b8404a', lit: '#ee8a92', base: 15,
      home: {core: 1.2}, creed: 'whatever Palpatine wants',
      // it grows over the years, and surges while he holds the Chancellery (Dangor's rise)
      grow: function (Q) { return SW.LEADERS.dangor.rise(Q) + 0.002 * Math.min(140, Q.date || 0); }}
  };
  SW.BLOC_WINGS = {};
  SW.LEADER_WING = {};
  (function () {
    for (var wid in SW.WINGS) {
      var W = SW.WINGS[wid];
      (SW.BLOC_WINGS[W.bloc] = SW.BLOC_WINGS[W.bloc] || []).push(wid);
      for (var i = 0; i < W.leaders.length; i++) SW.LEADER_WING[W.leaders[i]] = wid;
    }
  })();
  SW.CONGRESS_BLOCS = ['mod', 'guild', 'rim', 'sec', 'ind', 'rfc', 'pal'];
  SW.NONAFF = {mod: 10, guild: 8, rim: 12, sec: 10, ind: 15, rfc: 10, pal: 8};
  SW.CONGRESS_START = {mod: 20, guild: 26, rim: 32, sec: 38, ind: 44, rfc: 24, pal: 30};
  SW.CONGRESS_GAP = 48;        // months between a bloc's regular congresses
  SW.CONGRESS_HOLD = 18;       // months after a congress before an outgrown ruling wing can be challenged again
  SW.WING_PULL = 0.3;          // how strongly a wing lifts its bloc in its home regions
  SW.WING_SWING = 2.5;         // how strongly the times move delegates between the wings
  SW.CONGRESS_RANK = {fallen: 4, crisis: 3, scandal: 3, revolt: 3, overtaken: 2, regular: 1};

  SW.wingGone = function (Q, id) { return !!Q['wing_gone_' + id]; };
  SW.wingActive = function (Q, id) {
    var W = SW.WINGS[id];
    if (!W || Q['wing_gone_' + id]) return false;
    return !W.hidden || !!Q['wing_seen_' + id];
  };
  // the blocs whose wings are in play: the Rim Freedom Caucus has wings only as a Rim party
  SW.hasWings = function (Q, b) {
    if (!SW.BLOC_WINGS[b] || (Q.parties || []).indexOf(b) < 0) return false;
    if (b === 'rfc') return Q.rfc_kind === 'rimward';
    return true;
  };
  SW.blocWings = function (Q, b) { return (SW.BLOC_WINGS[b] || []).filter(function (w) { return SW.wingActive(Q, w); }); };
  SW.nonAff = function (Q, b) { var n = Q[b + '_nonaff']; return n >= 0 ? n : (SW.NONAFF[b] || 10); };
  SW.wingName = function (id) { return SW.WINGS[id] ? SW.WINGS[id].name : ''; };
  SW.wingSpan = function (id, text) {
    var W = SW.WINGS[id];
    return W ? '<span class="wing" style="--wi:' + (W.ink || W.color) + ';--wl:' + (W.lit || W.color) + '">' + (text || W.name) + '</span>' : (text || '');
  };
  SW.wingGrow = function (Q, id) {
    var W = SW.WINGS[id], g;
    try {
      if (W.grow) g = W.grow(Q);
      else { var L = SW.LEADERS[W.leaders[0]]; g = L && L.rise ? L.rise(Q) : 0.3; }
    } catch (e) { g = 0.3; }
    return isFinite(g) ? SW.clamp(g, -0.45, 1.4) : 0.3;
  };
  // where each wing's share is heading: its natural size and what the times favour, plus what has lately happened to it
  SW.wingTargets = function (Q, b) {
    var ws = SW.blocWings(Q, b), room = 100 - SW.nonAff(Q, b), raw = {}, sum = 0, t = {}, i;
    for (i = 0; i < ws.length; i++) { raw[ws[i]] = SW.WINGS[ws[i]].base * Math.exp(SW.WING_SWING * SW.wingGrow(Q, ws[i])); sum += raw[ws[i]]; }
    for (i = 0; i < ws.length; i++) t[ws[i]] = room * raw[ws[i]] / (sum || 1);
    for (i = 0; i < ws.length; i++) if (Q['wingpush_' + ws[i]]) SW.moveShare(t, ws[i], Q['wingpush_' + ws[i]]);
    return t;
  };
  // move d points to (or, if negative, from) one wing, taking them from (or giving them to) the others in proportion to their size
  SW.moveShare = function (sh, w, d) {
    var others = 0, k;
    for (k in sh) if (k !== w) others += sh[k];
    d = Math.max(-(sh[w] - 0.5), Math.min(d, others - 0.5 * (Object.keys(sh).length - 1)));
    if (others <= 0 || !d) return;
    for (k in sh) if (k !== w) sh[k] = Math.max(0.5, sh[k] - d * sh[k] / others);
    sh[w] += d;
  };
  SW.normWings = function (Q, b) {
    var ws = SW.blocWings(Q, b), room = 100 - SW.nonAff(Q, b), s = 0, i;
    for (i = 0; i < ws.length; i++) { if (!(Q['wing_' + ws[i]] > 0)) Q['wing_' + ws[i]] = 0; s += Q['wing_' + ws[i]]; }
    if (s <= 0) { var t = SW.wingTargets(Q, b); for (i = 0; i < ws.length; i++) Q['wing_' + ws[i]] = t[ws[i]]; return; }
    for (i = 0; i < ws.length; i++) Q['wing_' + ws[i]] = room * Q['wing_' + ws[i]] / s;
  };
  // an event moves delegates now, and the change lingers for a while
  SW.wingShift = function (Q, id, d) {
    var W = SW.WINGS[id];
    if (!W || !SW.wingActive(Q, id)) return;
    if (!SW.blocWings(Q, W.bloc).some(function (w) { return Q['wing_' + w] > 0; })) SW.ensureWings(Q, W.bloc);
    var sh = {}, ws = SW.blocWings(Q, W.bloc), i;
    for (i = 0; i < ws.length; i++) sh[ws[i]] = Q['wing_' + ws[i]] || 0;
    SW.moveShare(sh, id, d);
    for (i = 0; i < ws.length; i++) Q['wing_' + ws[i]] = sh[ws[i]];
    Q['wingpush_' + id] = (Q['wingpush_' + id] || 0) + d;
    SW.normWings(Q, W.bloc);
  };
  // a wing's candidate: its leader if still able to lead, else the strongest of its figures who can stand
  SW.wingCandidate = function (Q, w) {
    var W = SW.WINGS[w], best = '', bestS = -99;
    if (!W) return '';
    for (var i = 0; i < W.leaders.length; i++) {
      var id = W.leaders[i], L = SW.LEADERS[id];
      if (!L || (L.available && !L.available(Q))) continue;
      var s = 0.3;
      try { s = L.rise ? L.rise(Q) : 0.3; } catch (e) { s = 0.3; }
      s += (Q[W.bloc + '_leader_id'] === id ? 0.15 : 0) - i * 0.01;
      if (s > bestS) { bestS = s; best = id; }
    }
    return best;
  };
  // the bloc's leader can no longer lead it (fallen, dead, gone); for Palpatine's bloc, he has fallen and no successor is chosen
  SW.leaderOut = function (Q, b) {
    if (b === 'pal') return !!((Q.pal_disgraced || Q.sidious_defeated || Q.sidious_gone) && !Q.pal_leader_id);
    var L = SW.LEADERS[Q[b + '_leader_id']];
    return !!(L && L.available && !L.available(Q));
  };
  SW.ensureWings = function (Q, b) {
    if (!SW.BLOC_WINGS[b]) return;
    if (!(Q[b + '_nonaff'] >= 0)) Q[b + '_nonaff'] = SW.NONAFF[b];
    var ws = SW.blocWings(Q, b);
    if (!ws.some(function (w) { return Q['wing_' + w] > 0; })) {
      var t = SW.wingTargets(Q, b);
      for (var i = 0; i < ws.length; i++) Q['wing_' + ws[i]] = t[ws[i]];
      // at the start the ruling wing is the largest
      var rw = b === 'pal' ? 'centralists' : SW.LEADER_WING[Q[b + '_leader_id']];
      if (rw && ws.indexOf(rw) >= 0) {
        var mx = 0;
        for (var j = 0; j < ws.length; j++) if (ws[j] !== rw) mx = Math.max(mx, Q['wing_' + ws[j]]);
        if (Q['wing_' + rw] < mx + 4) { var d = mx + 4 - Q['wing_' + rw]; Q['wing_' + rw] += d; Q['wingpush_' + rw] = (Q['wingpush_' + rw] || 0) + d; SW.normWings(Q, b); }
      }
    }
    var cur = Q[b + '_wing'];
    if (!cur || !SW.wingActive(Q, cur) || SW.WINGS[cur].bloc !== b) {
      var lw = b === 'pal' ? (Q.pal_leader_id ? SW.LEADER_WING[Q.pal_leader_id] : 'centralists') : SW.LEADER_WING[Q[b + '_leader_id']];
      Q[b + '_wing'] = (lw && ws.indexOf(lw) >= 0) ? lw : (ws[0] || '');
    }
    if (!(Q[b + '_congress_due'] > 0)) Q[b + '_congress_due'] = (b === 'rfc' ? Q.date : 0) + SW.CONGRESS_START[b];
    if (!(Q[b + '_congress_due'] > Q.date - 12) && b === 'rfc') Q[b + '_congress_due'] = Q.date + SW.CONGRESS_START[b];
  };
  SW.seedWings = function (Q) {
    for (var i = 0; i < SW.CONGRESS_BLOCS.length; i++) if (SW.hasWings(Q, SW.CONGRESS_BLOCS[i])) SW.ensureWings(Q, SW.CONGRESS_BLOCS[i]);
    if (Q.valorum_fallen && !(Q.valorum_fell_date >= 0)) Q.valorum_fell_date = Q.date;
    // a new game starts with the Institutionalists leading the Caucus
    if (!Q.rc_lead && Q.time <= 1) { Q.rc_lead = 'inst'; Q.rc_chair = Q.inst_leader || ''; Q.rc_congress_elections = Q.elections_held || 0; }
    Q.wings_seeded = 1;
  };
  // each quarter: hidden wings appear when their moment comes, delegates drift a fifth of the way to where the times push them
  SW.wingTick = function (Q, rf) {
    for (var id in SW.WINGS) {
      var W = SW.WINGS[id];
      if (W.hidden && !Q['wing_seen_' + id] && !Q['wing_gone_' + id] && !W.hidden(Q)) { Q['wing_seen_' + id] = 1; Q['wing_' + id] = 2; }
    }
    for (var i = 0; i < SW.CONGRESS_BLOCS.length; i++) {
      var b = SW.CONGRESS_BLOCS[i];
      if (!SW.hasWings(Q, b)) continue;
      SW.ensureWings(Q, b);
      var t = SW.wingTargets(Q, b), k = Math.min(1, 0.2 * rf);
      for (var w in t) Q['wing_' + w] = (Q['wing_' + w] || 0) + (t[w] - (Q['wing_' + w] || 0)) * k;
      SW.normWings(Q, b);
    }
    for (var p in SW.WINGS) {
      var v = Q['wingpush_' + p];
      if (v) Q['wingpush_' + p] = Math.abs(v) < 0.2 ? 0 : v * Math.pow(0.8, rf);
    }
    if (SW.radTick) SW.radTick(Q, rf);
    if (SW.repealTick) SW.repealTick(Q);
    if (SW.caucusRadTick) { SW.caucusRadTick(Q, rf); SW.caucusWingTick(Q, rf); }
    if (SW.roadTick) SW.roadTick(Q, rf);
  };
  SW.wingShare = function (Q, w) { return Q['wing_' + w] || 0; };
  // a wing with a candidate that has outgrown the ruling wing
  SW.wingOvertaken = function (Q, b) {
    if (Q.date < (Q[b + '_congress_hold'] || -99)) return '';
    var rw = Q[b + '_wing'], r = SW.wingShare(Q, rw), ws = SW.blocWings(Q, b);
    for (var i = 0; i < ws.length; i++) if (ws[i] !== rw && SW.wingShare(Q, ws[i]) >= r + 8 && SW.wingCandidate(Q, ws[i])) return ws[i];
    return '';
  };

  // ------------------------------------------------------------------ when congresses meet
  SW.callCongress = function (Q, b, why) {
    if (!b || !SW.BLOC_WINGS[b]) return;
    var R = SW.CONGRESS_RANK, cur = Q[b + '_congress_why'];
    if (!cur || (R[why] || 0) > (R[cur] || 0)) Q[b + '_congress_why'] = why;
  };
  // which bloc's congress meets next, if any: one a turn at most, the most pressing first
  SW.congressCheck = function (Q) {
    Q.congress_ready = ''; Q.congress_go = 0;
    Q.valorum_leads_mod = (Q.valorum_fallen && Q.mod_leader_id === 'valorum') ? 1 : 0;
    if (Q.valorum_fallen && !(Q.valorum_fell_date >= 0)) Q.valorum_fell_date = Q.date;
    if (Q.finale || Q.game_ending || !(Q.months_per_turn > 0) || Q.time < 3) return;
    var best = '', bestR = 0, bestWhy = '', fallen = '';
    for (var i = 0; i < SW.CONGRESS_BLOCS.length; i++) {
      var b = SW.CONGRESS_BLOCS[i];
      if (!SW.hasWings(Q, b)) continue;
      SW.ensureWings(Q, b);
      // while Palpatine is free his bloc settles its line on schedule; it does not hold emergency congresses over him
      var why = SW.leaderOut(Q, b) ? 'fallen' : (Q[b + '_congress_why'] || '');
      if (!why && Q.date >= Q[b + '_congress_due']) why = 'regular';
      if (why && why !== 'fallen' && why !== 'overtaken' && SW.congressSettled(Q, b)) { if (why === 'regular') SW.quietCongress(Q, b); Q[b + '_congress_why'] = ''; why = ''; }
      if ((!why || why === 'regular') && SW.radRevolt && SW.radRevolt(Q, b)) why = 'revolt';
      if (!why && SW.wingOvertaken(Q, b)) why = 'overtaken';
      if (why && (SW.CONGRESS_RANK[why] || 0) > bestR) { best = b; bestR = SW.CONGRESS_RANK[why]; bestWhy = why; }
    }
    if (best && (!(Q.congress_timer > 0) || bestWhy === 'fallen')) { Q.congress_ready = best; Q.congress_why = bestWhy; }
    Q.congress_go = Q.congress_ready ? 1 : 0;
  };
  // the ruling wing holds more delegates than any backing could take from it, and its candidate already leads
  SW.CONGRESS_SAFE = 57;
  SW.congressSettled = function (Q, b) {
    var rw = Q[b + '_wing'], c = SW.wingCandidate(Q, rw);
    if (!rw || !c || SW.wingShare(Q, rw) <= SW.CONGRESS_SAFE) return false;
    if (b === 'pal' && !Q.pal_leader_id) return !Q.pal_lieutenant_id || Q.pal_lieutenant_id === c;
    return c === Q[b + '_leader_id'];
  };
  SW.quietCongress = function (Q, b) {
    var rw = Q[b + '_wing'];
    if (b === 'pal' && !Q.pal_leader_id && !Q.pal_lieutenant_id) { var c = SW.wingCandidate(Q, rw); Q.pal_lieutenant_id = c; Q.pal_lieutenant = SW.LEADERS[c].name; }
    Q[b + '_congress_due'] = Q.date + SW.CONGRESS_GAP;
    Q[b + '_congress_last'] = Q.date;
    Q[b + '_congress_quiet'] = 1;
    Q.congresses_quiet = (Q.congresses_quiet || 0) + 1;
  };

  // a hardliner is being groomed: the bloc where a hardline wing comes closest to power
  SW.rigTarget = function (Q) {
    var best = '', bestS = -1;
    for (var i = 0; i < SW.CONGRESS_BLOCS.length; i++) {
      var b = SW.CONGRESS_BLOCS[i];
      if (b === 'pal' || !SW.hasWings(Q, b)) continue;
      var ws = SW.blocWings(Q, b);
      for (var j = 0; j < ws.length; j++) {
        var c = SW.wingCandidate(Q, ws[j]);
        if (ws[j] === Q[b + '_wing'] || !c || SW.LEADERS[c].firm < 0.7) continue;
        var sc = SW.wingShare(Q, ws[j]) * (1 + 0.5 * (SW.radTier ? SW.radTier(Q, ws[j]) : 0));
        if (sc > bestS) { bestS = sc; best = b; }
      }
    }
    return best;
  };

  // ------------------------------------------------------------------ ideology, distances and the words for them
  // a wing's ideology: its bloc's baseline, its figure's views, and its own extra views
  SW.wingIdeo = function (Q, w) {
    var W = SW.WINGS[w], v = {}, k;
    var base = SW.BLOC_IDEOLOGY[W.bloc] || {};
    for (k in base) v[k] = (v[k] || 0) + base[k];
    var c = SW.wingCandidate(Q, w) || W.leaders[0], L = SW.LEADERS[c];
    var lv = (L && L.views) || {};
    for (k in lv) v[k] = (v[k] || 0) + lv[k];
    var xv = W.views || (SW.WING_VIEWS && SW.WING_VIEWS[w]) || {};
    for (k in xv) v[k] = (v[k] || 0) + xv[k];
    return v;
  };
  SW.ideoDistance = function (a, b) {
    var d = 0, k, seen = {};
    for (k in a) { seen[k] = 1; d += Math.pow((a[k] || 0) - (b[k] || 0), 2); }
    for (k in b) if (!seen[k]) d += Math.pow(b[k] || 0, 2);
    return Math.sqrt(d);
  };
  SW.VIEW_TOPIC = {regulate: 'the guilds', rim: 'the Rim', powers: 'the Chancellor\'s powers', army: 'the army', peace: 'the war',
    oversight: 'oversight of the government', vonc: 'bringing governments down'};
  SW.VIEW_FEAR = {regulate: ['tie the guilds in red tape', 'let the guilds do as they please'], rim: ['give in to the Rim', 'turn the bloc\'s back on the Rim'],
    powers: ['hand the Chancellor more power', 'weaken the Chancellery'], army: ['spend everything on the army', 'starve the army'],
    peace: ['make peace at any price', 'never make peace'], oversight: ['tie the government\'s hands', 'let the government do as it likes'],
    vonc: ['bring down every government', 'prop up any government']};
  SW.VIEW_AGREE = {regulate: ['the guilds curbed', 'the guilds left free'], rim: ['an answer for the Rim', 'a firm line against the Rim'],
    powers: ['a stronger Chancellor', 'the Chancellor\'s powers curbed'], army: ['a stronger army', 'a smaller army'],
    peace: ['an end to the war', 'the war fought on'], oversight: ['oversight of the government', 'a free hand for the government'],
    vonc: ['governments brought down', 'stable government']};
  // where two wings agree most, and where they part
  SW.ideoCompare = function (a, b) {
    var agree = '', agreeK = '', aS = 0, part = '', pS = 0, k, keys = {};
    for (k in a) keys[k] = 1;
    for (k in b) keys[k] = 1;
    for (k in keys) {
      if (!SW.VIEW_TOPIC[k]) continue;
      var x = a[k] || 0, y = b[k] || 0;
      if (x * y > 0 && Math.min(Math.abs(x), Math.abs(y)) > aS) { aS = Math.min(Math.abs(x), Math.abs(y)); agree = SW.VIEW_AGREE[k][x > 0 ? 0 : 1]; agreeK = k; }
    }
    for (k in keys) {
      if (!SW.VIEW_TOPIC[k] || k === agreeK) continue;
      var x2 = a[k] || 0, y2 = b[k] || 0;
      if (x2 * y2 <= 0 && Math.abs(x2 - y2) > Math.max(pS, 0.08)) { pS = Math.abs(x2 - y2); part = k; }
    }
    return {agree: agree, agreeK: agreeK, part: part, partSign: part ? ((a[part] || 0) > (b[part] || 0) ? 1 : -1) : 0};
  };
  var sp = function (Q, b, t) { return SW.span ? SW.span(Q, b, t) : t; };
  SW.blocPlural = function (Q, b) { var n = SW.name(Q, b) || ''; return /s$/.test(n) && !/(Caucus|Systems|Congress)$/.test(n); };
  SW.shortName = function (id) { var n = (SW.LEADERS[id] || {}).name || ''; var p = n.split(' '); return p.length > 1 ? p.slice(1).join(' ') : n; };

  // ------------------------------------------------------------------ a congress
  SW.ADVISOR_TIES = {antilles: ['mod', 'ind'], organa: ['mod', 'ind'], bel_iblis: ['sec', 'mod'], farr: ['rim', 'rfc'],
    mothma: ['mod', 'ind'], amidala: ['mod', 'rim'], valorum: ['mod'], chuchi: ['rim', 'rfc', 'ind'],
    breemu: ['mod', 'guild'], bendon: ['ind', 'rim'], papanoida: ['ind', 'mod'], darsana: ['sec', 'rim'], tills: ['rim', 'sec']};
  SW.CONGRESS_OFFERS = {
    rim: 'Promise the Rimward Coalition our votes for Rim relief',
    guild: 'Promise the guilds we will go easy on regulation',
    mod: 'Promise to back the establishment\'s budget',
    sec: 'Promise support for defence spending',
    ind: 'Offer the Independents a voice in our peace efforts',
    rfc: 'Offer the Rim Freedom Caucus a joint Rim platform'
  };
  SW.congressCost = function (Q, b) {
    var c = (Q[b + '_r'] || 0) >= 18 ? 2 : 1;
    if ((Q[b + '_relation'] || 0) >= 55) c -= 1;
    return Math.max(0, c);
  };
  SW.congressChart = function (Q, b, sh) {
    var ws = SW.blocWings(Q, b), data = [];
    for (var i = 0; i < ws.length; i++) {
      var n = Math.round((sh ? sh[ws[i]] : SW.wingShare(Q, ws[i])) * 2);
      if (n > 0) data.push({id: ws[i], legend: SW.WINGS[ws[i]].name, name: SW.WINGS[ws[i]].name, seats: n, color: SW.WINGS[ws[i]].color});
    }
    var na = Math.round(SW.nonAff(Q, b) * 2);
    if (na > 0) data.push({id: 'nonaff', legend: 'Non-affiliated', name: 'Non-affiliated', seats: na, color: '#bdb6a8'});
    return data;
  };
  SW.congressTable = function (Q, b, sh) {
    var ws = SW.blocWings(Q, b), h = '<table class="congress"><tr><th>Wing</th><th>Candidate</th><th>Delegates</th></tr>';
    for (var i = 0; i < ws.length; i++) {
      var c = SW.wingCandidate(Q, ws[i]);
      h += '<tr><td>' + SW.wingSpan(ws[i]) + '</td><td>' + (c ? SW.LEADERS[c].name : '<i>none</i>') + '</td><td>' + Math.round(sh ? sh[ws[i]] : SW.wingShare(Q, ws[i])) + '%</td></tr>';
    }
    return h + '<tr><td class="nonaff">Non-affiliated</td><td></td><td>' + Math.round(SW.nonAff(Q, b)) + '%</td></tr></table>';
  };
  SW.CG_SLOTS = 4;
  SW.prepareCongress = function (Q) {
    var b = Q.congress_ready;
    Q.cg_bloc = b || '';
    if (!b) return;
    SW.ensureWings(Q, b);
    Q.congress_timer = 1;
    Q.cg_why = Q.congress_why || 'regular';
    Q.cg_bloc_name = SW.name(Q, b);
    Q.cg_pal = b === 'pal' ? 1 : 0;
    Q.cg_pal_free = (b === 'pal' && !Q.pal_leader_id) ? 1 : 0;
    var rw = Q[b + '_wing'];
    Q.cg_ruling = rw; Q.cg_ruling_name = SW.wingName(rw);
    Q.cg_old_leader = b === 'pal' ? 'Palpatine' : (Q[b + '_leader'] || '');
    var ov = SW.wingOvertaken(Q, b);
    Q.cg_revolt_wing = '';
    if (Q.cg_why === 'revolt') {
      Q.cg_revolt_wing = SW.radRevolt(Q, b) || '';
      if (!Q.cg_revolt_wing) Q.cg_why = 'crisis';
      else { Q[b + '_rad_crisis'] = Q.date + SW.RAD_CRISIS_GAP; Q.revolts = (Q.revolts || 0) + 1; }
    }
    var lead = Q.cg_old_leader, bn = sp(Q, b, 'the ' + Q.cg_bloc_name), Bn = sp(Q, b, 'The ' + Q.cg_bloc_name), pl = SW.blocPlural(Q, b);
    var why = {
      fallen: b === 'pal' ? 'With Palpatine gone, ' + bn + ' must choose a new leader. Its delegates meet in congress, and each wing is counting votes.' :
        lead + ' can no longer lead ' + bn + '. Its delegates meet in congress to choose a successor, and each wing is counting votes.',
      crisis: 'After a bad season, the leaders of ' + bn + ' call an emergency congress. Each wing blames the others for the losses.',
      scandal: 'A bribery scandal has shaken ' + bn + '. Its congress meets in a bad temper, with HoloNet crews at the doors of the hall, and each wing blames the others.',
      revolt: Q.cg_revolt_wing ? 'The ' + SW.wingSpan(Q.cg_revolt_wing) + ' have forced an emergency congress. They say that ' + bn + (pl ? ' have ' : ' has ') + (SW.radClauses(Q, Q.cg_revolt_wing) || 'lost its way') +
        ', and they want a change of course, or they will leave.' : ' ',
      overtaken: 'The ' + SW.wingSpan(rw) + ' no longer speak for most of ' + bn + '. ' + (pl ? 'Their' : 'Its') + ' congress meets early, and the ' + SW.wingSpan(ov || rw) + ' are demanding a change of course.',
      regular: Q.cg_pal_free ? Bn + (pl ? ' meet in congress. Palpatine will lead them' : ' meets in congress. Palpatine will lead it') + ' whatever happens, and his wings are competing to set the bloc\'s line.' :
        Bn + (pl ? ' meet in congress, as they do' : ' meets in congress, as it does') + ' every four years, to choose a leader and a programme.'
    };
    Q.cg_intro = why[Q.cg_why] || why.regular || ' ';
    var ws = SW.blocWings(Q, b), cands = [];
    for (var i = 0; i < SW.CG_SLOTS; i++) {
      var w = ws[i], c = w ? SW.wingCandidate(Q, w) : '';
      Q['cg_c' + (i + 1)] = c ? 1 : 0;
      Q['cg_c' + (i + 1) + '_wing'] = c ? w : '';
      Q['cg_c' + (i + 1) + '_name'] = c ? SW.WINGS[w].name : '';
      Q['cg_c' + (i + 1) + '_cand'] = c ? SW.LEADERS[c].name : '';
      if (c) cands.push(w);
    }
    // who is standing, and what their wing wants
    var standing = cands.map(function (w) {
      var L = SW.LEADERS[SW.wingCandidate(Q, w)];
      return '<b>' + L.name + '</b> stands for the ' + SW.wingSpan(w) + ', who want ' + SW.WINGS[w].creed + '.';
    });
    if (standing.length && Q.cg_intro.trim()) Q.cg_intro = '<p>' + Q.cg_intro + '</p><p>' + standing.join(' ') + '</p>';
    Q.cg_cost = SW.congressCost(Q, b);
    Q.cg_can_pay = (Q.cg_cost <= 0 || Q.capital >= Q.cg_cost) ? 1 : 0;
    Q.cg_cost_txt = (Q.cg_cost > 0 ? '−' + Q.cg_cost + ' political capital.' : 'Our good relations with the bloc make it free.') + ' The winners will remember who helped them, and so will the losers.';
    // an advisor with friends in the bloc works them for the wing nearest the Caucus
    Q.cg_adv = 0; Q.cg_adv_name = ''; Q.cg_adv_wing = ''; Q.cg_adv_wing_name = '';
    var near = '', nd = 99, rcv = {oversight: 0.15, rim: 0.15, regulate: 0.1, powers: -0.15, peace: 0.05};
    for (var j = 0; j < cands.length; j++) { var dd = SW.ideoDistance(SW.wingIdeo(Q, cands[j]), rcv); if (dd < nd) { nd = dd; near = cands[j]; } }
    for (var a in SW.ADVISOR_TIES) if (Q['adv_' + a] && SW.ADVISOR_TIES[a].indexOf(b) >= 0 && near) { Q.cg_adv = 1; Q.cg_adv_name = SW.ADVISOR_NAMES[a]; Q.cg_adv_wing = near; Q.cg_adv_wing_name = SW.WINGS[near].name; break; }
    Q.cg_adv_ok = (Q.cg_adv && !(Q.advisor_action_timer > 0)) ? 1 : 0;
    // a promise helps the candidate most open to a bargain
    var soft = '', sf = 2;
    for (var s = 0; s < cands.length; s++) { var f = SW.LEADERS[SW.wingCandidate(Q, cands[s])].firm; if (f < sf) { sf = f; soft = cands[s]; } }
    Q.cg_offer = SW.CONGRESS_OFFERS[b] || '';
    Q.cg_soft_wing = Q.cg_offer ? soft : '';
    Q.cg_soft = soft ? SW.LEADERS[SW.wingCandidate(Q, soft)].name : '';
    Q.cg_table = SW.congressTable(Q, b);
    Q.cg_chart = SW.congressChart(Q, b);
    Q.cg_backed = ''; Q.cg_deadlock = 0; Q.cg_result = ' '; Q.cg_analysis = ' '; Q.cg_round2 = ' '; Q.cg_effect = ' '; Q.cg_box = ' ';
  };
  // how: '' (stay out), 'back' (slot n), 'adv' or 'promise'
  SW.resolveCongress = function (Q, how, n) {
    var b = Q.cg_bloc;
    if (!b) return;
    var ws = SW.blocWings(Q, b), sh = {}, i, w;
    for (i = 0; i < ws.length; i++) sh[ws[i]] = SW.wingShare(Q, ws[i]);
    var backed = '', bump = 0;
    if (how === 'back') { backed = Q['cg_c' + n + '_wing']; bump = 6; Q.capital -= Q.cg_cost; }
    else if (how === 'adv') { backed = Q.cg_adv_wing; bump = 4; Q.advisor_action_timer = Math.max(Q.advisor_action_timer || 0, 3); }
    else if (how === 'promise') { backed = Q.cg_soft_wing; bump = 5; Q.contest_group = b; SW.contestOffer(Q); }
    Q.cg_backed = backed;
    // our help, and a bribed hardliner's, move delegates from the other wings
    var moves = {};
    if (backed && sh[backed] !== undefined) moves[backed] = bump;
    Q.cg_rigged = ''; Q.cg_guild_wing = '';
    if (Q.contest_rigged && b !== 'pal' && (!Q.contest_rigged_bloc || Q.contest_rigged_bloc === b)) {
      var rg = [];
      for (i = 0; i < ws.length; i++) { var hc = SW.wingCandidate(Q, ws[i]); if (hc && SW.LEADERS[hc].firm >= 0.7 && ws[i] !== Q[b + '_wing']) { moves[ws[i]] = (moves[ws[i]] || 0) + 8; rg.push(ws[i]); } }
      Q.contest_rigged = 0; Q.contest_rigged_bloc = '';
      Q.cg_rigged = rg.length ? rg[0] : '';
    }
    // the guilds' money, when their patience is gone
    var gw = SW.guildBankroll ? SW.guildBankroll(Q, b) : '';
    if (gw) { moves[gw] = (moves[gw] || 0) + 6; Q.cg_guild_wing = gw; Q.guild_bankrolls = (Q.guild_bankrolls || 0) + 1; }
    for (w in moves) {
      var take = moves[w], others = 0;
      for (i = 0; i < ws.length; i++) if (ws[i] !== w) others += sh[ws[i]];
      if (others <= 0) continue;
      for (i = 0; i < ws.length; i++) if (ws[i] !== w) sh[ws[i]] -= take * sh[ws[i]] / others;
      sh[w] += take;
      Q['wing_' + w] = sh[w]; Q['wingpush_' + w] = (Q['wingpush_' + w] || 0) + take / 2;
    }
    for (i = 0; i < ws.length; i++) Q['wing_' + ws[i]] = Math.max(0.5, sh[ws[i]]);
    SW.normWings(Q, b);
    for (i = 0; i < ws.length; i++) sh[ws[i]] = SW.wingShare(Q, ws[i]);
    Q.cg_table = SW.congressTable(Q, b, sh);
    Q.cg_chart = SW.congressChart(Q, b, sh);
    // the first ballot: only a wing with a candidate can win it
    var cands = ws.filter(function (x) { return !!SW.wingCandidate(Q, x); }).sort(function (x, y) { return sh[y] - sh[x]; });
    if (!cands.length) return;
    var ideo = {};
    for (i = 0; i < ws.length; i++) ideo[ws[i]] = SW.wingIdeo(Q, ws[i]);
    var winner = cands[0], terms = '', allies = [], A = cands[0], B = cands[1];
    Q.cg_analysis = SW.congressAnalysis(Q, b, sh, ideo, cands);
    if (sh[A] > 50 || !B) {
      Q.cg_deadlock = 0;
      Q.cg_box = '<div class="cg-box ok">' + SW.LEADERS[SW.wingCandidate(Q, A)].name + ' wins on the first ballot.</div>';
    } else {
      // the second round: the two strongest candidates bargain; every other wing, and the non-affiliated, side with the nearer
      Q.cg_deadlock = 1;
      Q.cg_box = '<div class="cg-box">No one wins on the first ballot.</div>';
      var tot = {}, side = {};
      tot[A] = sh[A]; tot[B] = sh[B];
      for (i = 0; i < ws.length; i++) {
        w = ws[i];
        if (w === A || w === B) continue;
        var da = SW.ideoDistance(ideo[w], ideo[A]), db = SW.ideoDistance(ideo[w], ideo[B]);
        side[w] = da <= db ? A : B; tot[side[w]] += sh[w];
      }
      var base = SW.BLOC_IDEOLOGY[b] || {};
      var na = SW.ideoDistance(base, ideo[A]) + (A === 'free_traders' ? 0.3 : 0), nb = SW.ideoDistance(base, ideo[B]) + (B === 'free_traders' ? 0.3 : 0);
      var naSide = na <= nb ? A : B;
      tot[naSide] += SW.nonAff(Q, b);
      winner = tot[A] > tot[B] || (tot[A] === tot[B] && sh[A] >= sh[B]) ? A : B;
      for (w in side) if (side[w] === winner) allies.push(w);
      allies.sort(function (x, y) { return sh[y] - sh[x]; });
      // a wing without a candidate that carried the day sets the winner's terms
      if (allies.length && sh[allies[0]] > sh[winner] && !SW.wingCandidate(Q, allies[0])) terms = allies[0];
      var loser = winner === A ? B : A, wc = SW.wingCandidate(Q, winner), lc = SW.wingCandidate(Q, loser);
      var cmp = allies.length ? SW.ideoCompare(ideo[allies[0]], ideo[winner]) : null;
      var t2 = '<p>The first ballot at the congress of ' + sp(Q, b, 'the ' + Q.cg_bloc_name) + ' gives no one a majority. The two strongest candidates go into a second ballot, and the other wings spend the night choosing between them.</p><hr class="cg-rule">';
      if (terms) t2 += '<p>The ' + SW.wingSpan(terms) + ' have no candidate of their own, and they decide the congress. They carry it for ' + SW.LEADERS[wc].name + ' of the ' + SW.wingSpan(winner) + ', and they name their price.';
      else if (allies.length) t2 += '<p>By morning, enough delegates of the ' + allies.map(function (x) { return SW.wingSpan(x); }).join(' and the ') + ' have come over to ' + SW.LEADERS[wc].name + ' of the ' + SW.wingSpan(winner) +
        '. ' + (cmp && cmp.agreeK ? 'On ' + SW.VIEW_TOPIC[cmp.agreeK] + ', they say, ' + SW.shortName(wc) + ' is closer to them than ' + SW.shortName(lc) + '.' : 'A third ballot, they say, would only deepen the split.');
      else t2 += '<p>The ' + SW.wingSpan(winner) + ' hold together. With the non-affiliated delegates behind ' + SW.shortName(wc) + ', ' + SW.LEADERS[wc].name + ' beats ' + SW.LEADERS[lc].name + ' on the second ballot.';
      t2 += (naSide === winner && allies.length ? ' The non-affiliated delegates followed.' : '') + '</p>';
      Q.cg_round2 = t2;
    }
    SW.congressApply(Q, b, winner, terms, backed);
  };
  // three short paragraphs on the first ballot, from the shares and what divides the wings
  SW.congressAnalysis = function (Q, b, sh, ideo, cands) {
    var ws = Object.keys(sh), pair = null, pd = 99, i, j;
    for (i = 0; i < ws.length; i++) for (j = i + 1; j < ws.length; j++) {
      if (sh[ws[i]] + sh[ws[j]] <= 50) continue;
      var d = SW.ideoDistance(ideo[ws[i]], ideo[ws[j]]);
      if (d < pd) { pd = d; pair = sh[ws[i]] >= sh[ws[j]] ? [ws[i], ws[j]] : [ws[j], ws[i]]; }
    }
    var h = '', A = cands[0], c = SW.wingCandidate(Q, A);
    if (pair) {
      var cmp = SW.ideoCompare(ideo[pair[0]], ideo[pair[1]]);
      h += '<p>The ' + SW.wingSpan(pair[0]) + ' and the ' + SW.wingSpan(pair[1]) + ' together hold a majority of the delegates' +
        (cmp.agree ? ', and both want ' + cmp.agree : '') + '. ' + (cmp.part ? 'They part over ' + SW.VIEW_TOPIC[cmp.part] + '.' : '') + '</p>';
    } else h += '<p>No two wings together hold a majority of the delegates.</p>';
    var big = ws.slice().sort(function (x, y) { return sh[y] - sh[x]; })[0];
    if (sh[A] > 50) {
      h += '<p>The ' + SW.wingSpan(A) + ' hold a majority on their own, and ' + SW.LEADERS[c].name + ' needs no one else.</p>';
    } else {
      var need = '', nd = 99;
      for (i = 0; i < ws.length; i++) if (ws[i] !== A && sh[A] + sh[ws[i]] > 50) { var dd = SW.ideoDistance(ideo[A], ideo[ws[i]]); if (dd < nd) { nd = dd; need = ws[i]; } }
      // the largest wing has no candidate of its own: it decides who leads
      if (big !== A && !SW.wingCandidate(Q, big) && sh[A] + sh[big] > 50) need = big;
      var cm = need ? SW.ideoCompare(ideo[A], ideo[need]) : null, fear = cm && cm.part ? ', who fear that ' + SW.shortName(c) + ' would ' + SW.VIEW_FEAR[cm.part][cm.partSign > 0 ? 0 : 1] : '';
      if (need && need === big && big !== A) {
        h += '<p>The ' + SW.wingSpan(big) + ' are the largest wing but have no candidate of their own, and whoever they back will lead. ' +
          SW.LEADERS[c].name + ' of the ' + SW.wingSpan(A) + ' cannot win without them' + (fear ? ', and they fear that ' + SW.shortName(c) + ' would ' + SW.VIEW_FEAR[cm.part][cm.partSign > 0 ? 0 : 1] : '') + '.</p>';
      } else if (need) {
        h += '<p>Although the ' + SW.wingSpan(A) + ' appear strongest, they cannot elect ' + SW.LEADERS[c].name + ' without the ' + SW.wingSpan(need) + fear + '.</p>';
      } else h += '<p>The ' + SW.wingSpan(A) + ' are the largest wing, but far from a majority.</p>';
      h += '<p>No wing can carry the congress on its own. The delegates must now return to negotiation and decide who will lead.</p>';
    }
    return h;
  };
  SW.congressApply = function (Q, b, winner, terms, backed) {
    if (!SW.wingCandidate(Q, winner)) return;
    var wc = SW.wingCandidate(Q, winner), was = Q[b + '_wing'], wasLeader = b === 'pal' ? (Q.pal_leader_id || '') : Q[b + '_leader_id'];
    var palFree = b === 'pal' && !SW.leaderOut(Q, 'pal') && !Q.pal_leader_id;
    Q[b + '_wing'] = winner;
    // the wing that decided the congress (not '_terms': pal_terms counts Palpatine's terms as Chancellor)
    Q[b + '_kingmaker'] = terms || '';
    if (palFree) { Q.pal_lieutenant_id = wc; Q.pal_lieutenant = SW.LEADERS[wc].name; }
    else if (wc !== wasLeader || SW.leaderOut(Q, b)) SW.setLeader(Q, b, wc);
    Q[b + '_wing'] = winner;
    Q['wingpush_' + winner] = (Q['wingpush_' + winner] || 0) + 4;
    // a wing that wins its congress has less to be radical about
    Q['rad_' + winner] = (Q['rad_' + winner] || 0) / 2;
    Q.cg_changed = winner !== was || wc !== wasLeader ? 1 : 0;
    Q.cg_winner = SW.LEADERS[wc].name; Q.cg_winner_id = wc; Q.cg_winner_wing = winner; Q.cg_winner_wing_name = SW.wingName(winner);
    var won = backed && backed === winner, lost = backed && backed !== winner;
    Q.cg_backed_won = won ? 1 : 0; Q.cg_backed_lost = lost ? 1 : 0;
    if (won) { Q[b + '_favour'] = (Q[b + '_favour'] || 0) + 2; if (b !== 'pal') Q[b + '_relation'] = (Q[b + '_relation'] || 0) + 6; }
    if (lost) { Q[b + '_grudge'] = (Q[b + '_grudge'] || 0) + 2; if (b !== 'pal') Q[b + '_relation'] = (Q[b + '_relation'] || 0) - 8; }
    // backing the rival who unseats a hardliner heads off the defection they were threatening
    var tid = SW.threatOnGroup(Q, b);
    if (tid && won && SW.THREATS[tid].hard.indexOf(wasLeader) >= 0 && wc !== wasLeader) Q[tid + '_threat_rival'] = 1;
    Q[b + '_congress_due'] = Q.date + SW.CONGRESS_GAP;
    Q[b + '_congress_why'] = '';
    Q[b + '_congress_last'] = Q.date;
    Q[b + '_congress_quiet'] = 0;
    Q[b + '_congress_hold'] = Q.date + SW.CONGRESS_HOLD;
    Q.congresses = (Q.congresses || 0) + 1;
    var bn = sp(Q, b, 'the ' + Q.cg_bloc_name), wn = SW.wingSpan(winner), t;
    if (palFree) t = 'Palpatine\'s bloc will follow the line of the ' + wn + ', and ' + Q.cg_winner + ' takes the seat at his side.';
    else if (Q.cg_changed) t = '<b>' + Q.cg_winner + '</b> now leads ' + bn + ', which will follow the programme of the ' + wn + (terms ? ', on the ' + SW.wingSpan(terms) + '\'s terms' : '') + '.';
    else t = '<b>' + Q.cg_winner + '</b> keeps the leadership of ' + bn + ', and the ' + wn + ' stay in control' + (terms ? ', on the ' + SW.wingSpan(terms) + '\'s terms' : '') + '.';
    if (won) t += ' The winners know that we helped them.';
    if (lost) t += ' The winners also know whose side we took.';
    if (Q.cg_guild_wing && SW.WINGS[Q.cg_guild_wing] && SW.WINGS[Q.cg_guild_wing].bloc === b) {
      t += ' Trade Federation and Banking Clan credits paid the travel of the ' + SW.wingSpan(Q.cg_guild_wing) + ' delegates' + (Q.cg_guild_wing === winner ? ', and their side won.' : ', and their side lost.');
      if (Q.cg_guild_wing !== winner) SW.addRad(Q, Q.cg_guild_wing, 10, Q['rad_why_' + Q.cg_guild_wing] || '');
    }
    if (Q.cg_rigged && SW.WINGS[Q.cg_rigged] && SW.WINGS[Q.cg_rigged].bloc === b) t += ' Two delegates later tell the HoloNet that Palpatine\'s people paid for the votes of the ' + SW.wingSpan(Q.cg_rigged) + '.';
    Q.cg_guild_wing = ''; Q.cg_rigged = '';
    // a new ruling wing is felt beyond its own bloc
    if (winner !== was) { var rp = SW.applyRipples(Q, winner); if (rp) t += ' ' + rp; }
    Q.cg_result = t;
    Q.cg_effect = (palFree ? '' : SW.leaderEffect(Q, b, wc)) || ' ';
    Q.contest_group = '';
    if (b !== 'pal' && SW.walkoutCheck) SW.walkoutCheck(Q, b, winner, backed);
    Q.walkout_go = Q.walkout_ready ? 1 : 0;
  };
  // ------------------------------------------------------------------ ripples: a new ruling wing is felt across the Senate
  // Like-minded wings in other blocs take heart; their rivals take alarm and close ranks. Each entry: [wing, push, 'heart'|'alarm'].
  // Our own wings' entries also move a bloc's relations with us: [bloc, change].
  SW.RIPPLES = {
    ruusan: {wings: [['neutralists', 4, 'heart'], ['populists', 3, 'heart']]},
    establishment: {wings: [['free_traders', 3, 'heart'], ['law_order', 3, 'heart']]},
    old_families: {wings: [['human_first', 4, 'heart'], ['corporatists', 3, 'heart'], ['radicals', 3, 'alarm']]},
    corporatists: {wings: [['hutt_machine', 3, 'heart'], ['establishment', 2, 'heart']]},
    confederates: {wings: [['radicals', 4, 'heart'], ['isolationists', 3, 'heart']]},
    free_traders: {wings: [['ruusan', 3, 'heart'], ['brokers', 2, 'heart']]},
    mic: {wings: [['human_first', 3, 'heart'], ['const_hawks', 2, 'heart']]},
    populists: {wings: [['ruusan', 3, 'heart'], ['rfc_pragmatists', 3, 'heart'], ['neutralists', 2, 'heart']]},
    hutt_machine: {wings: [['old_families', 3, 'alarm'], ['corporatists', 3, 'heart']]},
    radicals: {wings: [['confederates', 3, 'heart'], ['isolationists', 3, 'heart'], ['human_first', 3, 'alarm']]},
    law_order: {wings: [['establishment', 3, 'heart']]},
    human_first: {wings: [['new_order', 3, 'heart'], ['old_families', 3, 'heart'], ['radicals', 3, 'alarm']]},
    const_hawks: {wings: [['ruusan', 2, 'heart'], ['brokers', 2, 'heart']]},
    brokers: {wings: [['ruusan', 2, 'heart']]},
    neutralists: {wings: [['populists', 2, 'heart'], ['ruusan', 2, 'heart']]},
    isolationists: {wings: [['radicals', 3, 'heart'], ['confederates', 2, 'heart']]},
    centralists: {wings: [['establishment', 3, 'heart']]},
    new_order: {wings: [['human_first', 4, 'heart'], ['old_families', 3, 'heart'], ['populists', 3, 'alarm']]},
    cult: {wings: [['old_families', 3, 'heart'], ['const_hawks', 2, 'alarm']]},
    rfc_radicals: {wings: [['radicals', 3, 'heart']]},
    // our own wings, when one takes the lead of the Caucus
    rimward: {wings: [['populists', 4, 'heart']], rel: [['rim', 3], ['mod', -2]]},
    hawk: {wings: [['const_hawks', 4, 'heart']], rel: [['sec', 3], ['ind', -2]]},
    pacifist: {wings: [['neutralists', 4, 'heart']], rel: [['ind', 3], ['sec', -2]]},
    inst: {wings: [['ruusan', 3, 'heart']], rel: [['mod', 3]]}
  };
  SW.applyRipples = function (Q, lead) {
    var R = SW.RIPPLES[lead];
    if (!R) return '';
    var home = SW.WINGS[lead] ? SW.WINGS[lead].bloc : 'rc', heart = [], alarm = [], i;
    for (i = 0; i < (R.wings || []).length; i++) {
      var w = R.wings[i][0], W = SW.WINGS[w];
      if (!W || W.bloc === home || !SW.hasWings(Q, W.bloc) || !SW.wingActive(Q, w)) continue;
      SW.wingShift(Q, w, R.wings[i][1]);
      (R.wings[i][2] === 'alarm' ? alarm : heart).push(SW.wingSpan(w, 'the ' + W.name));
    }
    for (i = 0; i < (R.rel || []).length; i++) {
      var b = R.rel[i][0];
      if (Q.parties.indexOf(b) >= 0) Q[b + '_relation'] = (Q[b + '_relation'] || 0) + R.rel[i][1];
    }
    Q.ripples = (Q.ripples || 0) + (heart.length + alarm.length ? 1 : 0);
    var join = function (a) { return a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0]; };
    var t = '';
    if (heart.length) t = 'Elsewhere in the Senate, ' + join(heart) + ' take heart';
    if (alarm.length) t += (t ? ', and ' : 'Elsewhere in the Senate, ') + join(alarm) + ' take alarm';
    return t ? t + '.' : '';
  };

  // the wing behind a bloc's line, for display
  SW.wingLine = function (Q, b) {
    var w = Q[b + '_wing'];
    if (!w || !SW.WINGS[w]) return '';
    return SW.WINGS[w].name;
  };
  // the bloc's regional strength: each wing lifts it where its delegates come from, the ruling wing most of all,
  // and the other regions dip to match, so that the bloc's overall size is kept
  SW.wingPull = function (Q, b) {
    if (!SW.hasWings(Q, b)) return null;
    var f = {}, ws = SW.blocWings(Q, b), rw = Q[b + '_wing'], r, i;
    for (i = 0; i < SW.REGIONS.length; i++) f[SW.REGIONS[i]] = 1;
    for (i = 0; i < ws.length; i++) {
      var h = SW.WINGS[ws[i]].home || {}, s = SW.wingShare(Q, ws[i]) / 100 * (ws[i] === rw ? 2 : 1);
      for (r in h) if (f[r] !== undefined) f[r] += SW.WING_PULL * s * h[r];
    }
    var num = 0, den = 0;
    for (i = 0; i < SW.REGIONS.length; i++) {
      r = SW.REGIONS[i];
      var v = (Q[r] > 0 ? Q[r] : 0) * (Q[r + '_' + b] > 0 ? Q[r + '_' + b] : 0);
      num += v * f[r]; den += v;
    }
    if (num > 0 && den > 0) for (r in f) f[r] *= den / num;
    return f;
  };
  SW.regionRaw = function (Q, r, b) {
    var v = Math.max(0, Q[r + '_' + b] || 0), f = SW.wingPull(Q, b);
    return f ? v * f[r] : v;
  };

  // ------------------------------------------------------------------ what a ruling wing does
  // Each wing's own views, beyond its figure's, on the finer topics a vote can carry:
  // slavery, xenos (the Rights of Sentience and human-first groups), representation (the Rim's seats),
  // corruption, centralise (powers for Coruscant and its Chancellor), constitution, command (the Senate's control of the army) and trade_tax.
  SW.WING_VIEWS = {
    ruusan: {corruption: 0.1, constitution: 0.1, xenos: 0.05, representation: 0.05},
    establishment: {constitution: -0.05, representation: -0.05, trade_tax: -0.05, core_tax: -0.15},
    old_families: {xenos: -0.2, representation: -0.15, centralise: 0.1, core_tax: -0.2},
    corporatists: {trade_tax: -0.3, corruption: -0.2, xenos: 0.1, constitution: 0.1},
    confederates: {centralise: -0.2, trade_tax: -0.2, corruption: -0.1, xenos: 0.1},
    free_traders: {corruption: 0.2, army: 0.1, command: 0.05},
    mic: {centralise: 0.2, constitution: -0.2, command: -0.25, army: 0.15, peace: -0.15},
    populists: {xenos: 0.2, slavery: 0.2, representation: 0.25, constitution: 0.1, army: -0.1, regulate: 0.05, core_tax: 0.05},
    hutt_machine: {slavery: -0.3, corruption: -0.2, regulate: -0.1},
    radicals: {representation: 0.25, slavery: 0.25, xenos: 0.2, centralise: -0.1},
    law_order: {army: 0.05, centralise: 0.05},
    human_first: {xenos: -0.25, representation: -0.2, centralise: 0.15, command: -0.15},
    const_hawks: {command: 0.25, constitution: 0.15, centralise: -0.1},
    brokers: {peace: 0.1, constitution: 0.1, corruption: 0.05},
    neutralists: {peace: 0.15, army: -0.05},
    isolationists: {representation: 0.2, xenos: 0.15, slavery: -0.2, corruption: -0.15, centralise: -0.3, army: -0.05, core_tax: 0.05},
    rfc_pragmatists: {representation: 0.1},
    rfc_radicals: {representation: 0.2, slavery: 0.2},
    centralists: {corruption: 0.2, centralise: 0.25, constitution: -0.1},
    new_order: {xenos: -0.4, representation: -0.4, slavery: -0.1, centralise: 0.3},
    cult: {corruption: -0.3, constitution: -0.3, centralise: 0.3, oversight: -0.1}
  };
  // the views a bloc votes by: its leader's and its ruling wing's
  SW.blocViews = function (Q, b) {
    var v = {}, k, L = SW.leader(Q, b).views || {}, w = Q && SW.hasWings && SW.hasWings(Q, b) ? Q[b + '_wing'] : '', W = (w && SW.WING_VIEWS[w]) || {};
    if (b === 'rfc' && Q && SW.splinterWing && SW.splinterWing(Q)) { w = Q.rfc_kind; W = SW.WING_VIEWS[w] || {}; }
    for (k in L) v[k] = (v[k] || 0) + L[k];
    for (k in W) v[k] = (v[k] || 0) + W[k];
    // the Brokers stand by the Republic once it is fighting
    if (w === 'brokers' && Q.war) v.army = (v.army || 0) + 0.1;
    return v;
  };
  SW.wingRules = function (Q, b, w) { return !!(Q && Q[b + '_wing'] === w && (Q.parties || []).indexOf(b) >= 0 && SW.hasWings(Q, b)); };
  SW.RIM_TOPICS = ['rim', 'slavery', 'representation', 'xenos'];
  // the Rim Radicals take their seats to stop the Senate working, until the Republic shows it can change
  SW.rimObstruct = function (Q) {
    if (!SW.wingRules(Q, 'rim', 'radicals')) return 0;
    var steps = SW.trackSteps(Q, ['rim', 'slavery', 'hhc']), base = Q.radicals_steps0 >= 0 ? Q.radicals_steps0 : steps;
    return SW.clamp(1 - 0.25 * (steps - base), 0, 1);
  };
  // a bloc's vote, as its ruling wing colours it beyond its views
  SW.wingVote = function (Q, b, p, topics, reformVote, palLine, rcYes) {
    var has = function (re) { return topics.some(function (t) { return re.test(t); }); };
    if (b === 'pal' && SW.wingRules(Q, 'pal', 'cult') && reformVote) p -= 0.2;
    if (b === 'mod' && SW.wingRules(Q, 'mod', 'old_families') && has(/powers|centralise/)) p = 0.6 * p + 0.4 * palLine;
    if (b === 'rim' && Q.hutt_turned && !Q.syndicates_broken && has(/powers|oversight/)) p = 0.5 * p + 0.5 * palLine;
    if (b === 'rim') {
      var obs = SW.rimObstruct(Q);
      if (obs > 0 && !topics.some(function (t) { return SW.RIM_TOPICS.indexOf(t.replace('-', '')) >= 0; })) p *= 1 - 0.8 * obs;
    }
    return p;
  };

  // ------------------------------------------------------------------ the guilds' wings and the escalation
  SW.guildWing = function (Q) { return (Q.parties || []).indexOf('guild') >= 0 ? Q.guild_wing : ''; };
  // under the Confederates the escalation comes faster; under the Free Traders or the war industry it stops climbing
  SW.guildEscalates = function (Q) { var w = SW.guildWing(Q); return w !== 'free_traders' && w !== 'mic'; };
  // a wing leaves its bloc for another (or for the Confederacy), taking its share of the bloc's support with it
  SW.splitBloc = function (Q, from, into, share) {
    share = SW.clamp(share, 0, 0.9);
    if (!(share > 0) || Q.parties.indexOf(from) < 0) return 0;
    var seated = into && Q.parties.indexOf(into) >= 0, lost = 0;
    for (var i = 0; i < SW.REGIONS.length; i++) {
      var r = SW.REGIONS[i], v = (Q[r + '_' + from] || 0) * share;
      Q[r + '_' + from] = (Q[r + '_' + from] || 0) - v;
      if (seated) Q[r + '_' + into] = (Q[r + '_' + into] || 0) + v;
      else {
        var tot = 0;
        for (var p = 0; p < Q.parties.length; p++) tot += Q[r + '_' + Q.parties[p]] || 0;
        var sd = Q[r + '_seceded'] || 0, add = (1 - sd) * (tot + v > 0 ? v / (tot + v) : 0);
        Q[r + '_seceded'] = Math.min(0.9, sd + add);
        lost += add * SW.BASE_WEIGHTS[r];
      }
    }
    if (lost > 0) {
      SW.recountSecession(Q);
      Q.secession_recent = (Q.secession_recent || 0) + lost / 10;
      if (Q.war) Q.droid_armies += lost / 12;
    }
    SW.senateSession(Q, true);
    return share;
  };
  // a wing leaves its bloc for good: its delegates go, and if it ruled, the strongest wing left takes over
  SW.wingLeaves = function (Q, w, into) {
    var W = SW.WINGS[w], b = W.bloc, share = (SW.wingShare(Q, w) + SW.nonAff(Q, b) * SW.wingShare(Q, w) / 100) / 100;
    SW.splitBloc(Q, b, into, share);
    Q['wing_gone_' + w] = 1; Q['wing_' + w] = 0; Q['wingpush_' + w] = 0;
    Q['wing_left_' + w] = into || 'out';
    SW.normWings(Q, b);
    if (Q[b + '_wing'] === w) {
      var ws = SW.blocWings(Q, b).filter(function (x) { return SW.wingCandidate(Q, x); }).sort(function (x, y) { return SW.wingShare(Q, y) - SW.wingShare(Q, x); });
      if (ws.length) { Q[b + '_wing'] = ws[0]; if (b !== 'pal' || Q.pal_leader_id) SW.setLeader(Q, b, SW.wingCandidate(Q, ws[0])); }
    }
    return share;
  };
  // the escalation's last step under the Confederates: the hardliners and the Trade Federation's men go over to the Confederacy
  SW.guildsDefect = function (Q) {
    if (SW.guildWing(Q) !== 'confederates' || !Q.dooku_movement) return 0;
    var into = Q.parties.indexOf('cis') >= 0 ? 'cis' : '';
    var moved = 0;
    if (SW.wingActive(Q, 'confederates')) moved += SW.wingLeaves(Q, 'confederates', into);
    if (SW.wingActive(Q, 'corporatists') && (Q.parties || []).indexOf('guild') >= 0) moved += SW.wingLeaves(Q, 'corporatists', into);
    Q.guilds_split = 1;
    return moved;
  };

  // ------------------------------------------------------------------ the Hutt-space Machine's terms
  SW.huttRules = function (Q) { return SW.wingRules(Q, 'rim', 'hutt_machine') && !Q.syndicates_broken; };
  // what would break the terms: a move on slavery or on the syndicates, new rules for the guilds, arms for Ryloth's rebels
  SW.huttBroken = function (Q) {
    if (SW.TRACKS.slavery.level(Q) > (Q.hutt_slavery0 || 0)) return 'the Caucus moved against slavery';
    if (SW.TRACKS.syndicates.level(Q) > (Q.hutt_synd0 || 0)) return 'the Caucus moved against the pirates and the syndicates';
    if ((Q.guild_regulations || 0) > (Q.hutt_regs0 || 0)) return 'the Caucus put new rules on the guilds';
    if (Q.free_ryloth && !Q.hutt_ryloth0) return 'the Caucus armed Cham Syndulla\'s rebels';
    return '';
  };
  SW.huttAccept = function (Q) {
    Q.hutt_terms = 1; Q.hutt_turned = 0;
    Q.hutt_slavery0 = SW.TRACKS.slavery.level(Q); Q.hutt_synd0 = SW.TRACKS.syndicates.level(Q);
    Q.hutt_regs0 = Q.guild_regulations || 0; Q.hutt_ryloth0 = Q.free_ryloth ? 1 : 0;
    Q.hutt_offer_timer = 0; Q.rim_relation += 6;
  };
  SW.huttTurn = function (Q, why) {
    Q.hutt_terms = 0; Q.hutt_turned = 1; Q.hutt_turned_why = why || 'the Caucus would not deal';
    Q.hutt_rep_timer = 3; Q.rim_relation -= 8;
    SW.relAdd(Q, 'rim', 'pal', 10);
  };
  SW.HUTT_REPRISALS = ['bounty', 'cartel', 'relief', 'smear'];
  SW.huttReprisal = function (Q) {
    var k = SW.HUTT_REPRISALS[(Q.hutt_reprisals || 0) % 4];
    Q.hutt_rep_kind = k;
    Q.hutt_reprisals = (Q.hutt_reprisals || 0) + 1;
    Q.hutt_rep_timer = 5 + Math.floor(SW.rnd() * 3);
    if (k === 'bounty') { Q.capital -= 1; Q.fear += 1; Q.outer_rc -= 0.8; }
    else if (k === 'cartel') { Q.outer_rc -= 1.5; Q.midrim_rc -= 1; }
    else if (k === 'relief') { Q.rim_hardship += 4; Q.rim_relation -= 3; Q.trade = (Q.trade || 60) - 4; }
    else { Q.faith -= 1; SW.momentum(Q, -0.6, 'a smear from Nal Hutta'); }
  };
  SW.huttOffer = function (Q, kind) {
    Q.hutt_offer_timer = 8; Q.hutt_offers = (Q.hutt_offers || 0) + 1;
    if (kind === 'evidence') { Q.evidence += 1.5; SW.updateSithStage(Q); }
    else if (kind === 'capital') { Q.capital += 2; Q.corruption += 1; }
    else {
      Q.rim_relation += 12; Q.rim_favour = (Q.rim_favour || 0) + 2;
      // the Coalition takes its seats only if every partner already in government will sit beside it
      if (Q.rc_chancellor && (Q.govt_blocs || []).indexOf('rim') < 0 && Q.parties.indexOf('rim') >= 0 &&
          (Q.govt_blocs || []).every(function (m) { return SW.relOk(Q, 'rim', m); })) { SW.setGovt(Q, (Q.govt_blocs || []).concat(['rim'])); Q.hutt_joined = 1; }
    }
  };

  // ------------------------------------------------------------------ Palpatine's bloc: his line, his finale and his Empire
  SW.palWing = function (Q) { return (Q.parties || []).indexOf('pal') >= 0 ? (Q.pal_wing || 'centralists') : ''; };
  // the New Order tries to undo the Rim's rights once he holds the Chancellery
  SW.repealVote = function (Q, rcFights) {
    var st = SW.stance(Q, {mod: 0.35, guild: 0.4, rim: 0.05, sec: 0.55, ind: 0.3, pal: 0.95, rfc: 0.05, cis: 0.2}, false);
    if (rcFights) for (var b in st) if (b !== 'pal') st[b] = SW.clamp(st[b] - 0.06, 0, 1);
    Q.repeal_vote = SW.vote(Q, st, 0, ['-representation', '-xenos']);
    Q.vote_html = SW.voteBanner('The Restoration of Order Act', Q.repeal_vote);
    Q.repeal_tried = 1;
    if (Q.repeal_vote >= 50) {
      Q.repealed = 1;
      Q.rim_enfranchised = 0; Q.rim_assembly = 0; Q.sentience_rights = 0;
      Q.rim_relation -= 12; Q.outer_sep += 10; Q.midrim_sep += 6; Q.rim_hardship += 3; Q.faith -= 2;
      SW.wingShift(Q, 'new_order', 6);
    } else { SW.wingShift(Q, 'new_order', -4); Q.senate_resolve += 0.5; }
  };

  // ------------------------------------------------------------------ the Rim Freedom Caucus's Pragmatists come home
  SW.farrCanReturn = function (Q) {
    return SW.wingRules(Q, 'rfc', 'rfc_pragmatists') && Q.rfc_kind === 'rimward' && !Q.farr_dead && !Q.rfc_defected &&
      SW.TRACKS.rim.level(Q) >= 3 && Q.slavery_abolished && Q.slavery_enforced && !Q.finale && !Q.game_ending;
  };
  SW.farrReturns = function (Q) {
    SW.mergeBloc(Q, 'rfc', 'rc');
    Q.farr_returned = 1; Q.rimward_split = 0; Q.rfc_formed = 0;
    Q.rimward_strength = Math.max(Q.rimward_strength || 0, 25); Q.rad_rimward = Math.min(Q.rad_rimward || 0, 15);
    Q.rim_relation += 5;
  };

  // ------------------------------------------------------------------ each quarter: what the ruling wings do
  SW.wingEffects = function (Q, rf) {
    var gw = SW.guildWing(Q);
    // the war industry: more clones (or Judicial Forces), more corruption, and a warmer friendship with Palpatine
    if (gw === 'mic' && Q.war) {
      if (Q.kamino_army) Q.clones += 0.08 * rf; else Q.judicial_forces += 0.05 * rf;
      Q.corruption += 0.15 * rf;
      if (Q.parties.indexOf('pal') >= 0) SW.relAdd(Q, 'guild', 'pal', rf);
    }
    // the Corporatists answer a Caucus led by its Pacifists
    if (gw === 'corporatists' && Q.rc_lead === 'pacifist') Q.guild_relation += 0.8 * rf;
    // the Old Families and the Centralists draw the Moderates toward Palpatine
    if (Q.parties.indexOf('pal') >= 0 && Q.parties.indexOf('mod') >= 0) {
      if (SW.wingRules(Q, 'mod', 'old_families')) SW.relAdd(Q, 'mod', 'pal', rf);
      if (SW.wingRules(Q, 'pal', 'centralists')) SW.relAdd(Q, 'mod', 'pal', 0.5 * rf);
    }
    // the Hutts, turned, side with Palpatine
    if (Q.hutt_turned && !Q.syndicates_broken && Q.parties.indexOf('pal') >= 0 && Q.parties.indexOf('rim') >= 0) SW.relAdd(Q, 'rim', 'pal', rf);
    // the Rim Radicals look to Dooku
    if (SW.wingRules(Q, 'rim', 'radicals') && Q.parties.indexOf('cis') >= 0) SW.relAdd(Q, 'rim', 'cis', rf);
    // Law and Order: each step against the syndicates, and a defence budget, wins them; unchecked raids lose them
    var synd = SW.TRACKS.syndicates.level(Q);
    if (SW.wingRules(Q, 'sec', 'law_order')) {
      if (synd > (Q.lo_synd_seen || 0)) Q.sec_relation += 4 * (synd - (Q.lo_synd_seen || 0));
      if (Q.bl_defence >= 1) Q.sec_relation += 0.5 * rf;
      if ((Q.pirate_raids || 0) > (Q.lo_raids_seen || 0) && !Q.patrol_fleets) Q.sec_relation -= 2;
    }
    Q.lo_synd_seen = synd; Q.lo_raids_seen = Q.pirate_raids || 0;
  };
  // every visit: the conditions that come and go with the ruling wings
  SW.wingState = function (Q) {
    // the Rim Radicals: the reforms that pass while they rule cut their delegates
    if (SW.wingRules(Q, 'rim', 'radicals')) {
      var steps = SW.trackSteps(Q, ['rim', 'slavery', 'hhc']);
      if (!(Q.radicals_steps0 >= 0)) { Q.radicals_steps0 = steps; Q.radicals_steps_seen = steps; }
      if (steps > (Q.radicals_steps_seen || 0)) { SW.wingShift(Q, 'radicals', -5 * (steps - Q.radicals_steps_seen)); Q.radicals_steps_seen = steps; }
    } else Q.radicals_steps0 = -1;
    Q.rim_obstruct = Math.round(SW.rimObstruct(Q) * 100) / 100;
    // the Hutts' terms
    Q.hutt_rules = SW.huttRules(Q) ? 1 : 0;
    if (Q.hutt_terms && (Q.syndicates_broken || !Q.hutt_rules)) Q.hutt_terms = 0;
    if (Q.hutt_terms) { var why = SW.huttBroken(Q); if (why) { SW.huttTurn(Q, why); Q.hutt_turned_ready = 1; } }
    if (Q.syndicates_broken && !Q.hutt_gutted) { Q.hutt_gutted = 1; Q.hutt_turned = 0; Q.hutt_terms = 0; SW.wingShift(Q, 'hutt_machine', -15); }
    Q.hutt_offer_ok = (Q.hutt_terms && Q.hutt_rules && Q.rc_in_govt && !(Q.hutt_offer_timer > 0)) ? 1 : 0;
    // the wings' names for scenes
    for (var i = 0; i < SW.CONGRESS_BLOCS.length; i++) { var b = SW.CONGRESS_BLOCS[i]; Q[b + '_wing_name'] = SW.hasWings(Q, b) ? SW.wingName(Q[b + '_wing']) : ''; }
    Q.farr_return_ready = SW.farrCanReturn(Q) ? 1 : 0;
  };

  // ------------------------------------------------------------------ the Caucus congress and its programme
  // The Caucus's factions are its wings and their strengths its delegates. A congress after each Senate election,
  // and sooner in a crisis, chooses the leading faction: its leader chairs the party, and its programme is ours.
  SW.FACTION_IDEO = {inst: {oversight: 0.25, regulate: 0.1, rim: 0.05}, rimward: {rim: 0.35, regulate: 0.15, peace: 0.05},
    pacifist: {peace: 0.35, army: -0.25, oversight: 0.05}, hawk: {army: 0.35, peace: -0.25, powers: 0.05}};
  SW.FACTION_HOME = {inst: {core: 1, colonies: 0.8}, rimward: {midrim: 1, outer: 1}, pacifist: {midrim: 1, outer: 0.6}, hawk: {colonies: 1, core: 0.6}};
  SW.FACTION_COLOR = {inst: '#3b82c4', rimward: '#d9661f', pacifist: '#5fa36b', hawk: '#7a6f9c'};
  SW.FACTION_INK = {inst: '#2f6fae', rimward: '#b4500f', pacifist: '#3f7d4b', hawk: '#5b507e'};
  SW.FACTION_LIT = {inst: '#7fb6ec', rimward: '#f0985a', pacifist: '#8cc896', hawk: '#b0a6d6'};
  // what the leading faction's programme does to a Caucus bill: topics it helps (+4) and topics it hurts (-4)
  SW.PROGRAMME = {
    inst: {plus: ['oversight', 'constitution'], minus: ['rim', 'representation']},
    rimward: {plus: ['rim', 'representation', 'slavery', 'xenos'], minus: []},
    pacifist: {plus: ['peace'], minus: ['army', 'command']},
    hawk: {plus: ['army', 'command'], minus: ['peace']}
  };
  SW.PROGRAMME_TEXT = {
    inst: 'oversight and the constitution first, with the Rim to wait its turn',
    rimward: 'the Rim first, its relief and its seats above everything',
    pacifist: 'peace first, and no more money for the war',
    hawk: 'a Republic able to defend itself, under the Senate'
  };
  SW.CAUCUS_NONAFF = 8;
  // the factions as running text names them
  SW.FACTION_LABEL = {inst: 'Institutionalists', rimward: 'Rimward faction', pacifist: 'Pacifists', hawk: 'Hawks'};
  SW.factionActive = function (Q, f) { return !Q[SW.SPLIT_FLAG[f]] || (f === 'rimward' && Q.farr_returned); };
  SW.factionSpan = function (f, text) {
    return '<span class="wing" style="--wi:' + SW.FACTION_INK[f] + ';--wl:' + SW.FACTION_LIT[f] + '">' + (text || SW.FACTION_LABEL[f]) + '</span>';
  };
  // delegate shares: each faction's strength, plus a few delegates loyal to no faction
  SW.caucusShares = function (Q) {
    var fs = SW.FACTIONS.filter(function (f) { return SW.factionActive(Q, f); }), tot = 0, sh = {}, i;
    for (i = 0; i < fs.length; i++) tot += Math.max(1, Q[fs[i] + '_strength'] || 0);
    for (i = 0; i < fs.length; i++) sh[fs[i]] = (100 - SW.CAUCUS_NONAFF) * Math.max(1, Q[fs[i] + '_strength'] || 0) / (tot || 1);
    return sh;
  };
  SW.rcLead = function (Q) { return Q.rc_lead && SW.factionActive(Q, Q.rc_lead) ? Q.rc_lead : ''; };
  // the Caucus's own regional pull: each faction draws the Caucus toward its home regions, the leading faction most
  SW.rcPull = function (Q) {
    var f = {}, sh = SW.caucusShares(Q), lead = SW.rcLead(Q), r, i;
    for (i = 0; i < SW.REGIONS.length; i++) f[SW.REGIONS[i]] = 1;
    for (var g in sh) {
      var h = SW.FACTION_HOME[g] || {}, s = sh[g] / 100 * (g === lead ? 2 : 1) * 0.5;
      for (r in h) if (f[r] !== undefined) f[r] += SW.WING_PULL * s * h[r];
    }
    var num = 0, den = 0;
    for (i = 0; i < SW.REGIONS.length; i++) {
      r = SW.REGIONS[i];
      var v = (Q[r] > 0 ? Q[r] : 0) * (Q[r + '_rc'] > 0 ? Q[r + '_rc'] : 0);
      num += v * f[r]; den += v;
    }
    if (num > 0 && den > 0) for (r in f) f[r] *= den / num;
    return f;
  };
  // the programme's weight on a Caucus bill
  SW.programmeBonus = function (Q, topics) {
    var P = SW.PROGRAMME[SW.rcLead(Q)];
    if (!P || !topics.length) return 0;
    var bare = topics.map(function (t) { return t.charAt(0) === '-' ? '' : t; });
    if (bare.some(function (t) { return P.plus.indexOf(t) >= 0; })) return 4;
    if (bare.some(function (t) { return P.minus.indexOf(t) >= 0; })) return -4;
    return 0;
  };
  // when the Caucus's congress meets: after each Senate election, or early when the leading faction is in revolt or outgrown
  SW.caucusCongressCheck = function (Q) {
    Q.rc_congress_ready = 0;
    // a faction's pending event lapses if it no longer leads
    if (Q.lead_event_ready && Q.lead_event_ready.indexOf(SW.rcLead(Q) + '_') !== 0) Q.lead_event_ready = '';
    if (Q.road_event_ready && Q.road_event_ready.indexOf(SW.rcLead(Q) + '_') !== 0) Q.road_event_ready = '';
    if (Q.finale || Q.game_ending || !(Q.months_per_turn > 0) || Q.time < 2) return;
    var lead = SW.rcLead(Q), sh = SW.caucusShares(Q), why = '', fs = Object.keys(sh);
    var inOffice = SW.chairInOffice(Q);
    Q.chair_revolt_ready = 0;
    // with every faction gone there is nothing to choose; with one left, it leads
    if (!fs.length) return;
    if (fs.length === 1) { if (Q.rc_lead !== fs[0]) { Q.rc_lead = fs[0]; Q.rc_chair = Q[fs[0] + '_leader'] || ''; } return; }
    if (!lead) why = 'none';
    else if ((Q.elections_held || 0) > (Q.rc_congress_elections || 0)) { if (inOffice) Q.rc_congress_elections = Q.elections_held || 0; else why = 'election'; }
    else if (Q.date >= (Q.rc_congress_hold || -99)) {
      var margin = SW.isUnifier(Q, Q.rc_chair_id) ? 15 : 10;
      if (!inOffice) for (var f in sh) if (f !== lead && sh[f] >= (sh[lead] || 0) + margin) why = 'outgrown';
      // one of our wings on the brink forces a congress, or, while our Chancellor sits, confronts the Chancellor
      var rv = SW.caucusRevolt(Q);
      if (rv && inOffice) { Q.chair_revolt_ready = 1; Q.chair_revolt_f = rv; }
      else if (rv) { why = 'revolt'; Q.rcg_revolt_f = rv; }
    }
    if (why && !(Q.congress_timer > 0) && !Q.congress_go) { Q.rc_congress_ready = 1; Q.rc_congress_why = why; }
  };
  // our Chancellor chairs the Caucus: no congress can replace them while they sit
  SW.chairInOffice = function (Q) { return !!(Q.rc_chancellor && Q.rc_chancellor_id && Q.rc_chancellor_id === Q.rc_chair_id); };
  SW.chairRevoltOpen = function (Q) {
    var cw = (SW.LEADERS[Q.rc_chancellor_id] || {}).group || SW.rcLead(Q);
    // the wing in revolt: the one on the brink, or else our angriest other wing
    if (SW.FACTIONS.indexOf(Q.chair_revolt_f) < 0) {
      var act = SW.FACTIONS.filter(function (x) { return SW.factionActive(Q, x); });
      Q.chair_revolt_f = SW.caucusRevolt(Q) || act.filter(function (x) { return x !== cw; }).sort(function (x, y) { return (Q['rad_' + y] || 0) - (Q['rad_' + x] || 0); })[0] || act[0] || 'inst';
    }
    var f = Q.chair_revolt_f;
    Q.chair_revolt_ready = 0;
    Q.crv_name = SW.factionSpan(f); Q.crv_label = SW.FACTION_LABEL[f]; Q.crv_own = f === cw ? 1 : 0;
    Q.crv_have = f === 'rimward' ? 'has' : 'have'; Q.crv_leader = Q[f + '_leader'] || 'Their leader';
    var g = SW.caucusGrievance(Q, f);
    Q.crv_grv = g ? ' ' + g : '';
    // the delegates' count if the Chancellor puts the chair to a vote
    var sh = SW.caucusShares(Q), base;
    if (Q.crv_own) base = 62 - Math.max(0, (Q['rad_' + f] || 0) - 80) * 0.8;
    else {
      var tA = (sh[cw] || 0) + SW.CAUCUS_NONAFF, tB = sh[f] || 0;
      for (var w in sh) if (w !== cw && w !== f) {
        if (SW.ideoDistance(SW.FACTION_IDEO[w], SW.FACTION_IDEO[cw]) <= SW.ideoDistance(SW.FACTION_IDEO[w], SW.FACTION_IDEO[f])) tA += sh[w]; else tB += sh[w];
      }
      base = 100 * tA / ((tA + tB) || 1);
    }
    Q.crv_base = Math.round(base);
    Q.crv_odds = (base >= 58 ? 'The Chancellor should win, but' : (base <= 42 ? 'The count looks bad, and' : 'It is too close to call, and')) + ' a defeat would bring down the government.';
    Q.crv_how = ''; Q.crv_walk = 0;
  };
  // how: 'concede', 'vote' or 'ride'
  SW.chairRevoltResolve = function (Q, how) {
    var f = Q.chair_revolt_f, cw = (SW.LEADERS[Q.rc_chancellor_id] || {}).group || SW.rcLead(Q);
    Q.crv_how = how; Q.chair_revolts = (Q.chair_revolts || 0) + 1;
    Q.rc_congress_hold = Q.date + 12;
    if (how === 'concede') {
      Q.capital -= 2; Q['rad_' + f] = Math.max(0, (Q['rad_' + f] || 0) - 30);
      for (var i = 0; i < SW.FACTIONS.length; i++) { var o = SW.FACTIONS[i]; if (o !== f && SW.factionActive(Q, o)) SW.addCaucusRad(Q, o, 3, ''); }
    } else if (how === 'vote') {
      var pct = SW.clamp(Math.round(Q.crv_base + (SW.rnd() * 24 - 12)), 20, 80);
      if (pct === 50) pct = 51;
      Q.crv_for = pct; Q.crv_against = 100 - pct; Q.crv_won = pct > 50 ? 1 : 0;
      if (Q.crv_won) { Q['rad_' + f] = (Q['rad_' + f] || 0) * 0.6; SW.momentum(Q, 0.5, 'the Caucus\'s vote of confidence'); }
      else { Q.election_due = 1; Q.govt_fell_now = 1; Q.fall_reason = 'caucus'; SW.momentum(Q, -1, 'our own Chancellor\'s fall'); }
    } else {
      SW.addCaucusRad(Q, f, 4, '');
      if (!Q.crv_own) { SW.caucusWalkoutCheck(Q, cw, ''); if (Q.caucus_walkout_go) { Q.cw_revolt = 1; Q.crv_walk = 1; } }
    }
  };
  SW.prepareCaucusCongress = function (Q) {
    Q.congress_timer = 1;
    // each wing puts up its strongest figure
    for (var cf in SW.caucusShares(Q)) SW.caucusLeaderPick(Q, cf, 1);
    var sh = SW.caucusShares(Q), lead = SW.rcLead(Q), fs = Object.keys(sh), i;
    Q.rcg_why = Q.rc_congress_why || 'election';
    var rvf = Q.rcg_revolt_f || lead || 'inst', grv = SW.caucusGrievance(Q, rvf);
    Q.rcg_intro = {
      none: 'The Caucus has no leading faction, and its delegates gather in congress to choose one. The faction that carries the congress will take the party\'s chair, and its programme will be ours.',
      election: 'The election is over, and the Caucus\'s delegates gather in congress, as they do after every Senate election, to choose the faction that will lead the party. Its leader will take the chair, and its programme will be ours until the next congress.',
      revolt: 'The ' + SW.factionSpan(rvf) + (rvf === 'rimward' ? ' is' : ' are') + ' on the brink' + (grv ? ', ' + grv : '') + ', and ' + (rvf === 'rimward' ? 'has' : 'have') + ' forced an early congress. Their delegates arrive with a list of demands and a draft statement of resignation.',
      outgrown: 'The ' + SW.factionSpan(lead || 'inst') + ' no longer speak for most of the Caucus, and the delegates have called an early congress to say so.'
    }[Q.rcg_why] || ' ';
    // who is standing for each faction, and what they ask of the leadership (each pair of rivals named once)
    var rivalsSaid = {};
    var standing = fs.map(function (f) {
      var lid = Q[f + '_leader_id'], L = SW.LEADERS[lid] || {}, who = Q[f + '_leader'] || L.name, rid = SW.chairRival(Q, lid), rkey = [lid, rid].sort().join('|');
      if (!who) return '';
      var rline = SW.isUnifier(Q, lid) ? ' ' + who + ' has no rival in the Caucus.' : (rid && !rivalsSaid[rkey] ? ' ' + who + ' and ' + SW.LEADERS[rid].name + ' are rivals in the Caucus.' : '');
      if (rid) rivalsSaid[rkey] = 1;
      var one = f === 'rimward';
      return 'The ' + SW.factionSpan(f) + (f === lead ? (one ? ', which leads now,' : ', who lead now,') : '') + (one ? ' puts' : ' put') + ' up <b>' + who + '</b>' +
        (L.demand ? ' and ' + (one ? 'asks' : 'ask') + ' for ' + L.demand : '') + '.' + (L.pledge ? ' The pledge to the congress: ' + SW.CHAIR_PLEDGES[L.pledge].name + '.' : '') +
        rline;
    }).filter(function (x) { return x; });
    if (standing.length > 1 && Q.rcg_intro.trim()) Q.rcg_intro = '<p>' + Q.rcg_intro + '</p><p>' + standing.join(' ') + '</p>';
    Q.rcg_lead = lead || '';
    for (i = 0; i < 4; i++) {
      var f = fs[i];
      Q['rcg_c' + (i + 1)] = f ? 1 : 0; Q['rcg_c' + (i + 1) + '_f'] = f || ''; Q['rcg_c' + (i + 1) + '_name'] = f ? SW.FACTION_LABEL[f] : '';
      Q['rcg_c' + (i + 1) + '_cand'] = f ? (Q[f + '_leader'] || SW.FACTION_NAMES[f]) : '';
      var adv = '';
      if (f) for (var a in SW.ADVISOR_FACTION) if (Q['adv_' + a] && SW.ADVISOR_FACTION[a] === f) { adv = SW.ADVISOR_NAMES[a]; break; }
      Q['rcg_c' + (i + 1) + '_adv'] = adv;
    }
    Q.rcg_adv_ok = !(Q.advisor_action_timer > 0) ? 1 : 0;
    Q.rcg_can_pay = Q.capital >= 1 ? 1 : 0;
    Q.rcg_table = SW.caucusTable(Q, sh);
    Q.cg_chart = SW.caucusChart(Q, sh);
    Q.rcg_result = ' '; Q.rcg_round2 = ' '; Q.rcg_analysis = ' '; Q.rcg_box = ' '; Q.rcg_deadlock = 0; Q.rcg_effect = ' ';
  };
  SW.caucusTable = function (Q, sh) {
    var h = '<table class="congress"><tr><th>Faction</th><th>Candidate</th><th>Pledge</th><th>Delegates</th></tr>';
    for (var f in sh) {
      var L = SW.LEADERS[Q[f + '_leader_id']] || {};
      h += '<tr><td>' + SW.factionSpan(f, SW.FACTION_NAMES[f]) + '</td><td>' + (Q[f + '_leader'] || '') + '</td><td>' + (L.pledge ? SW.CHAIR_PLEDGES[L.pledge].name : '') + '</td><td>' + Math.round(sh[f]) + '%</td></tr>';
    }
    return h + '<tr><td class="nonaff">Non-affiliated</td><td></td><td></td><td>' + SW.CAUCUS_NONAFF + '%</td></tr></table>';
  };
  SW.caucusChart = function (Q, sh) {
    var data = [];
    for (var f in sh) { var n = Math.round(sh[f] * 2); if (n > 0) data.push({id: f, legend: SW.FACTION_NAMES[f], name: SW.FACTION_NAMES[f], seats: n, color: SW.FACTION_COLOR[f]}); }
    data.push({id: 'nonaff', legend: 'Non-affiliated', name: 'Non-affiliated', seats: SW.CAUCUS_NONAFF * 2, color: '#bdb6a8'});
    return data;
  };
  // how: '' (stay out), 'back' or 'adv' for slot n
  SW.resolveCaucusCongress = function (Q, how, n) {
    var sh = SW.caucusShares(Q), fs = Object.keys(sh), i, f;
    // every advisor's own faction rallies for its own
    for (var a in SW.ADVISOR_FACTION) if (Q['adv_' + a] && sh[SW.ADVISOR_FACTION[a]] !== undefined) sh[SW.ADVISOR_FACTION[a]] += 2;
    var backed = n ? Q['rcg_c' + n + '_f'] : '';
    if (how === 'back' && backed) { sh[backed] += 6; Q.capital -= 1; }
    // a rival left to stew: their wing gains ground
    Q.rcg_stew = '';
    for (var sf in sh) if (Q['rival_stew_' + sf]) { sh[sf] += 5; Q['rival_stew_' + sf] = 0; Q.rcg_stew = sf; }
    // a chair who kept their congress pledge for a year or more is rewarded by their wing
    Q.rcg_kept = 0;
    var kc = SW.LEADERS[Q.cp_by];
    if (SW.chairPledge(Q) && kc && sh[kc.group] !== undefined && Q.date - (Q.cp_since || 0) >= 12) { sh[kc.group] += 3; Q.rcg_kept = 1; Q.rcg_kept_who = kc.name; Q['rad_' + kc.group] = Math.max(0, (Q['rad_' + kc.group] || 0) - 6); }
    if (how === 'adv' && backed) { sh[backed] += 5; Q.advisor_action_timer = Math.max(Q.advisor_action_timer || 0, 3); }
    // a wing that has led for six years without winning the Chancellery wears out its welcome (less under a unifier)
    Q.rcg_tired = '';
    var tl = SW.rcLead(Q);
    if (tl && sh[tl] !== undefined && (Q.date || 0) - (Q.rc_lead_since || 0) >= 72) {
      var wear = SW.isUnifier(Q, Q.rc_chair_id) ? 1.5 : 3;
      for (f in sh) if (f !== tl) sh[f] += wear;
      Q.rcg_tired = tl;
    }
    var tot = 0; for (f in sh) tot += sh[f];
    for (f in sh) sh[f] = (100 - SW.CAUCUS_NONAFF) * sh[f] / tot;
    Q.rcg_table = SW.caucusTable(Q, sh);
    Q.cg_chart = SW.caucusChart(Q, sh);
    var order = fs.slice().sort(function (x, y) { return sh[y] - sh[x]; });
    // a wing with nobody to put up cannot carry the congress
    var led = order.filter(function (x) { return Q[x + '_leader_id']; });
    if (led.length) order = led.concat(order.filter(function (x) { return led.indexOf(x) < 0; }));
    var A = order[0], B = led.length > 1 ? order[1] : (led.length ? '' : order[1]), winner = A, allies = [];
    if (sh[A] > 50 || !B) {
      Q.rcg_deadlock = 0;
      Q.rcg_box = '<div class="cg-box ok">' + (Q[A + '_leader'] || SW.FACTION_NAMES[A]) + ' carries the first ballot.</div>';
      Q.rcg_analysis = sh[A] > 50 ? '<p>The ' + SW.factionSpan(A) + (A === 'rimward' ? ' holds' : ' hold') + ' a majority of the delegates on ' + (A === 'rimward' ? 'its' : 'their') + ' own, and the count is over before the hall has filled.</p>' :
        '<p>No other faction has anyone left to put up, and the count is a formality.</p>';
    } else {
      Q.rcg_deadlock = 1;
      Q.rcg_box = '<div class="cg-box">No faction carries the first ballot.</div>';
      var tA = sh[A], tB = sh[B], side = {};
      // every other wing sides with the nearer of the two; a wing angry with the leadership leans to the challenger
      var lean = function (g, x) { return SW.ideoDistance(SW.FACTION_IDEO[g], SW.FACTION_IDEO[x]) + (x === Q.rc_lead ? 0.3 * SW.clamp(Q['rad_' + g] || 0, 0, 100) / 100 : 0); };
      for (i = 2; i < order.length; i++) {
        f = order[i];
        side[f] = lean(f, A) <= lean(f, B) ? A : B;
        if (side[f] === A) tA += sh[f]; else tB += sh[f];
      }
      // the uncommitted follow the larger of the two, or the faction that led before when it is close
      var na = (Q.rc_lead === B && sh[A] - sh[B] < 3) ? B : A;
      if (na === A) tA += SW.CAUCUS_NONAFF; else tB += SW.CAUCUS_NONAFF;
      winner = tA >= tB ? A : B;
      for (f in side) if (side[f] === winner) allies.push(f);
      Q.rcg_analysis = '<p>The ' + SW.factionSpan(A) + (A === 'rimward' ? ' is' : ' are') + ' the largest faction and well short of a majority, and the ' + SW.factionSpan(B) + (A === 'rimward' ? ' will not serve under it' : ' will not serve under them') + ' without a fight. No faction can carry the congress alone, so the delegates go into the side rooms to bargain.</p>';
      Q.rcg_round2 = '<p>The first ballot ended without a winner, and the second is called for the evening session.</p><hr class="cg-rule"><p>' +
        (allies.length ? 'The ' + SW.factionSpan(winner) + ' won over the ' + allies.map(function (x) { return SW.factionSpan(x); }).join(' and the ') + ', and with them the congress.' :
          'The ' + SW.factionSpan(winner) + ' held ' + (winner === 'rimward' ? 'its' : 'their') + ' own delegates and won over the uncommitted.') + '</p>';
    }
    SW.caucusCongressApply(Q, winner, backed);
  };
  SW.caucusCongressApply = function (Q, winner, backed) {
    winner = SW.historyFix(Q, 'rc_lead', winner);
    var was = Q.rc_lead;
    Q.rc_lead = winner; Q.rc_lead_name = SW.FACTION_NAMES[winner];
    if (winner !== was) Q.lead_event_ready = '';
    Q.rc_chair = Q[winner + '_leader'] || ''; Q.rc_lead_programme = SW.PROGRAMME_TEXT[winner];
    Q['rad_' + winner] = (Q['rad_' + winner] || 0) / 2;
    // the faction furthest from the winner's ideology resents it
    var far = '', fd = -1;
    for (var f in SW.FACTION_IDEO) if (f !== winner && SW.factionActive(Q, f)) { var d = SW.ideoDistance(SW.FACTION_IDEO[f], SW.FACTION_IDEO[winner]); if (d > fd) { fd = d; far = f; } }
    if (far) SW.addCaucusRad(Q, far, 5, '');
    Q.rc_congress_elections = Q.elections_held || 0;
    Q.rc_congress_hold = Q.date + 12;
    Q.rc_congresses = (Q.rc_congresses || 0) + 1;
    Q.rcg_changed = winner !== was ? 1 : 0;
    Q.rcg_far = far ? SW.FACTION_NAMES[far] : '';
    var w1 = winner === 'rimward';
    Q.rcg_result = (Q.rcg_changed ? 'The ' + SW.factionSpan(winner) + (w1 ? ' now leads' : ' now lead') + ' the Caucus, and ' + (Q.rc_chair || 'its leader') + ' takes the party\'s chair.' :
      'The ' + SW.factionSpan(winner) + (w1 ? ' keeps' : ' keep') + ' the lead of the Caucus, with ' + (Q.rc_chair || 'its leader') + ' in the chair.') +
      ' Our programme is now ' + SW.PROGRAMME_TEXT[winner] + '.' + (backed && backed !== winner ? ' The faction we backed lost, and will remember that we backed it.' : '');
    if (Q.rcg_tired) Q.rcg_result += ' After so long under the ' + SW.factionSpan(Q.rcg_tired) + ', many delegates voted for a change' + (Q.rcg_tired === winner ? ', but not enough of them.' : '.');
    if (Q.rcg_changed) { var rp = SW.applyRipples(Q, winner); if (rp) Q.rcg_result += ' ' + rp; }
    if (Q.rcg_kept) Q.rcg_result += ' ' + Q.rcg_kept_who + ' kept the pledge made at the last congress, and the delegates remembered it.';
    SW.syncChair(Q); SW.renewChairPledge(Q);
    if (Q.cp_name) Q.rcg_result += ' The chair pledges ' + Q.cp_name + '.';
    Q.rcg_effect = far ? 'The ' + SW.FACTION_LABEL[far] + ' resent' + (far === 'rimward' ? 's' : '') + ' the result, and ' + (far === 'rimward' ? 'its' : 'their') + ' delegates leave the hall before the closing speech.' : ' ';
    if (backed && backed !== winner) SW.addCaucusRad(Q, backed, 3, '');
    SW.caucusWalkoutCheck(Q, winner, backed);
  };
  // ------------------------------------------------------------------ our wings: radicalism, growth, leaders and walkouts
  // Our four wings work like every other bloc's: delegates that grow with what we do, a leader chosen at the congress,
  // and radicalism that the galaxy, our own bills and our partners feed, and that can drive a defeated wing out.
  // what each wing believes, for radicalism (the congress's distances use SW.FACTION_IDEO)
  SW.CAUCUS_VIEWS = {
    inst: {oversight: 0.25, constitution: 0.2, corruption: 0.2, powers: -0.2, representation: -0.1},
    rimward: {rim: 0.35, representation: 0.3, slavery: 0.3, xenos: 0.3, regulate: 0.15, trade_tax: 0.1},
    pacifist: {peace: 0.35, army: -0.25, command: -0.1, powers: -0.15},
    hawk: {army: 0.35, command: 0.2, peace: -0.25, powers: 0.05}
  };
  // partners a wing will not govern beside
  SW.CAUCUS_REJECTS = {inst: ['pal'], rimward: ['pal', 'guild'], pacifist: ['sec'], hawk: ['rim']};
  // what the galaxy does to them, in words (for the Senate tab, the cards and the walkout)
  SW.CAUCUS_WHY = {
    fear: 'fear in the streets', losing: 'a war being lost', weariness: 'a war without end', powers: 'the Chancellor\'s emergency powers',
    hardship: 'the Rim\'s hardship', pledge: 'a broken pledge to the congress', rival: 'a feud with the chair', guildfeud: 'the Trade Federation\'s hold on Rodia', secession: 'the Rim worlds lost to secession', corruption: 'a corrupt Senate', scandal: 'scandal in our own ranks'
  };
  SW.addCaucusRad = function (Q, f, gain, why) {
    if (SW.FACTIONS.indexOf(f) < 0 || !gain) return;
    Q['rad_' + f] = SW.clamp((Q['rad_' + f] || 0) + gain, 0, 100);
    if (gain > 0 && why && Q['rad_why_' + f] !== why) { Q['rad_why2_' + f] = Q['rad_why_' + f] || ''; Q['rad_why_' + f] = why; }
  };
  // the Caucus backs these topics (its own bill): the wings that oppose them grow radical
  SW.radicaliseCaucus = function (Q, topics, strength) {
    if (!topics || !topics.length || Q.finale || Q.game_ending) return;
    for (var i = 0; i < SW.FACTIONS.length; i++) {
      var f = SW.FACTIONS[i], V = SW.CAUCUS_VIEWS[f] || {}, o = 0, worst = '', wv = 0;
      if (!SW.factionActive(Q, f)) continue;
      for (var t = 0; t < topics.length; t++) {
        var tp = topics[t], sg = 1;
        if (!tp) continue;
        if (tp.charAt(0) === '-') { sg = -1; tp = tp.slice(1); }
        var v = sg * (V[tp] || 0);
        o += v;
        if (v < wv && SW.topicPhrase(topics[t])) { wv = v; worst = topics[t]; }
      }
      if (o <= -0.1) SW.addCaucusRad(Q, f, Math.min(12, 50 * -o * strength), worst);
    }
  };
  // what a wing holds against us, after "furious": "over a war being lost, and that the Caucus has backed peace talks"
  SW.caucusGrievance = function (Q, f) {
    var whys = [Q['rad_why_' + f], Q['rad_why2_' + f]].filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    var over = [], backs = [], gov = [];
    for (var i = 0; i < whys.length; i++) {
      var w = whys[i];
      if (SW.CAUCUS_WHY[w]) over.push(SW.CAUCUS_WHY[w]);
      else if (w.indexOf('gov:') === 0) gov.push(w.slice(4) === 'rc' ? 'the Ruusan Caucus' : 'the ' + SW.name(Q, w.slice(4)));
      else if (SW.topicPhrase(w)) backs.push(SW.topicPhrase(w));
    }
    var c = [];
    if (over.length) c.push('over ' + over.join(' and '));
    var did = [];
    if (backs.length) did.push('backed ' + backs.join(' and '));
    if (gov.length) did.push('gone into government beside ' + gov.join(' and '));
    if (did.length) c.push('that the Caucus has ' + did.join(' and '));
    return c.join(', and ');
  };
  // each quarter: radicalism fades; the galaxy, and partners they reject, feed it
  SW.caucusRadTick = function (Q, rf) {
    var gov = Q.govt_blocs || [], fd = Math.pow(SW.RAD_DECAY || 0.92, rf), live = !Q.finale && !Q.game_ending && !Q.sidious_defeated;
    var ws = Q.war && SW.warScore ? SW.warScore(Q) : 0;
    var push = {
      hawk: [['fear', Math.max(0, (Q.fear || 0) - 45) / 10], ['losing', Q.war ? (ws < 0 ? 1.5 : 0) + (ws <= -2 ? 1.5 : 0) : 0]],
      pacifist: [['weariness', Math.max(0, (Q.war_weariness || 0) - 30) / 10], ['powers', 0.4 * Math.min(8, Q.emergency_powers || 0)]],
      rimward: [['hardship', Math.max(0, (Q.rim_hardship || 0) - 45) / 12], ['secession', 1.5 * ((Q.outer_seceded || 0) + (Q.midrim_seceded || 0))]],
      inst: [['corruption', Math.max(0, (Q.corruption || 0) - 60) / 8], ['scandal', Q.scandal_ours_until > Q.date ? 2 : 0]]
    };
    for (var i = 0; i < SW.FACTIONS.length; i++) {
      var f = SW.FACTIONS[i];
      if (!SW.factionActive(Q, f)) { Q['rad_' + f] = 0; continue; }
      Q['rad_' + f] = (Q['rad_' + f] || 0) * fd;
      if (Q['rad_' + f] < 0.5) Q['rad_' + f] = 0;
      if (!live || !(Q.months_per_turn > 0)) continue;
      var P = push[f].slice().sort(function (a, b) { return b[1] - a[1]; });
      for (var k = 0; k < P.length; k++) if (P[k][1] > 0.05) SW.addCaucusRad(Q, f, P[k][1] * rf, P[k][1] >= 1 ? P[k][0] : '');
      if (Q.rc_in_govt) {
        var rej = (SW.CAUCUS_REJECTS[f] || []).filter(function (x) { return gov.indexOf(x) >= 0; });
        if (rej.length) SW.addCaucusRad(Q, f, 2 * rf, 'gov:' + rej[0]);
      }
    }
    SW.normCaucus(Q);
  };
  // a wing on the brink forces a congress: the most radical one, out of the lead or in it
  SW.caucusRevolt = function (Q) {
    var best = '', br = 79.999;
    for (var i = 0; i < SW.FACTIONS.length; i++) { var f = SW.FACTIONS[i]; if (SW.factionActive(Q, f) && (Q['rad_' + f] || 0) > br) { br = Q['rad_' + f]; best = f; } }
    return best;
  };
  // each wing puts up its strongest figure. The sitting leader keeps a small edge, which wears off after eight years;
  // a senator we keep close as an advisor (or, less, as a minister) gains ground. At a congress (noisy) the delegates'
  // mood adds a little chance.
  SW.caucusLeaderPick = function (Q, f, noisy) {
    var pool = SW.leaderPool(Q, f), inc = Q[f + '_leader_id'], best = pool.indexOf(inc) >= 0 ? inc : (pool[0] || ''), bs = -99;
    for (var i = 0; i < pool.length; i++) {
      var id = pool[i], L = SW.LEADERS[id], r = 0.3;
      try { r = L.rise ? L.rise(Q) : 0.3; } catch (e) { r = 0.3; }
      if (id === inc) r += (Q.date || 0) - (Q[f + '_leader_since'] || 0) >= 96 ? -0.02 : 0.08;
      if (Q['adv_' + id]) r += 0.25;
      else if (SW.rivalSeated(Q, id)) r += 0.12;
      if (Q['cp_broken_' + id] > Q.date) r -= 1;
      if (noisy) r += 0.12 * SW.rnd();
      if (r > bs) { bs = r; best = id; }
    }
    if (best && best !== Q[f + '_leader_id']) SW.setLeader(Q, f, best);
    return best;
  };
  // after our congress: a defeated wing, large, far from the winner and angry, may walk out
  SW.caucusWalkoutCheck = function (Q, winner, backed) {
    Q.caucus_walkout = ''; Q.caucus_walkout_go = 0; Q.cw_revolt = 0;
    if (Q.finale || Q.game_ending || SW.off('splits')) return '';
    var sh = SW.caucusShares(Q), gov = Q.govt_blocs || [], pick = '', pa = 0;
    for (var f in sh) {
      if (f === winner) continue;
      var rt = SW.radTier ? (Q['rad_' + f] >= 80 ? 3 : Q['rad_' + f] >= 65 ? 2 : Q['rad_' + f] >= 35 ? 1 : 0) : 0;
      // only a wing that has turned radical walks out of our own congress
      if (rt < 1 || sh[f] < (rt >= 2 ? 12 : 20)) continue;
      var d = SW.ideoDistance(SW.FACTION_IDEO[f], SW.FACTION_IDEO[winner]);
      if (d < (rt >= 1 ? 0.1 : 0.2)) continue;
      var a = 1 + (Q.rc_in_govt && (SW.CAUCUS_REJECTS[f] || []).some(function (x) { return gov.indexOf(x) >= 0; }) ? 1 : 0) + (backed && backed === winner ? 1 : 0) +
        (d >= 0.35 ? 1 : 0) + (rt >= 1 ? 1 : 0) + (rt >= 2 ? 1 : 0);
      if (a < 2) continue;
      var chance = Math.min(0.95, 0.45 + 0.15 * (a - 2) + 0.1 * rt) * (f === 'inst' ? 0.3 : 1);
      if (SW.rnd() < chance && a > pa) { pa = a; pick = f; }
    }
    if (!pick) return '';
    Q.caucus_walkout = pick; Q.caucus_walkout_go = 1;
    Q.cw_winner = SW.FACTION_LABEL[winner]; Q.cw_grievance = SW.caucusGrievance(Q, pick) || ' ';
    return pick;
  };

  // our wings grow with what we do: a natural size, and what has lately happened to them
  SW.CAUCUS_BASE = {inst: 40, rimward: 25, pacifist: 20, hawk: 15};
  SW.CAUCUS_GROW = {
    hawk: function (Q) {
      return 0.1 * Math.min(6, Q.mil_invest || 0) + 0.2 * on(Q.chair_security === 'rc') + 0.1 * Math.min(4, Q.rc_powers_votes || 0) + 0.45 * on(Q.war) +
        0.007 * Math.max(0, (Q.fear || 0) - 45) + 0.02 * Math.min(5, Q.pirate_raids || 0) + 0.25 * on(Q.war && (Q.war_balance || 0) < 0);
    },
    pacifist: function (Q) {
      return 0.15 * on((Q.jedi_relation || 0) >= 60) + 0.1 * on((Q.jedi_relation || 0) >= 75) + 0.06 * Math.min(4, Q.peace_talks || 0) +
        0.1 * on(Q.dooku_contact || Q.chan_ceasefire) + 0.04 * Math.min(5, Q.mil_cuts || 0) + 0.45 * on(Q.war);
    },
    rimward: function (Q) { return 0.08 * Math.min(10, Q.rim_card_acts || 0) + 0.15 * on(Q.rim_relief_act) + 0.15 * on(Q.slavery_abolished) + 0.25 * on(Q.rim_enfranchised) + 0.2 * on(Q.sentience_rights); },
    inst: function (Q) {
      return 0.06 * (on(Q.anti_corruption) + on(Q.integrity_office) + on(Q.senators_expelled) + on(Q.intel_oversight)) + 0.025 * Math.min(8, Q.emergency_powers || 0) +
        0.06 * (on(Q.emergency_sunset) + on(Q.term_limits_protected) + on(Q.constructive_vonc) + on(Q.independent_speaker) + on(Q.powers_review));
    }
  };
  // the moments that lift a wing at once (each counted once, as it happens)
  SW.CAUCUS_MOMENTS = [
    ['war', ['hawk', 6], ['pacifist', 6]], ['rim_enfranchised', ['rimward', 8]], ['sentience_rights', ['rimward', 8]], ['rim_relief_act', ['rimward', 4]], ['slavery_abolished', ['rimward', 4]],
    ['anti_corruption', ['inst', 3]], ['integrity_office', ['inst', 3]], ['senators_expelled', ['inst', 3]], ['intel_oversight', ['inst', 3]],
    ['emergency_sunset', ['inst', 3]], ['term_limits_protected', ['inst', 3]], ['constructive_vonc', ['inst', 3]], ['independent_speaker', ['inst', 3]], ['powers_review', ['inst', 3]]
  ];
  // meeting a wing's cause calms it, once, as it happens
  SW.CAUCUS_CALM = {rim_relief_act: ['rimward', 10], slavery_abolished: ['rimward', 10], rim_enfranchised: ['rimward', 10], sentience_rights: ['rimward', 10]};
  // Our Chancellor forced from office mid-term (not by our own withdrawal, nor by losing an election) costs their wing
  // a third of its strength. The loss lingers in the wing's target and fades by a tenth a quarter.
  SW.OUSTER_REASONS = ['collapse', 'budget', 'bureaucrats', 'confidence', 'vonc', 'caucus'];
  SW.ousterPenalty = function (Q) {
    Q.el_ousted = 0; Q.el_ousted_text = ' ';
    if (!Q.govt_fell_now || Q.chancellor_bloc !== 'rc' || SW.OUSTER_REASONS.indexOf(Q.fall_reason) < 0) return 0;
    var id = Q.rc_chancellor_id, L = SW.LEADERS[id], f = L && SW.FACTIONS.indexOf(L.group) >= 0 ? L.group : SW.rcLead(Q);
    if (!f || !SW.factionActive(Q, f)) return 0;
    var cut = (Q[f + '_strength'] || 0) / 3, others = SW.FACTIONS.filter(function (o) { return o !== f && SW.factionActive(Q, o); }), sum = 0, j;
    for (j = 0; j < others.length; j++) sum += Q[others[j] + '_strength'] || 0;
    Q[f + '_strength'] -= cut;
    // the delegates go to our other wings, in proportion to their size
    for (j = 0; j < others.length; j++) Q[others[j] + '_strength'] = (Q[others[j] + '_strength'] || 0) + (sum > 0 ? cut * (Q[others[j] + '_strength'] || 0) / sum : cut / others.length);
    Q['ousted_' + f] = (Q['ousted_' + f] || 0) + cut;
    SW.normCaucus(Q);
    // the drop is the ouster's alone: the quarterly tick must not count it again as a push
    for (var i = 0; i < SW.FACTIONS.length; i++) Q['cstr_prev_' + SW.FACTIONS[i]] = Q[SW.FACTIONS[i] + '_strength'];
    Q.ousters = (Q.ousters || 0) + 1;
    if (id) Q['ousted_n_' + id] = (Q['ousted_n_' + id] || 0) + 1;
    var one = f === 'rimward';
    Q.el_ousted = 1; Q.el_ousted_f = f;
    Q.el_ousted_text = 'The fall of ' + (L ? L.name : 'our Chancellor') + ' costs our ' + SW.factionSpan(f) + ' dearly. A third of ' + (one ? 'its' : 'their') +
      ' delegates in the Caucus drift to our other wings, and they will be slow to return.';
    return cut;
  };
  SW.caucusPush = function (Q, f, d) { if (SW.FACTIONS.indexOf(f) >= 0 && d) Q['cpush_' + f] = (Q['cpush_' + f] || 0) + d; };
  SW.caucusTargets = function (Q) {
    var raw = {}, sum = 0, t = {}, f;
    for (var i = 0; i < SW.FACTIONS.length; i++) {
      f = SW.FACTIONS[i];
      if (!SW.factionActive(Q, f)) continue;
      var g = 0;
      try { g = SW.CAUCUS_GROW[f](Q); } catch (e) { g = 0; }
      raw[f] = SW.CAUCUS_BASE[f] * Math.exp(2.5 * SW.clamp(isFinite(g) ? g : 0, -0.45, 1.4)); sum += raw[f];
    }
    var room = 0;
    for (f in raw) room += Q[f + '_strength'] || 0;
    for (f in raw) t[f] = room * raw[f] / (sum || 1);
    for (f in t) if (Q['cpush_' + f]) t[f] = Math.max(0.5, t[f] + Q['cpush_' + f]);
    for (f in t) if (Q['ousted_' + f]) t[f] = Math.max(0.5, t[f] - Q['ousted_' + f]);
    // a storyline that built a wing up leaves it a little larger for good
    for (f in t) if (Q['lsg_' + f]) t[f] = Math.max(0.5, t[f] + Q['lsg_' + f]);
    return t;
  };
  // each quarter: changes our cards made become lingering pushes; moments push; strengths drift a fifth of the way
  SW.caucusWingTick = function (Q, rf) {
    var f, i;
    for (i = 0; i < SW.FACTIONS.length; i++) {
      f = SW.FACTIONS[i];
      var prev = Q['cstr_prev_' + f];
      if (typeof prev === 'number' && isFinite(prev) && prev >= 0 && Math.abs((Q[f + '_strength'] || 0) - prev) > 0.05) SW.caucusPush(Q, f, (Q[f + '_strength'] || 0) - prev);
    }
    for (i = 0; i < SW.CAUCUS_MOMENTS.length; i++) {
      var M = SW.CAUCUS_MOMENTS[i], k = M[0];
      if (Q[k] && !Q['cmom_' + k]) {
        Q['cmom_' + k] = 1; for (var j = 1; j < M.length; j++) SW.caucusPush(Q, M[j][0], M[j][1]);
        var C = SW.CAUCUS_CALM[k]; if (C) Q['rad_' + C[0]] = Math.max(0, (Q['rad_' + C[0]] || 0) - C[1]);
      }
      else if (!Q[k] && Q['cmom_' + k]) Q['cmom_' + k] = 0;
    }
    // peace talks that open lift the Pacifists; each vote for emergency powers lifts the Hawks
    if ((Q.peace_talks || 0) > (Q.cmom_talks || 0)) { SW.caucusPush(Q, 'pacifist', 3 * Math.min(2, Q.peace_talks - (Q.cmom_talks || 0))); }
    Q.cmom_talks = Math.max(Q.cmom_talks || 0, Q.peace_talks || 0);
    if ((Q.rc_powers_votes || 0) > (Q.cmom_powers || 0)) { SW.caucusPush(Q, 'hawk', 4 * (Q.rc_powers_votes - (Q.cmom_powers || 0))); Q.cmom_powers = Q.rc_powers_votes; }
    if (Q.months_per_turn > 0 && !Q.finale) {
      var t = SW.caucusTargets(Q), kk = Math.min(1, 0.2 * rf);
      for (f in t) Q[f + '_strength'] = (Q[f + '_strength'] || 0) + (t[f] - (Q[f + '_strength'] || 0)) * kk;
    }
    for (i = 0; i < SW.FACTIONS.length; i++) {
      f = SW.FACTIONS[i];
      var v = Q['cpush_' + f];
      if (v) Q['cpush_' + f] = Math.abs(v) < 0.2 ? 0 : v * Math.pow(0.8, rf);
      var ov = Q['ousted_' + f];
      if (ov) Q['ousted_' + f] = ov < 0.2 ? 0 : ov * Math.pow(0.9, rf);
    }
    SW.rivalTick(Q, rf);
    SW.storyQuarter(Q, rf);
    SW.normCaucus(Q);
    for (i = 0; i < SW.FACTIONS.length; i++) Q['cstr_prev_' + SW.FACTIONS[i]] = Q[SW.FACTIONS[i] + '_strength'];
  };

  // ------------------------------------------------------------------ our wings' roads to victory
  // While a wing leads the Caucus, its own card offers a road of three steps to a victory no other route gives.
  SW.ROADS = {
    inst: {name: 'The Constitutional Convention', ending: 'second_reformation'},
    rimward: {name: 'Bring the Rim Home', ending: 'republic_whole'},
    pacifist: {name: 'Stand Down the Armies', ending: 'long_peace'},
    hawk: {name: 'The Senate\'s Sword', ending: 'senate_sword'}
  };
  // The paths to victory. Stopping the Sith Lord saves the Republic only when one of them has been carried through:
  // a wing's road to its third step, or charges against him that stick in the Senate. Without one, his fall leaves the
  // Republic as it was (SW.routeEnding).
  SW.PATHS = {
    inst: {name: 'The Constitutional Convention', done: function (Q) { return !!Q.charter_ratified; }},
    rimward: {name: 'Bring the Rim Home', done: function (Q) { return (Q.road_rimward || 0) >= 3; }},
    pacifist: {name: 'Stand Down the Armies', done: function (Q) { return (Q.road_pacifist || 0) >= 3; }},
    hawk: {name: 'The Senate\'s Sword', done: function (Q) { return (Q.road_hawk || 0) >= 3; }},
    unmask: {name: 'Charges before the Senate', done: function (Q) { return !!Q.charges_ok; }}
  };
  // what the finale's verdicts say when none was carried through
  SW.PATH_MISSING = 'the Caucus had finished neither a wing\'s road nor a case against him, and the Senate had nothing of ours to rally to';
  // the first path carried through, or ''
  SW.pathDone = function (Q) {
    for (var p in SW.PATHS) if (SW.PATHS[p].done(Q)) return p;
    return '';
  };
  SW.roadWord = function (Q, f) {
    var n = Q['road_' + f] || 0;
    return n ? SW.ROADS[f].name + (n >= 3 ? ', complete' : ', ' + n + ' of 3') : '';
  };
  // the reforms a Convention can build on
  SW.INST_REFORMS = ['anti_corruption', 'integrity_office', 'senators_expelled', 'intel_oversight', 'emergency_sunset', 'term_limits_protected', 'constructive_vonc', 'independent_speaker', 'powers_review'];
  SW.instReforms = function (Q) { var n = 0; for (var i = 0; i < SW.INST_REFORMS.length; i++) if (Q[SW.INST_REFORMS[i]]) n++; return n; };
  SW.roadVote = function (Q, label, base, topics, need) {
    var v = SW.vote(Q, SW.stance(Q, base, true), 1, topics);
    Q.vote_html = SW.voteBanner(label, v, need || 50);
    return v >= (need || 50);
  };
  // The road the Caucus is on: the wing whose platform we adopted, or, before any platform, the wing that leads.
  SW.PLATFORM_WING = {clean: 'inst', rim: 'rimward', peace: 'pacifist', defence: 'hawk'};
  SW.roadWing = function (Q) {
    var p = SW.PLATFORM_WING[Q.platform];
    return p && SW.factionActive(Q, p) ? p : SW.rcLead(Q);
  };
  // Each step needs seasons of the wing's own groundwork first (SW.roadGroundwork): three before the first step, four before
  // the second and five before the last. Where a step's own condition is missing, two more seasons stand in for it, at the
  // steps listed in ROAD_STAND_IN. A turn the wing is ready to move and we leave it waiting costs a season laid
  // (SW.roadNeglect), and the groundwork for a road we leave is lost.
  SW.ROAD_SEASONS = [3, 4, 5];
  SW.ROAD_STAND_IN = {inst: [1], rimward: [2, 3], pacifist: [2, 3], hawk: []};
  SW.ROAD_STAND_IN_SEASONS = 2;
  SW.seasonsWord = function (n) {
    var w = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][Math.max(0, Math.min(9, n))];
    return w + ' more season' + (n === 1 ? '' : 's');
  };
  SW.roadConditions = function (Q) {
    var laid = function (f) { return Q['road_gw_' + f] || 0; };
    var base = function (f) { return SW.ROAD_SEASONS[Math.min(2, Q['road_' + f] || 0)]; };
    var sub = function (f, step) { return (Q['road_' + f] || 0) === step - 1 && laid(f) >= base(f) + SW.ROAD_STAND_IN_SEASONS; };
    Q.road_inst_ok = (SW.instReforms(Q) >= 2 || sub('inst', 1)) ? 1 : 0;
    Q.road_rim_charter_ok = (Q.rim_enfranchised || Q.rim_relief_act || sub('rimward', 2)) ? 1 : 0;
    Q.road_rim_home_ok = (Q.rim_charter && (Q.slavery_abolished || sub('rimward', 3))) ? 1 : 0;
    Q.road_satine_ok = (Q.satine_friend || Q.rfc_kind === 'neutralists' || (SW.wingActive && SW.wingActive(Q, 'neutralists') && (Q.dooku_movement || Q.war)) || sub('pacifist', 2)) ? 1 : 0;
    Q.road_accord_ok = ((Q.geonosis_seen && !Q.war) || Q.chan_ceasefire || sub('pacifist', 3)) ? 1 : 0;
    Q.road_strike_ok = (Q.sith_named || (Q.pal_chancellor && Q.emergency_powers >= 3)) && !Q.sidious_defeated && !Q.cha_arrest_done ? 1 : 0;
    // each step's own condition, met or not
    var met = {inst: [Q.road_inst_ok, 1, 1], rimward: [1, Q.road_rim_charter_ok, Q.road_rim_home_ok || !Q.rim_charter], pacifist: [1, Q.road_satine_ok, Q.road_accord_ok], hawk: [1, 1, Q.road_strike_ok || Q.sidious_defeated || Q.cha_arrest_done]};
    for (var f in SW.ROAD_STAND_IN) {
      var n = Q['road_' + f] || 0, open = n < 3;
      var goal = open ? base(f) + (SW.ROAD_STAND_IN[f].indexOf(n + 1) >= 0 && !met[f][n] ? SW.ROAD_STAND_IN_SEASONS : 0) : 0;
      Q['road_gw_goal_' + f] = goal;
      // the step's own seasons laid; groundwork still to lay; what is left, in words, before the step and to the goal
      Q['road_laid_' + f] = open && laid(f) >= base(f) ? 1 : 0;
      Q['road_gw_open_' + f] = open && laid(f) < goal ? 1 : 0;
      Q['road_gw_left_' + f] = SW.seasonsWord(Math.max(0, (open ? base(f) : 0) - laid(f)));
      Q['road_gw_togo_' + f] = SW.seasonsWord(Math.max(0, goal - laid(f)));
    }
  };
  SW.roadGroundwork = function (Q, f) {
    Q['road_gw_' + f] = (Q['road_gw_' + f] || 0) + 1; Q.wroad_timer = 1; Q.road_acted = 1;
    if (!(Q.turn_actions >= 1)) Q.turn_actions = 1;
    SW.roadConditions(Q);
  };
  // at the turn's end: a wing left waiting while its groundwork is unfinished loses a season of it
  SW.roadNeglect = function (Q) {
    var f = Q.road_lead;
    Q.road_gw_lost = 0;
    if (f && Q.road_card_ok && !(Q.wroad_timer > 0) && !Q.road_acted && (Q['road_gw_' + f] || 0) > 0 && Q['road_gw_open_' + f]) { Q['road_gw_' + f] -= 1; Q.road_gw_lost = 1; }
    Q.road_acted = 0;
  };
  // the steps: each needs the one before, and the card's own conditions
  SW.roadStep = function (Q, f, step) {
    Q.road_ok = 0;
    if (Q['road_' + f] !== step - 1) return;
    var ok = 0;
    if (f === 'inst') {
      if (step === 1) { Q.capital -= 1; Q.senate_resolve += 1; Q.bureau_relation += 4; ok = 1; }
      if (step === 2) { Q.capital -= 2; ok = SW.roadVote(Q, 'The Second Ruusan Charter', {mod: 0.6, guild: 0.45, rim: 0.55, sec: 0.3, ind: 0.6, pal: 0.1, rfc: 0.6, cis: 0}, ['constitution', 'oversight', '-powers'], 60);
        if (ok) { Q.charter_passed = 1; Q.charter_lapse = Q.date + 24; } }
      if (step === 3) { Q.capital -= 1; ok = SW.roadVote(Q, 'Ratification by the member worlds', {mod: 0.6, guild: 0.4, rim: 0.6, sec: 0.35, ind: 0.65, pal: 0.1, rfc: 0.65, cis: 0}, ['constitution']);
        if (ok) { Q.charter_ratified = 1; Q.faith += 3; } }
    }
    if (f === 'rimward') {
      if (step === 1) { Q.capital -= 1; Q.rim_relation += 8; Q.rim_hardship -= 3; Q.outer_sep = Math.max(0, Q.outer_sep - 5); Q.midrim_sep = Math.max(0, Q.midrim_sep - 5); ok = 1; }
      if (step === 2) { Q.capital -= 2; ok = SW.roadVote(Q, 'The Rim Charter', {mod: 0.5, guild: 0.35, rim: 0.95, sec: 0.35, ind: 0.65, pal: 0.2, rfc: 0.95, cis: 0}, ['rim', 'representation']);
        if (ok) { Q.rim_charter = 1; Q.outer_sep = Math.max(0, Q.outer_sep - 10); Q.midrim_sep = Math.max(0, Q.midrim_sep - 10); } }
      if (step === 3) { Q.capital -= 1; Q.homecoming = 1; Q.homecoming_from = Q.date; ok = 1; }
    }
    if (f === 'pacifist') {
      if (step === 1) { Q.capital -= 1; Q.faith += 2; SW.momentum(Q, 0.5, 'the peace movement'); Q.peace_talks = (Q.peace_talks || 0) + 1; ok = 1; }
      if (step === 2) { Q.peace_talks = (Q.peace_talks || 0) + 1; Q.outer_sep = Math.max(0, Q.outer_sep - 3); Q.war_weariness = Math.max(0, Q.war_weariness - 3); ok = 1; }
      if (step === 3) { Q.capital -= 2; ok = SW.roadVote(Q, 'The Disarmament Accord', {mod: 0.55, guild: 0.6, rim: 0.6, sec: 0.15, ind: 0.75, pal: 0.1, rfc: 0.6, cis: 0}, ['peace', '-army']);
        if (ok) { Q.disarm_date = Q.date; Q.disarm_cap = Math.round((Q.clones || 0) * 5) / 10; Q.clones = Math.min(Q.clones || 0, Q.disarm_cap);
          // both sides stand down under the Accord: a war still being fought ends with it
          if (Q.war) { Q.disarm_peace = 1; Q.war = 0; Q.peace_achieved = 1; Q.outer_sep -= 15; Q.midrim_sep -= 10; Q.corporate_sep -= 10; Q.fear -= 6; }
          // before the war, the guilds' droid armies are broken up with the rest, and the war is never fought
          else if (!Q.geonosis_seen) { Q.disarm_peace = 2; Q.outer_sep -= 10; Q.midrim_sep -= 5; } } }
    }
    if (f === 'hawk') {
      if (step === 1) { Q.capital -= 1; Q.judicial_forces += 2; Q.navy_loyalty += 5; Q.mil_invest = (Q.mil_invest || 0) + 1; ok = 1; }
      if (step === 2) { Q.navy_loyalty += 10; Q.officer_oath = 1; ok = 1; }
      if (step === 3) { Q.capital -= 2; Q.sword_strike = 1; SW.chancellorArrest(Q); ok = 1; }
    }
    if (ok) { Q['road_' + f] = step; Q['road_gw_' + f] = 0; } else Q['road_wait_' + f] = Q.date + 12;
    Q.road_ok = ok ? 1 : 0;
    // the road card is always on the table while the road is ours; each step takes the turn, and the wing needs two more before it moves again
    Q.wroad_timer = 2; Q.road_acted = 1;
    if (!(Q.turn_actions >= 1)) Q.turn_actions = 1;
  };
  // what the roads do over time
  SW.roadTick = function (Q, rf) {
    if (Q.finale || Q.game_ending) return;
    // the Charter: an emergency power lapses every two years unless the Senate renews it
    if (Q.charter_passed && Q.emergency_powers > 0 && Q.date >= (Q.charter_lapse || 0)) { Q.emergency_powers -= 1; Q.charter_lapse = Q.date + 24; Q.charter_lapsed = (Q.charter_lapsed || 0) + 1; }
    // the Homecoming: the seceded worlds come back, region by region, over a year
    if (Q.homecoming) {
      var regs = ['outer', 'midrim', 'corporate'];
      for (var i = 0; i < regs.length; i++) {
        var k = regs[i] + '_seceded', was = Q[k] || 0;
        if (was > 0) { Q[k] = Math.max(0, was - 0.08 * rf); if (was > 0.02 && Q[k] <= 0.02) { Q.worlds_home = (Q.worlds_home || 0) + 1; if (Q.war) Q.war_balance += 1; } }
      }
      Q.outer_sep = Math.max(0, Q.outer_sep - 2 * rf); Q.midrim_sep = Math.max(0, Q.midrim_sep - 2 * rf);
      if (!Q.war && !Q.geonosis_seen && (Q.sep_total || 0) < 20) Q.rim_home_peace = 1;
    }
    SW.roadEventTick(Q);
  };
  // the leading wing's road brings its own news: a chance, then a setback, every year or so
  SW.roadEventTick = function (Q) {
    var lead = SW.rcLead(Q);
    if (Q.road_event_ready && Q.road_event_ready.indexOf(lead + '_') !== 0) Q.road_event_ready = '';
    if (!lead || !(Q['road_' + lead] >= 1) || Q.road_event_ready || (Q.road_event_timer || 0) > 0) { Q.road_event_timer = Math.max(0, (Q.road_event_timer || 0) - 1); return; }
    Q.road_event_ready = lead + ((Q.road_events || 0) % 2 ? '_setback' : '_chance');
  };
  SW.roadEventDone = function (Q) { Q.road_events = (Q.road_events || 0) + 1; Q.road_event_ready = ''; Q.road_event_timer = 4 + Math.floor(SW.rnd() * 3); };
  // each leading wing's own use of the Chancellery
  SW.wingChancellery = function (Q, kind) {
    if (kind === 'review') { Q.w_review_done = 1; Q.emergency_powers = Math.max(0, Q.emergency_powers - 2); Q.evidence_public = (Q.evidence_public || 0) + 1; Q.faith += 2; }
    if (kind === 'councillors') {
      Q.w_council_done = 1; Q.rim_relation += 8; Q.outer_sep = Math.max(0, Q.outer_sep - 6); Q.midrim_sep = Math.max(0, Q.midrim_sep - 6);
      Q.rad_rimward = Math.max(0, (Q.rad_rimward || 0) - 10); Q.core_rc *= 0.97; if (SW.addRad) SW.addRad(Q, 'old_families', 8, 'xenos');
    }
    if (kind === 'navy') { Q.w_navy_done = 1; Q.navy_loyalty += 8; Q.sec_relation -= 5; Q.fear += 2; SW.addCaucusRad(Q, 'pacifist', 5, ''); if (SW.addRad) SW.addRad(Q, 'human_first', 8, 'command'); }
    if (!(Q.turn_actions >= 1)) Q.turn_actions = 1;
  };

  // each quarter: what the programme does
  SW.programmeTick = function (Q, rf) {
    var lead = SW.rcLead(Q);
    if (lead === 'inst' && (Q.rc_in_govt || Q.rc_chairs > 0)) Q.bureau_relation += 0.6 * rf;
    if (lead === 'rimward') { Q.rim_relation += 0.6 * rf; Q.guild_relation -= 0.4 * rf; if (Q.rc_in_govt || Q.rc_chairs > 0) Q.bureau_relation -= 0.5 * rf; }
    if (lead === 'pacifist' && Q.war) Q.rad_hawk += 0.6 * rf;
    if (lead === 'hawk' && Q.clones > 0) Q.navy_loyalty = Math.min(100, Q.navy_loyalty + 0.5 * rf);
    // the faction's own events
    if (lead && !Q.finale && !Q.game_ending && !(Q.lead_event_timer > 0) && Q.time >= 4) {
      var good = (Q.lead_events || 0) % 2 === 0;
      var ok = lead !== 'pacifist' || good || Q.war;
      if (ok) { Q.lead_event_ready = lead + (good ? '_good' : '_bad'); }
    }
  };
  SW.leadEventDone = function (Q) { Q.lead_event_ready = ''; Q.lead_events = (Q.lead_events || 0) + 1; Q.lead_event_timer = 4 + Math.floor(SW.rnd() * 3); };

  // ------------------------------------------------------------------ the Chancellor's Peace
  // a Pacifist-led Caucus holding the Chancellery in wartime can proclaim a ceasefire, call a peace conference and put a treaty to the Senate
  SW.chanPeaceOk = function (Q) { return !!(SW.rcLead(Q) === 'pacifist' && Q.rc_chancellor && Q.war && !Q.chan_ceasefire && !Q.finale && !Q.game_ending && !Q.peace_achieved); };
  SW.chanCeasefire = function (Q) {
    Q.chan_ceasefire = 1; Q.chan_peace_stage = 1; Q.chan_peace_timer = 2;
    Q.navy_loyalty -= 8; Q.rad_hawk += 10; Q.sec_relation -= 8; Q.war_weariness = Math.max(0, Q.war_weariness - 5);
    if (!(Q.turn_actions >= 1)) Q.turn_actions = 1;
  };
  SW.chanTreaty = function (Q) {
    var st = SW.stance(Q, {mod: 0.6, guild: 0.5, rim: 0.8, sec: 0.2, ind: 0.8, pal: 0.1, cis: 0.9, rfc: 0.8}, true);
    var lift = (Q.war_weariness - 25) / 120 + (Q.satine_friend ? 0.05 : 0) + (Q.dooku_turned ? 0.1 : 0);
    for (var b in st) st[b] = SW.clamp(st[b] + lift, 0, 1);
    Q.cp_vote = SW.vote(Q, st, 1, 'peace');
    Q.vote_html = SW.voteBanner('The Treaty of ' + (Q.satine_friend ? 'Mandalore' : 'Coruscant'), Q.cp_vote);
    Q.chan_peace_stage = 3;
    Q.cp_sabotaged = 0; Q.cp_passed = Q.cp_vote >= 50 ? 1 : 0;
    if (!Q.cp_passed) { Q.chan_ceasefire_failed = 1; Q.fear += 4; Q.war_weariness += 3; return; }
    if (SW.rnd() < SW.compactSabotage(Q)) { Q.cp_sabotaged = 1; Q.chan_ceasefire_failed = 1; Q.fear += 6; Q.war_weariness += 3; return; }
    Q.chancellors_peace = 1; Q.war = 0; Q.peace_achieved = 1;
    Q.outer_sep -= 20; Q.midrim_sep -= 15; Q.corporate_sep -= 15; Q.fear -= 10; Q.faith += 5;
  };

  // ------------------------------------------------------------------ walkouts and splinter parties
  // After a congress, a defeated wing that is large, far from the winner and angry may leave its bloc:
  // to join another bloc (or us), or to found a party of its own in the breakaway slot.
  // join: the bloc it joins; found: the party it founds; near: where a would-be founder goes if the slot is taken;
  // usJoin: the Caucus faction whose leadership brings it to us instead; rejects: partners it will not govern beside.
  SW.WALKOUT = {
    old_families: {join: 'pal', rejects: ['rim', 'rfc']},
    ruusan: {join: 'rc', faction: 'inst', rejects: ['pal']},
    establishment: {join: 'sec', rare: true, rejects: ['rim']},
    corporatists: {join: 'cis', rejects: []},
    confederates: {join: 'cis', rejects: ['rc', 'rim']},
    free_traders: {found: 'Free Commerce League', near: 'mod', rejects: ['pal']},
    radicals: {join: 'cis', rejects: ['mod', 'guild', 'sec']},
    rfc_radicals: {join: 'cis', rejects: ['guild']},
    human_first: {join: 'pal', rejects: ['rim', 'rfc', 'rc']},
    const_hawks: {found: 'Constitutional Defence League', near: 'mod', usJoin: 'hawk', faction: 'hawk', rejects: ['pal']},
    isolationists: {join: 'cis', rejects: ['pal', 'sec']},
    neutralists: {found: 'Council of Neutral Systems', near: 'rim', usJoin: 'pacifist', faction: 'pacifist', rejects: ['sec']},
    hutt_machine: {join: 'pal', rejects: []},
    mic: {join: 'pal', rejects: ['rfc']},
    law_order: {join: 'mod', rare: true, rejects: []}
  };
  SW.WALKOUT_MIN = 20;          // a wing needs this share of its bloc's delegates to walk out
  // where a walking-out wing would go, now: '' if nowhere
  SW.walkoutDest = function (Q, w) {
    var R = SW.WALKOUT[w];
    if (!R) return null;
    if (R.usJoin && SW.rcLead && SW.rcLead(Q) === R.usJoin) return {join: 'rc'};
    if (R.found) {
      if (!Q.rfc_formed && Q.parties.indexOf('rfc') < 0) return {found: R.found};
      return Q.parties.indexOf(R.near) >= 0 && R.near !== SW.WINGS[w].bloc ? {join: R.near} : null;
    }
    if (R.join === 'cis') return Q.dooku_movement ? {join: 'cis'} : null;
    if (R.join === 'pal' && (Q.pal_disgraced || Q.sidious_defeated)) return null;
    return R.join && (R.join === 'rc' || Q.parties.indexOf(R.join) >= 0) ? {join: R.join} : null;
  };
  // how angry a defeated wing is: it lost; its bloc sits in government beside partners it rejects; we backed its rival; it is far from the winner
  SW.walkoutAnger = function (Q, w, winner, backed) {
    var R = SW.WALKOUT[w] || {}, b = SW.WINGS[w].bloc, a = 1, gov = Q.govt_blocs || [];
    if (gov.indexOf(b) >= 0 && (R.rejects || []).some(function (x) { return gov.indexOf(x) >= 0; })) { a += 1; Q.wk_govt = 1; }
    if (backed && backed === winner) a += 1;
    var d = SW.ideoDistance(SW.wingIdeo(Q, w), SW.wingIdeo(Q, winner));
    if (d >= 0.35) a += 1;
    var rt = SW.radTier(Q, w);
    a += (rt >= 1 ? 1 : 0) + (rt >= 2 ? 1 : 0);
    return {anger: a, dist: d, rad: rt};
  };
  // after a congress: does a defeated wing walk out?
  SW.walkoutCheck = function (Q, b, winner, backed) {
    Q.walkout_ready = '';
    if (Q.finale || Q.game_ending) return '';
    var ws = SW.blocWings(Q, b), pick = '', pickA = 0;
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i];
      var rt = SW.radTier(Q, w);
      if (w === winner || !SW.WALKOUT[w] || SW.wingShare(Q, w) < (rt >= 2 ? 12 : SW.WALKOUT_MIN)) continue;
      Q.wk_govt = 0;
      var an = SW.walkoutAnger(Q, w, winner, backed);
      if (an.dist < (rt >= 1 ? 0.1 : 0.2) || an.anger < 2 || !SW.walkoutDest(Q, w)) continue;
      var chance = Math.min(0.95, 0.45 + 0.15 * (an.anger - 2) + 0.1 * rt) * (SW.WALKOUT[w].rare ? 0.3 : 1);
      if (SW.rnd() < chance && an.anger > pickA) { pick = w; pickA = an.anger; Q.wk_govt_w = Q.wk_govt; }
    }
    if (!pick) return '';
    var dest = SW.walkoutDest(Q, pick), c = SW.wingCandidate(Q, pick) || SW.WINGS[pick].leaders[0];
    Q.walkout_ready = pick;
    Q.wk_wing = pick; Q.wk_wing_name = SW.wingName(pick); Q.wk_bloc = b; Q.wk_bloc_name = SW.name(Q, b);
    Q.wk_leader = SW.LEADERS[c] ? SW.LEADERS[c].name : SW.wingName(pick); Q.wk_leader_id = c;
    // what drives the leader who walks out, and what the wing stands for, for the walkout's page
    Q.wk_motive = (SW.LEADER_MINDS[c] && SW.LEADER_MINDS[c].motive) || (SW.LEADERS[c] && SW.LEADERS[c].blurb) || ' ';
    Q.wk_creed = SW.WINGS[pick].creed ? 'The ' + Q.wk_wing_name + ' want ' + SW.WINGS[pick].creed + '.' : ' ';
    Q.wk_winner = SW.wingName(winner); Q.wk_winner_leader = SW.LEADERS[SW.wingCandidate(Q, winner)] ? SW.LEADERS[SW.wingCandidate(Q, winner)].name : '';
    Q.wk_found = dest.found || ''; Q.wk_join = dest.join || '';
    Q.wk_join_name = dest.join === 'rc' ? 'the Ruusan Caucus' : (dest.join ? 'the ' + SW.name(Q, dest.join) : '');
    Q.wk_us = dest.join === 'rc' ? 1 : 0;
    Q.wk_cis = dest.join === 'cis' ? 1 : 0;
    var rej = (SW.WALKOUT[pick].rejects || []).filter(function (x) { return (Q.govt_blocs || []).indexOf(x) >= 0; });
    var rc0 = SW.radTier(Q, pick) >= 1 ? SW.radClauses(Q, pick) : '';
    Q.wk_grievance = (rc0 ? 'The ' + Q.wk_wing_name + ' have never forgiven the ' + Q.wk_bloc_name + ' for having ' + rc0 + '. ' : '') + (Q.wk_govt_w && rej.length ? 'And now the ' + Q.wk_bloc_name + (SW.blocPlural(Q, b) ? ' sit' : ' sits') + ' in government beside the ' + rej.map(function (x) { return x === 'rc' ? 'Ruusan Caucus' : SW.name(Q, x); }).join(' and the ') +
      ', a government the ' + Q.wk_wing_name + ' call a betrayal of everything the bloc stands for.' : 'Their delegates leave the hall convinced that the ' + Q.wk_bloc_name + (SW.blocPlural(Q, b) ? ' have' : ' has') + ' no room for them any more.');
    return pick;
  };
  // the walkout itself
  SW.doWalkout = function (Q) {
    var w = Q.walkout_ready;
    Q.walkout_ready = ''; Q.walkout_go = 0;
    if (!w || !SW.wingActive(Q, w)) return;
    var dest = SW.walkoutDest(Q, w);
    if (!dest) return;
    var R = SW.WALKOUT[w], b = SW.WINGS[w].bloc, share;
    if (dest.found) {
      // a new party in the breakaway slot, with the wing's leader at its head
      Q.rfc_formed = 1; Q.rfc_kind = w; Q.rfc_name = dest.found; Q.merged_rfc = ''; Q.rfc_since = Q.date;
      if (Q.parties.indexOf('rfc') < 0) Q.parties.push('rfc');
      for (var r0 = 0; r0 < SW.REGIONS.length; r0++) Q[SW.REGIONS[r0] + '_rfc'] = Q[SW.REGIONS[r0] + '_rfc'] || 0;
      Q.rfc_leader_id = Q.wk_leader_id; Q.rfc_leader = Q.wk_leader;
      Q.rfc_relation = SW.clamp((Q[b + '_relation'] || 35) + 5, 0, 100); Q.rfc_relation_prev = Q.rfc_relation;
      share = SW.wingLeaves(Q, w, 'rfc');
      Q.splinters = (Q.splinters || 0) + 1;
    } else {
      share = SW.wingLeaves(Q, w, dest.join === 'rc' ? 'rc' : dest.join);
      if (dest.join === 'rc' && R.faction) { Q[R.faction + '_strength'] = (Q[R.faction + '_strength'] || 0) + Math.round(share * 60); Q['rad_' + R.faction] = Math.max(0, (Q['rad_' + R.faction] || 0) - 5); }
    }
    Q.walkouts = (Q.walkouts || 0) + 1;
    Q['walked_' + w] = dest.found ? 'found' : dest.join;
    Q['rad_' + w] = 0;
    Q[b + '_relation'] = (Q[b + '_relation'] || 0) - (dest.join === 'rc' ? 8 : 0);
    SW.computeSupport(Q);
  };
  // a breakaway party that is a wing's: it votes and governs by that wing's ideology, under its bloc's baseline
  SW.splinterWing = function (Q) { return Q.rfc_kind && SW.WINGS[Q.rfc_kind] ? Q.rfc_kind : ''; };

  // the wing whose walkout would serve Palpatine or Dooku best, for his agitators: the most radical, then the largest
  SW.stokeTarget = function (Q) {
    var best = '', bs = -1;
    for (var w in SW.WINGS) {
      var b = SW.WINGS[w].bloc;
      if (b === 'pal' || !SW.wingActive(Q, w) || !SW.hasWings(Q, b) || w === Q[b + '_wing']) continue;
      var d = SW.walkoutDest(Q, w);
      if (!d || (d.join !== 'pal' && d.join !== 'cis')) continue;
      var sc = (Q['rad_' + w] || 0) + SW.wingShare(Q, w) / 10;
      if (sc > bs) { bs = sc; best = w; }
    }
    return best;
  };
  // the guilds, at the end of their patience, pay for the wing at another bloc's congress most opposed to regulation, trade taxes and the ethics laws
  SW.guildBankroll = function (Q, b) {
    if (['guild', 'pal', 'rc', 'cis'].indexOf(b) >= 0 || Q.finale || !(Q.guild_patience < 35) || !SW.guildEscalates(Q) || (Q.parties || []).indexOf('guild') < 0) return '';
    var ws = SW.blocWings(Q, b), best = '', bs = 0.05;
    for (var i = 0; i < ws.length; i++) {
      if (!SW.wingCandidate(Q, ws[i])) continue;
      var sc = -(SW.wingOwnView(ws[i], 'regulate') + SW.wingOwnView(ws[i], 'trade_tax') + SW.wingOwnView(ws[i], 'corruption'));
      if (sc > bs) { bs = sc; best = ws[i]; }
    }
    return best;
  };

  // ------------------------------------------------------------------ radicalism
  // A wing grows radical when its own bloc backs what it opposes: in a Senate vote, in the budget, through the bloc's own
  // ministers, or by governing beside a partner the wing rejects. Radicalism never wins a wing delegates. It makes the
  // wing far likelier to walk out after a congress it loses, and on the brink it forces a congress of its own.
  SW.RAD_TIERS = [35, 65, 80];
  SW.RAD_WORDS = ['restless', 'furious', 'on the brink'];
  SW.RAD_DECAY = 0.92;          // per quarter
  SW.RAD_CRISIS_GAP = 18;       // months between the crisis congresses one bloc's radicals can force
  SW.radTier = function (Q, w) { var r = Q['rad_' + w] || 0; return r >= SW.RAD_TIERS[2] ? 3 : (r >= SW.RAD_TIERS[1] ? 2 : (r >= SW.RAD_TIERS[0] ? 1 : 0)); };
  // what backing a topic (or, with '-', opposing it) looks like to the wing that resents it
  SW.TOPIC_PHRASES = {
    rim: ['help for the Rim', 'cuts to the Rim'], slavery: ['the slavery ban', 'leaving slavery alone'],
    xenos: ['rights for aliens', 'the human-first agenda'], representation: ['seats for the Rim', 'taking the Rim\'s seats away'],
    corruption: ['the ethics laws', 'cover for the corrupt'], centralise: ['more power for Coruscant', 'less power for Coruscant'],
    powers: ['more power for the Chancellor', 'curbs on the Chancellor'], constitution: ['constitutional reform', 'undoing the constitution\'s checks'],
    command: ['putting the army under the Senate', 'freeing the army from the Senate'], oversight: ['more oversight', 'less oversight'],
    trade_tax: ['taxes on trade', 'tax breaks for the guilds'], core_tax: ['taxes on the Core', 'tax breaks for the Core'],
    regulate: ['regulating the guilds', 'deregulating the guilds'], army: ['a bigger army', 'cuts to the army'], peace: ['peace talks', 'the war']
  };
  SW.topicPhrase = function (t) {
    var neg = t.charAt(0) === '-', k = neg ? t.slice(1) : t, P = SW.TOPIC_PHRASES[k];
    return P ? P[neg ? 1 : 0] : '';
  };
  // a wing's own view on a topic: its own views and its figure's (its bloc's baseline is shared by all its wings)
  SW.wingOwnView = function (w, tp) {
    var W = SW.WINGS[w], v = (SW.WING_VIEWS[w] || {})[tp] || 0, L = W ? SW.LEADERS[W.leaders[0]] : null;
    return v + ((L && L.views && L.views[tp]) || 0);
  };
  SW.addRad = function (Q, w, gain, why) {
    if (!SW.WINGS[w] || !(gain > 0)) return;
    Q['rad_' + w] = SW.clamp((Q['rad_' + w] || 0) + gain, 0, 100);
    if (why && Q['rad_why_' + w] !== why) { Q['rad_why2_' + w] = Q['rad_why_' + w] || ''; Q['rad_why_' + w] = why; }
  };
  // bloc b has backed these topics (signed, e.g. '-powers'), with strength 0..1: the wings that oppose them grow radical
  SW.radicalise = function (Q, b, topics, strength) {
    if (!b || b === 'rc' || b === 'cis' || !SW.hasWings(Q, b) || !topics || !topics.length || !(strength > 0)) return;
    if (Q.finale || Q.game_ending || Q.sidious_defeated) return;
    var ws = SW.blocWings(Q, b);
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i], o = 0, worst = '', wv = 0;
      for (var t = 0; t < topics.length; t++) {
        var tp = topics[t], sg = 1;
        if (!tp) continue;
        if (tp.charAt(0) === '-') { sg = -1; tp = tp.slice(1); }
        var v = sg * SW.wingOwnView(w, tp);
        o += v;
        if (v < wv && SW.topicPhrase(topics[t])) { wv = v; worst = topics[t]; }
      }
      if (o > -0.1) continue;
      SW.addRad(Q, w, Math.min(15, 60 * -o * strength), worst);
    }
  };
  // what a radical wing holds against its bloc, as a clause after "has" or "for having": e.g. "backed rights for aliens and taxes on the Core"
  SW.radClauses = function (Q, w) {
    var whys = [Q['rad_why_' + w], Q['rad_why2_' + w]].filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    var backs = [], gov = [];
    for (var i = 0; i < whys.length; i++) {
      if (whys[i].indexOf('gov:') === 0) { var g = whys[i].slice(4); if (Q.parties.indexOf(g) >= 0 || g === 'rc') gov.push(g === 'rc' ? 'the Ruusan Caucus' : 'the ' + SW.name(Q, g)); }
      else if (SW.topicPhrase(whys[i])) backs.push(SW.topicPhrase(whys[i]));
    }
    var c = [];
    if (backs.length) c.push('backed ' + backs.join(' and '));
    if (gov.length) c.push('gone into government beside ' + gov.join(' and '));
    return c.join(' and ');
  };
  // where a wing on the brink would go, in a sentence for the unrest event
  SW.radDestNote = function (Q, w) {
    var d = SW.walkoutDest(Q, w), c = SW.wingCandidate(Q, w) || SW.WINGS[w].leaders[0], who = SW.LEADERS[c] ? SW.LEADERS[c].name : 'Their leaders';
    if (!d) return '';
    if (d.found) return 'There is talk of founding a party of their own, the ' + d.found + '.';
    if (d.join === 'rc') return who + ' has been asking what the Ruusan Caucus would offer them.';
    if (d.join === 'cis') return 'Dooku\'s agents are courting them openly.';
    if (d.join === 'pal') return who + ' has been seen dining with Palpatine\'s people.';
    return 'The ' + SW.name(Q, d.join) + ' have quietly offered them a home.';
  };
  // a wing on the brink, out of power and with somewhere to go, can force its bloc into a congress
  SW.radRevolt = function (Q, b) {
    if (b === 'pal' || !SW.hasWings(Q, b) || Q.date < (Q[b + '_congress_hold'] || -99) || Q.date < (Q[b + '_rad_crisis'] || -99)) return '';
    var ws = SW.blocWings(Q, b), best = '', br = 0;
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i];
      if (w === Q[b + '_wing'] || SW.radTier(Q, w) < 3 || !SW.walkoutDest(Q, w) || !SW.wingCandidate(Q, w)) continue;
      if (Q['rad_' + w] > br) { br = Q['rad_' + w]; best = w; }
    }
    return best;
  };
  // each quarter: radicalism fades; partners a wing rejects feed it; a wing newly furious is news
  SW.radTick = function (Q, rf) {
    var gov = Q.govt_blocs || [], f = Math.pow(SW.RAD_DECAY, rf);
    for (var w in SW.WINGS) {
      if (!(Q['rad_' + w] > 0) && !SW.WALKOUT[w]) continue;
      if (!SW.wingActive(Q, w)) { Q['rad_' + w] = 0; continue; }
      Q['rad_' + w] = (Q['rad_' + w] || 0) * f;
      if (Q['rad_' + w] < 0.5) Q['rad_' + w] = 0;
      var R = SW.WALKOUT[w], b = SW.WINGS[w].bloc;
      if (R && gov.indexOf(b) >= 0 && !Q.finale) {
        var rej = (R.rejects || []).filter(function (x) { return gov.indexOf(x) >= 0; });
        if (rej.length) SW.addRad(Q, w, 3 * rf, 'gov:' + rej[0]);
      }
    }
    if (Q.unrest_go || Q.finale || Q.game_ending) return;
    var pick = '', pr = 0;
    for (var x in SW.WINGS) {
      if (!SW.wingActive(Q, x) || !SW.hasWings(Q, SW.WINGS[x].bloc) || SW.radTier(Q, x) < 2 || Q.date < (Q['rad_warned_' + x] || -99) + 12 || !SW.radClauses(Q, x)) continue;
      if (Q['rad_' + x] > pr) { pr = Q['rad_' + x]; pick = x; }
    }
    if (!pick) return;
    var bb = SW.WINGS[pick].bloc, pl = SW.blocPlural(Q, bb), note = SW.radDestNote(Q, pick);
    Q['rad_warned_' + pick] = Q.date;
    Q.unrest_go = 1; Q.unrest_events = (Q.unrest_events || 0) + 1;
    Q.unrest_wing = pick; Q.unrest_wing_name = SW.wingName(pick); Q.unrest_bloc_name = SW.name(Q, bb);
    Q.unrest_mood = SW.radTier(Q, pick) >= 3 ? 'on the brink' : 'furious';
    Q.unrest_title = SW.radTier(Q, pick) >= 3 ? 'The ' + SW.wingName(pick) + ' on the Brink' : 'Rumblings among the ' + SW.wingName(pick);
    Q.unrest_grievance = 'They cannot forgive the ' + Q.unrest_bloc_name + ' for having ' + SW.radClauses(Q, pick) + '.';
    Q.unrest_dest = note || ' '; Q.unrest_has_dest = note ? 1 : 0;
  };

  // ------------------------------------------------------------------ support / seats
  SW.computeSupport = function (Q) {
    var parties = Q.parties;
    var totalWeight = 0;
    var support = {};
    for (var p = 0; p < parties.length; p++) support[parties[p]] = 0;
    // each bloc's wings pull its support toward the regions they come from
    var pull = {};
    for (var pp = 0; pp < parties.length; pp++) {
      for (var rr = 0; rr < SW.REGIONS.length; rr++) { var kk = SW.REGIONS[rr] + '_' + parties[pp]; if (!(Q[kk] > 0)) Q[kk] = 0; }
      pull[parties[pp]] = parties[pp] === 'rc' ? (SW.rcPull ? SW.rcPull(Q) : null) : (SW.wingPull ? SW.wingPull(Q, parties[pp]) : null);
    }
    for (var i = 0; i < SW.REGIONS.length; i++) {
      var r = SW.REGIONS[i];
      var sum = 0, eff = {};
      for (var a = 0; a < parties.length; a++) {
        var pf = pull[parties[a]];
        eff[parties[a]] = Q[r + '_' + parties[a]] * (pf ? pf[r] : 1);
        sum += eff[parties[a]];
      }
      if (sum <= 0) continue;
      var w = Q[r] > 0 ? Q[r] : 0;
      totalWeight += w;
      for (var b = 0; b < parties.length; b++) {
        var k2 = r + '_' + parties[b];
        Q[k2 + '_share'] = Math.round(100 * eff[parties[b]] / sum);
        support[parties[b]] += w * eff[parties[b]] / sum;
      }
    }
    if (totalWeight <= 0) totalWeight = 1;
    for (var c = 0; c < SW.BLOCS.length; c++) {
      var bl = SW.BLOCS[c];
      Q[bl + '_votes'] = support[bl] !== undefined ? SW.round1(100 * support[bl] / totalWeight) : 0;
    }
    Q.senate_size = Math.round(totalWeight * 20);   // ~2000 delegations at the start
  };

  // A new session: delegations re-align, seats = current alignment.
  SW.senateSession = function (Q, silent) {
    SW.computeSupport(Q);
    var rec = {t: Q.date};
    for (var i = 0; i < SW.BLOCS.length; i++) {
      var b = SW.BLOCS[i];
      var inSenate = Q.parties.indexOf(b) >= 0;
      Q[b + '_old_r'] = Q[b + '_r'] || 0;
      Q[b + '_r'] = inSenate ? Q[b + '_votes'] : 0;
      Q[b + '_seats'] = Math.round(Q[b + '_r'] * Q.senate_size / 100);
      if (inSenate) rec[b] = Q[b + '_r'];
      if (inSenate && !silent && Q[b + '_old_r'] - Q[b + '_r'] >= 4 && SW.hasWings(Q, b)) SW.callCongress(Q, b, 'crisis');
    }
    Q.last_session_bby = Q.bby;
    Q.new_session = 0;
    if (!Q.senate_records) Q.senate_records = [];
    Q.senate_records.push(rec);
    SW.recomputeGovt(Q);
  };

  SW.seats = function (Q, blocs) {
    var s = 0;
    for (var i = 0; i < blocs.length; i++) s += Q[blocs[i] + '_r'] || 0;
    return SW.round1(s);
  };

  SW.parliamentData = function (Q) {
    var order = ['rfc', 'rim', 'cis', 'rc', 'ind', 'mod', 'guild', 'pal', 'sec'];
    var data = [];
    for (var i = 0; i < order.length; i++) {
      var b = order[i];
      var seats = Math.round((Q[b + '_r'] || 0) * 2);   // 200-seat diagram
      if (seats > 0) data.push({id: b, legend: SW.name(Q, b), name: SW.name(Q, b), seats: seats, color: SW.color(b)});
    }
    return data;
  };

  // ------------------------------------------------------------------ government
  SW.setGovt = function (Q, blocs, name) {
    var prev = Q.govt_blocs || [];
    // was every newly seated partner willing to sit with the others at the moment the government formed? (checked by the simulator)
    var seated = blocs.filter(function (b) { return b !== 'rc' || Q.chancellor_bloc === 'rc'; });
    Q.govt_bad_pair = (!Q.el_deal_won && prev.length && blocs.some(function (a) {
      return prev.indexOf(a) < 0 && seated.indexOf(a) >= 0 && seated.some(function (m) { return m !== a && !SW.relOk(Q, a, m); });
    })) ? 1 : 0;
    // partners who newly govern together warm to one another
    for (var gi = 0; gi < blocs.length; gi++) for (var gj = gi + 1; gj < blocs.length; gj++)
      if (!(prev.indexOf(blocs[gi]) >= 0 && prev.indexOf(blocs[gj]) >= 0)) SW.relAdd(Q, blocs[gi], blocs[gj], 3);
    Q.govt_blocs = blocs.slice();
    for (var i = 0; i < SW.BLOCS.length; i++) Q[SW.BLOCS[i] + '_in_govt'] = blocs.indexOf(SW.BLOCS[i]) >= 0 ? 1 : 0;
    Q.rc_in_govt = Q.rc_in_govt_flag = blocs.indexOf('rc') >= 0 ? 1 : 0;
    Q.coalition_name = name || SW.coalitionName(Q, blocs);
    Q.coalition_dissent = 0;
    SW.recomputeGovt(Q);
    SW.setTerms(Q, Q.govt_blocs, prev);
  };

  // ------------------------------------------------------------------ coalition terms: what a partner from the edges asks for joining
  // A bloc from the edges that joins our government while still wary of us, or under a firm leader, names its price:
  // one or two demands, each with a deadline. Met, it remembers; missed, the coalition strains.
  var slaveryLevel = function (Q) { return on(Q.slavery_report) + on(Q.slavery_abolished) + on(Q.slavery_enforced); };
  SW.COALITION_TERMS = {
    rim_relief: {bloc: 'rim', months: 12, text: 'the Rim Relief Act, or more for Rim relief in the standing budget',
      done: function (Q) { return Q.rim_relief_act; }, base: function (Q) { return Q.blr_relief || 0; },
      met: function (Q, b) { return Q.rim_relief_act || (Q.blr_relief || 0) > b; }},
    rim_rights: {bloc: 'rim', months: 18, text: 'a step for the Rim\'s rights: a slavery report, abolition, the Rim\'s seats or the Rights of Sentience',
      base: function (Q) { return slaveryLevel(Q) + on(Q.rim_enfranchised) + on(Q.sentience_rights); },
      met: function (Q, b) { return slaveryLevel(Q) + on(Q.rim_enfranchised) + on(Q.sentience_rights) > b; }},
    sec_defence: {bloc: 'sec', months: 12, text: 'more for defence in the standing budget, or more Judicial Forces',
      base: function (Q) { return 1000 * (Q.blr_defence || 0) + (Q.judicial_forces || 0); },
      met: function (Q, b) { return (Q.blr_defence || 0) > Math.floor(b / 1000) || (Q.judicial_forces || 0) > b % 1000; }},
    sec_lanes: {bloc: 'sec', months: 18, text: 'the hyperlanes cleared of pirates',
      met: function (Q) { return Q.pirates_crushed || Q.syndicates_broken; }},
    guild_no_reg: {bloc: 'guild', months: 18, keep: 1, text: 'no new regulation of the guilds and no trade taxes',
      base: function (Q) { return (Q.guild_regulations || 0) + (tariffsOn(Q) ? 100 : 0); },
      broken: function (Q, b) { return (Q.guild_regulations || 0) + (tariffsOn(Q) ? 100 : 0) > b; }},
    guild_dereg: {bloc: 'guild', months: 18, text: 'a regulation cut',
      base: function (Q) { return Q.dereg_count || 0; },
      met: function (Q, b) { return (Q.dereg_count || 0) > b; }},
    pal_powers: {bloc: 'pal', months: 18, text: 'the Caucus\'s votes for the Chancellor\'s next request for emergency powers',
      base: function (Q) { return Q.rc_powers_votes || 0; },
      met: function (Q, b) { return (Q.rc_powers_votes || 0) > b; }},
    rfc_abolition: {bloc: 'rfc', months: 18, text: 'a step towards ending slavery',
      base: function (Q) { return slaveryLevel(Q); },
      met: function (Q, b) { return slaveryLevel(Q) > b; }}
  };
  // a term counts as open only while its partner sits in a government of ours
  var termLive = function (Q, id) {
    var g = Q.govt_blocs || [];
    return Q['tm_' + id] && g.indexOf('rc') >= 0 && g.indexOf(SW.COALITION_TERMS[id].bloc) >= 0;
  };
  SW.termsOpenFor = function (Q, b) {
    var out = [];
    for (var id in SW.COALITION_TERMS) if (SW.COALITION_TERMS[id].bloc === b && termLive(Q, id)) out.push(id);
    return out;
  };
  SW.termsOpen = function (Q) {
    var out = [];
    for (var id in SW.COALITION_TERMS) if (termLive(Q, id)) out.push(id);
    return out;
  };
  // terms lapse for partners who have left our government, or if we are out of it
  SW.termsLapse = function (Q) {
    var blocs = Q.govt_blocs || [];
    for (var id in SW.COALITION_TERMS) if (Q['tm_' + id] && (blocs.indexOf('rc') < 0 || blocs.indexOf(SW.COALITION_TERMS[id].bloc) < 0)) Q['tm_' + id] = 0;
    // out of government, a pending report of our partners' terms has nothing left to say
    if (blocs.indexOf('rc') < 0) Q.terms_report_ready = 0;
  };
  // called as a government forms: newly seated partners from the edges set their terms
  SW.setTerms = function (Q, blocs, prev) {
    var hadRc = (prev || []).indexOf('rc') >= 0;
    SW.termsLapse(Q);
    if (blocs.indexOf('rc') < 0 || Q.finale || Q.game_ending) return;
    for (var i = 0; i < blocs.length; i++) {
      var b = blocs[i];
      if (b === 'rc' || (hadRc && prev.indexOf(b) >= 0) || SW.termsOpenFor(Q, b).length) continue;
      var ids = [];
      for (var k in SW.COALITION_TERMS) if (SW.COALITION_TERMS[k].bloc === b && !SW.termDone(Q, k)) ids.push(k);
      if (!ids.length) continue;
      var rel = Q[b + '_relation'] || 0, firm = SW.firm(Q, b);
      if (rel >= 65 && firm < 0.7) continue;
      var n = Math.min(ids.length, (rel < 40 || firm >= 0.8) ? 2 : 1);
      for (var j = 0; j < n; j++) {
        var T = SW.COALITION_TERMS[ids[j]];
        Q['tm_' + ids[j]] = 1; Q['tm_due_' + ids[j]] = Q.date + T.months; Q['tm_more_' + ids[j]] = 0;
        Q['tm_base_' + ids[j]] = T.base ? T.base(Q) : 0;
        Q.terms_set = (Q.terms_set || 0) + 1;
      }
      var asked = ids.slice(0, n).map(function (x) { var T2 = SW.COALITION_TERMS[x]; return T2.text + (T2.keep ? ', for ' : ', within ') + (T2.months === 12 ? 'a year' : 'eighteen months'); });
      Q.terms_news = ((Q.terms_report_ready && Q.terms_news) ? Q.terms_news + ' ' : '') + 'The ' + SW.name(Q, b) + ' join the government on terms: ' + asked.join('; and ') + '.';
      Q.terms_report_ready = 1;
    }
  };
  // a demand already satisfied before it could be made is not made
  SW.termDone = function (Q, id) {
    var T = SW.COALITION_TERMS[id];
    return T.done ? !!T.done(Q) : (!T.keep && !T.base && !!T.met(Q, 0));
  };
  // each turn: met demands are remembered, missed ones strain the coalition
  SW.termsTick = function (Q) {
    SW.termsLapse(Q);
    var news = [];
    for (var id in SW.COALITION_TERMS) {
      if (!Q['tm_' + id]) continue;
      var T = SW.COALITION_TERMS[id], b = T.bloc, base = Q['tm_base_' + id] || 0, nm = SW.name(Q, b);
      var met = T.keep ? (!T.broken(Q, base) && Q.date >= Q['tm_due_' + id]) : !!T.met(Q, base);
      var missed = T.keep ? T.broken(Q, base) : (!met && Q.date >= Q['tm_due_' + id]);
      if (met) {
        Q['tm_' + id] = 0; Q.terms_met = (Q.terms_met || 0) + 1;
        SW.deliver(Q, b, 8, T.text);
        news.push('The ' + nm + ' have what they asked for: ' + T.text + '.');
      } else if (missed) {
        Q['tm_' + id] = 0; Q.terms_missed = (Q.terms_missed || 0) + 1;
        Q.coalition_dissent += 2; Q[b + '_relation'] = (Q[b + '_relation'] || 0) - 6; Q[b + '_grudge'] = (Q[b + '_grudge'] || 0) + 1;
        news.push('The ' + nm + ' asked for ' + T.text + ', and ' + (T.keep ? 'we broke our word' : 'did not get it') + '. The coalition strains.');
      }
    }
    if (news.length) { Q.terms_news = ((Q.terms_report_ready && Q.terms_news) ? Q.terms_news + ' ' : '') + news.join(' '); Q.terms_report_ready = 1; }
  };
  // a little more time, once per demand, at a price
  SW.termsCanExtend = function (Q) {
    return SW.termsOpen(Q).filter(function (id) { return !SW.COALITION_TERMS[id].keep && !Q['tm_more_' + id]; });
  };
  SW.termsExtend = function (Q) {
    var ids = SW.termsCanExtend(Q);
    ids.sort(function (a, b) { return Q['tm_due_' + a] - Q['tm_due_' + b]; });
    if (!ids.length) return '';
    var id = ids[0], b = SW.COALITION_TERMS[id].bloc;
    Q['tm_more_' + id] = 1; Q['tm_due_' + id] += 6; Q.capital -= 1; Q[b + '_relation'] = (Q[b + '_relation'] || 0) - 3;
    Q.terms_extended = (Q.terms_extended || 0) + 1;
    Q.terms_extend_note = 'The ' + SW.name(Q, b) + ' give us six more months to deliver ' + SW.COALITION_TERMS[id].text + ', and make sure we know they noticed.';
    return id;
  };
  // for the Senate tab and the coalition card
  SW.termsHTML = function (Q) {
    var ids = SW.termsOpen(Q);
    if (!ids.length) return '';
    return ids.map(function (id) {
      var T = SW.COALITION_TERMS[id], left = Math.max(0, Math.ceil((Q['tm_due_' + id] - Q.date) / 3));
      return SW.span(Q, T.bloc, 'The ' + SW.name(Q, T.bloc)) + ' want ' + T.text + ' (' + (T.keep ? 'for ' : 'within ') + left + ' quarter' + (left === 1 ? '' : 's') + ').';
    }).join(' ');
  };

  // ------------------------------------------------------------------ his circle: the rivals around Palpatine
  // Once Palpatine holds the Chancellery with three emergency powers, four figures gather around him, each wanting a piece of
  // the coming order. He keeps them loyal by playing them against each other; we can play them against him.
  SW.CIRCLE = {
    amedda: {name: 'Mas Amedda', role: 'the gavel and the Senate\'s agenda', gone: function (Q) { return Q.amedda_arrested || Q.amedda_removed; }},
    tarkin: {name: 'Wilhuff Tarkin', role: 'the Security Bloc and the sector governors', gone: function () { return false; }},
    hill: {name: 'San Hill', role: 'the Banking Clan\'s purse', gone: function (Q) { return Q.parties.indexOf('guild') < 0 && Q.parties.indexOf('cis') >= 0 && SW.wingGone(Q, 'confederates'); }},
    admiralty: {name: 'the Admiralty', role: 'the Navy', gone: function () { return false; }}
  };
  SW.CIRCLE_IDS = ['amedda', 'tarkin', 'hill', 'admiralty'];
  // who quarrels with whom, and over what
  SW.CIRCLE_CLASHES = [
    {a: 'tarkin', b: 'admiralty', over: 'command of the fleet'},
    {a: 'amedda', b: 'tarkin', over: 'who names the sector governors'},
    {a: 'hill', b: 'tarkin', over: 'the profits of the war'},
    {a: 'amedda', b: 'hill', over: 'whose friends the war loans go to'},
    {a: 'admiralty', b: 'hill', over: 'the price of warships'}
  ];
  SW.CIRCLE_RIVAL = {amedda: 'tarkin', tarkin: 'admiralty', hill: 'amedda', admiralty: 'tarkin'};
  SW.TRUST_WORDS = [[1, 'lost'], [2, 'waning'], [3, 'uncertain'], [4, 'steady'], [5, 'unwavering'], [99, 'unquestioning']];
  SW.trustWord = function (v) { for (var i = 0; i < SW.TRUST_WORDS.length; i++) if (v < SW.TRUST_WORDS[i][0]) return SW.TRUST_WORDS[i][1]; return 'unquestioning'; };
  SW.circleIn = function (Q, id) { return !!Q.circle_formed && !SW.CIRCLE[id].gone(Q) && !Q['cir_out_' + id]; };
  SW.circleLost = function (Q, id) { return !!Q.circle_formed && (Q['cir_' + id] || 0) < 1 && !SW.CIRCLE[id].gone(Q); };
  SW.circleLive = function (Q) { return !!Q.circle_formed && Q.pal_chancellor && !Q.sidious_defeated && !Q.pal_disgraced && !Q.game_ending; };
  SW.circleTick = function (Q, rf) {
    if (!Q.circle_formed) {
      if (Q.pal_chancellor && (Q.emergency_powers || 0) >= 3 && !Q.sidious_defeated && !Q.finale && !Q.game_ending) {
        Q.circle_formed = 1; Q.circle_phase = 1; Q.circle_formed_date = Q.date; Q.circle_news_ready = 1; Q.circle_news = 'formed';
        for (var i = 0; i < SW.CIRCLE_IDS.length; i++) Q['cir_' + SW.CIRCLE_IDS[i]] = 3.5;
        Q.circle_clash_timer = 2;
      }
      return;
    }
    if (!SW.circleLive(Q) || Q.finale) return;
    if (Q.circle_phase === 1 && ((Q.emergency_powers || 0) >= 6 || (Q.war && Q.date - (Q.circle_formed_date || 0) >= 12))) Q.circle_phase = 2;
    // in consolidation each seeks a power, and his trust grows; in rivalry they quarrel about every nine months
    for (var j = 0; j < SW.CIRCLE_IDS.length; j++) {
      var id = SW.CIRCLE_IDS[j];
      if (!SW.circleIn(Q, id)) continue;
      if (Q.circle_phase === 1 && Q['cir_' + id] >= 1 && Q['cir_' + id] < 4.5) Q['cir_' + id] = Math.min(4.5, Q['cir_' + id] + 0.15 * (rf || 1));
      SW.circleCheckLost(Q, id);
    }
    if (Q.circle_phase >= 2) {
      Q.circle_clash_timer = (Q.circle_clash_timer || 0) - 1;
      if (Q.circle_clash_timer <= 0 && !Q.circle_clash_ready) {
        var opts = SW.CIRCLE_CLASHES.filter(function (c) { return SW.circleIn(Q, c.a) && SW.circleIn(Q, c.b) && !SW.circleLost(Q, c.a) && !SW.circleLost(Q, c.b); });
        if (opts.length) {
          var c = opts[Math.floor(SW.rnd() * opts.length) % opts.length];
          var win = (Q['cir_' + c.a] || 0) > (Q['cir_' + c.b] || 0) ? c.a : ((Q['cir_' + c.b] || 0) > (Q['cir_' + c.a] || 0) ? c.b : (SW.rnd() < 0.5 ? c.a : c.b));
          var lose = win === c.a ? c.b : c.a;
          Q['cir_' + win] = Math.min(6, (Q['cir_' + win] || 0) + 0.5); Q['cir_' + lose] = (Q['cir_' + lose] || 0) - 0.75;
          Q.circle_clash_ready = 1; Q.circle_clashes = (Q.circle_clashes || 0) + 1;
          Q.cl_win = SW.CIRCLE[win].name; Q.cl_lose = SW.CIRCLE[lose].name; Q.cl_over = c.over; Q.cl_lose_id = lose; Q.cl_win_id = win;
          Q.cl_lose_word = SW.trustWord(Q['cir_' + lose]);
          SW.circleCheckLost(Q, lose);
        }
        Q.circle_clash_timer = 3;
      }
    }
  };
  // a figure who has lost his trust stops serving him, with consequences for each
  SW.circleCheckLost = function (Q, id) {
    if (Q['cir_lost_' + id] || (Q['cir_' + id] || 0) >= 1 || SW.CIRCLE[id].gone(Q)) return;
    Q['cir_lost_' + id] = 1; Q.circle_lost_n = (Q.circle_lost_n || 0) + 1;
    if (id === 'hill') { if (Q.banks_seized) Q.banks_seized = 0; SW.guildPatience(Q, 10, 'San Hill out of favour'); }
    if (id === 'admiralty') Q.navy_loyalty = Math.min(100, (Q.navy_loyalty || 50) + 6);
    Q.circle_fall_ready = 1; Q.circle_fall_who = SW.CIRCLE[id].name; Q.circle_fall_id = id;
  };
  // what each lost figure means
  SW.CIRCLE_LOST_TEXT = {
    amedda: 'The Vice Chair no longer rules our bills out of order for him.',
    tarkin: 'Tarkin will not bring the Security Bloc out for him when the time comes, or not with any heart.',
    hill: 'The Banking Clan\'s purse is closed to the Chancellery, and the guilds breathe easier.',
    admiralty: 'The admirals look to the Senate now, though some of them may yet look to themselves.'
  };
  // our card: leak a rival's deals, court a disaffected figure, or expose the whole bargain
  SW.circleTarget = function (Q, kind) {
    var ids = SW.CIRCLE_IDS.filter(function (x) { return SW.circleIn(Q, x) && !SW.circleLost(Q, x); });
    if (kind === 'leak') { ids.sort(function (a, b) { return (Q['cir_' + b] || 0) - (Q['cir_' + a] || 0); }); return ids[0] || ''; }
    if (kind === 'court') { ids = ids.filter(function (x) { return x !== 'tarkin' && (Q['cir_' + x] || 0) < 2; }); ids.sort(function (a, b) { return (Q['cir_' + a] || 0) - (Q['cir_' + b] || 0); }); return ids[0] || ''; }
    return '';
  };
  SW.circleLeak = function (Q) {
    var id = SW.circleTarget(Q, 'leak'), rv = SW.CIRCLE_RIVAL[id];
    if (!id) return '';
    Q.capital -= 1; Q['cir_' + id] -= 1.5; if (rv && SW.circleIn(Q, rv)) Q['cir_' + rv] = Math.min(6, (Q['cir_' + rv] || 0) + 0.5);
    Q.cl_target = SW.CIRCLE[id].name; Q.cl_target_word = SW.trustWord(Q['cir_' + id]); Q.circle_leaks = (Q.circle_leaks || 0) + 1;
    SW.circleCheckLost(Q, id);
    return id;
  };
  SW.circleCourt = function (Q) {
    var id = SW.circleTarget(Q, 'court');
    if (!id) return '';
    Q.capital -= 1; Q['cir_' + id] = 0; Q['cir_out_' + id] = 0;
    if (id === 'admiralty') Q.navy_loyalty = Math.min(100, (Q.navy_loyalty || 50) + 10);
    if (id === 'amedda') { Q.evidence += 2; Q.evidence_sources = (Q.evidence_sources || 0) + 1; }
    if (id === 'hill') Q.debt = Math.max(0, (Q.debt || 0) - 3);
    Q.cl_target = SW.CIRCLE[id].name; Q.circle_courted = (Q.circle_courted || 0) + 1; Q['cir_courted_' + id] = 1;
    SW.circleCheckLost(Q, id);
    return id;
  };
  SW.circleExpose = function (Q) {
    Q.capital -= 2; Q.evidence_public = (Q.evidence_public || 0) + 1; Q.circle_exposed = 1;
    for (var i = 0; i < SW.CIRCLE_IDS.length; i++) { var id = SW.CIRCLE_IDS[i]; if (SW.circleIn(Q, id)) { Q['cir_' + id] -= 1; SW.circleCheckLost(Q, id); } }
  };
  // at his final move: those he trusts stand with him, those he has lost stand against him
  SW.circleForces = function (Q) {
    var his = 0, ours = 0;
    if (!Q.circle_formed || Q.sidious_defeated) return {his: 0, ours: 0};
    for (var i = 0; i < SW.CIRCLE_IDS.length; i++) {
      var id = SW.CIRCLE_IDS[i];
      if (!SW.circleIn(Q, id)) continue;
      var t = Q['cir_' + id] || 0;
      if (t >= 4) his += 0.5; else if (t < 1) ours += 0.5;
    }
    return {his: his, ours: ours};
  };
  SW.circleHTML = function (Q) {
    if (!Q.circle_formed) return '';
    return SW.CIRCLE_IDS.filter(function (x) { return !SW.CIRCLE[x].gone(Q); }).map(function (x) {
      return '<b>' + SW.CIRCLE[x].name + '</b> (' + SW.CIRCLE[x].role + '): ' + SW.trustWord(Q['cir_' + x] || 0);
    }).join('; ') + '.';
  };

  // ------------------------------------------------------------------ Coruscant's own government and its Security Force
  // The Coruscant Planetary Council is elected on its own cycle from the Core's support, weighted for the capital world.
  // Whoever governs it commands the Coruscant Security Force, whose loyalty counts when the Republic's fate is decided.
  SW.CSC_WEIGHTS = {mod: 1.2, pal: 1.3, guild: 1.1, sec: 1.0, rc: 0.9, ind: 0.8, rim: 0.3, rfc: 0.2};
  SW.CSC_FIRST = 18; SW.CSC_GAP = 48;
  SW.cscSeats = function (Q) {
    var raw = {}, tot = 0, b, out = {}, list = [];
    for (var i = 0; i < Q.parties.length; i++) {
      b = Q.parties[i];
      if (!SW.CSC_WEIGHTS[b]) continue;
      raw[b] = Math.max(0, SW.regionRaw(Q, 'core', b)) * SW.CSC_WEIGHTS[b]; tot += raw[b];
    }
    // largest remainder to 100 seats
    var rem = [], used = 0;
    for (b in raw) { var x = tot > 0 ? 100 * raw[b] / tot : 0; out[b] = Math.floor(x); used += out[b]; rem.push([b, x - out[b]]); }
    rem.sort(function (a, c) { return c[1] - a[1]; });
    for (var j = 0; used < 100 && j < rem.length; j++, used++) out[rem[j][0]]++;
    for (b in SW.CSC_WEIGHTS) Q['csc_' + b] = out[b] || 0;
    for (b in out) if (out[b] > 0) list.push(b);
    list.sort(function (a, c) { return out[c] - out[a]; });
    Q.csc_parties = list;
    return out;
  };
  SW.cscSum = function (Q, blocs) { var n = 0; for (var i = 0; i < blocs.length; i++) n += Q['csc_' + blocs[i]] || 0; return n; };
  SW.cscWilling = function (Q, blocs) {
    if (SW.coldPair(Q, blocs)) return false;
    for (var i = 0; i < blocs.length; i++) for (var j = 0; j < blocs.length; j++) if (i !== j && SW.leaderRefuses(Q, blocs[i], blocs[j])) return false;
    return true;
  };
  // the coalitions that could govern Coruscant: a majority of the Council, every member willing, none surplus
  SW.cscOptions = function (Q) {
    var ps = (Q.csc_parties || []).slice(), out = [];
    var sub = function (start, cur) {
      if (cur.length && SW.cscSum(Q, cur) > 50) {
        var minimal = cur.every(function (b) { return SW.cscSum(Q, cur.filter(function (x) { return x !== b; })) <= 50; });
        if (minimal && SW.cscWilling(Q, cur)) out.push(cur.slice());
        return;
      }
      if (cur.length >= 3) return;
      for (var i = start; i < ps.length; i++) { cur.push(ps[i]); sub(i + 1, cur); cur.pop(); }
    };
    sub(0, []);
    out.sort(function (a, b) { return SW.cscSum(Q, a) - SW.cscSum(Q, b); });
    return out;
  };
  SW.cscName = function (Q, blocs) {
    if (!blocs || !blocs.length) return Q.csc_federal_until > Q.date ? 'the Chancellery\'s administrator' : 'no government';
    var lead = blocs.slice().sort(function (a, b) { return (Q['csc_' + b] || 0) - (Q['csc_' + a] || 0); })[0];
    return blocs.length === 1 ? 'the ' + SW.name(Q, lead) + ' alone' :
      'the ' + SW.name(Q, lead) + ' with the ' + blocs.filter(function (b) { return b !== lead; }).map(function (b) { return SW.name(Q, b); }).join(' and the ');
  };
  // an election: seats, and what we can do with them
  SW.cscElection = function (Q) {
    SW.cscSeats(Q);
    var opts = SW.cscOptions(Q), ours = opts.filter(function (o) { return o.indexOf('rc') >= 0; }).slice(0, 3);
    Q.csc_opt_n = ours.length;
    for (var i = 1; i <= 3; i++) {
      var o = ours[i - 1] || [];
      Q['csc_opt' + i] = o.join(',');
      Q['csc_opt' + i + '_label'] = o.length ? (o.length === 1 ? 'Govern Coruscant alone (' + SW.cscSum(Q, o) + ' seats).' :
        'Govern Coruscant with the ' + o.filter(function (b) { return b !== 'rc'; }).map(function (b) { return SW.name(Q, b); }).join(' and the ') + ' (' + SW.cscSum(Q, o) + ' seats).') : ' ';
    }
    var others = opts.filter(function (o) { return o.indexOf('rc') < 0; });
    Q.csc_alt = others.length ? others[0].join(',') : '';
    Q.csc_result_html = (Q.csc_parties || []).map(function (b) { return SW.span(Q, b, SW.name(Q, b)) + ' ' + Q['csc_' + b]; }).join(', ');
    Q.csc_fell_note = Q.csc_fell ? 'The last government of Coruscant fell apart, and the Council returns to the voters early. ' : ' ';
    Q.csc_fell = 0;
  };
  SW.cscSet = function (Q, blocs) {
    Q.csc_govt = blocs.slice();
    Q.csc_govt_name = SW.cscName(Q, blocs);
    Q.csc_election_ready = 0; Q.csc_next = Q.date + SW.CSC_GAP; Q.csc_elections = (Q.csc_elections || 0) + 1;
    if (blocs.length) { Q.csc_fails = 0; for (var i = 0; i < blocs.length; i++) if (blocs[i] !== 'rc') Q[blocs[i] + '_relation'] = (Q[blocs[i] + '_relation'] || 0) + (blocs.indexOf('rc') >= 0 ? 2 : 0); }
    if (blocs.indexOf('rc') >= 0) Q.csc_ours = (Q.csc_ours || 0) + 1;
  };
  // our choice: govern with option n, or stay in opposition
  SW.cscChoose = function (Q, n) {
    var o = n ? (Q['csc_opt' + n] || '').split(',').filter(Boolean) : [];
    if (o.length) { SW.cscSet(Q, o); Q.csc_outcome = 'ours'; return; }
    var alt = (Q.csc_alt || '').split(',').filter(Boolean);
    if (alt.length) { SW.cscSet(Q, alt); Q.csc_outcome = 'theirs'; return; }
    // no one can govern: new elections in six months, and after two failures the Chancellery may take over
    Q.csc_fails = (Q.csc_fails || 0) + 1; Q.csc_election_ready = 0; Q.csc_govt = [];
    if (Q.csc_fails >= 2 && Q.chp_governors_state === 'held') {
      Q.csc_federal_until = Q.date + 12; Q.csc_next = Q.date + 12; Q.csc_outcome = 'federal'; Q.csc_fails = 0; Q.csc_federal_times = (Q.csc_federal_times || 0) + 1;
    } else { Q.csc_next = Q.date + 6; Q.csc_outcome = 'none'; }
    Q.csc_govt_name = SW.cscName(Q, []);
  };
  // each turn: elections come due, coalitions fall apart, and the force drifts toward its masters
  SW.cscTick = function (Q, rf) {
    if (Q.finale || Q.game_ending) return;
    var gov = (Q.csc_govt || []).filter(function (b) { return Q.parties.indexOf(b) >= 0; });
    Q.csc_govt = gov;
    if (gov.length >= 2 && !SW.cscWilling(Q, gov)) { Q.csc_govt = []; Q.csc_fell = 1; Q.csc_falls = (Q.csc_falls || 0) + 1; Q.csc_next = Math.min(Q.csc_next || 0, Q.date + 3); Q.csc_govt_name = 'no government'; }
    if (!Q.csc_election_ready && Q.date >= (Q.csc_next || SW.CSC_FIRST)) Q.csc_election_ready = 1;
    var t = 0.5, g = Q.csc_govt || [];
    if (Q.csc_federal_until > Q.date) t = (Q.pal_chancellor || Q.puppet_chancellor) ? 0.1 : 0.45;
    else if (g.length) {
      if (g.indexOf('rc') >= 0) t += 0.15 + (SW.cscLead(Q) === 'rc' ? 0.1 : 0);
      if (g.indexOf('mod') >= 0 && Q.mod_wing === 'ruusan') t += 0.05;
      if (g.indexOf('ind') >= 0) t += 0.05;
      if (g.indexOf('pal') >= 0) t -= 0.25;
      if (g.indexOf('sec') >= 0) t -= (Q.sec_wing === 'human_first' ? 0.15 : 0.05);
    }
    t = SW.clamp(t, 0.05, 0.95);
    Q.csf_loyalty = SW.clamp((Q.csf_loyalty >= 0 ? Q.csf_loyalty : 0.5) + (t - (Q.csf_loyalty >= 0 ? Q.csf_loyalty : 0.5)) * Math.min(1, 0.25 * (rf || 1)), 0, 1);
    Q.csc_govt_name = SW.cscName(Q, Q.csc_govt || []);
  };
  SW.cscLead = function (Q) {
    var g = Q.csc_govt || [];
    return g.slice().sort(function (a, b) { return (Q['csc_' + b] || 0) - (Q['csc_' + a] || 0); })[0] || '';
  };
  SW.CSF_WORDS = [[0.06, 'completely disloyal'], [0.19, 'very disloyal'], [0.31, 'generally disloyal'], [0.41, 'mostly disloyal'], [0.54, 'divided'], [0.71, 'mostly loyal'], [0.95, 'generally loyal'], [1.01, 'completely loyal']];
  SW.csfWord = function (v) { for (var i = 0; i < SW.CSF_WORDS.length; i++) if (v < SW.CSF_WORDS[i][0]) return SW.CSF_WORDS[i][1]; return 'completely loyal'; };

  // ------------------------------------------------------------------ mergers our politics can bring about
  // The Republic Union: two weakened centre blocs on good terms join. The Rim Reunited: a small Rim splinter rejoins the Rim.
  SW.UNION_MAX = 10;
  SW.unionPossible = function (Q) {
    var gov = Q.govt_blocs || [];
    return !Q.union_done && !Q.finale && !Q.game_ending && Q.date >= 24 && Q.parties.indexOf('mod') >= 0 && Q.parties.indexOf('ind') >= 0 &&
      (Q.mod_r || 0) < SW.UNION_MAX && (Q.ind_r || 0) < SW.UNION_MAX && Q.chancellor_bloc !== 'mod' && Q.chancellor_bloc !== 'ind' && !(gov.indexOf('mod') >= 0 && gov.indexOf('ind') >= 0) &&
      ['ruusan', 'establishment'].indexOf(Q.mod_wing) >= 0 && ['brokers', 'neutralists'].indexOf(Q.ind_wing) >= 0 && SW.rel(Q, 'mod', 'ind') >= 55;
  };
  // the bloc a splinter left, and whether that bloc is now led by a wing close enough to take it back
  SW.reunionParent = function (Q) {
    var k = Q.rfc_kind;
    if (k === 'rimward') return 'rim';
    return SW.WINGS[k] && SW.WINGS[k].bloc !== 'rfc' ? SW.WINGS[k].bloc : '';
  };
  SW.reunionKin = function (Q) {
    var k = Q.rfc_kind, par = SW.reunionParent(Q), pw = par ? Q[par + '_wing'] : '';
    if (!pw || !SW.WINGS[pw]) return false;
    if (k === 'rimward') return pw === 'populists' || pw === 'radicals';
    return pw === k || SW.ideoDistance(SW.wingIdeo(Q, k), SW.wingIdeo(Q, pw)) <= 0.4;
  };
  SW.reunionPossible = function (Q) {
    var par = SW.reunionParent(Q);
    return !Q.reunion_done && !Q.finale && !Q.game_ending && Q.parties.indexOf('rfc') >= 0 && !!par && Q.parties.indexOf(par) >= 0 &&
      (Q.rfc_r || 0) < 6 && Q.date - (Q.rfc_since || 0) >= 24 && SW.reunionKin(Q) && !SW.farrCanReturn(Q);
  };
  SW.mergerNames = function (Q) {
    Q.mod_name_now = SW.name(Q, 'mod'); Q.ind_name_now = SW.name(Q, 'ind'); Q.rfc_name_now = SW.name(Q, 'rfc');
    var par = SW.reunionParent(Q) || 'rim';
    Q.reunion_parent = par; Q.reunion_parent_name = SW.name(Q, par);
    Q.reunion_wing_name = (Q[par + '_wing'] && SW.WINGS[Q[par + '_wing']]) ? SW.WINGS[Q[par + '_wing']].name : 'its new leaders';
  };
  SW.mergerCheck = function (Q) {
    SW.mergerNames(Q);
    Q.union_ready = SW.unionPossible(Q) ? 1 : 0;
    Q.reunion_ready = SW.reunionPossible(Q) ? 1 : 0;
  };
  // one bloc joins another as a whole: its chairs and its place in government pass to the bloc it joins
  SW.blocJoin = function (Q, from, into, name) {
    if (Q.congress_ready === from) { Q.congress_ready = ''; Q.congress_go = 0; }
    Q[from + '_congress_due'] = 9999; Q[from + '_congress_why'] = '';
    for (var c = 0; c < SW.COMMITTEES.length; c++) if (Q['chair_' + SW.COMMITTEES[c]] === from) Q['chair_' + SW.COMMITTEES[c]] = into;
    var gov = Q.govt_blocs || [], inGov = gov.indexOf(from) >= 0;
    if (Q.chancellor_bloc === from) Q.chancellor_bloc = into;
    SW.mergeBloc(Q, from, into);
    if (inGov && (Q.govt_blocs || []).indexOf(into) < 0) { Q.govt_blocs = (Q.govt_blocs || []).concat([into]); Q[into + '_in_govt'] = 1; }
    if (name) Q[into + '_name'] = name;
    SW.recomputeGovt(Q);
    SW.computeSupport(Q);
  };
  // the vote inside both blocs; we can encourage it (1 capital), stay out, or oppose it
  SW.unionVote = function (Q, how) {
    Q.union_done = 1; Q.union_ready = 0;
    var p = 0.45 + SW.clamp((SW.rel(Q, 'mod', 'ind') - 50) / 100, 0, 0.25) + (how === 'encourage' ? 0.25 : (how === 'oppose' ? -0.3 : 0));
    if (how === 'encourage') Q.capital -= 1;
    Q.union_passed = SW.rnd() < p ? 1 : 0;
    if (how === 'oppose') { Q.mod_relation -= 3; Q.ind_relation -= 3; }
    if (Q.union_passed) {
      SW.blocJoin(Q, 'ind', 'mod', 'Republic Union');
      if (SW.wingActive(Q, 'ruusan')) SW.wingShift(Q, 'ruusan', 6);
      if (how === 'encourage') Q.mod_relation += 6;
      Q.mergers = (Q.mergers || 0) + 1;
    }
    SW.mergerNames(Q);
    return Q.union_passed;
  };
  SW.reunionResolve = function (Q, how) {
    Q.reunion_done = 1; Q.reunion_ready = 0;
    if (how === 'home') {
      // as when Farr brings the Rim Freedom Caucus home: our Rimward wing returns, calmer
      Q.capital -= 2;
      SW.blocJoin(Q, 'rfc', 'rc');
      Q.farr_returned = 1; Q.rimward_split = 0; Q.rfc_formed = 0;
      Q.rimward_strength = Math.max(Q.rimward_strength || 0, 25); Q.rad_rimward = Math.min(Q.rad_rimward || 0, 15);
      SW.normCaucus(Q);
      Q.reunion_to = 'rc';
    } else {
      var par = SW.reunionParent(Q), k = Q.rfc_kind;
      SW.blocJoin(Q, 'rfc', par);
      // a wing of the bloc that walked out comes back to it; our own Rimward wing's party adds to the Rim's ruling wing
      if (SW.WINGS[k] && SW.WINGS[k].bloc === par) { Q['wing_gone_' + k] = 0; Q['wing_' + k] = 0; SW.normWings(Q, par); SW.wingShift(Q, k, 12); }
      else if (Q[par + '_wing'] && SW.wingActive(Q, Q[par + '_wing'])) SW.wingShift(Q, Q[par + '_wing'], 4);
      Q.rfc_formed = 0;
      if (how === 'welcome') Q[par + '_relation'] = (Q[par + '_relation'] || 0) + 4;
      Q.reunion_to = par;
    }
    Q.mergers = (Q.mergers || 0) + 1;
  };
  SW.reunionHomeOk = function (Q) { return Q.rfc_kind === 'rimward' && Q.adv_farr && !Q.farr_dead && (Q.rfc_relation || 0) >= 50 && Q.capital >= 2; };

  // A partner that brings down a Caucus government will not serve with the Caucus again for a while.
  SW.walkout = function (Q, months, bloc) {
    if (!bloc) {
      var partners = (Q.govt_blocs || []).filter(function (b) { return b !== 'rc'; });
      partners.sort(function (a, b) { return (Q[a + '_relation'] || 0) - (Q[b + '_relation'] || 0); });
      bloc = partners[0] || Q.strain_bloc || '';
    }
    if (!bloc || bloc === 'rc') return '';
    Q.walkout_bloc = bloc;
    Q.walkout_until = Q.date + (months || 24);
    Q.walkout_name = SW.name(Q, bloc);
    Q[bloc + '_relation'] = (Q[bloc + '_relation'] || 0) - 10;
    Q[bloc + '_grudge'] = (Q[bloc + '_grudge'] || 0) + 1.5;
    return bloc;
  };

  SW.recomputeGovt = function (Q) {
    var blocs = Q.govt_blocs || [];
    // drop blocs that left the senate
    blocs = blocs.filter(function (b) { return Q.parties.indexOf(b) >= 0; });
    Q.govt_blocs = blocs;
    Q.govt_seats = SW.seats(Q, blocs);
    Q.minority_govt = Q.govt_seats < 50 ? 1 : 0;
    Q.rc_in_govt = blocs.indexOf('rc') >= 0 ? 1 : 0;
    Q.rc_chancellor = Q.chancellor_bloc === 'rc' ? 1 : 0;
    // a ceasefire our Chancellor called lapses if the Caucus loses the office before the conference meets
    if (Q.chan_peace_stage === 1 && !Q.rc_chancellor) { Q.chan_peace_stage = 3; Q.chan_ceasefire_failed = 1; }
    Q.pal_chancellor = Q.chancellor === 'Palpatine' ? 1 : 0;
    Q.puppet_chancellor = (Q.chancellor_bloc === 'pal' && Q.chancellor !== 'Palpatine') ? 1 : 0;
    var chairs = 0;
    for (var i = 0; i < SW.COMMITTEES.length; i++) if (Q['chair_' + SW.COMMITTEES[i]] === 'rc') chairs++;
    Q.rc_chairs = chairs;
    Q.rc_has_access = (Q.rc_in_govt || chairs > 0) ? 1 : 0;
    SW.palStrings(Q);
  };
  // "the Core Moderates and the Independents"
  SW.listNames = function (Q, blocs) {
    var n = (blocs || []).map(function (b) { return 'the ' + SW.name(Q, b); });
    return n.length <= 1 ? (n[0] || '') : n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1];
  };
  // A Caucus minority government leans on blocs outside it: the friendliest first, until together they hold a majority.
  SW.minoritySupporters = function (Q, govt) {
    govt = govt || Q.govt_blocs || [];
    var pool = (Q.parties || []).filter(function (b) {
      return b !== 'rc' && b !== 'cis' && govt.indexOf(b) < 0 && SW.relOk(Q, 'rc', b) && !(b === Q.walkout_bloc && Q.date < (Q.walkout_until || -99));
    });
    pool.sort(function (a, b) { return SW.rel(Q, 'rc', b) - SW.rel(Q, 'rc', a); });
    var sup = [];
    for (var i = 0; i < pool.length && SW.seats(Q, govt.concat(sup)) < 50; i++) sup.push(pool[i]);
    return sup;
  };
  SW.isCaucusMinority = function (Q) { return !!(Q.rc_chancellor && Q.rc_in_govt && Q.minority_govt); };
  // Keep the supporters while they last; the threshold a government falls at; the mood word it shows.
  SW.syncSupporters = function (Q) {
    if (SW.isCaucusMinority(Q)) {
      var had = Q.minority_support || [];
      var cur = had.filter(function (b) { return Q.parties.indexOf(b) >= 0 && (Q.govt_blocs || []).indexOf(b) < 0; });
      if (!cur.length || cur.length !== had.length) cur = SW.minoritySupporters(Q);
      Q.minority_support = cur;
    } else Q.minority_support = [];
    Q.minority_support_names = SW.listNames(Q, Q.minority_support); Q.minority_support_n = Q.minority_support.length;
    Q.collapse_at = SW.isCaucusMinority(Q) ? 3 : 4;
    Q.coalition_mood_v = (Q.coalition_dissent || 0) + (4 - Q.collapse_at);
  };
  // Whoever a minority government loses first: the least friendly of its partners and supporters.
  SW.minorityLeaver = function (Q) {
    var s = (Q.govt_blocs || []).filter(function (b) { return b !== 'rc'; }).concat(Q.minority_support || []);
    s.sort(function (a, b) { return SW.rel(Q, 'rc', a) - SW.rel(Q, 'rc', b); });
    return s[0] || '';
  };

  SW.coalitionName = function (Q, blocs) {
    var has = function (b) { return blocs.indexOf(b) >= 0; };
    if (has('rc')) {
      if (has('mod') && has('rim') && has('sec')) return 'Unity Government';
      if (has('mod') && has('guild')) return 'Grand Concord';
      if (has('rim') && !has('mod')) return 'Rimward Compact';
      if (has('mod')) return 'Reform Concord';
      if (has('pal')) return Q && Q.chancellor_bloc === 'pal' ? 'Chancellor\'s Coalition' : 'Naboo Compact';
      return 'Caucus Government';
    }
    if (has('pal') && has('sec')) return 'Security Coalition';
    if (has('mod') && has('guild')) return 'Commerce Coalition';
    // a short adjective for the leading bloc: "the Moderate-led Coalition", "the Security Government"
    var lead = blocs[0] || 'mod';
    var palAdj = Q && Q.chancellor_bloc === 'pal' ? 'Chancellor\'s' : 'Chommell';
    var adj = {mod: 'Moderate', rim: 'Rimward', sec: 'Security', ind: 'Independent', guild: 'Commerce', rfc: 'Rim Freedom', cis: 'Separatist', pal: palAdj}[lead] || 'Senate';
    if (blocs.length <= 1) return adj + ' Government';
    return lead === 'pal' ? palAdj + ' Coalition' : adj + '-led Coalition';
  };

  // affinity of bloc a towards bloc b (dynamic)
  SW.affinity = function (Q, a, b) {
    var base = (SW.AFFINITY[a] && SW.AFFINITY[a][b] !== undefined) ? SW.AFFINITY[a][b] : 20;
    if (Q.rfc_kind && Q.rfc_kind !== 'rimward' && (a === 'rfc' || b === 'rfc') && a !== b) {
      var pa = a === 'rfc' ? SW.RFC_PROXY[Q.rfc_kind] : a, pb = b === 'rfc' ? SW.RFC_PROXY[Q.rfc_kind] : b;
      base = (a === 'rc' || b === 'rc') ? 55 : ((SW.AFFINITY[pa] && SW.AFFINITY[pa][pb] !== undefined) ? SW.AFFINITY[pa][pb] : 20);
    }
    if (b === 'rc' && a !== 'rc') base += ((Q[a + '_relation'] || 30) - 40) * 0.8 + SW.chairAppeal(Q, a);
    // Palpatine's bloc cools as we grow close to the Temple
    if (a === 'pal' && b === 'rc') base -= SW.jediTies(Q) * 15;
    if (a === 'rc' && b !== 'rc') base += ((Q[b + '_relation'] || 30) - 40) * 0.5;
    if (b === 'pal' && a !== 'pal') {
      base += (Q.corruption - 55) * 0.4 + (Q.fear - 30) * 0.4 + Q.grand_plan * 0.15 - Q.evidence_public * 6;
      if (Q.naboo_sympathy) base += 15;
    }
    if (b === 'mod' && Q.valorum_scandal && Q.mod_leader === 'Finis Valorum') base -= 15;
    if (Q['bonus_' + a + '_for_' + b]) base += Q['bonus_' + a + '_for_' + b];
    if (a !== b) {
      var La = SW.leader(Q, a);
      base += ((La.likes && La.likes[b]) || 0) + (0.5 - SW.firm(Q, a)) * 16;
      if (SW.leaderRefuses(Q, a, b)) base -= 20;
    }
    // incumbency: partners stick with a Chancellor who has governed well
    if (Q.el_active && b === Q.chancellor_bloc && Q.elections_held > 0) {
      var record = (Q.faith - 52) * 0.9 + (58 - Q.corruption) * 0.35 - Q.coalition_dissent * 3 - (Q.war && Q.war_balance < 0 ? 6 : 0);
      base += ((Q.govt_blocs || []).indexOf(a) >= 0 ? 10 : (record > 0 ? 3 : 0)) + record;
    }
    return base;
  };

  // Chancellor election: each bloc backs the candidate it likes most.
  // opts.exact: no noise (a reliable whip count); opts.fog: the fixed errors of a rough count; opts.seatKey: '_r' or '_votes'
  SW.runElection = function (Q, candidates, opts) {
    opts = opts || {};
    var sk = opts.seatKey || '_r';
    var tally = {}, votes = {};
    for (var c = 0; c < candidates.length; c++) tally[candidates[c]] = 0;
    for (var i = 0; i < Q.parties.length; i++) {
      var bloc = Q.parties[i];
      var seats = Q[bloc + sk] || 0;
      // a bloc with a candidate votes for itself
      if (candidates.indexOf(bloc) >= 0) { tally[bloc] += seats; votes[bloc] = {to: bloc, own: 1}; continue; }
      // the Caucus follows its endorsement
      if (bloc === 'rc' && Q.el_backing && candidates.indexOf(Q.el_backing) >= 0) { tally[Q.el_backing] += seats; votes[bloc] = {to: Q.el_backing, own: 1}; continue; }
      var best = null, bestV = -999, second = null, secondV = -999;
      for (var k = 0; k < candidates.length; k++) {
        var noise = opts.exact ? 0 : (opts.fog ? SW.whipFog(Q, bloc, candidates[k]) : SW.rnd() * 10 - 5);
        var v = SW.affinity(Q, bloc, candidates[k]) + ((Q[candidates[k] + sk] || 0) - 12) * 0.8 + noise;
        if (v > bestV) { second = best; secondV = bestV; best = candidates[k]; bestV = v; }
        else if (v > secondV) { second = candidates[k]; secondV = v; }
      }
      // close preferences split the bloc
      if (second && bestV - secondV < 8) {
        tally[best] += seats * 0.6; tally[second] += seats * 0.4;
        votes[bloc] = {to: best, alt: second};
      } else {
        tally[best] += seats;
        votes[bloc] = {to: best};
      }
    }
    SW._lastVotes = votes;
    var result = [];
    for (var cand in tally) result.push({bloc: cand, share: SW.round1(tally[cand])});
    result.sort(function (x, y) { return y.share - x.share; });
    return result;
  };

  // Winner (not rc) assembles a coalition by affinity. Returns array of blocs.
  // A Chancellor builds a coalition in order of their relationship with each party, until it holds a majority.
  // No one joins who would sit with a bloc they are too cold toward (each leader sets the bar: SW.joinMin).
  SW.formCoalitionAuto = function (Q, leader, allowRc, exclude) {
    var members = [leader];
    var seats = Q[leader + '_r'] || 0;
    var others = Q.parties.filter(function (b) { return b !== leader && (allowRc || b !== 'rc') && b !== 'cis' && (!exclude || exclude.indexOf(b) < 0); });
    others.sort(function (a, b) { return SW.rel(Q, leader, b) - SW.rel(Q, leader, a); });
    for (var i = 0; i < others.length && seats < 50; i++) {
      var o = others[i], ok = true;
      for (var m = 0; m < members.length; m++) if (!SW.relOk(Q, members[m], o)) { ok = false; break; }
      if (!ok || SW.coalitionBlock(Q, members.concat([o]))) continue;
      members.push(o);
      seats += Q[o + '_r'] || 0;
    }
    return members;
  };

  // Options for an rc-led coalition: list of {name, blocs, seats, ok}
  SW.rcCoalitionOptions = function (Q) {
    var combos = [
      ['rc', 'mod', 'ind'], ['rc', 'rim', 'ind'], ['rc', 'mod', 'guild', 'ind'],
      ['rc', 'mod', 'rim', 'ind'], ['rc', 'mod', 'rim', 'sec', 'ind'], ['rc', 'rfc', 'rim', 'ind'],
      ['rc', 'mod', 'sec', 'ind']
    ];
    var out = [];
    for (var i = 0; i < combos.length; i++) {
      var bl = combos[i].filter(function (b) { return Q.parties.indexOf(b) >= 0; });
      if (bl.length < 2) continue;
      var minRel = 100;
      for (var j = 1; j < bl.length; j++) minRel = Math.min(minRel, (Q[bl[j] + '_relation'] || 0) + SW.chairAppeal(Q, bl[j]) / 2);
      var cp = SW.coldPair(Q, bl);
      out.push({name: SW.coalitionName(Q, bl), blocs: bl, seats: SW.seats(Q, bl), minRel: minRel, cold: cp ? SW.coldPairText(Q, cp) : '', coldPair: cp, block: SW.coalitionBlock(Q, bl)});
    }
    // the coalition the Caucus would build in order of its own relations, if it is new and reaches a majority
    var gen = SW.formCoalitionAuto(Q, 'rc', true);
    var genKey = gen.slice().sort().join(',');
    var dup = out.some(function (o) { return o.blocs.slice().sort().join(',') === genKey; });
    if (gen.length >= 2 && !dup && SW.seats(Q, gen) >= 50) out.push({name: SW.coalitionName(Q, gen), blocs: gen, seats: SW.seats(Q, gen), minRel: 0, cold: '', coldPair: null, block: '', generated: 1});
    return out;
  };

  // Hand out committee chairs that the player did not take.
  // which partner each committee goes to, in order of preference
  SW.CHAIR_PREFS = {finance: ['guild', 'mod', 'ind', 'pal', 'sec', 'rim'], judiciary: ['mod', 'pal', 'ind', 'sec', 'rim', 'guild'],
    security: ['sec', 'pal', 'mod', 'ind', 'guild', 'rim'], rimaffairs: ['rim', 'ind', 'mod', 'pal', 'guild', 'sec'],
    constitution: ['mod', 'ind', 'pal', 'sec', 'guild', 'rim'], jedi: ['mod', 'ind', 'rim', 'sec', 'pal', 'guild']};
  SW.assignChairs = function (Q) {
    var partners = Q.govt_blocs.filter(function (b) { return b !== 'rc'; });
    if (!partners.length) partners = ['ind'];
    var prefs = SW.CHAIR_PREFS;
    for (var i = 0; i < SW.COMMITTEES.length; i++) {
      var c = SW.COMMITTEES[i];
      if (Q['chair_' + c] === 'rc' && Q.rc_in_govt) continue;
      // a chair promised to a partner in coalition talks stays with it
      if (Q['chair_res_' + c] && Q['chair_' + c] && Q['chair_' + c] !== 'rc' && partners.indexOf(Q['chair_' + c]) >= 0) continue;
      var pick = partners[0];
      var pl = prefs[c];
      for (var k = 0; k < pl.length; k++) if (partners.indexOf(pl[k]) >= 0) { pick = pl[k]; break; }
      Q['chair_' + c] = pick;
    }
    SW.recomputeGovt(Q);
  };


  // ------------------------------------------------------------------ ministers
  // Each committee chair is held by a named senator of the bloc that holds it. The Caucus chooses its own;
  // other blocs appoint the first of theirs not already chairing a committee.
  SW.MINISTERS = {
    // the Caucus's own
    organa: {name: 'Bail Organa', world: 'Alderaan', bloc: 'rc', faction: 'inst'},
    breemu: {name: 'Bana Breemu', world: 'Humbarine', bloc: 'rc', faction: 'inst'},
    mothma: {name: 'Mon Mothma', world: 'Chandrila', bloc: 'rc', faction: 'pacifist'},
    amidala: {name: 'Padmé Amidala', world: 'Naboo', bloc: 'rc', faction: 'pacifist'},
    bendon: {name: 'Tendau Bendon', world: 'Ithor', bloc: 'rc', faction: 'pacifist'},
    papanoida: {name: 'Chi Eekway Papanoida', world: 'Pantora', bloc: 'rc', faction: 'pacifist'},
    darsana: {name: 'Darsana', world: 'Glee Anselm', bloc: 'rc', faction: 'hawk'},
    chuchi: {name: 'Riyo Chuchi', world: 'Pantora', bloc: 'rc', faction: 'rimward'},
    tills: {name: 'Meena Tills', world: 'Mon Cala', bloc: 'rc', faction: 'rimward'},
    ashe: {name: 'Jorin Ashe', world: 'Christophsis', bloc: 'rc', faction: 'rimward'},
    bel_iblis: {name: 'Garm Bel Iblis', world: 'Corellia', bloc: 'rc', faction: 'hawk'},
    holt: {name: 'Aren Holt', world: 'Commenor', bloc: 'rc', faction: 'hawk'},
    // the Core Moderates
    tessane: {name: 'Ivra Tessane', world: 'Corulag', bloc: 'mod'},
    bastel: {name: 'Lorne Bastel', world: 'Brentaal', bloc: 'mod'},
    marchant: {name: 'Sela Marchant', world: 'Coruscant', bloc: 'mod'},
    // the Commerce Guilds
    argente: {name: 'Passel Argente', world: 'Kooriva', bloc: 'guild'},
    po_nudo: {name: 'Po Nudo', world: 'Ando', bloc: 'guild'},
    toora: {name: 'Toonbuck Toora', world: 'Sy Myrth', bloc: 'guild'},
    // Palpatine's bloc
    greejatus: {name: 'Janus Greejatus', world: 'Kuat', bloc: 'pal'},
    sauro: {name: 'Sano Sauro', world: 'Coruscant', bloc: 'pal'},
    burtoni: {name: 'Halle Burtoni', world: 'Kamino', bloc: 'pal'},
    // the Rimward Coalition
    bar_gane: {name: 'Edcel Bar Gane', world: 'Roona', bloc: 'rim'},
    tikkes: {name: 'Tikkes', world: 'Mon Calamari', bloc: 'rim'},
    dorr: {name: 'Vena Dorr', world: 'Ryloth', bloc: 'rim'},
    // the Security Bloc
    rhee: {name: 'Cassel Rhee', world: 'Anaxes', bloc: 'sec'},
    vorne: {name: 'Hadrian Vorne', world: 'Eriadu', bloc: 'sec'},
    kintis: {name: 'Mara Kintis', world: 'Kuat', bloc: 'sec'},
    // the Independents
    valk: {name: 'Oren Valk', world: 'Bothawui', bloc: 'ind'},
    vandar: {name: 'Siri Vandar', world: 'Alsakan', bloc: 'ind'},
    dowmeia: {name: 'Tundra Dowmeia', world: 'Mon Calamari', bloc: 'ind'},
    // the Rim Freedom Caucus
    varo: {name: 'Kesh Varo', world: 'Ord Biniir', bloc: 'rfc'},
    tor: {name: 'Lissa Tor', world: 'Malastare', bloc: 'rfc'}
  };
  SW.pickMinister = function (Q, b, used, c) {
    for (var id in SW.MINISTERS) if (SW.MINISTERS[id].bloc === b && !used[id] && (b !== 'rc' || SW.ministerFree(Q, id))) return id;
    return 'gen_' + b + '_' + c;   // a bloc with more chairs than named senators
  };
  SW.ministerName = function (Q, id) {
    if (SW.MINISTERS[id]) return SW.MINISTERS[id].name;
    var b = (id || '').split('_')[1] || '';
    return b ? 'a senator of the ' + SW.name(Q, b) : '';
  };
  // Keep every chair's minister in step with the bloc that holds it. A chair the Caucus gains gets a
  // minister at once, and the Caucus is asked whom it wants.
  SW.syncMinisters = function (Q) {
    var used = {}, queue = (Q.appoint_queue || '').split(',').filter(function (x) { return x; });
    for (var i = 0; i < SW.COMMITTEES.length; i++) {
      var c = SW.COMMITTEES[i], b = Q['chair_' + c], m = Q['minister_' + c];
      if (b && m && Q['minister_' + c + '_bloc'] === b && !used[m]) used[m] = c;
      else if (m) Q['minister_' + c] = '';
    }
    for (var j = 0; j < SW.COMMITTEES.length; j++) {
      var cc = SW.COMMITTEES[j], bb = Q['chair_' + cc];
      if (!bb) { Q['minister_' + cc] = ''; Q['minister_' + cc + '_name'] = ''; Q['minister_' + cc + '_bloc'] = ''; continue; }
      var reappoint = bb === 'rc' && Q.reappoint_all;
      if (Q['minister_' + cc] && !reappoint) continue;
      if (!Q['minister_' + cc]) {
        var id = SW.pickMinister(Q, bb, used, cc);
        used[id] = cc;
        Q['minister_' + cc] = id; Q['minister_' + cc + '_name'] = SW.ministerName(Q, id); Q['minister_' + cc + '_bloc'] = bb;
        // a new bloc in the chair starts with a clean record
        if (Q['ministry_act_by_' + cc] !== bb) { Q['ministry_act_' + cc] = ''; Q['ministry_act_by_' + cc] = ''; }
      }
      if (bb === 'rc' && queue.indexOf(cc) < 0) queue.push(cc);
    }
    Q.reappoint_all = 0;
    // only chairs still ours wait for a choice
    queue = queue.filter(function (x) { return Q['chair_' + x] === 'rc'; });
    Q.appoint_queue = queue.join(',');
    Q.appoint_ready = (queue.length && !Q.finale && !Q.game_ending) ? 1 : 0;
  };
  // The appointment: up to three Caucus figures not chairing another committee (the current one among them).
  SW.appointOpen = function (Q) {
    var queue = (Q.appoint_queue || '').split(',').filter(function (x) { return x; });
    var c = queue[0] || '';
    Q.ap_com = c; Q.ap_com_name = SW.COMMITTEE_NAMES[c] || '';
    var busy = {};
    for (var i = 0; i < SW.COMMITTEES.length; i++) if (SW.COMMITTEES[i] !== c && Q['minister_' + SW.COMMITTEES[i]]) busy[Q['minister_' + SW.COMMITTEES[i]]] = 1;
    var free = [], seenFaction = {};
    for (var id in SW.MINISTERS) if (SW.MINISTERS[id].bloc === 'rc' && !busy[id] && SW.ministerFree(Q, id)) free.push(id);
    // the sitting minister first, then one of each faction, the most restless factions first, then anyone
    var order = Object.keys(SW.MINISTERS);
    var restless = function (id) { return Q['rad_' + SW.MINISTERS[id].faction] || 0; };
    free.sort(function (a, b) {
      var sit = (b === Q['minister_' + c] ? 1 : 0) - (a === Q['minister_' + c] ? 1 : 0);
      return sit || (restless(b) - restless(a)) || (order.indexOf(a) - order.indexOf(b));
    });
    var picks = [];
    for (var k = 0; k < free.length && picks.length < 3; k++) {
      var f = SW.MINISTERS[free[k]].faction;
      if (free[k] === Q['minister_' + c] || !seenFaction[f]) { picks.push(free[k]); seenFaction[f] = 1; }
    }
    for (var k2 = 0; k2 < free.length && picks.length < 3; k2++) if (picks.indexOf(free[k2]) < 0) picks.push(free[k2]);
    var slots = ['a', 'b', 'c'];
    for (var s = 0; s < 3; s++) {
      var pid = picks[s] || '', M = SW.MINISTERS[pid];
      Q['ap_' + slots[s]] = pid; Q['ap_' + slots[s] + '_ok'] = pid ? 1 : 0;
      Q['ap_' + slots[s] + '_name'] = M ? M.name : ''; Q['ap_' + slots[s] + '_world'] = M ? M.world : '';
      Q['ap_' + slots[s] + '_faction'] = M ? SW.FACTION_NAMES[M.faction] : '';
    }
  };
  SW.appointChoose = function (Q, slot) {
    var c = Q.ap_com, id = Q['ap_' + slot];
    if (c && id && Q['chair_' + c] === 'rc') {
      Q['minister_' + c] = id; Q['minister_' + c + '_name'] = SW.MINISTERS[id].name; Q['minister_' + c + '_bloc'] = 'rc';
      var f = SW.MINISTERS[id].faction;
      // a wing whose senator takes a chair is calmed; one of our advisors in the chair calms it more
      if (f) Q['rad_' + f] = Math.max(0, (Q['rad_' + f] || 0) - (SW.ADVISOR_FACTION[id] && Q['adv_' + id] ? 8 : 4));
      Q.ap_chosen_name = SW.MINISTERS[id].name; Q.ap_chosen_faction = SW.FACTION_NAMES[f] || '';
    }
    Q.appoint_queue = (Q.appoint_queue || '').split(',').filter(function (x) { return x && x !== c; }).join(',');
    Q.appoint_ready = 0;
  };

  // ------------------------------------------------------------------ ministries at work
  // A ministry the Caucus does not hold acts every few turns on its bloc's ideology at the time:
  // the bloc's baseline plus its current leader's views.
  SW.BLOC_IDEOLOGY = {
    mod: {oversight: 0.1, regulate: 0.05},
    guild: {regulate: -0.3, army: 0.05},
    pal: {powers: 0.3, army: 0.2, oversight: -0.3, peace: -0.1},
    rim: {rim: 0.3, regulate: 0.1, peace: 0.05},
    rfc: {rim: 0.35, regulate: 0.15, peace: 0.1},
    sec: {army: 0.3, powers: 0.1, peace: -0.2},
    ind: {peace: 0.2, oversight: 0.1}
  };
  SW.ideology = function (Q, b) {
    var v = {}, base = SW.BLOC_IDEOLOGY[(b === 'rfc' && SW.splinterWing && SW.splinterWing(Q)) ? SW.WINGS[Q.rfc_kind].bloc : b] || {}, L = SW.blocViews ? SW.blocViews(Q, b) : (SW.leader(Q, b).views || {}), k;
    for (k in base) v[k] = (v[k] || 0) + base[k];
    for (k in L) v[k] = (v[k] || 0) + L[k];
    return v;
  };
  // a reform a ministry puts to the Senate: the Caucus is not its sponsor
  SW.ministryVote = function (Q, stance, topic, bonus) {
    var st = SW.stance(Q, stance, true);
    if (bonus) for (var b in st) st[b] = SW.clamp(st[b] + bonus, 0, 1);
    return SW.vote(Q, st, 0.5, topic) >= 50;
  };
  // Each scandal the Caucus turned into a demand for ethics enforcement builds the case for an Ethics Commission.
  SW.ethicsPush = function (Q) { return Math.min(0.09, 0.03 * (Q.ethics_push || 0)); };
  // Reforms an anti-reform ministry can repeal: only the latest step of its track, only once it has stood for a year.
  // (Reforms whose effects cannot be undone, and those that check the Chancellery's powers, are never repealed.)
  SW.REPEALS = {
    rim_relief_act: {name: 'the Rim Relief Act', line: 'Relief convoys bound for the Outer Rim are recalled at the hyperlane beacons.'},
    sentience_rights: {name: 'the Rights of Sentience', line: 'Non-human citizens across the Republic lose the protections the Rights of Sentience gave them.'},
    anti_corruption: {name: 'the Ethics Commission', line: 'The Ethics Commission\'s investigators clear their desks.', after: 'integrity_office'},
    integrity_office: {name: 'the Office of Public Integrity', line: 'The Office of Public Integrity is shut, and its files are sealed.', after: 'senators_expelled'},
    emergency_sunset: {name: 'the Sunset Amendment', line: 'The emergency powers no longer expire.', after: 'powers_review'},
    anti_cartel: {name: 'the Anti-Cartel Act', line: 'The guilds\' cartels are legal again.', after: 'tf_broken_up'}
  };
  SW.repealable = function (Q, f) {
    var R = SW.REPEALS[f];
    return !!(R && Q[f] && !(R.after && Q[R.after]) && !Q.finale && !Q.game_ending && Q['since_' + f] >= 0 && Q.date - Q['since_' + f] >= 12);
  };
  // a repeal goes to the Senate with the Caucus against it: blocs friendly to us, faith in the Republic and the Senate's resolve all count against it
  SW.repealStance = function (Q, base) {
    var st = {};
    for (var i = 0; i < Q.parties.length; i++) {
      var b = Q.parties[i];
      if (b === 'rc') continue;
      var p = base[b] !== undefined ? base[b] : 0.4;
      if (b !== 'pal' && b !== 'cis') p -= ((Q[b + '_relation'] || 40) - 45) / 150 * (1.4 - 0.8 * SW.firm(Q, b));
      p -= (Q.faith - 50) / 250 + Q.senate_resolve * 0.02;
      st[b] = SW.clamp(p, 0, 1);
    }
    return st;
  };
  SW.repealVoteFor = function (Q, base, topics, need) { return SW.vote(Q, SW.repealStance(Q, base), 0, topics) >= (need || 50); };
  SW.reformRepealed = function (Q, f, b, c) {
    Q[f] = 0; Q['since_' + f] = -1;
    Q.reforms_repealed = (Q.reforms_repealed || 0) + 1;
    Q['repealed_' + f] = (Q['repealed_' + f] || 0) + 1;
    Q.rr_go = 1; Q.rr_name = SW.REPEALS[f].name; Q.rr_line = SW.REPEALS[f].line; Q.rr_bloc = SW.name(Q, b);
    Q.rr_minister = Q['minister_' + c + '_name'] || 'The minister'; Q.rr_committee = SW.COMMITTEE_NAMES[c];
  };
  SW.repealTick = function (Q) {
    for (var f in SW.REPEALS) { if (Q[f]) { if (!(Q['since_' + f] >= 0)) Q['since_' + f] = Q.date; } else Q['since_' + f] = -1; }
  };
  SW.MINISTRY_ACTS = {
    finance: [
      {id: 'bank_audit', text: 'audited the Banking Clan', reform: 1, vec: {regulate: 0.8, oversight: 0.5}, ok: function (Q) { return !Q.banking_audit; },
        fx: function (Q) { Q.banking_audit = 1; Q.banking_reformed += 0.5; Q.evidence += 0.4; SW.guildPatience(Q, -4, 'an audit of the Banking Clan'); }},
      {id: 'deregulate', text: 'relaxed the rules on the guilds', vec: {regulate: -1},
        fx: function (Q) { Q.guild_relation += 2; SW.guildPatience(Q, 5); Q.trade = (Q.trade || 60) + 3; Q.corruption += 1; Q.rim_hardship += 0.5; }},
      {id: 'audit', text: 'audited the guilds', vec: {regulate: 1}, ok: function (Q) { return !Q.tf_broken_up; },
        fx: function (Q) { Q.corruption -= 1; SW.guildPatience(Q, -5, 'a committee audit'); Q.trade = (Q.trade || 60) - 1; }},
      {id: 'relief', text: 'paid for famine relief on the Rim', vec: {rim: 1}, ok: function (Q) { return Q.treasury >= 1; },
        fx: function (Q) { Q.treasury -= 1; Q.rim_hardship -= 1.5; }},
      {id: 'war', text: 'voted more money for the war', vec: {army: 1, peace: -0.5}, ok: function (Q) { return Q.war && Q.treasury >= 1; },
        fx: function (Q) { Q.treasury -= 1; Q.war_balance += 0.4; }},
      {id: 'repeal_anticartel', repeal: 1, text: 'repealed the Anti-Cartel Act', bill: 'the repeal of the Anti-Cartel Act', vec: {regulate: -1}, ok: function (Q) { return SW.repealable(Q, 'anti_cartel'); },
        vote: function (Q) { return SW.repealVoteFor(Q, {mod: 0.45, guild: 0.85, rim: 0.4, sec: 0.45, ind: 0.4, pal: 0.6, cis: 0.6}, '-regulate'); },
        fx: function (Q, b) { SW.reformRepealed(Q, 'anti_cartel', b, 'finance'); Q.guild_relation += 3; SW.guildPatience(Q, 5); }},
      {id: 'pork_finance', text: SW.PORK.finance[0].act, said: function (Q) { return Q.pork_said; }, pork: 1, vec: {}, ok: function (Q) { return SW.porkOk(Q); }, score: function (Q, ideo) { return SW.porkScore(Q, ideo); }, fx: function (Q, b) { SW.porkBarrel(Q, 'finance', b); }}
    ],
    judiciary: [
      {id: 'ethics', text: 'passed an Ethics Commission', bill: 'the Ethics Commission Act', vec: {regulate: 0.6, oversight: 0.6}, ok: function (Q) { return !Q.anti_corruption; },
        vote: function (Q) { return SW.ministryVote(Q, {mod: 0.55, guild: 0.15, rim: 0.7, sec: 0.45, ind: 0.55, pal: 0.45, cis: 0.3}, ['oversight', 'regulate'], SW.ethicsPush(Q)); },
        fx: function (Q) { Q.anti_corruption = 1; Q.corruption -= 4; Q.faith += 2; }},
      {id: 'prosecute', text: 'brought corruption cases to the courts', vec: {regulate: 0.5, oversight: 0.5}, fx: function (Q) { Q.corruption -= 2; }},
      {id: 'look_away', text: 'dropped its corruption inquiries', vec: {regulate: -0.6, oversight: -0.4}, fx: function (Q) { Q.corruption += 1.5; }},
      {id: 'critics', text: 'opened files on the government\'s critics', vec: {powers: 1, oversight: -0.5},
        fx: function (Q) { Q.grand_plan += 1; if (!Q.evidence_secured && !Q.compor) Q.evidence = Math.max(0, Q.evidence - 0.3); }},
      {id: 'repeal_ethics', repeal: 1, text: 'repealed the Ethics Commission', bill: 'the repeal of the Ethics Commission', vec: {corruption: -1, regulate: -0.5}, ok: function (Q) { return SW.repealable(Q, 'anti_corruption'); },
        vote: function (Q) { return SW.repealVoteFor(Q, {mod: 0.3, guild: 0.65, rim: 0.45, sec: 0.4, ind: 0.3, pal: 0.45, cis: 0.5}, ['-corruption', '-oversight']); },
        fx: function (Q, b) { SW.reformRepealed(Q, 'anti_corruption', b, 'judiciary'); Q.corruption += 3; Q.faith -= 1; }},
      {id: 'repeal_integrity', repeal: 1, text: 'shut the Office of Public Integrity', bill: 'the closure of the Office of Public Integrity', vec: {corruption: -1, oversight: -0.5}, ok: function (Q) { return SW.repealable(Q, 'integrity_office'); },
        vote: function (Q) { return SW.repealVoteFor(Q, {mod: 0.3, guild: 0.65, rim: 0.45, sec: 0.4, ind: 0.3, pal: 0.5, cis: 0.5}, ['-corruption', '-oversight']); },
        fx: function (Q, b) { SW.reformRepealed(Q, 'integrity_office', b, 'judiciary'); Q.corruption += 2; }},
      {id: 'pork_judiciary', text: SW.PORK.judiciary[0].act, said: function (Q) { return Q.pork_said; }, pork: 1, vec: {}, ok: function (Q) { return SW.porkOk(Q); }, score: function (Q, ideo) { return SW.porkScore(Q, ideo); }, fx: function (Q, b) { SW.porkBarrel(Q, 'judiciary', b); }}
    ],
    security: [
      {id: 'oversight', text: 'brought the army under Senate oversight', bill: 'the Grand Army Oversight Act', vec: {oversight: 1, powers: -0.5}, ok: function (Q) { return !Q.army_oversight && (Q.clones > 0 || Q.kamino_known); },
        vote: function (Q) { return SW.ministryVote(Q, {mod: 0.6, guild: 0.4, rim: 0.6, sec: 0.25, ind: 0.55, pal: 0.1, cis: 0.5}, 'oversight'); },
        fx: function (Q) { Q.army_oversight = 1; Q.navy_loyalty += 10; }},
      {id: 'expand', text: 'expanded the army', vec: {army: 1, powers: 0.5}, fx: function (Q, b) { Q.fear += 1.5; if (b === 'pal') Q.grand_plan += 1; }},
      {id: 'navy', text: 'built up the Navy', vec: {army: 0.8, peace: -0.3}, fx: function (Q) { Q.mil_invest = (Q.mil_invest || 0) + 1; Q.navy_loyalty -= 2; }},
      {id: 'cut', text: 'cut the defence budget', vec: {peace: 1, army: -1}, fx: function (Q) { if (!SW.budgetCard(Q, 'defence-', 1)) Q.treasury += 1; if (Q.war) Q.war_balance -= 0.3; }},
      {id: 'pork_security', text: SW.PORK.security[0].act, said: function (Q) { return Q.pork_said; }, pork: 1, vec: {}, ok: function (Q) { return SW.porkOk(Q); }, score: function (Q, ideo) { return SW.porkScore(Q, ideo); }, fx: function (Q, b) { SW.porkBarrel(Q, 'security', b); }}
    ],
    rimaffairs: [
      {id: 'relief_act', text: 'passed the Rim Relief Act', bill: 'the Rim Relief Act', vec: {rim: 1, regulate: 0.3}, ok: function (Q) { return !Q.rim_relief_act; },
        vote: function (Q) { return SW.ministryVote(Q, {mod: 0.5, guild: 0.35, rim: 0.9, sec: 0.35, ind: 0.6, pal: 0.4, cis: 0.7}, 'rim'); },
        fx: function (Q) { Q.rim_relief_act = 1; Q.bl_relief = Math.max(1, Q.bl_relief || 0); Q.rim_relief += 1; Q.rim_hardship -= 3; Q.rim_relation += 4; Q.outer_sep -= 2; Q.midrim_sep -= 1; }},
      {id: 'relief', text: 'sent relief to the Rim', vec: {rim: 1}, fx: function (Q) { Q.rim_hardship -= 2; Q.treasury -= 0.5; }},
      {id: 'hutt', text: 'protected the Hutts\' trade', vec: {regulate: -0.8, rim: -0.5}, fx: function (Q) { Q.guild_relation += 2; Q.rim_hardship += 1; }},
      {id: 'crackdown', text: 'cracked down on unrest on the Rim', vec: {army: 0.7, rim: -1}, fx: function (Q) { Q.fear += 1; Q.rim_relation -= 3; Q.outer_sep += 1; }},
      {id: 'repeal_relief', repeal: 1, text: 'repealed the Rim Relief Act', bill: 'the repeal of the Rim Relief Act', vec: {rim: -1}, ok: function (Q) { return SW.repealable(Q, 'rim_relief_act'); },
        vote: function (Q) { return SW.repealVoteFor(Q, {mod: 0.4, guild: 0.6, rim: 0.1, sec: 0.5, ind: 0.35, pal: 0.6, cis: 0.5}, '-rim'); },
        fx: function (Q, b) { SW.reformRepealed(Q, 'rim_relief_act', b, 'rimaffairs'); Q.rim_relief = Math.max(0, (Q.rim_relief || 0) - 1); Q.rim_hardship += 2; Q.rim_relation -= 4; }},
      {id: 'repeal_sentience', repeal: 1, text: 'repealed the Rights of Sentience', bill: 'the repeal of the Rights of Sentience', vec: {xenos: -1, rim: -0.5}, ok: function (Q) { return SW.repealable(Q, 'sentience_rights'); },
        vote: function (Q) { return SW.repealVoteFor(Q, {mod: 0.35, guild: 0.4, rim: 0.05, sec: 0.5, ind: 0.2, pal: 0.7, cis: 0.3}, ['-xenos', '-rim']); },
        fx: function (Q, b) { SW.reformRepealed(Q, 'sentience_rights', b, 'rimaffairs'); Q.rim_relation -= 4; }},
      {id: 'pork_rimaffairs', text: SW.PORK.rimaffairs[0].act, said: function (Q) { return Q.pork_said; }, pork: 1, vec: {}, ok: function (Q) { return SW.porkOk(Q); }, score: function (Q, ideo) { return SW.porkScore(Q, ideo); }, fx: function (Q, b) { SW.porkBarrel(Q, 'rimaffairs', b); }}
    ],
    constitution: [
      {id: 'sunset', text: 'passed sunset clauses on the emergency powers', bill: 'the Sunset Amendment', vec: {oversight: 1, powers: -1}, ok: function (Q) { return !Q.emergency_sunset; },
        vote: function (Q) { return SW.vote(Q, SW.stance(Q, {mod: 0.6, guild: 0.55, rim: 0.65, sec: 0.25, ind: 0.6, pal: 0.15 + (Q.emergency_powers < 1 ? 0.25 : 0), cis: 0.6}, true), 0.5, 'oversight') >= 66.7; },
        fx: function (Q) { Q.emergency_sunset = 1; Q.faith += 1; }},
      {id: 'ease', text: 'smoothed the way for new emergency powers', vec: {powers: 1, oversight: -0.5}, fx: function (Q) { Q.grand_plan += 1.5; Q.senate_resolve -= 0.3; }},
      {id: 'defend', text: 'defended the constitution', vec: {oversight: 1, powers: -1}, fx: function (Q) { Q.senate_resolve += 0.3; Q.faith += 0.5; }},
      {id: 'repeal_sunset', repeal: 1, text: 'repealed the Sunset Amendment', bill: 'the repeal of the Sunset Amendment', vec: {powers: 1, oversight: -1}, ok: function (Q) { return SW.repealable(Q, 'emergency_sunset'); },
        vote: function (Q) { return SW.repealVoteFor(Q, {mod: 0.3, guild: 0.4, rim: 0.3, sec: 0.6, ind: 0.3, pal: 0.9, cis: 0.3}, ['powers', '-constitution'], 66.7); },
        fx: function (Q, b) { SW.reformRepealed(Q, 'emergency_sunset', b, 'constitution'); Q.faith -= 1; Q.senate_resolve -= 0.3; }}
    ],
    jedi: [
      {id: 'independence', text: 'guaranteed the Jedi Order\'s independence', bill: 'the Jedi Independence Amendment', vec: {oversight: 0.8, powers: -0.8}, ok: function (Q) { return !Q.jedi_independence; },
        vote: function (Q) { return SW.vote(Q, SW.stance(Q, {mod: 0.6, guild: 0.4, rim: 0.55, sec: 0.25, ind: 0.6, pal: 0.15, cis: 0.4}, true), 0.5, 'oversight') >= 66.7; },
        fx: function (Q) { Q.jedi_independence = 1; Q.jedi_relation += 5; }},
      {id: 'press', text: 'pressed the Jedi into command', vec: {army: 1, peace: -0.8}, ok: function (Q) { return Q.war && !Q.jedi_service_act && !Q.jedi_generals; },
        fx: function (Q) { Q.jedi_generals = 1; Q.jedi_standing -= 2; Q.war_balance += 0.3; }},
      {id: 'protect', text: 'defended the Jedi Order in committee', vec: {oversight: 0.5, peace: 0.5}, fx: function (Q) { Q.jedi_standing += 2; }},
      {id: 'scrutinise', text: 'opened an inquiry into the Jedi', vec: {powers: 1, oversight: -0.5}, fx: function (Q) { Q.jedi_standing -= 3; Q.jedi_relation -= 2; }}
    ]
  };
  // the act that best fits the ministry's bloc, or none if nothing fits
  // The Core Moderates and the Independents put reforms forward only under their reforming wings;
  // under the Isolationists the Independents put forward only bills on the Rim's seats and the Rights of Sentience.
  SW.REFORMING_WINGS = {mod: ['ruusan'], ind: ['brokers', 'neutralists']};
  SW.WING_BILLS = {isolationists: ['enfranchise', 'assembly', 'sentience']};
  SW.blocReforms = function (Q, b) {
    var w = SW.REFORMING_WINGS[b];
    return !w || w.indexOf(Q[b + '_wing']) >= 0;
  };
  SW.wingBill = function (Q, b, id) {
    var only = SW.WING_BILLS[Q[b + '_wing']];
    return !!(only && only.indexOf(id) >= 0);
  };
  // patronage: only a bloc not opposed to corruption uses it, and only when nothing it cares about more is on offer
  SW.porkScore = function (Q, ideo) { var k = ideo.corruption || 0; return k > 0 ? 0 : 0.06 + Math.min(0.1, -k * 0.3); };
  SW.ministryChoice = function (Q, c) {
    var b = Q['chair_' + c], acts = SW.MINISTRY_ACTS[c] || [], ideo = SW.ideology(Q, b), best = null, bestS = 0.05;
    var reforms = SW.blocReforms(Q, b);
    for (var i = 0; i < acts.length; i++) {
      var A = acts[i];
      if (A.ok && !A.ok(Q)) continue;
      if ((A.bill || A.reform) && !A.repeal && !reforms && !SW.wingBill(Q, b, A.id)) continue;
      // a bill the Senate voted down waits a few years before it is tried again
      if ((Q['mfail_' + A.id] || 0) > Q.time) continue;
      var sc = 0;
      if (A.score) sc = A.score(Q, ideo);
      else for (var k in A.vec) sc += A.vec[k] * (ideo[k] || 0);
      // a reform it hates, on the books: undoing it comes first
      if (A.repeal && sc > 0) sc *= 1.3;
      if (sc > bestS + 1e-9) { best = A; bestS = sc; }
    }
    return best;
  };
  SW.ministryTurn = function (Q) {
    if (Q.finale || Q.game_ending || !(Q.months_per_turn > 0) || SW.off('ministries')) return;
    if (!Q.ministry_next) Q.ministry_next = Q.time + 3;
    if (Q.time < Q.ministry_next) return;
    Q.ministry_next = Q.time + 3;
    var lines = [], byBloc = [];
    for (var i = 0; i < SW.COMMITTEES.length; i++) {
      var c = SW.COMMITTEES[i], b = Q['chair_' + c];
      if (!b || b === 'rc' || b === 'cis') continue;
      var A = SW.ministryChoice(Q, c);
      if (!A) continue;
      var passed = A.vote ? A.vote(Q) : true;
      if (passed) { A.fx(Q, b); SW.radicalise(Q, b, A.pork ? ['-corruption'] : Object.keys(A.vec || {}).map(function (k) { return A.vec[k] >= 0 ? k : '-' + k; }), 0.5); }
      else Q['mfail_' + A.id] = Q.time + 12;
      var did = passed ? (A.said && A.said(Q)) || A.text : 'put ' + A.bill + ' to the Senate, which voted it down';
      Q['ministry_act_' + c] = did; Q['ministry_act_by_' + c] = b;
      Q.ministry_acts_total = (Q.ministry_acts_total || 0) + 1;
      lines.push('<b>' + SW.COMMITTEE_NAMES[c] + '</b> (' + (Q['minister_' + c + '_name'] || SW.name(Q, b)) + ', ' + SW.name(Q, b) + ') ' + did + '.');
      byBloc.push(b);
    }
    if (lines.length) {
      Q.ministry_report = lines.join('<br>');
      // the bloc behind most of the season's record, and the wing that sets its line
      var cnt = {}, top = '', topN = 0;
      for (var j = 0; j < byBloc.length; j++) { cnt[byBloc[j]] = (cnt[byBloc[j]] || 0) + 1; if (cnt[byBloc[j]] > topN) { top = byBloc[j]; topN = cnt[byBloc[j]]; } }
      var tw = top && Q[top + '_wing'], TW = tw && SW.WINGS[tw];
      if (TW && TW.creed && TW.bloc === top) {
        Q.ministry_report += '</p><p>' + (topN >= 2 ? SW.NUM_WORDS[topN].charAt(0).toUpperCase() + SW.NUM_WORDS[topN].slice(1) + ' of these chairs belong to the ' : 'The record of the ') +
          SW.name(Q, top) + (topN >= 2 ? ', whose line is set by the bloc\'s leading wing, the ' : ' follows the line of the bloc\'s leading wing, the ') + SW.wingSpan(tw) + ', who want ' + TW.creed + '.';
      }
      Q.ministry_report_ready = 1;
    }
    SW.computeSupport(Q);
  };

  // The Senate suspends the Jedi Service Act for the duration of the war: the Jedi become generals.
  SW.suspendServiceAct = function (Q) {
    Q.jedi_service_act = 0; Q.jedi_service_suspended = 1; Q.jedi_generals = 1; Q.war_balance += 1;
  };

  // A card nothing on which can be chosen (usually for want of political capital) can be set aside; the turn still passes.
  // Run from each card's on-display, after its own on-arrival and before its options are shown.
  SW.cardStuck = function (Q, engine) {
    Q.card_stuck = 0;
    try {
      var sc = engine.game.scenes[engine.state.sceneId];
      if (!sc || !sc.options) return 0;
      var ids = engine.__filterViewable(engine.__getChoiceIdsFromOptions(sc.options));
      for (var id in ids) {
        if (id === 'easy_discard' || id === 'set_aside' || id === 'go_back') continue;
        var os = engine.game.scenes[id];
        if (os && engine._runPredicate(os.chooseIf, true)) return 0;
      }
      Q.card_stuck = 1;
    } catch (e) { Q.card_stuck = 0; }
    return Q.card_stuck;
  };

  // ------------------------------------------------------------------ the Chancellery
  // The office of Supreme Chancellor, apart from the committees, and the powers it gathers. Each power is gained
  // by time or by events, and checked for good by a reform (or by our own Chancellor handing it back to the Senate).
  SW.CHANCELLERY_POWERS = [
    {id: 'gavel', name: 'The gavel', what: 'The Chancellor presides over the Senate, and the Vice Chair decides what it debates.',
      gained: function () { return true; },
      checks: [[function (Q) { return Q.independent_speaker; }, 'an independent Speaker']],
      ret: function (Q) { Q.independent_speaker = 1; }},
    {id: 'guard', name: 'The Senate Guard', what: 'The Senate Guard takes its orders from the Chancellor\'s office.',
      gained: function () { return true; },
      checks: [[function (Q) { return Q.senate_guard_reformed; }, 'the Guard returned to the Senate']],
      ret: function (Q) { Q.senate_guard_reformed = 1; }},
    {id: 'staff', name: 'The Chancellor\'s staff', what: 'The committees\' staff now work for the Chancellery, and the government\'s bills are drafted there.',
      gained: function (Q) { return Q.bby <= (Q.bureau_captured === -1 ? 26 : 30); },
      checks: [[function (Q) { return Q.bureau_reformed; }, 'the Civil Service Act']],
      ret: function (Q) { Q.bureau_reviewed = 1; Q.bureau_reformed = 1; }},
    {id: 'decrees', name: 'Emergency decrees', what: 'The Chancellor can rule by decree, without a vote of the Senate.',
      gained: function (Q) { return Q.emergency_powers >= 1; },
      suspended: [function (Q) { return Q.emergency_sunset; }, 'suspended by the sunset clauses'],
      checks: [[function (Q) { return Q.powers_review; }, 'the Powers Review Act']],
      ret: function (Q) { Q.emergency_sunset = 1; Q.powers_review = 1; }},
    {id: 'army', name: 'The Grand Army', what: 'The clone army obeys the office of the Chancellor.',
      gained: function (Q) { return Q.clones > 0 && Q.kamino_army; },
      checks: [[function (Q) { return Q.army_oversight; }, 'Senate oversight of the army'], [function (Q) { return Q.senate_command; }, 'the Senate Command Act']],
      ret: function (Q) { Q.army_oversight = 1; }},
    {id: 'bureau', name: 'The Bureau of Intelligence', what: 'The Republic\'s spies report to the Chancellor alone.',
      gained: function (Q) { return Q.chan_bureau; },
      checks: [[function (Q) { return Q.intel_oversight; }, 'the Intelligence Oversight Act']],
      ret: function (Q) { Q.intel_oversight = 1; Q.intel_runs = Math.max(Q.intel_runs || 0, 1); }},
    {id: 'holonet', name: 'The HoloNet', what: 'The Office of Public Information decides what the HoloNet reports.',
      gained: function (Q) { return Q.chan_holonet; },
      checks: [[function (Q) { return (Q.free_press || 0) >= 1; }, 'a free press']],
      ret: function (Q) { Q.free_press = Math.max(Q.free_press || 0, 1); Q.holonet_free = 1; }},
    {id: 'term', name: 'Term without end', what: 'The Chancellor\'s term runs on past its limit.',
      gained: function (Q) { return Q.term_extended || Q.election_suspended; },
      checks: [[function (Q) { return Q.term_limits_protected; }, 'term limits entrenched']],
      ret: function (Q) { Q.term_limits_protected = 1; Q.election_suspended = 0; if (Q.next_election_date >= 999) Q.next_election_date = Q.date + 12; }},
    {id: 'jedi', name: 'The Jedi Council', what: 'The Chancellor\'s representative sits on the Jedi Council.',
      gained: function (Q) { return Q.council_seat_seen && !Q.council_blocked; },
      checks: [[function (Q) { return Q.jedi_independence; }, 'the Jedi Independence Amendment']],
      ret: function (Q) { Q.jedi_independence = 1; }},
    {id: 'banks', name: 'The banks', what: 'The Chancellery directs the Banking Clan.',
      gained: function (Q) { return Q.banks_seized; },
      checks: [[function (Q) { return Q.banking_independent; }, 'the Banking Clan\'s independence'], [function (Q) { return Q.republic_bonds; }, 'Republic bonds']],
      ret: function (Q) { Q.banking_independent = 1; }},
    {id: 'security', name: 'The Security Act', what: 'Senators can be detained on the Chancellery\'s word.',
      gained: function (Q) { return Q.security_act; },
      checks: [[function (Q) { return Q.judicial_charter; }, 'the Judicial Forces Charter']],
      ret: function (Q) { Q.judicial_charter = 1; }},
    {id: 'governors', name: 'The sector governors', what: 'Governors appointed by the Chancellor rule the sectors.',
      gained: function (Q) { return Q.governors; },
      checks: [[function (Q) { return Q.rim_assembly; }, 'the Rim Assembly'], [function (Q) { return Q.rim_enfranchised; }, 'the Rim\'s constitutional seats']],
      ret: function (Q) { Q.rim_enfranchised = 1; }}
  ];
  SW.CHAN_POWER = {};
  for (var cpi = 0; cpi < SW.CHANCELLERY_POWERS.length; cpi++) SW.CHAN_POWER[SW.CHANCELLERY_POWERS[cpi].id] = SW.CHANCELLERY_POWERS[cpi];
  SW.CHAN_SCALE = [[0, 'First among equals'], [3, 'A strong executive'], [5, 'A war cabinet'], [7, 'An imperial presidency'], [10, 'The throne in all but name']];
  SW.chanScale = function (n) { var w = SW.CHAN_SCALE[0][1]; for (var i = 0; i < SW.CHAN_SCALE.length; i++) if (n >= SW.CHAN_SCALE[i][0]) w = SW.CHAN_SCALE[i][1]; return w; };
  // Work out which powers the office holds now. A check, once made, is for good.
  SW.chancellery = function (Q) {
    var n = 0, held = [];
    for (var i = 0; i < SW.CHANCELLERY_POWERS.length; i++) {
      var P = SW.CHANCELLERY_POWERS[i], k = 'chp_' + P.id;
      if (!Q[k]) for (var j = 0; j < P.checks.length; j++) if (P.checks[j][0](Q)) { Q[k] = 1; Q[k + '_by'] = P.checks[j][1]; break; }
      var st = 'none';
      if (Q[k]) st = 'checked';
      else if (P.gained(Q)) st = (P.suspended && P.suspended[0](Q)) ? 'suspended' : 'held';
      Q[k + '_state'] = st;
      if (st === 'held') { n++; held.push(P.name); }
    }
    Q.chan_powers = n; Q.chan_scale = SW.chanScale(n); Q.chan_held_text = held.join(', ');
    Q.chan_decrees = Q.chp_decrees_state === 'held' ? 1 : 0;
    Q.chan_can_decree = (Q.rc_chancellor && Q.chan_decrees && !Q.game_ending) ? 1 : 0;
    return n;
  };
  // The weight of the office behind the government's own bills: ours while our Chancellor holds it,
  // and his bills for more power while Palpatine (or his man) does.
  SW.officeWeight = function (Q, rcYes, topics) {
    if (!Q.chan_powers) return 0;
    var ours = Q.rc_chancellor && rcYes === 1;
    var his = (Q.pal_chancellor || Q.puppet_chancellor) && topics.indexOf('powers') >= 0;
    if (!ours && !his) return 0;
    return Q.chan_powers + (Q.chp_staff_state === 'held' ? 3 : 0);
  };
  SW.hollowCrownDecrees = function (Q) {
    SW.chancellery(Q);
    return !!(Q.rc_chancellor && (Q.decrees_used || 0) >= 5 && Q.chan_powers >= 6);
  };
  // Each quarter: the office's pull, the Bureau's hidden network, the HoloNet, and other Chancellors' decrees.
  SW.chancelleryTurn = function (Q) {
    if (Q.game_ending) return;
    SW.chancellery(Q);
    if (Q.chancellor !== Q.chan_holder) { Q.chan_holder = Q.chancellor; Q.chan_months = 0; }
    else Q.chan_months = (Q.chan_months || 0) + (Q.months_per_turn > 0 ? Q.months_per_turn : 0);
    var his = Q.pal_chancellor || Q.puppet_chancellor, free = !Q.sidious_defeated && !Q.sidious_fled;
    if (his && free) {
      Q.grand_plan += 0.1 * Q.chan_powers;
      // he inherits every precedent our Chancellor set
      if ((Q.decrees_used || 0) > 0 && !Q.precedent_inherited) { Q.precedent_inherited = 1; Q.grand_plan += 2 * Q.decrees_used; }
    }
    if ((Q.decrees_used || 0) > 0) Q.faith -= 0.05 * Q.decrees_used;
    // the Bureau's darker network feeds its master, under him, or under us while it is left alone
    if (Q.chp_bureau_state === 'held' && free) {
      var moles = his || (Q.rc_chancellor && Q.bureau_moles && Q.time < (Q.bureau_moles_until || 9999));
      if (moles) SW.raiseAlarm(Q, 0.15);
      if (his) Q.evidence = Math.max(0, Q.evidence - 0.1);
    }
    if (Q.chp_holonet_state === 'held') {
      if (Q.rc_chancellor) SW.momentum(Q, 0.15);
      else if (Q.chancellor_bloc && Q.chancellor_bloc !== 'rc') for (var r = 0; r < SW.REGIONS.length; r++) Q[SW.REGIONS[r] + '_' + Q.chancellor_bloc] *= 1.006;
      Q.faith -= 0.1;
    }
    for (var s = 0; s < (Q.parties || []).length; s++) { var sk = Q.parties[s] + '_scandal'; if (Q[sk]) Q[sk] = Q[sk] < 0.02 ? 0 : Q[sk] * 0.8; }
    // events the office brings
    if (!Q.finale && Q.months_per_turn > 0) {
      if (!Q.chan_bureau && !Q.chp_bureau && !Q.bureau_moves_seen && (Q.emergency_powers >= 2 || (Q.war && (Q.war_turns || 0) >= 8))) Q.bureau_moves_ready = 1;
      if (!Q.chan_holonet && !Q.chp_holonet && !Q.public_info_seen && Q.emergency_powers >= 3) Q.public_info_ready = 1;
      if (Q.chan_decrees && !Q.rc_chancellor && free) {
        if (!Q.by_decree_next) Q.by_decree_next = Q.time + 2;
        if (Q.time >= Q.by_decree_next) { Q.by_decree_next = Q.time + (Q.ls_papanoida_commission ? 6 : 4); SW.byDecree(Q); }
      }
    }
  };
  // War in the Shadows waits until our Chancellor holds an office that holds the Bureau.
  SW.shadowsReady = function (Q) {
    return !!(Q.rc_chancellor && Q.chp_bureau_state === 'held' && !Q.war_shadows_seen && !Q.finale && !Q.game_ending);
  };
  // Another Chancellor rules by decree: one act a season, drawn from the powers the office holds.
  SW.BY_DECREE = [
    {id: 'arrest', need: 'guard', heading: 'A Senator Detained',
      text: 'Senate Guards in blue robes arrive at a Caucus senator\'s apartment before dawn, with a warrant signed by the Chancellor and by nobody else. The senator is held for a week in the Guard\'s cells beneath the Rotunda and released without charge. Several of our senators ask to be excused from the next vote.',
      fx: function (Q) { Q.capital = Math.max(0, Q.capital - 1); Q.fear += 2; for (var i = 0; i < SW.REGIONS.length; i++) Q[SW.REGIONS[i] + '_rc'] *= 0.98; }},
    {id: 'holonet', need: 'holonet', heading: 'The Chancellor\'s Hour',
      text: 'Every HoloNet channel carries the Chancellor\'s address on the same evening. For the week that follows, the commentators explain why the Chancellor is right, from notes the Office of Public Information sends round each morning.',
      fx: function (Q) { var b = Q.chancellor_bloc; if (b && b !== 'rc') for (var i = 0; i < SW.REGIONS.length; i++) Q[SW.REGIONS[i] + '_' + b] *= 1.03; Q.faith -= 0.5; }},
    {id: 'governors', need: 'governors', heading: 'Order in the Sectors',
      text: 'A sector governor breaks up a protest on one of the Rim worlds with troops, under a decree from the Chancellery. The protesters had come to complain about the price of grain. Those who are not in the governor\'s cells go home and talk about secession instead.',
      fx: function (Q) { Q.rim_hardship += 1; Q.outer_sep += 2; Q.midrim_sep += 1; Q.fear += 1; }},
    {id: 'bureau', need: 'bureau', heading: 'Watched',
      text: 'An analyst on the Caucus\'s inquiry team is reassigned overnight to a Bureau post on the Rim, and a file goes missing from the analyst\'s safe the same week. A contact in the Chancellery stops answering. The Bureau of Intelligence is watching the Caucus, on the Chancellor\'s orders.',
      fx: function (Q) { Q.evidence = Math.max(0, Q.evidence - 0.3); if (!Q.sidious_defeated) SW.raiseAlarm(Q, 0.3); }},
    {id: 'powers', need: '', heading: 'Another Emergency',
      text: 'A decree from the Chancellery takes one more power for the office, "for the duration of the emergency". The Senate learns of it from the evening bulletins.',
      fx: function (Q) { Q.emergency_powers += 1; Q.faith -= 1; }}
  ];
  SW.byDecree = function (Q) {
    var pool = SW.BY_DECREE.filter(function (D) { return !D.need || Q['chp_' + D.need + '_state'] === 'held'; });
    if (!pool.length) return;
    var D = pool[Math.floor(SW.rnd() * pool.length) % pool.length];
    D.fx(Q);
    Q.grand_plan += (Q.pal_chancellor || Q.puppet_chancellor) ? 1 : 0.5;
    Q.by_decree_heading = D.heading; Q.by_decree_text = D.text; Q.by_decree_kind = D.id; Q.by_decree_ready = 1;
    Q.by_decrees = (Q.by_decrees || 0) + 1;
    SW.chancellery(Q);
  };

  // Our Chancellor's decrees. Each costs political capital, takes the turn and adds to the office's precedent.
  SW.DECREES = {
    arrest: {need: 'guard', cost: 1, fx: function (Q) { Q.corruption -= 4; Q.fear += 3; }},
    relief: {need: 'governors', cost: 1, fx: function (Q) { Q.rim_hardship = Math.max(0, Q.rim_hardship - 3); }},
    banks: {need: 'banks', cost: 1, fx: function (Q) { Q.debt = Math.max(0, (Q.debt || 0) - 5); }},
    army: {need: 'army', cost: 1, ok: function (Q) { return Q.war; }, fx: function (Q) { SW.pushFront(Q, SW.weakestFront(Q), 1.5); }},
    address: {need: 'holonet', cost: 1, fx: function (Q) { SW.momentum(Q, 1, 'the Chancellor\'s address'); }},
    investigate: {need: 'bureau', cost: 2, ok: function (Q) { return Q.war_shadows_seen; },
      fx: function (Q) { Q.evidence += 1; Q.jedi_suspicion += 0.5; SW.updateSithStage(Q); }}
  };
  SW.decreeOk = function (Q, id) {
    var D = SW.DECREES[id];
    return !!(Q.chan_can_decree && D && Q['chp_' + D.need + '_state'] === 'held' && (!D.ok || D.ok(Q)) && Q.capital >= D.cost);
  };
  SW.decree = function (Q, id) {
    var D = SW.DECREES[id];
    if (!SW.decreeOk(Q, id)) return 0;
    Q.capital -= D.cost; D.fx(Q);
    Q.decrees_used = (Q.decrees_used || 0) + 1; Q.turn_actions += 1; Q.decree_last = id;
    SW.jediSlight(Q, -1, 'our Chancellor\'s rule by decree');
    SW.chancellery(Q);
    return 1;
  };
  // Turn the Bureau on a rival bloc: its support, its leader's hold on it, and its view of us all suffer.
  SW.decreeRival = function (Q, b) {
    if (!Q.chan_can_decree || Q.chp_bureau_state !== 'held' || !Q.war_shadows_seen || Q.capital < 2 || b === 'rc' || b === 'cis' || (Q.parties || []).indexOf(b) < 0) return 0;
    Q.capital -= 2;
    for (var i = 0; i < SW.REGIONS.length; i++) Q[SW.REGIONS[i] + '_' + b] *= 0.93;
    Q[b + '_relation'] = (Q[b + '_relation'] || 0) - 6;
    Q[b + '_grudge'] = (Q[b + '_grudge'] || 0) + 1;
    Q[b + '_scandal'] = (Q[b + '_scandal'] || 0) + 0.3;
    SW.callCongress(Q, b, 'scandal');
    Q.decrees_used = (Q.decrees_used || 0) + 1; Q.turn_actions += 1; Q.decree_last = 'rival'; Q.decree_rival_name = SW.name(Q, b);
    SW.computeSupport(Q); SW.chancellery(Q);
    return 1;
  };
  // Hand a power back to the Senate: its check takes effect as if passed.
  SW.returnPower = function (Q, id) {
    var P = SW.CHAN_POWER[id];
    if (!P || !Q.rc_chancellor || Q.game_ending || Q['chp_' + id + '_state'] !== 'held') return 0;
    P.ret(Q);
    Q['chp_' + id] = 1; Q['chp_' + id + '_by'] = 'returned to the Senate by our Chancellor';
    Q.decrees_used = Math.max(0, (Q.decrees_used || 0) - 1); Q.faith += 3; Q.turn_actions += 1;
    Q.powers_returned_by_us = (Q.powers_returned_by_us || 0) + 1; Q.returned_name = P.name;
    SW.chancellery(Q);
    return 1;
  };
  // ------------------------------------------------------------------ our Chancellor's own ability
  // Each Caucus leader, as our Chancellor, has one ability: an option on the Chancellery card that costs political capital
  // and takes the turn. every: turns before it can be used again (0: once a term). Bendon's and Tills's storylines can
  // double theirs. fx(Q, k) applies it (k = 2 when doubled); text(Q, k, n) is the page that follows (n = uses so far).
  var pick = function (n, first, again) { return n <= 1 ? first : again; };
  SW.ABILITIES = {
    antilles: {label: 'Send the guild bribery files to the prosecutors.', cost: 2, every: 0, hint: 'The guilds will not forgive it.',
      fx: function (Q) {
        Q.guild_relation -= 8; Q.corruption -= 4;
        for (var i = 0; i < SW.REGIONS.length; i++) Q[SW.REGIONS[i] + '_guild'] = (Q[SW.REGIONS[i] + '_guild'] || 0) * 0.95;
        SW.callCongress(Q, 'guild', 'scandal');
      },
      text: function (Q, k, n) { return pick(n, 'The Chancellery sends its files on the guilds\' payments to the Senate\'s prosecutors, with a covering note signed by Chancellor Antilles. Within the week two guild directors are summoned to answer for them, and the Commerce Guilds\' senators begin to argue among themselves about who is to blame.',
        'The Chancellery sends a fresh set of files to the prosecutors. The guilds\' lawyers have seen this before, and so has the HoloNet, but the directors named in them are summoned all the same, and the guilds\' senators quarrel again over who should take the blame.'); }},
    organa: {label: 'Send relief convoys to the Rim.', cost: 1, every: 4, hint: 'Hardship on the Rim eases.',
      fx: function (Q, k) { Q.rim_hardship = Math.max(0, Q.rim_hardship - 3 * k); Q.faith += 1 * k; },
      text: function () { return 'Relief convoys leave Coruscant under the Chancellery\'s seal, loaded at Alderaan\'s expense and the Republic\'s. The Rim\'s newsfeeds film them as they land, and on the worlds they reach the queues at the ration offices grow shorter.'; }},
    breemu: {label: 'Settle the budget with our partners before it is tabled.', cost: 1, every: 0, hint: 'Our partners will back our next budget more readily.',
      ok: function (Q) { return (Q.govt_blocs || []).some(function (b) { return b !== 'rc'; }); }, no: 'Our government has no partners to settle a budget with.',
      fx: function (Q) { Q.ab_breemu_budget = 1; },
      text: function () { return 'Chancellor Breemu invites the government\'s partners to the Chancellery and goes through the next budget with them line by line, before a word of it reaches the Senate. They leave with their changes written in, and with their whips\' promises to vote for it.'; }},
    bendon: {label: 'Call talks aboard an Ithorian herd ship.', cost: 2, every: 6, hint: 'Less separatism, and in wartime a step towards peace.',
      fx: function (Q, k) { Q.outer_sep = Math.max(0, Q.outer_sep - 2 * k); Q.midrim_sep = Math.max(0, Q.midrim_sep - 2 * k); if (Q.war) Q.peace_talks = (Q.peace_talks || 0) + 0.5 * k; },
      text: function (Q, k) {
        return 'The *Tafanda Bay* takes delegates from the wavering worlds on a slow circuit of the Mid Rim, with Chancellor Bendon aboard. ' +
          (k > 1 ? 'The assemblies that signed the toll settlement send their delegates first, and bring others with them. ' : '') +
          (Q.war ? 'Envoys from the Confederacy come aboard at night by shuttle, to listen, and they ask to come back.' : 'The delegates leave with promises that the Chancellery means to keep.');
      }},
    papanoida: {label: 'Let an emergency power lapse.', cost: 2, every: 0, hint: 'Faith in the Republic rises.',
      ok: function (Q) { return (Q.emergency_powers || 0) >= 1; }, no: 'The Republic holds no emergency powers to let lapse.',
      fx: function (Q) { Q.emergency_powers = Math.max(0, Q.emergency_powers - 1); Q.faith += 2; },
      text: function () { return 'Chancellor Papanoida lets an emergency power run out without asking the Senate to renew it, and has the day it lapsed read into the record. Senators from every bloc come to the chamber to hear the notice read, and the Hawks\' benches stay quiet throughout.'; }},
    mothma: {label: 'Admit the press to the Chancellor\'s council.', cost: 1, every: 4, hint: 'Faith in the Republic rises, and fear eases.',
      fx: function (Q) { Q.faith += 1.5; Q.fear = Math.max(0, Q.fear - 3); if (Q.sith_presence && !Q.sidious_known && !Q.sidious_defeated) Q.evidence += 0.3; },
      text: function (Q, k, n) { return pick(n, 'Chancellor Mothma opens the council\'s next session to the press gallery. Reporters sit along the wall and take notes while the Chancellor\'s advisors argue, and the HoloNet carries the session to worlds that have never seen the council at work.',
        'The press gallery is back in the council chamber for another session. The reporters know the advisors by name now, and they write down who asks for what, and who stays silent.'); }},
    amidala: {label: 'Address the Senate in person.', cost: 1, every: 3, hint: 'The Mid Rim will listen.',
      fx: function (Q) { SW.momentum(Q, 0.8, 'the Chancellor\'s address'); Q.midrim_rc += 1; },
      text: function () { return 'Chancellor Amidala comes down from the Chancellery to speak from the floor of the Senate, as a senator would. The chamber is full, and the Mid Rim\'s newsfeeds carry the speech from beginning to end.'; }},
    bel_iblis: {label: 'Send a Corellian task force where it is needed.', cost: 2, every: 4,
      hint: function (Q) { return Q.war ? 'The weakest front will hold better.' : 'The pirates on the Rim\'s lanes will scatter.'; },
      fx: function (Q) { if (Q.war) SW.pushFront(Q, SW.weakestFront(Q), 1); else Q.rim_hardship = Math.max(0, Q.rim_hardship - 2); },
      text: function (Q) { return Q.war ? 'A Corellian task force leaves for the hardest-pressed front under orders signed by Chancellor Bel Iblis himself. Its captains are Corellians who volunteered, and the front\'s commanders are glad to see them.' :
        'A Corellian task force sweeps the pirate lanes of the Rim under orders from Chancellor Bel Iblis. Freighters that had stopped running the lanes start again, and prices fall on the worlds at the end of them.'; }},
    darsana: {label: 'Sign defence pacts with the Mid Rim sectors.', cost: 2, every: 0, hint: 'Less separatism in the Mid Rim.',
      fx: function (Q) { Q.midrim_sep = Math.max(0, Q.midrim_sep - 5); Q.sec_relation += 5; },
      text: function (Q, k, n) { return pick(n, 'Chancellor Darsana signs defence pacts with the Mid Rim sectors in a single afternoon, in the Chancellery\'s reception hall, with each sector\'s governor in turn. The Security Bloc applauds, and the Mid Rim\'s assemblies vote their thanks.',
        'Chancellor Darsana renews the Mid Rim\'s defence pacts for another term, and the sectors that held back the first time sign with the rest. The Security Bloc applauds again, and the Mid Rim\'s assemblies vote their thanks.'); }},
    farr: {label: 'Open talks with the Outer Rim assemblies.', cost: 2, every: 6, hint: 'Less separatism in the Outer Rim.',
      fx: function (Q) { Q.outer_sep = Math.max(0, Q.outer_sep - 4); Q.rim_relation += 5; },
      text: function () { return 'Chancellor Farr opens talks with the Outer Rim\'s assemblies in Rodia\'s embassy on Coruscant, away from the Chancellery. The delegates eat Rodian food, and they leave with promises of relief signed under the Chancellery\'s seal.'; }},
    tills: {label: 'Award shipyard contracts to Rim worlds.', cost: 1, every: 4, hint: 'The Rim will be grateful, and the Core\'s yards will not.',
      fx: function (Q, k) {
        Q.rim_relation += 4 * k; Q.outer_sep = Math.max(0, Q.outer_sep - 2 * k); Q.midrim_sep = Math.max(0, Q.midrim_sep - k);
        if (Q.war) Q.member_forces = (Q.member_forces || 0) + 0.5 * k;
        Q.mod_relation -= 3; Q.core_rc -= 0.5;
      },
      text: function (Q, k) {
        return 'Chancellor Tills awards the next round of shipyard contracts to yards on the Rim' + (k > 1 ? ', with Mon Cala\'s slips at the head of the list' : '') + '. ' +
          (Q.war ? 'The new hulls go to the member-world fleets as fast as the yards can launch them, ' : 'The Rim\'s shipwrights hire by the thousand, ') + 'and the Core\'s yards lodge a formal complaint with the Senate.';
      }},
    chuchi: {label: 'Mediate between our partners in person.', cost: 1, every: 4, hint: 'Our partners\' quarrels will quieten.',
      ok: function (Q) { return (Q.govt_blocs || []).some(function (b) { return b !== 'rc'; }); }, no: 'Our government has no partners to mediate between.',
      fx: function (Q) { Q.coalition_dissent = Math.max(0, (Q.coalition_dissent || 0) - 1.5); Q.rim_relation += 3; },
      text: function () { return 'Chancellor Chuchi spends a week in the partners\' offices rather than her own, and hears each of their grievances in person. The coalition\'s quarrels quieten, and the partners\' whips tell the press gallery so.'; }}
  };
  SW.abilityMult = function (Q, id) { return (id === 'bendon' && Q.ls_bendon_double) || (id === 'tills' && Q.ls_tills_double) ? 2 : 1; };
  // the option's label, subtitle and whether it can be used: only our sitting Chancellor has one
  SW.abilityStrings = function (Q) {
    var id = Q.rc_chancellor ? Q.rc_chancellor_id : '', A = SW.ABILITIES[id];
    Q.ab_ok = A && !Q.finale && !Q.game_ending ? 1 : 0;
    if (!Q.ab_ok) { Q.ab_can = 0; Q.ab_label = ' '; Q.ab_sub = ' '; Q.ab_locked = ' '; return; }
    var hint = typeof A.hint === 'function' ? A.hint(Q) : A.hint;
    Q.ab_label = A.label;
    Q.ab_sub = '\u2212' + A.cost + ' political capital. Takes the turn. ' + (A.every ? '' : 'Once a term. ') + hint;
    var used = !A.every && Q['ab_term_' + id] === (Q.elections_held || 0) + 1, wait = A.every ? (Q.ability_timer || 0) : 0, okNow = !A.ok || A.ok(Q);
    Q.ab_can = !used && wait <= 0 && okNow && Q.capital >= A.cost ? 1 : 0;
    Q.ab_locked = used ? 'Our Chancellor has used it this term.' : (!okNow ? A.no : (wait > 0 ? 'Our Chancellor can do it again in ' + wait + ' turn' + (wait === 1 ? '' : 's') + '.' : 'Needs ' + A.cost + ' political capital.'));
  };
  SW.useAbility = function (Q) {
    var id = Q.rc_chancellor_id, A = SW.ABILITIES[id];
    if (!Q.rc_chancellor || !A) { Q.ab_text = ' '; return; }
    var k = SW.abilityMult(Q, id);
    Q.capital -= A.cost;
    A.fx(Q, k);
    Q['ab_n_' + id] = (Q['ab_n_' + id] || 0) + 1; Q.ab_uses = (Q.ab_uses || 0) + 1;
    if (A.every) Q.ability_timer = A.every; else Q['ab_term_' + id] = (Q.elections_held || 0) + 1;
    Q.ab_text = A.text(Q, k, Q['ab_n_' + id]);
    if (!(Q.turn_actions >= 1)) Q.turn_actions = 1;
    SW.abilityStrings(Q);
  };
  // The Chancellery screen: the office, its powers, the government and the decrees' record.
  SW.chancelleryStrings = function (Q) {
    SW.chancellery(Q);
    SW.abilityStrings(Q);
    Q.bd_emerg_why = SW.emergencyWhy(Q) || ' '; Q.bd_emerg_can = Q.bd_emerg_why === ' ' ? 1 : 0;
    var esc = function (s) { return String(s === undefined ? '' : s); };
    var who = Q.rc_chancellor ? 'one of ours' : SW.name(Q, Q.chancellor_bloc);
    var months = Q.chan_months || 0;
    var tenure = months < 12 ? 'less than a year' : (Math.floor(months / 12) === 1 ? 'a year' : Math.floor(months / 12) + ' years');
    var term;
    if (Q.election_suspended || Q.next_election_date >= 999) term = 'No election is in sight.';
    else if (Q.next_election_date > Q.date) { var m = Q.next_election_date - Q.date; term = 'The next elections are ' + (m <= 3 ? 'weeks away' : (m < 12 ? 'months away' : 'about ' + Math.round(m / 12) + ' year' + (Math.round(m / 12) === 1 ? '' : 's') + ' away')) + '.'; }
    else term = 'Elections are due.';
    Q.chan_office_html = '<p><b>Supreme Chancellor ' + esc(Q.chancellor) + '</b> (' + who + ') has held the office for ' + tenure + '. ' +
      'The Vice Chair is ' + esc(Q.vice_chair) + '. ' + term + '</p>';
    var rows = '';
    for (var i = 0; i < SW.CHANCELLERY_POWERS.length; i++) {
      var P = SW.CHANCELLERY_POWERS[i], st = Q['chp_' + P.id + '_state'], cell;
      if (st === 'held') cell = '<span class="bad">held</span>';
      else if (st === 'checked') cell = '<span class="good">\u2714 ' + esc(Q['chp_' + P.id + '_by']) + '</span>';
      else if (st === 'suspended') cell = '<span class="warn">' + P.suspended[1] + '</span>';
      else cell = '<span class="sb-dim">not yet</span>';
      rows += '<tr><td><b>' + P.name + '</b>' + (st === 'held' ? '<br><span class="sb-note">' + P.what + '</span>' : '') + '</td><td class="st">' + cell + '</td></tr>';
    }
    Q.chan_powers_html = '<p class="chan-scale">' + Q.chan_scale + ' <span class="sb-dim">(' + Q.chan_powers + ' of ' + SW.CHANCELLERY_POWERS.length + ' powers held)</span></p>' +
      '<table class="chan">' + rows + '</table>';
    var g = '';
    for (var c = 0; c < SW.COMMITTEES.length; c++) {
      var cm = SW.COMMITTEES[c], b = Q['chair_' + cm];
      var act = b && b !== 'rc' && Q['ministry_act_by_' + cm] === b ? Q['ministry_act_' + cm] : '';
      g += '<tr><td><b>' + SW.COMMITTEE_NAMES[cm] + '</b><br><span class="sb-note">' + (b ? esc(Q['minister_' + cm + '_name']) + ', ' + SW.name(Q, b) : 'vacant') +
        (act ? '. Lately, it ' + act + '.' : '') + '</span></td></tr>';
    }
    Q.chan_govt_html = '<table class="chan">' + g + '</table>';
    var rec = [];
    if (Q.decrees_used > 0) rec.push('Our Chancellors\u2019 decrees have set a precedent of <b>' + Q.decrees_used + '</b>. Each decree weighs on faith in the Republic and makes the Restoration harder, and the next holder of the office may cite every one of them.');
    if (Q.powers_returned_by_us > 0) rec.push('Our Chancellors have returned ' + Q.powers_returned_by_us + ' power' + (Q.powers_returned_by_us === 1 ? '' : 's') + ' to the Senate.');
    if (Q.by_decrees > 0 && !Q.rc_chancellor) rec.push('The office has ruled by decree ' + Q.by_decrees + ' time' + (Q.by_decrees === 1 ? '' : 's') + '.');
    Q.chan_record_html = rec.length ? '<p>' + rec.join(' ') + '</p>' : '';
    Q.chan_record = rec.length;
    for (var p = 0; p < SW.BLOCS.length; p++) {
      var rb = SW.BLOCS[p];
      Q['rv_' + rb + '_ok'] = (rb !== 'rc' && rb !== 'cis' && (Q.parties || []).indexOf(rb) >= 0) ? 1 : 0;
      Q['rv_' + rb + '_name'] = SW.name(Q, rb);
    }
  };
  // Reform by decree: a committee step that would go to the Senate passes without a vote.
  // Only steps decided by a vote; the card's own conditions and costs still apply.
  SW.DECREE_STEPS = [
    ['anticartel', 'sa_finance.anticartel', 'Anti-Cartel Legislation'], ['breakup', 'sa_finance.breakup', 'Break up the Trade Federation'],
    ['independent', 'sa_finance.independent', 'The Banking Clan\'s independence'], ['bonds', 'sa_finance.bonds', 'Republic bonds'],
    ['ethics', 'sa_judiciary.ethics', 'The ethics law'], ['integrity', 'sa_judiciary.integrity', 'The Office of Public Integrity'], ['expel', 'sa_judiciary.expel', 'Expel corrupt senators'],
    ['civil_service', 'sa_judiciary.civil_service', 'The Civil Service Act'], ['oversight_act', 'sa_judiciary.oversight_act', 'The Intelligence Oversight Act'],
    ['compor', 'sa_judiciary.compor', 'The Commission for the Protection of the Republic'],
    ['army_oversight', 'sa_security.oversight', 'Senate oversight of the army'], ['command', 'sa_security.command', 'The Senate Command Act'],
    ['guard', 'sa_security.guard', 'The Guard returned to the Senate'], ['charter', 'sa_security.charter', 'The Judicial Forces Charter'],
    ['relief_act', 'sa_rimaffairs.relief_act', 'The Rim Relief Act'], ['enfranchise', 'sa_rimaffairs.enfranchise', 'Rim enfranchisement'], ['assembly', 'sa_rimaffairs.assembly', 'The Rim Assembly'],
    ['abolition', 'sa_rimaffairs.abolition', 'Abolition'],
    ['sunset', 'sa_constitution.sunset', 'Sunset clauses'], ['powers_review', 'sa_constitution.powers_review', 'The Powers Review Act'],
    ['terms', 'sa_constitution.terms', 'Term limits entrenched'], ['vonc', 'sa_constitution.vonc', 'A constructive vote of no confidence'], ['speaker', 'sa_constitution.speaker', 'An independent Speaker'],
    ['independence', 'sa_jedi_affairs.independence', 'The Jedi Independence Amendment'], ['service', 'sa_jedi_affairs.service', 'The Jedi Service Act'], ['compact', 'sa_jedi_affairs.compact', 'A Senate–Jedi Compact']
  ];
  // Which steps can be decreed now: the card option's own view-if and choose-if must pass.
  SW.decreeScan = function (Q, engine) {
    var any = 0;
    for (var i = 0; i < SW.DECREE_STEPS.length; i++) {
      var S = SW.DECREE_STEPS[i], sc = engine && engine.game && engine.game.scenes[S[1]], ok = 0;
      if (Q.chan_can_decree && sc) {
        try {
          ok = (!sc.viewIf || sc.viewIf.call(engine, engine.state, Q)) && (!sc.chooseIf || sc.chooseIf.call(engine, engine.state, Q)) ? 1 : 0;
        } catch (e) { ok = 0; }
      }
      Q['dok_' + S[0]] = ok; any += ok;
    }
    Q.dok_any = any ? 1 : 0;
    return any;
  };
  SW.decreeBegin = function (Q, id) {
    var S = null;
    for (var i = 0; i < SW.DECREE_STEPS.length; i++) if (SW.DECREE_STEPS[i][0] === id) S = SW.DECREE_STEPS[i];
    if (!S || !Q.chan_can_decree) return 0;
    Q.decree_mode = 1; Q.decree_step = id; Q.decree_step_name = S[2];
    Q.decrees_used = (Q.decrees_used || 0) + 1; Q.decrees_reform = (Q.decrees_reform || 0) + 1; Q.turn_actions += 1; Q.faith -= 3; Q.decree_last = 'reform';
    return 1;
  };

  // ------------------------------------------------------------------ chancellor elections
  SW.candidateName = function (Q, b) {
    if (b === 'pal') return Q.pal_can_run === 0 ? SW.palStandin(Q) : 'Palpatine';
    return Q[b + '_leader'] || SW.name(Q, b);
  };

  SW.resultText = function (Q, res, label) {
    var h = '<div class="vote"><b>' + label + '</b><br>';
    for (var i = 0; i < res.length; i++) {
      h += SW.span(Q, res[i].bloc, SW.candidateName(Q, res[i].bloc)) + ': ' + res[i].share.toFixed(1) + '%<br>';
    }
    return h + '</div>';
  };

  // both ballots at once, with no choices between them
  SW.holdElection = function (Q) {
    SW.electionFirst(Q);
    if (!Q.el_done) SW.electionSecond(Q);
    return Q.el_winner;
  };

  SW.dropPartnerCandidates = function (Q) {
    var inc = Q.chancellor_bloc;
    if (Q.elections_held < 1 || Q.el_cands.indexOf(inc) < 0 || Q.coalition_dissent >= 3) return;
    Q.el_cands = Q.el_cands.filter(function (b) { return b === inc || (Q.govt_blocs || []).indexOf(b) < 0; });
    if (Q.el_cands.length < 2) {
      var others = Q.parties.filter(function (b) { return b !== inc && b !== 'cis' && b !== 'rfc' && (Q.govt_blocs || []).indexOf(b) < 0; });
      others.sort(function (a, b) { return (Q[b + '_r'] || 0) - (Q[a + '_r'] || 0); });
      if (others[0]) Q.el_cands.push(others[0]);
    }
  };

  SW.installChancellor = function (Q, bloc) {
    var prev = Q.chancellor;
    Q.chancellor = SW.candidateName(Q, bloc);
    Q.chancellor_bloc = bloc;
    if (Q.chancellor !== prev) Q.chancellor_since = Q.date;
    Q.next_election_date = Q.date + 48;
    Q.election_due = 0;
    Q.govt_fell_now = 0;
    Q.elections_held += 1;
    Q.naboo_sympathy = 0;
    if (prev === 'Valorum' && Q.chancellor !== 'Valorum') { if (!Q.valorum_fallen) Q.valorum_fell_date = Q.date; Q.valorum_fallen = 1; }
    if (bloc === 'pal') { if (Q.chancellor === 'Palpatine') { Q.pal_was_chancellor = 1; Q.pal_terms = (Q.pal_terms || 0) + 1; } }
    if (bloc === 'rc') {
      Q.rc_was_chancellor = 1; Q.rc_terms = (Q.rc_terms || 0) + 1;
      var cid = Q.el_cand_id || Q.rc_chair_id;
      if (cid && SW.LEADERS[cid]) {
        Q['terms_' + cid] = (Q['terms_' + cid] || 0) + 1; Q.rc_chancellor_id = cid;
        if (Q.rc_acting_id === cid) { Q.rc_acting_id = ''; SW.recomputeGovt(Q); SW.takeChair(Q, cid); }
      }
    } else Q.rc_chancellor_id = '';
    Q.rc_acting_id = ''; Q.el_acting = 0;
    SW.recomputeGovt(Q);
    SW.syncChair(Q);
    // winning the Chancellery renews the leading wing's welcome
    if (bloc === 'rc') { Q.rc_lead_was = Q.rc_lead || ''; Q.rc_lead_since = Q.date || 0; }
  };

  // coalition options for an rc-led government, exposed as flat qualities for the scene
  SW.prepareRcCoalitions = function (Q) {
    var opts = SW.rcCoalitionOptions(Q);
    for (var i = 0; i < 8; i++) {
      var o = opts[i];
      Q['el_opt' + i] = o ? 1 : 0;
      Q['el_opt' + i + '_ok'] = (o && o.seats >= 50 && !o.cold && !o.block) ? 1 : 0;
      if (o && o.seats >= 50 && o.block) Q.coal_refused = (Q.coal_refused || 0) + 1;
      Q['el_opt' + i + '_bureau'] = o ? SW.bureauReaction(SW.bureauComfort(Q, o.blocs)) + ' ' + SW.priceText(Q, o.blocs) : '';
      Q['el_opt' + i + '_label'] = o ? (o.name + ': ' + o.blocs.filter(function (b) { return b !== 'rc'; }).map(function (b) { return SW.name(Q, b); }).join(', ') + ' (' + o.seats.toFixed(1) + '%)') : '';
      Q['el_opt' + i + '_why'] = o ? (o.seats < 50 ? 'Not enough seats.' : (o.block ? o.block : (o.cold || ''))) : '';
    }
    Q.el_opts = opts.map(function (o) { return o.blocs; });
    Q.coal_all_blocked = opts.some(function (o) { return o.seats >= 50 && !o.cold && !o.block; }) ? 0 : 1;
    var mg = SW.relOk(Q, 'rc', 'ind') ? ['rc', 'ind'] : ['rc'];
    var ms = SW.minoritySupporters(Q, mg);
    Q.el_min_support_names = SW.listNames(Q, ms); Q.el_min_support_n = ms.length;
    if (Q.coal_all_blocked) Q.coal_blocked_games = (Q.coal_blocked_games || 0) + 1;
  };

  SW.chooseRcCoalition = function (Q, i) {
    var blocs = Q.el_opts[i];
    SW.setGovt(Q, blocs);
    SW.bureauJoin(Q, blocs);
    SW.openChairs(Q, Math.round(Q.rc_r) + 15);
    SW.acceptPrices(Q, blocs);
    SW.assignChairs(Q);
  };

  SW.joinGovernment = function (Q) {
    var blocs = Q.govt_blocs.slice();
    if (blocs.indexOf('rc') < 0) blocs.push('rc');
    SW.setGovt(Q, blocs, Q.coalition_name);
    SW.bureauJoin(Q, blocs);
    SW.openChairs(Q, Math.round(Q.rc_r * 0.8));
    Q.el_join_pledge = '';
    // a kingmaker's reward: the chair the new Chancellor promised between the ballots
    if (Q.el_deal_won && Q.el_deal_chair) { Q['chair_' + Q.el_deal_chair] = 'rc'; Q.el_deal_won = 0; SW.recomputeGovt(Q); }
  };

  // Every new government renegotiates the committee chairs from scratch: the Caucus gives up the
  // chairs it held and buys back what it can. Each partner insists on at least one chair.
  SW.openChairs = function (Q, leverage, keepPromised) {
    for (var i = 0; i < SW.COMMITTEES.length; i++) {
      if (Q['chair_' + SW.COMMITTEES[i]] === 'rc') Q['chair_' + SW.COMMITTEES[i]] = '';
      if (!keepPromised) { Q['chair_res_' + SW.COMMITTEES[i]] = 0; Q['chair_res_' + SW.COMMITTEES[i] + '_name'] = ''; }
    }
    SW.assignChairs(Q);
    var partners = (Q.govt_blocs || []).filter(function (b) { return b !== 'rc'; }).length || 1;
    Q.chair_partners = partners;
    Q.chair_cap = Math.max(1, SW.COMMITTEES.length - partners);
    Q.rc_chairs = 0;
    Q.leverage = leverage;
  };

  // ------------------------------------------------------------------ the Chancellor race
  SW.electionCandidates = function (Q, seatKey) {
    var s = function (b) { return Q.parties.indexOf(b) >= 0 ? (Q[b + (seatKey || '_r')] || 0) : 0; };
    var c = [];
    if (s('rc') >= 7) c.push('rc');
    if (s('mod') >= 5) c.push('mod');
    if (!Q.sidious_defeated && !Q.pal_disgraced && s('pal') >= 3) c.push('pal');
    if (s('rim') >= 10) c.push('rim');
    if (Q.date >= 108 && s('sec') >= 14) c.push('sec');
    if (c.length < 2) c.push('ind');
    return c;
  };


  // Rival candidates' strengths and weaknesses, applied as bonuses and described in the intro.
  SW.rivalTraits = function (Q) {
    var add = function (a, c, v) { Q['bonus_' + a + '_for_' + c] = (Q['bonus_' + a + '_for_' + c] || 0) + v; };
    Q.el_bought_amt = 0;
    for (var i = 0; i < Q.el_cands.length; i++) {
      var c = Q.el_cands[i], t = '';
      if (c === 'pal') {
        var bits = [];
        if (Q.naboo_sympathy) bits.push('the sympathy vote for invaded Naboo');
        if (Q.corruption > 60) {
          Q.el_bought_amt = SW.round1((Q.corruption - 60) / 2.5);
          add('guild', 'pal', Q.el_bought_amt); add('ind', 'pal', Q.el_bought_amt); add('mod', 'pal', Q.el_bought_amt * 0.6);
          bits.push('quiet money from backers nobody can name');
        }
        if (Q.pal_can_run === 0) bits.push('the Chancellery\'s machine');
        t = bits.length ? (bits.length > 1 ? bits.slice(0, -1).join(', ') + ' and ' + bits[bits.length - 1] : bits[0]) : 'a reputation for moderation';
      } else if (c === 'mod') {
        if (Q.valorum_scandal && Q.mod_leader === 'Finis Valorum') t = 'the establishment, tarred by the Valorum scandals';
        else { t = 'the establishment, and the Core trusts them'; add('guild', 'mod', 3); }
      } else if (c === 'rim') {
        t = 'the Outer Rim\'s champion, and distrusted in the Core';
        add('mod', 'rim', -5); add('guild', 'rim', -5); add('rfc', 'rim', 6);
      } else if (c === 'sec') {
        var fv = SW.round1((Q.fear - 40) / 4);
        t = 'law and order, ' + (fv > 0 ? 'which a frightened Senate wants to hear' : 'a hard sell in calm times');
        for (var j = 0; j < Q.parties.length; j++) if (Q.parties[j] !== 'sec') add(Q.parties[j], 'sec', fv);
      } else if (c === 'ind') t = 'a compromise figure';
      Q['el_trait_' + c] = t;
    }
  };
  SW.electionIntro = function (Q) {
    var h = '<div class="panel"><b>Candidates</b><br>';
    for (var i = 0; i < Q.el_cands.length; i++) {
      var b = Q.el_cands[i];
      var trait = b === 'rc' ? ((SW.LEADERS[Q.el_cand_id] || {}).note || '') : (Q['el_trait_' + b] || '');
      // the candidate's own record, from the bloc leader's blurb
      var L = (b !== 'rc' && b !== 'pal' && b !== 'ind') ? SW.LEADERS[Q[b + '_leader_id']] : null;
      var blurb = L && L.blurb && L.name === SW.candidateName(Q, b) ? L.blurb : '';
      h += SW.span(Q, b, SW.candidateName(Q, b)) + ' (' + SW.name(Q, b) + ', ' + (Q[b + '_r'] || 0).toFixed(1) + '% of the Senate)' + (trait ? ' <i>' + trait + '</i>' : '') +
        (blurb ? '<br><small>' + blurb + '</small>' : '') + '<br>';
    }
    h += '</div>';
    // who backs whom: the Chancellor's partners in government stand aside for the Chancellor's candidate
    var inc = Q.chancellor_bloc, cands = Q.el_cands;
    if (Q.elections_held >= 1 && inc && cands.indexOf(inc) >= 0) {
      var partners = (Q.govt_blocs || []).filter(function (x) { return x !== inc && cands.indexOf(x) < 0 && Q.parties.indexOf(x) >= 0; });
      if (partners.length) {
        var names = partners.map(function (x) { return x === 'rc' ? 'the Caucus' : SW.span(Q, x, 'the ' + SW.name(Q, x)); });
        var list = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0];
        var pl = partners.length > 1 || (partners[0] !== 'rc' && SW.blocPlural(Q, partners[0]));
        h += '<p>As partners in the government, ' + list + (pl ? ' put' : ' puts') + ' up no candidate of ' + (pl ? 'their' : 'its') + ' own and ' +
          (pl ? 'are' : 'is') + ' expected to vote for ' + SW.candidateName(Q, inc) + '. Partners have been known to change their minds between ballots.</p>';
      }
    }
    Q.el_text = h;
    return h;
  };

  SW.electionOpen = function (Q) {
    Q.el_cands = SW.electionCandidates(Q);
    SW.dropPartnerCandidates(Q);
    var c = Q.el_cands;
    Q.el_has_rc = c.indexOf('rc') >= 0 ? 1 : 0;
    Q.el_has_mod = c.indexOf('mod') >= 0 ? 1 : 0;
    Q.el_has_rim = c.indexOf('rim') >= 0 ? 1 : 0;
    Q.el_has_pal = c.indexOf('pal') >= 0 ? 1 : 0;
    Q.el_has_sec = c.indexOf('sec') >= 0 ? 1 : 0;
    Q.el_backing = ''; Q.el_appeal_done = 0; Q.el_exposed = 0; Q.el_pledges_made = 0; Q.el_deal = ''; Q.el_deal_chair = ''; Q.el_done = 0;
    Q.el_courted_mod = 0; Q.el_courted_rim = 0; Q.el_courted_ind = 0; Q.el_courted_guild = 0; Q.el_courted_sec = 0; Q.el_attacked = 0;
    // last term's pledges lapse with the old government; a pledge kept for the whole term earns real gratitude
    for (var p in SW.PLEDGES) {
      if (Q['pl_' + p] && Q['pledge_' + p]) { SW.deliver(Q, Q['pledge_' + p], 10, 'on its promise of ' + SW.PLEDGES[p].name); Q.pledges_kept = (Q.pledges_kept || 0) + 1; }
      Q['pledge_' + p] = ''; Q['pl_' + p] = 0;
    }
    if (!Q.whip_seed || Q.whip_for !== Q.next_election_date) Q.whip_seed = 1 + Math.floor(SW.rnd() * 9999);
    SW.ensureStandingChair(Q);
    if (Q.el_cand_id) Q['stood_' + Q.el_cand_id] = (Q['stood_' + Q.el_cand_id] || 0) + 1;
    SW.rivalTraits(Q);
    SW.electionIntro(Q);
    SW.warChest(Q);
    Q.el_incumbent = Q.chancellor;
    Q.el_sec_leader = Q.sec_leader;
    SW.pledgeOptions(Q);
  };
  // the Caucus picks whom to back; what the trail earned for the Caucus partly carries over to an ally
  SW.elBack = function (Q, b) {
    Q.el_backing = b;
    if (b === 'rc') SW.applyCandidateAppeal(Q);
    if (b !== 'rc') for (var i = 0; i < Q.parties.length; i++) {
      var k = 'bonus_' + Q.parties[i] + '_for_rc';
      if (Q[k] > 0) Q['bonus_' + Q.parties[i] + '_for_' + b] = (Q['bonus_' + Q.parties[i] + '_for_' + b] || 0) + Q[k] * 0.5;
    }
    SW.pledgeOptions(Q);
  };

  // ---- the whip count: how each bloc is leaning, as far as our whips can tell
  SW.whipExact = function (Q) { return (Q.chair_judiciary === 'rc' || Q.evidence >= 4 || Q.adv_organa || Q.adv_valorum) ? 1 : 0; };
  SW.whipFog = function (Q, b, c) {
    var s = (Q.whip_seed || 1) + '|' + b + '|' + c, h = 7;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 10007;
    return (h % 13) - 6;
  };
  SW.whipCount = function (Q, cands, backing, seatKey) {
    var exact = SW.whipExact(Q), saveA = Q.el_active, saveB = Q.el_backing;
    Q.el_active = 1; if (backing !== undefined) Q.el_backing = backing;
    var res = SW.runElection(Q, cands, {fog: !exact, exact: exact, seatKey: seatKey || '_r'});
    var votes = SW._lastVotes;
    Q.el_active = saveA; Q.el_backing = saveB;
    return {res: res, votes: votes, exact: exact};
  };
  SW.leanWhy = function (Q, b, c) {
    var bonus = Q['bonus_' + b + '_for_' + c] || 0;
    for (var p in SW.PLEDGES) if (Q['pledge_' + p] === b && c === Q.el_backing) return 'our pledge';
    if (bonus >= 10) return c === Q.el_backing ? 'courted by us' : 'favours and money';
    if (c === 'pal' && Q.naboo_sympathy) return 'sympathy for Naboo';
    if (c === 'pal' && Q.el_bought_amt > 0 && !Q.el_exposed) return 'Chancellery money';
    if (c === Q.chancellor_bloc && Q.elections_held > 0) return 'the incumbent';
    var L = SW.leader(Q, b);
    if (L.likes && L.likes[c] >= 5) return 'their leader\'s ties';
    if (c === 'sec' && Q.fear > 50) return 'fear';
    if (c === 'rc' && (Q[b + '_relation'] || 0) >= 50) return 'good relations with us';
    if (c === 'rc' && (Q[b + '_relation'] || 0) < 25) return '';
    return '';
  };
  SW.whipText = function (Q, cands, backing, seatKey) {
    if (!cands) { cands = SW.electionCandidates(Q, '_votes'); backing = cands.indexOf('rc') >= 0 ? 'rc' : ''; seatKey = '_votes'; }
    var w = SW.whipCount(Q, cands, backing, seatKey);
    var h = '<div class="panel whip"><b>Our whip count</b> <span class="sb-tag">' + (w.exact ? 'reliable' : 'rough: could be several points out') + '</span><br>';
    for (var i = 0; i < w.res.length; i++) h += SW.span(Q, w.res[i].bloc, SW.candidateName(Q, w.res[i].bloc)) + ': about ' + Math.round(w.res[i].share) + '%<br>';
    var leans = [];
    for (var b in w.votes) {
      var v = w.votes[b];
      if (v.own || b === 'cis') continue;
      var why = SW.leanWhy(Q, b, v.to);
      leans.push(SW.name(Q, b) + ' → ' + SW.candidateName(Q, v.to) + (v.alt ? ' (wavering: ' + SW.candidateName(Q, v.alt) + ')' : '') + (why ? ', ' + why : ''));
    }
    if (leans.length) h += '<span class="sb-note">' + leans.join(' · ') + '</span>';
    if (w.res[0] && w.res[0].share < 50 && w.res.length > 1) h += '<br><i>No one has a majority yet: a second ballot looks likely.</i>';
    return h + '</div>';
  };

  // ---- pledges: promises made for votes, which bind us until the next Chancellor election
  SW.PLEDGES = {
    no_tariffs: {bloc: 'guild', name: 'no trade-route tariffs', label: 'Promise the guilds no trade-route tariffs'},
    no_levy: {bloc: 'mod', name: 'no levy on the Core', label: 'Promise the Moderates no levy on the Core'},
    rim_relief: {bloc: 'rim', name: 'Rim relief in every budget', label: 'Promise the Rim relief in every budget'},
    defence: {bloc: 'sec', name: 'defence spending in every budget', label: 'Promise the Security Bloc defence spending in every budget'},
    no_powers: {bloc: 'ind', name: 'no new emergency powers', label: 'Promise the Independents no new emergency powers'}
  };
  SW.PLEDGE_CLASH = {rim_relief: 'defence', defence: 'rim_relief'};
  SW.pledgeBloc = function (Q, id) {
    var b = SW.PLEDGES[id].bloc;
    if (id === 'rim_relief' && Q.parties.indexOf('rim') < 0 && Q.parties.indexOf('rfc') >= 0) b = 'rfc';
    return b;
  };
  SW.pledgeOptions = function (Q) {
    for (var id in SW.PLEDGES) {
      var b = SW.pledgeBloc(Q, id);
      Q['plo_' + id] = (SW.PLEDGES[id].label && Q.parties.indexOf(b) >= 0 && b !== Q.el_backing && !Q['pl_' + id] && !(SW.PLEDGE_CLASH[id] && Q['pl_' + SW.PLEDGE_CLASH[id]])) ? 1 : 0;
    }
  };
  SW.makePledge = function (Q, id, bloc, bonus) {
    if (!SW.PLEDGES[id]) return;
    bloc = bloc || SW.pledgeBloc(Q, id);
    Q['pledge_' + id] = bloc; Q['pl_' + id] = 1;
    if (id === 'no_powers') { Q.ep_seen = Q.emergency_powers; Q.ret_seen = Q.rc_emergency_taken || 0; }
    if (bonus && Q.el_backing) Q['bonus_' + bloc + '_for_' + Q.el_backing] = (Q['bonus_' + bloc + '_for_' + Q.el_backing] || 0) + bonus;
    Q['pledge_' + id + '_name'] = SW.name(Q, bloc);
    Q.pledges_made = (Q.pledges_made || 0) + 1;
    var pls = SW.pledgeList(Q); Q.pledge_count = pls.length; Q.pledge_text = pls.join('; ');
    SW.pledgeOptions(Q);
  };
  SW.pledgeList = function (Q) {
    var out = [];
    for (var id in SW.PLEDGES) if (Q['pl_' + id]) out.push(SW.PLEDGES[id].name + ' (to the ' + SW.name(Q, Q['pledge_' + id]) + ')');
    return out;
  };
  SW.breakPledge = function (Q, id, how) {
    if (!Q['pl_' + id]) return;
    var b = Q['pledge_' + id];
    Q['pledge_' + id] = ''; Q['pl_' + id] = 0;
    if (!b || Q.parties.indexOf(b) < 0) return;
    Q[b + '_relation'] = (Q[b + '_relation'] || 0) - 8;
    Q[b + '_grudge'] = (Q[b + '_grudge'] || 0) + 3;
    if (Q.rc_in_govt && (Q.govt_blocs || []).indexOf(b) >= 0) Q.coalition_dissent += 2;
    SW.momentum(Q, -0.4, 'a broken promise to the ' + SW.name(Q, b));
    Q.pledges_broken = (Q.pledges_broken || 0) + 1;
    Q.pb_ready = 1; Q.pb_bloc = b; Q.pb_name = SW.name(Q, b); Q.pb_what = SW.PLEDGES[id].name; Q.pb_how = how || 'the Caucus did otherwise';
    Q.pb_leader = Q[b + '_leader'] || ('the leader of the ' + SW.name(Q, b));
    Q.pb_partner = (Q.rc_in_govt && (Q.govt_blocs || []).indexOf(b) >= 0) ? 1 : 0;
    if (Q._reactions) SW.react(Q, 'This breaks our pledge of ' + SW.PLEDGES[id].name + ' to the ' + SW.name(Q, b) + '.');
  };
  // ---- the chair's congress pledge. Each leader makes one pledge to the congress, and it binds the Caucus while they chair.
  // rev: a budget raising money this way breaks it; pri: a budget raising this programme breaks it; need: a budget that
  // leaves this programme unfunded breaks it. how: what the Caucus did, for the event.
  SW.CHAIR_PLEDGES = {
    no_loan: {name: 'no loans from the Banking Clan', rev: 'loan', how: 'the Caucus has backed a budget that leaves the Republic borrowing from the Banking Clan'},
    relief: {name: 'Rim relief in every budget we back', need: 'relief', how: 'the Caucus has backed a budget without Rim relief'},
    no_levy: {name: 'no levy on the Core', rev: 'levy', how: 'the Caucus has backed a levy on the Core worlds'},
    no_defence: {name: 'no new defence spending in our budgets', pri: 'defence', how: 'the Caucus has backed a budget that spends more on defence'},
    no_print: {name: 'never to print money', rev: 'print', how: 'the Caucus has backed a budget paid for by debasing the credit'},
    no_powers: {name: 'no new emergency powers and no rule by decree', how: ''},
    no_bonds: {name: 'no war bonds', rev: 'bonds', how: 'the Caucus has backed a budget paid for with war bonds'},
    defence: {name: 'defence spending in every budget we back', need: 'defence', how: 'the Caucus has backed a budget without defence spending'},
    no_cuts: {name: 'no cuts to the fleet', how: 'the Caucus has backed cuts to the Republic\'s forces'},
    no_tariffs: {name: 'no trade-route tariffs', rev: 'tariffs', how: 'the Caucus has backed tariffs on the trade routes'},
    no_spice: {name: 'no spice duty', rev: 'spice', how: 'the Caucus has backed a duty on spice'},
    no_subsidies: {name: 'no subsidies for the Core and the guilds', pri: 'subsidies', how: 'the Caucus has backed subsidies for the Core and the guilds'}
  };
  // ---- rivals and unifiers. A chair's rival is the first of their rivals still in the Caucus. Each quarter the rival's wing
  // grows more radical (half as fast while the rival sits among our advisors or chairs a committee for us), and the heat
  // builds to an event. A unifier has no rival: every other wing calms a little each quarter instead.
  // Organa and Chuchi unite the Caucus from the start; Tills can become a unifier through her storyline
  SW.isUnifier = function (Q, id) {
    var L = SW.LEADERS[id];
    return !!(L && (L.unifier || (Q && Q['ls_' + id + '_unifier'])));
  };
  SW.chairRival = function (Q, id) {
    var L = SW.LEADERS[id || Q.rc_chair_id];
    if (!L || SW.isUnifier(Q, id || Q.rc_chair_id) || !L.rivals) return '';
    for (var i = 0; i < L.rivals.length; i++) {
      var r = L.rivals[i];
      if (r !== (id || Q.rc_chair_id) && SW.LEADERS[r] && SW.LEADERS[r].group !== L.group && SW.caucusLeaderOk(Q, r)) return r;
    }
    return '';
  };
  SW.rivalSeated = function (Q, r) {
    if (Q['adv_' + r]) return true;
    for (var i = 0; i < SW.COMMITTEES.length; i++) if (Q['minister_' + SW.COMMITTEES[i]] === r) return true;
    return false;
  };
  SW.rivalTick = function (Q, rf) {
    var C = SW.LEADERS[Q.rc_chair_id], r = SW.chairRival(Q);
    Q.rival_id = r; Q.rival_name = r ? SW.LEADERS[r].name : '';
    if (!C || Q.finale || Q.game_ending) return;
    if (SW.isUnifier(Q, Q.rc_chair_id)) {
      for (var i = 0; i < SW.FACTIONS.length; i++) { var o = SW.FACTIONS[i]; if (o !== C.group && SW.factionActive(Q, o)) SW.addCaucusRad(Q, o, -1 * rf, ''); }
      Q.rival_heat = 0;
      return;
    }
    if (!r) { Q.rival_heat = 0; return; }
    var k = SW.rivalSeated(Q, r) ? 0.5 : 1;
    SW.addCaucusRad(Q, SW.LEADERS[r].group, 2 * k * rf, 'rival');
    Q.rival_heat = (Q.rival_heat || 0) + k * rf;
    if (Q.rival_heat >= 4 && !Q.rival_ready) Q.rival_ready = 1;
  };
  SW.rivalOpen = function (Q) {
    var r = Q.rival_id, R = SW.LEADERS[r], C = SW.LEADERS[Q.rc_chair_id];
    Q.rival_ready = 0;
    if (!R || !C) { Q.rv_ok = 0; return; }
    Q.rv_ok = 1; Q.rv_name = R.name; Q.rv_chair = C.name; Q.rv_f = R.group; Q.rv_wing = SW.factionSpan(R.group); Q.rv_wing_label = SW.FACTION_LABEL[R.group];
    SW.countAdvisors(Q);
    Q.rv_can_seat = (SW.ADVISOR_FACTION[r] && !Q['adv_' + r] && Q.n_advisors < 3) ? 1 : 0;
  };
  // how: 'seat', 'concede' or 'stew'
  SW.rivalResolve = function (Q, how) {
    var r = Q.rival_id, f = Q.rv_f, C = SW.LEADERS[Q.rc_chair_id];
    Q.rival_events = (Q.rival_events || 0) + 1; Q.rival_heat = 0;
    if (how === 'seat') { Q['adv_' + r] = 1; SW.countAdvisors(Q); SW.addCaucusRad(Q, f, -8, ''); }
    else if (how === 'concede') { Q.capital -= 2; SW.addCaucusRad(Q, f, -15, ''); if (C) SW.addCaucusRad(Q, C.group, 3, ''); }
    else { Q['rival_stew_' + f] = 1; SW.addCaucusRad(Q, f, 4, 'rival'); }
  };
  // ---- the leaders' storylines. Each Caucus leader has three events that happen only while they chair the Caucus: the first
  // sets the scene, the second offers two roads, each with a cost now, and the third settles the road with a lasting effect.
  // A step is ready a few months after a leader takes the chair, then every six months, so that an arc fits in a chair's
  // usual time in office (and Antilles's before Alderaan replaces him). An arc pauses while its leader is out of the chair,
  // and never runs during the history played for Episodes II and III.
  // a, b: the roads' costs now; ra, rb: what each road leaves behind
  SW.STORIES = {
    antilles: {
      a: function (Q) { Q.guild_relation -= 6; Q.mod_relation -= 2; },
      b: function (Q) { SW.addCaucusRad(Q, 'inst', 6, ''); },
      ra: function (Q) { Q.apx_antilles_ind += 4; Q.corruption -= 3; Q.ind_relation += 4; },
      rb: function (Q) { Q.ls_antilles_leverage = 1; }},
    organa: {
      a: function (Q) { Q.capital -= 2; },
      b: function (Q) { Q.mod_relation -= 4; Q.rim_hardship = Math.max(0, Q.rim_hardship - 1); },
      ra: function (Q) { Q.rim_hardship = Math.max(0, Q.rim_hardship - 4); Q.apx_organa_mod += 3; Q.faith += 1; },
      rb: function (Q) { Q.ls_organa_network = 1; }},
    breemu: {
      a: function (Q) { Q.rim_relation -= 5; SW.addCaucusRad(Q, 'rimward', 4, ''); },
      b: function (Q) { Q.mod_relation -= 6; },
      ra: function (Q) { Q.ls_breemu_approp = 1; SW.addCaucusRad(Q, 'rimward', 4, ''); },
      rb: function (Q) { SW.caucusPush(Q, 'inst', 6); Q.lsg_inst += 3; }},
    bendon: {
      a: function (Q) { Q.sec_relation -= 6; },
      b: function (Q) { Q.outer_sep += 2; },
      ra: function (Q) { Q.ls_bendon_double = 1; Q.outer_sep = Math.max(0, Q.outer_sep - 2); Q.midrim_sep = Math.max(0, Q.midrim_sep - 1); },
      rb: function (Q) { SW.caucusPush(Q, 'pacifist', 6); Q.lsg_pacifist += 3; }},
    papanoida: {
      a: function (Q) { Q.capital -= 2; },
      b: function (Q) { SW.addCaucusRad(Q, 'pacifist', 6, ''); },
      ra: function (Q) { Q.ls_papanoida_commission = 1; Q.faith += 1; },
      rb: function (Q) { Q.faith += 4; }},
    mothma: {
      a: function (Q) { Q.capital -= 2; SW.storyAffront(Q, 5); },
      b: function (Q) { SW.addCaucusRad(Q, 'pacifist', 8, ''); },
      ra: function (Q) { Q.ls_mothma_open = 1; },
      rb: function (Q) { Q.ls_mothma_seats = 1; }},
    amidala: {
      a: function (Q) { SW.addCaucusRad(Q, 'pacifist', 6, ''); },
      b: function (Q) { Q.capital -= 1; SW.storyAffront(Q, 5); },
      ra: function (Q) { Q.ls_amidala_inside = 1; },
      rb: function (Q) { SW.caucusPush(Q, 'pacifist', 6); Q.lsg_pacifist += 3; Q.apx_amidala_ind += 2; }},
    bel_iblis: {
      a: function (Q) { Q.corruption += 1; },
      b: function (Q) { SW.addCaucusRad(Q, 'hawk', 5, ''); },
      ra: function (Q) { SW.caucusPush(Q, 'hawk', 6); Q.lsg_hawk += 3; },
      rb: function (Q) { Q.ls_bel_iblis_patrol = 1; Q.navy_loyalty = Math.min(100, (Q.navy_loyalty || 50) + 6); }},
    darsana: {
      a: function (Q) { Q.capital -= 1; },
      b: function (Q) { Q.midrim_sep += 2; },
      ra: function (Q) { Q.midrim_sep = Math.max(0, Q.midrim_sep - 6); Q.apx_darsana_rim += 3; },
      rb: function (Q) { SW.caucusPush(Q, 'hawk', 6); Q.lsg_hawk += 3; }},
    farr: {
      a: function (Q) { Q.guild_relation -= 6; },
      b: function (Q) { Q.corruption += 1.5; },
      ra: function (Q) { Q.ls_farr_defiant = 1; Q.apx_farr_rim += 4; Q.rim_hardship = Math.max(0, Q.rim_hardship - 2); },
      rb: function (Q) { Q.ls_farr_deal = 1; Q.guild_relation += 6; Q.apx_farr_guild += 3; }},
    tills: {
      a: function (Q) { Q.capital -= 1; },
      b: function (Q) { Q.ind_relation -= 5; },
      ra: function (Q) { Q.ls_tills_unifier = 1; },
      rb: function (Q) { Q.ls_tills_double = 1; }},
    chuchi: {
      a: function (Q) { SW.addCaucusRad(Q, 'rimward', 6, ''); },
      b: function (Q) { Q.ind_relation -= 4; Q.faith -= 1; },
      ra: function (Q) { Q.faith += 3; Q.apx_chuchi_ind += 4; },
      rb: function (Q) { SW.addCaucusRad(Q, 'rimward', -15, ''); SW.caucusPush(Q, 'rimward', 3); Q.lsg_rimward += 2; }}
  };
  // the sitting Chancellor's bloc takes offence
  SW.storyAffront = function (Q, n) {
    var cb = Q.chancellor_bloc;
    if (cb && cb !== 'rc' && typeof Q[cb + '_relation'] === 'number') Q[cb + '_relation'] -= n;
  };
  // arcs that need a particular moment. Breemu's committee chair, Mothma's closed council and Amidala's invitation all
  // belong to another bloc's government, so they wait while we hold the Chancellery; Orto Plutonia is a wartime crisis.
  var notOurs = function (Q) { return !Q.rc_chancellor && !!Q.chancellor; };
  SW.STORY_OK = {
    breemu: notOurs, mothma: notOurs, amidala: notOurs,
    chuchi: function (Q) { return !!Q.war || (Q.ls_chuchi || 0) >= 1; }
  };
  SW.storyOk = function (Q, id) {
    var ok = SW.STORY_OK[id];
    try { return !ok || !!ok(Q); } catch (e) { return false; }
  };
  SW.storyTick = function (Q) {
    if (!Q || !Q.started || Q.in_history) return;
    var id = Q.rc_chair_id || '', L = SW.LEADERS[id];
    // a step waiting for a chair who has gone, or for a moment that has passed, waits for another day
    if (Q.ls_ready && (Q.ls_ready.indexOf(id + '_') !== 0 || !SW.storyOk(Q, id))) Q.ls_ready = '';
    if (id !== (Q.ls_chair_prev || '')) {
      Q.ls_chair_prev = id;
      // a new chair's arc starts a few months on; a returning chair's arc resumes no sooner than that
      if (L && SW.CAUCUS_IDS.indexOf(id) >= 0 && (Q['ls_' + id] || 0) < 3) {
        var nk = 'ls_' + id + '_next', was = typeof Q[nk] === 'number' ? Q[nk] : -99;
        Q[nk] = Math.max(was, Q.date + ((Q['ls_' + id] || 0) ? 3 : (L.start || 3)));
      }
      return;
    }
    if (!L || Q.ls_ready || Q.finale || Q.game_ending) return;
    var st = Q['ls_' + id] || 0;
    if (st >= 3 || Q.date < Q['ls_' + id + '_next'] || !SW.storyOk(Q, id)) return;
    Q.ls_ready = id + '_' + (st + 1);
  };
  // each event's arrival: the stage moves on, and the next step waits its gap; the third step settles the road
  SW.storyStep = function (Q, id, n) {
    Q['ls_' + id] = n; Q.ls_ready = '';
    Q.ls_office = Q.rc_chancellor && Q.rc_chancellor_id === id ? 1 : 0; Q.ls_title = Q.ls_office ? 'Chancellor' : 'Senator';
    // Revenge of the Sith has only a few turns before the end: its storylines move a turn at a time
    Q['ls_' + id + '_next'] = Q.date + (Q.episode >= 3 ? 3 : ((SW.LEADERS[id] || {}).gap || 6));
    var S = SW.STORIES[id], r = Q['ls_' + id + '_road'];
    if (n === 3) { Q.ls_done = (Q.ls_done || 0) + 1; if (S && S['r' + r]) S['r' + r](Q); }
  };
  SW.storyRoad = function (Q, id, road) {
    var S = SW.STORIES[id];
    Q['ls_' + id + '_road'] = road;
    if (S && S[road]) S[road](Q);
  };
  // each quarter: what the settled roads go on doing
  SW.storyQuarter = function (Q, rf) {
    if (Q.finale || Q.game_ending || Q.in_history || !(rf > 0)) return;
    var shadows = Q.sith_presence && !Q.sidious_known && !Q.sidious_defeated;
    if (Q.ls_mothma_open) Q.fear = Math.max(0, (Q.fear || 0) - 0.25 * rf);
    if (shadows && Q.ls_organa_network) Q.evidence += 0.08 * rf;
    if (shadows && Q.ls_mothma_seats) Q.evidence += 0.08 * rf;
    if (shadows && Q.ls_amidala_inside && Q.pal_chancellor) Q.jedi_suspicion += 0.1 * rf;
    if (Q.ls_bel_iblis_patrol && (Q.clones || 0) > 0) Q.navy_loyalty = Math.min(100, (Q.navy_loyalty || 50) + 0.25 * rf);
    if (Q.ls_farr_deal && !Q.farr_dead && Q.rimward_leader_id === 'farr' && (Q.guild_relation || 0) < 15) SW.addCaucusRad(Q, 'rimward', 2 * rf, 'guildfeud');
  };
  // the pledge in force: the chair's, unless broken
  SW.chairPledge = function (Q) { return (Q.cp_state === 'kept' && Q.cp_by && Q.cp_by === Q.rc_chair_id) ? Q.cp_active : ''; };
  // a new chair (or a chair renewed at the congress) pledges afresh
  SW.renewChairPledge = function (Q) {
    var id = Q.rc_chair_id, L = SW.LEADERS[id];
    Q.cp_by = id || ''; Q.cp_active = L && L.pledge ? L.pledge : ''; Q.cp_state = Q.cp_active ? 'kept' : ''; Q.cp_since = Q.date;
    Q.cp_name = Q.cp_active ? SW.CHAIR_PLEDGES[Q.cp_active].name : '';
    Q.cp_dec_seen = Q.decrees_used || 0; Q.cp_pow_seen = Q.rc_powers_votes || 0; Q.cp_ept_seen = Q.rc_emergency_taken || 0; Q.cp_cuts_seen = Q.mil_cuts || 0;
  };
  // rev: a tax still standing, or a one-off measure used ('loan': a budget that needs the Banking Clan to lend);
  // pri: a programme still funded; need: a programme left unfunded
  SW.chairPledgeBudgetBreak = function (Q, plan) {
    var P = SW.CHAIR_PLEDGES[SW.chairPledge(Q)];
    if (!P) return false;
    if (P.rev === 'loan') return Q.treasury + SW.budgetForecast(Q, plan).money < 0;
    if (P.rev) return SW.BUDGET_MEASURES[P.rev] ? plan.m.indexOf(P.rev) >= 0 : (plan.lv[P.rev] || 0) >= 1;
    if (P.pri) return plan.up.indexOf(P.pri) >= 0;
    if (P.need) return !((plan.lv[P.need] || 0) >= 1);
    return false;
  };
  SW.breakChairPledge = function (Q, how) {
    var id = Q.cp_by, L = SW.LEADERS[id], pid = SW.chairPledge(Q);
    if (!pid || !L) return;
    Q.cp_state = 'broken'; Q['cp_broken_' + id] = Q.date + 24; Q.cp_breaks = (Q.cp_breaks || 0) + 1;
    SW.addCaucusRad(Q, L.group, 20, 'pledge');
    Q.cpb_ready = 1; Q.cpb_who = L.name; Q.cpb_what = SW.CHAIR_PLEDGES[pid].name; Q.cpb_how = how || SW.CHAIR_PLEDGES[pid].how;
    Q.cpb_wing = SW.factionSpan(L.group); Q.cpb_wing_label = SW.FACTION_LABEL[L.group]; Q.cpb_f = L.group;
    if (Q._reactions) SW.react(Q, 'This breaks the chair\'s congress pledge: ' + SW.CHAIR_PLEDGES[pid].name + '.');
  };
  // powers, decrees and cuts to the forces, checked every visit
  SW.chairPledgeTick = function (Q) {
    if (Q.rc_chair_id !== Q.cp_by && !Q.finale) SW.renewChairPledge(Q);
    var pid = SW.chairPledge(Q);
    if (pid === 'no_powers') {
      if ((Q.decrees_used || 0) > (Q.cp_dec_seen || 0)) SW.breakChairPledge(Q, 'our Chancellor has ruled by decree');
      else if ((Q.rc_powers_votes || 0) > (Q.cp_pow_seen || 0) || (Q.rc_emergency_taken || 0) > (Q.cp_ept_seen || 0)) SW.breakChairPledge(Q, 'the Caucus has voted for new emergency powers');
    }
    if (pid === 'no_cuts' && (Q.mil_cuts || 0) > (Q.cp_cuts_seen || 0)) SW.breakChairPledge(Q, '');
    Q.cp_dec_seen = Q.decrees_used || 0; Q.cp_pow_seen = Q.rc_powers_votes || 0; Q.cp_ept_seen = Q.rc_emergency_taken || 0; Q.cp_cuts_seen = Q.mil_cuts || 0;
  };
  // a budget's pledge breaks are judged on the standing budget it leaves behind
  SW.checkBudgetPledges = function (Q, plan) {
    if (SW.chairPledgeBudgetBreak(Q, plan)) SW.breakChairPledge(Q, '');
    if (plan.lv.tariffs >= 1) SW.breakPledge(Q, 'no_tariffs', 'the Caucus backed a budget with trade-route tariffs');
    if (plan.lv.levy >= 1) SW.breakPledge(Q, 'no_levy', 'the Caucus backed a budget with a levy on the Core');
    if (!(plan.lv.relief >= 1)) SW.breakPledge(Q, 'rim_relief', 'the Caucus backed a budget without Rim relief');
    if (!(plan.lv.defence >= 1)) SW.breakPledge(Q, 'defence', 'the Caucus backed a budget without defence spending');
  };
  // the pledges a budget would break, as a warning line ('' if none)
  SW.pledgesBrokenBy = function (Q, plan) {
    var out = [];
    if (plan.lv.tariffs >= 1 && Q.pl_no_tariffs) out.push('no trade-route tariffs');
    if (plan.lv.levy >= 1 && Q.pl_no_levy) out.push('no levy on the Core');
    if (!(plan.lv.relief >= 1) && Q.pl_rim_relief) out.push('Rim relief in every budget');
    if (!(plan.lv.defence >= 1) && Q.pl_defence) out.push('defence spending in every budget');
    var cp = SW.chairPledgeBudgetBreak(Q, plan) ? 'Breaks the chair\'s congress pledge: ' + SW.CHAIR_PLEDGES[SW.chairPledge(Q)].name + '.' : '';
    return (out.length ? 'Breaks our pledge of ' + out.join(' and ') + '.' : '') + (out.length && cp ? ' ' : '') + cp;
  };
  SW.pledgeTick = function (Q) {
    if (Q.pl_no_powers) {
      if (Q.emergency_powers > (Q.ep_seen || 0) && (Q.powers_rc_yes || (Q.rc_emergency_taken || 0) > (Q.ret_seen || 0)))
        SW.breakPledge(Q, 'no_powers', 'the Caucus supported new emergency powers');
      Q.ep_seen = Q.emergency_powers; Q.ret_seen = Q.rc_emergency_taken || 0;
    }
    Q.powers_rc_yes = 0;
    var pls = SW.pledgeList(Q);
    Q.pledge_count = pls.length; Q.pledge_text = pls.join('; ');
    // budget warnings
    Q.bdw_tariffs = Q.pl_no_tariffs; Q.bdw_levy = Q.pl_no_levy; Q.bdw_relief = Q.pl_rim_relief; Q.bdw_defence = Q.pl_defence;
  };

  // ---- the ballots
  SW.electionFirst = function (Q) {
    Q.el_active = 1;
    var proj = SW.whipCount(Q, Q.el_cands, Q.el_backing, '_r');
    Q.el_proj_share = 0;
    for (var i = 0; i < proj.res.length; i++) if (proj.res[i].bloc === Q.el_backing) Q.el_proj_share = proj.res[i].share;
    Q.el_proj_exact = proj.exact; Q.el_proj_for = Q.el_backing;
    var projVotes = proj.votes;
    Q.el_active = 1;
    var res = SW.runElection(Q, Q.el_cands);
    var votes = SW._lastVotes;
    Q.el_res1 = res.map(function (r) { return r.bloc; });
    Q.el_result = SW.resultText(Q, res, 'First ballot');
    Q.el_act_share = 0;
    for (var j = 0; j < res.length; j++) if (res[j].bloc === Q.el_backing) Q.el_act_share = res[j].share;
    // who did not vote the way our whips expected
    var sw = [];
    for (var b in votes) if (projVotes[b] && !votes[b].own && projVotes[b].to !== votes[b].to && b !== 'cis') sw.push('the ' + SW.name(Q, b) + ' broke for ' + SW.candidateName(Q, votes[b].to));
    Q.el_switch_note = sw.length ? sw.slice(0, 3).join('; ') : '';
    if (res[0].share >= 50 || res.length < 2) { Q.el_done = 1; SW.electionFinish(Q, res[0].bloc); return; }
    Q.el_done = 0; Q.second_ballots = (Q.second_ballots || 0) + 1;
    Q.el_top = [res[0].bloc, res[1].bloc];
    Q.eb_a = res[0].bloc; Q.eb_b = res[1].bloc;
    Q.eb_a_name = SW.candidateName(Q, Q.eb_a); Q.eb_b_name = SW.candidateName(Q, Q.eb_b);
    Q.eb_ours_in = (Q.el_backing && Q.el_top.indexOf(Q.el_backing) >= 0) ? 1 : 0;
    Q.eb_ours_out = Q.el_backing && !Q.eb_ours_in ? 1 : 0;
    Q.eb_backing_name = Q.el_backing ? SW.candidateName(Q, Q.el_backing) : '';
    var out = res.slice(2).map(function (r) { return r.bloc; });
    Q.eb_out = out;
    Q.eb_out_main = out[0] || '';
    Q.eb_out_name = out[0] ? SW.name(Q, out[0]) : '';
    Q.eb_out_cand = out[0] ? SW.candidateName(Q, out[0]) : '';
    Q.eb_has_out = out.length && out[0] !== 'rc' && out[0] !== Q.el_backing ? 1 : 0;
    // a pledge the eliminated bloc would value
    Q.eb_pledge = '';
    if (Q.eb_has_out) for (var id in SW.PLEDGES) if (SW.pledgeBloc(Q, id) === Q.eb_out_main && SW.PLEDGES[id].label && !Q['pl_' + id] && !(SW.PLEDGE_CLASH[id] && Q['pl_' + SW.PLEDGE_CLASH[id]])) Q.eb_pledge = id;
    Q.eb_pledge_ok = Q.eb_pledge ? 1 : 0;
    Q.eb_pledge_name = Q.eb_pledge ? SW.PLEDGES[Q.eb_pledge].name : '';
    // what each finalist would give the Caucus for its votes
    Q.eb_a_chair = SW.dealChair(Q, Q.eb_a); Q.eb_b_chair = SW.dealChair(Q, Q.eb_b);
    Q.eb_a_chair_name = SW.COMMITTEE_NAMES[Q.eb_a_chair]; Q.eb_b_chair_name = SW.COMMITTEE_NAMES[Q.eb_b_chair];
    Q.eb_a_rc = Q.eb_a === 'rc' ? 1 : 0; Q.eb_b_rc = Q.eb_b === 'rc' ? 1 : 0;
    Q.eb_rc_seats = SW.round1(Q.rc_r);
  };
  // a finalist will give up a chair it can spare, but never the one it most needs
  SW.dealChair = function (Q, cand) {
    var keep = {pal: 'judiciary', guild: 'finance', sec: 'security', rim: 'rimaffairs', mod: 'finance'}[cand];
    var want = ['judiciary', 'security', 'finance', 'rimaffairs', 'constitution', 'jedi'];
    for (var i = 0; i < want.length; i++) if (want[i] !== keep) return want[i];
    return 'rimaffairs';
  };
  SW.kingmaker = function (Q, which) {
    var c = which === 'a' ? Q.eb_a : Q.eb_b;
    Q.el_deal = c; Q.el_deal_chair = which === 'a' ? Q.eb_a_chair : Q.eb_b_chair; Q.el_deal_chair_name = SW.COMMITTEE_NAMES[Q.el_deal_chair];
    Q.el_backing = c;
    // blocs that trust the Caucus follow its lead
    for (var i = 0; i < Q.parties.length; i++) {
      var b = Q.parties[i];
      if (b !== 'rc' && (Q[b + '_relation'] || 0) >= 50) Q['bonus_' + b + '_for_' + c] = (Q['bonus_' + b + '_for_' + c] || 0) + 6;
    }
    Q.kingmaker_deals = (Q.kingmaker_deals || 0) + 1;
  };
  SW.courtEliminated = function (Q) {
    var c = Q.el_backing;
    for (var i = 0; i < Q.eb_out.length; i++) {
      var b = Q.eb_out[i];
      if (b === 'rc') continue;
      Q['bonus_' + b + '_for_' + c] = (Q['bonus_' + b + '_for_' + c] || 0) + 12 + (Q[b + '_relation'] || 0) / 10;
    }
  };
  SW.electionSecond = function (Q) {
    Q.el_active = 1;
    var r2 = SW.runElection(Q, Q.el_top);
    Q.el_result += SW.resultText(Q, r2, 'Second ballot');
    SW.electionFinish(Q, r2[0].bloc);
  };
  SW.electionFinish = function (Q, winner) {
    winner = SW.historyFix(Q, 'chancellor', winner);
    var cands = (Q.el_cands || []).filter(function (b) { return b !== 'rc'; });
    for (var ci = 0; ci < cands.length; ci++) for (var cj = ci + 1; cj < cands.length; cj++) SW.relAdd(Q, cands[ci], cands[cj], -4);
    Q.el_active = 0;
    var notes = [];
    if (Q.el_proj_for) {
      var err = Math.round(Math.abs(Q.el_act_share - Q.el_proj_share));
      notes.push('Our whips counted about ' + Math.round(Q.el_proj_share) + '% for ' + SW.candidateName(Q, Q.el_proj_for) + ' on the first ballot; the Senate gave ' + Math.round(Q.el_act_share) + '%' +
        (err <= 2 ? ': the count held.' : ': off by ' + err + ' points.'));
    }
    if (Q.el_switch_note) notes.push('On the floor, ' + Q.el_switch_note + '.');
    Q.el_whip_note = notes.join(' ');
    Q.el_result += Q.el_whip_note ? '<p class="sb-note">' + Q.el_whip_note + '</p>' : '';
    Q.el_winner = winner;
    Q.el_winner_name = SW.candidateName(Q, winner);
    Q.el_deal_won = (Q.el_deal && Q.el_deal === winner) ? 1 : 0;
    SW.installChancellor(Q, winner);
    for (var k in Q) if (k.indexOf('bonus_') === 0) delete Q[k];
    if (winner === Q.el_backing && winner === 'rc') SW.momentum(Q, 1, 'winning the Chancellery');
    else if (Q.el_backing === 'rc') SW.momentum(Q, -0.6, 'losing the Chancellor election');
  };

  // ---- coalition talks: every partner names its price
  SW.PRICE_CHAIR = {guild: 'finance', mod: 'judiciary', rim: 'rimaffairs', sec: 'security', pal: 'judiciary', rfc: 'rimaffairs', ind: 'constitution'};
  // Partners ask for committee chairs, never for promises: the only promises that bind the Caucus are the
  // ones it makes itself in the Chancellor race. A firm leader insists on the chair; a flexible one settles for less.
  SW.partnerPrice = function (Q, b) {
    var f = SW.firm(Q, b) - SW.chairAppeal(Q, b) / 40 - (b === 'guild' && Q.ls_antilles_leverage ? 0.25 : 0), chair = SW.PRICE_CHAIR[b] || '';
    return {chair: f >= 0.45 ? chair : '', pledge: ''};
  };
  SW.coalitionPrices = function (Q, blocs) {
    var chairs = {};
    for (var i = 0; i < blocs.length; i++) {
      var b = blocs[i];
      if (b === 'rc') continue;
      var p = SW.partnerPrice(Q, b);
      if (p.chair && !chairs[p.chair]) chairs[p.chair] = b;
    }
    return {chairs: chairs, pledges: {}};
  };
  SW.priceText = function (Q, blocs) {
    var pr = SW.coalitionPrices(Q, blocs), bits = [];
    for (var c in pr.chairs) bits.push('the ' + SW.COMMITTEE_NAMES[c] + ' chair for the ' + SW.name(Q, pr.chairs[c]));
    return bits.length ? 'Their price: ' + bits.join('; ') + '.' : 'No price beyond a fair share.';
  };
  SW.acceptPrices = function (Q, blocs) {
    var pr = SW.coalitionPrices(Q, blocs);
    for (var c in pr.chairs) { Q['chair_' + c] = pr.chairs[c]; Q['chair_res_' + c] = 1; Q['chair_res_' + c + '_name'] = SW.name(Q, pr.chairs[c]); }
  };
  // joining someone else's government asks no promise of the Caucus
  SW.juniorPrice = function (Q) { Q.el_join_pledge = ''; Q.el_join_price = ' '; };

  // ------------------------------------------------------------------ faction splits
  // A faction that breaks takes its senators with it: it joins the nearest bloc, or, under a firm
  // leader, founds its own party (one breakaway party at a time, in the 'rfc' slot).
  SW.SPLIT_DEST = {hawk: 'sec', rimward: 'rim', pacifist: 'ind', inst: 'mod'};
  SW.SPLIT_PARTY = {rimward: 'Rim Freedom Caucus', hawk: 'Free Worlds League', pacifist: 'Peace Caucus', inst: 'Ruusan Loyalists'};
  SW.SPLIT_FLAG = {hawk: 'hawks_split', rimward: 'rimward_split', pacifist: 'pacifists_resigned', inst: 'inst_crisis'};
  SW.SENATE_SIZE = 2400;
  SW.factionSplit = function (Q, f) {
    var share = SW.off('splits') ? 0 : SW.clamp(Q[f + '_strength'] / 100 * 0.5, 0.04, 0.4);
    var L = SW.leader(Q, f), leaderId = Q[f + '_leader_id'];
    var dest = SW.SPLIT_DEST[f];
    var own = (SW.CAUCUS_IDS.indexOf(leaderId) >= 0 ? !!L.founds : L.firm >= 0.7) && !Q.rfc_formed;
    if (!own && Q.parties.indexOf(dest) < 0) dest = 'ind';
    var target = own ? 'rfc' : dest;
    if (own) {
      Q.rfc_formed = 1; Q.rfc_kind = f; Q.rfc_name = SW.SPLIT_PARTY[f]; Q.merged_rfc = ''; Q.rfc_since = Q.date;
      if (Q.parties.indexOf('rfc') < 0) Q.parties.push('rfc');
      Q.rfc_leader_id = leaderId; Q.rfc_leader = L.name;
      Q.rfc_relation = f === 'rimward' ? 50 : 38; Q.rfc_relation_prev = Q.rfc_relation;
      for (var r0 = 0; r0 < SW.REGIONS.length; r0++) Q[SW.REGIONS[r0] + '_rfc'] = Q[SW.REGIONS[r0] + '_rfc'] || 0;
    } else {
      Q[target + '_relation'] += 5;
      Q['split_gain_' + target] = (Q['split_gain_' + target] || 0) + share;
    }
    // the faction's senators leave with their worlds' support (the Rim's mostly from the Rim)
    for (var i = 0; i < SW.REGIONS.length; i++) {
      var rg = SW.REGIONS[i];
      var k = f === 'rimward' ? ((rg === 'outer' || rg === 'midrim') ? share * 1.4 : share * 0.6) : share;
      var mv = Q[rg + '_rc'] * Math.min(0.8, k);
      Q[rg + '_rc'] -= mv; Q[rg + '_' + target] += mv;
    }
    var moved = (Q.rc_r || 0) * share;
    Q.rc_r = SW.round1((Q.rc_r || 0) - moved); Q[target + '_r'] = SW.round1((Q[target + '_r'] || 0) + moved);
    Q.split_share_total = (Q.split_share_total || 0) + share;
    Q[SW.SPLIT_FLAG[f]] = 1;
    Q[f + '_strength'] *= 0.25; Q['rad_' + f] = 0;
    Q.split_kind = f; Q.split_own = own ? 1 : 0; Q.split_dest_name = SW.name(Q, target);
    Q.split_faction_name = SW.FACTION_NAMES[f]; Q.split_leader = L.name || 'its leaders';
    Q.split_seats = SW.round1(moved); Q.split_senators = Math.round(moved / 100 * SW.SENATE_SIZE);
    Q.split_share_pct = Math.round(share * 100);
    SW.normCaucus(Q);
    SW.recomputeGovt(Q);
  };
  // a breakaway party behaves like the bloc closest to the faction that founded it
  SW.RFC_PROXY = {hawk: 'sec', pacifist: 'ind', inst: 'mod', rimward: 'rim', free_traders: 'mod', const_hawks: 'sec', neutralists: 'ind'};
  SW.RFC_COMFORT = {rimward: -1.0, hawk: 0.2, pacifist: -0.5, inst: 0.3, free_traders: 0.3, const_hawks: 0.2, neutralists: -0.2};

  // ------------------------------------------------------------------ Sidious's schemes
  // A hidden hand answers the Caucus's successes. Every few turns Sidious picks a scheme, weighted by
  // what threatens him most. If the Caucus is watching closely (Jedi suspicion, evidence, or a recent
  // Shadow Investigation) it is foreseen a turn ahead and can be countered.
  var on2 = function (x) { return x ? 1 : 0; };
  SW.ADVISOR_TARGETS = ['farr', 'chuchi', 'mothma', 'bel_iblis', 'amidala', 'antilles', 'valorum'];
  SW.SCHEMES = {
    poison: {
      weight: function (Q) { return 0.5 + Q.evidence * 0.25 + 0.6 * on2(Q.adv_farr && !Q.farr_dead); },
      foresee: 'A Jedi Knight on the Senate detail asks to see our security officer alone. The Knight has had a vision and cannot place it: a reception, a tray of glasses, one glass that is wrong. Someone close to the Caucus is in danger.',
      counter: 'Guard our people',
      foiled: 'Senate Guard officers take a tray of drinks from a waiter at a reception for Caucus staff, and the laboratory finds enough poison in one glass to kill a Wookiee. The waiter is gone by the time they look round, through a service door that should have been locked.',
      apply: function (Q) {
        if (Q.evidence >= 3 || !SW.countAdvisors(Q)) {
          Q.evidence = Math.max(0, Q.evidence - 1.5); Q.investigators_lost += 1; Q.fear += 1;
          return 'One of our investigators collapses at a Senate reception and is dead before the medics arrive. The case files in the investigator\'s satchel are not among the effects returned to the Caucus, and the Senate Guard\'s report gives the cause of death as heart failure.';
        }
        for (var i = 0; i < SW.ADVISOR_TARGETS.length; i++) {
          var a = SW.ADVISOR_TARGETS[i];
          if (Q['adv_' + a]) {
            Q['adv_' + a] = 0; Q['rad_' + SW.ADVISOR_FACTION[a]] += 5; SW.countAdvisors(Q);
            return SW.ADVISOR_NAMES[a] + ' falls ill on the way home from a Senate reception and spends a week in the medcentre. The healers find a poison in the blood that none of them can name. ' + SW.ADVISOR_NAMES[a] +
              ' lives, but is too weak to go on advising the Caucus.';
          }
        }
        return 'A poisoner works the receptions of the Senate season, but none of the Caucus\'s leaders is ever near the wrong glass. The Senate Guard finds the empty vial in a cloakroom afterwards.';
      }
    },
    scandal: {
      weight: function (Q) { return 0.5 + Math.max(0, (Q.rc_votes || 0) - 14) * 0.1 + on2(Q.rc_chancellor); },
      foresee: 'A reporter at the HoloNet\'s Senate bureau, who owes our press office a favour, calls from a public booth. Someone has been offering a story about the Caucus to every news bureau on Coruscant, with documents, and has not asked to be paid for it.',
      counter: 'Get ahead of the story',
      foiled: 'The Caucus publishes its own accounts the night before the story breaks, every donation and every expense. The story runs on two channels and is dropped by the third, and the documents behind it turn out to have been made on a datapad registered to nobody.',
      apply: function (Q) {
        Q.faith -= 1; Q.rad_inst += 6; Q.mod_relation -= 4; Q.scandal_ours_until = Q.date + 12; SW.momentum(Q, -0.8, 'a smear against the Caucus');
        for (var i = 0; i < SW.REGIONS.length; i++) Q[SW.REGIONS[i] + '_rc'] *= 0.95;
        return 'The HoloNet runs a story about Caucus senators taking money from the shipping cartels, with copies of transfers that look real enough. Most of it is false. The corrections run a week later, by which time the story has been repeated in every committee room in the Senate.';
      }
    },
    bomb_peace: {
      weight: function (Q) { return (Q.peace_talks >= 1 || Q.bonteri_contact) ? 1 + Q.peace_talks * 0.6 : 0; },
      foresee: 'The manifest of the Separatist peace delegation reaches the Caucus a day early. Our friends among the Separatist moderates know most of the names on it, but not the last three, and nobody on Raxus will say who added them.',
      counter: 'Secure the talks',
      foiled: 'Judicial Forces officers board the delegation\'s ship on the landing platform and find a protocol droid with its chest cavity packed with baradium. The three delegates nobody knew are taken into custody, and the talks open on time.',
      apply: function (Q) {
        Q.fear += 8; Q.peace_talks = Math.max(0, Q.peace_talks - 1); Q.rad_pacifist += 3;
        return 'A droid bomber destroys the power station that serves the Senate district on the eve of the peace talks, and the lights go out across half of Coruscant. The talks are suspended the next morning. The senators who backed them find that nobody wants to be seen with them for a while.';
      }
    },
    // his agents fan a radical wing's grievances against its own bloc, where its walkout would serve him or Dooku
    stoke_grievance: {
      weight: function (Q) { var t = SW.stokeTarget(Q); return t ? 0.3 + SW.reformCount(Q) * 0.08 + 0.15 * SW.radTier(Q, t) : 0; },
      foresee: function (Q) {
        Q.stoke_target = SW.stokeTarget(Q);
        return 'Our people in the corridors report new faces at the meetings of the ' + SW.wingName(Q.stoke_target) + ', paying for the drinks and remembering every slight the wing has suffered at the hands of its own bloc.';
      },
      counter: 'Expose the agitators',
      foiled: 'The Caucus passes the agitators\' names to the wing\'s own leaders before the delegates take the bait. The agitators leave Coruscant within the week, and nobody admits to having paid them.',
      apply: function (Q) {
        var w = SW.wingActive(Q, Q.stoke_target) ? Q.stoke_target : SW.stokeTarget(Q);
        Q.stoke_target = '';
        if (!w) return 'Agitators work the corridors of the Senate for a season, buying drinks for anyone with a grievance, and find nobody ready to act on one.';
        SW.addRad(Q, w, 20, Q['rad_why_' + w] || '');
        return 'Agitators work the delegates of the ' + SW.wingName(w) + ' for a season, buying their drinks and repeating their complaints back to them. By the end of it the wing\'s grievances against the ' + SW.name(Q, SW.WINGS[w].bloc) +
          ' are aired in the open, and louder every week.';
      }
    },
    buy_leader: {
      weight: function (Q) { return 0.6 + SW.reformCount(Q) * 0.1; },
      foresee: 'A clerk at the Banking Clan\'s Coruscant branch, who has helped us before, sends over a list of transfers. Large sums are moving into the accounts of delegates in another bloc, from a holding company with an address on Muunilinst. Someone is paying for a leadership fight.',
      counter: 'Warn the bloc',
      foiled: 'The Caucus shows the transfers to the bloc\'s elders, privately. The money goes back to Muunilinst within the week, and several delegates discover urgent business on their home worlds.',
      apply: function (Q) {
        Q.contest_rigged = 1;
        var rb = SW.rigTarget(Q);
        Q.contest_rigged_bloc = rb || '';
        if (rb) SW.callCongress(Q, rb, 'crisis');
        return 'Credits change hands among the delegates of another bloc, routed through a holding company on Muunilinst. A hardliner nobody had taken seriously finds that the bloc\'s next leadership fight has been paid for.';
      }
    },
    erase_records: {
      weight: function (Q) { return Q.evidence >= 2 ? 0.4 + Q.evidence * 0.2 : 0; },
      foresee: 'The night archivist at the Jedi Archives reports a terminal in the restricted stacks that logged in after midnight with an access code nobody has been issued. Whoever it was read the same files the Caucus has been reading.',
      counter: 'Copy the archives',
      foiled: 'The Caucus copies its files to three secure locations the night before the archives are wiped. In the morning the records are gone from the Senate\'s servers and the Temple\'s, and the copies are in a strongroom under the Caucus offices.',
      apply: function (Q) {
        Q.evidence = Math.max(0, Q.evidence - 2);
        return 'Records the Caucus relied on are wiped from the Senate and Jedi archives overnight. The clerks find the index entries intact and the files behind them empty, and the access logs for that night have been deleted with them.';
      }
    },
    frame_jedi: {
      weight: function (Q) { return (Q.jedi_suspicion >= 3 ? 0.3 + Q.jedi_suspicion * 0.15 : 0) + SW.jediTies(Q) * 0.5; },
      foresee: 'Our friends in the Temple come to the Caucus with a warning they cannot explain. Several Masters on the Council have felt a plot against the Order taking shape in the Senate, and none of them can see who is behind it.',
      counter: 'Warn the Council',
      foiled: 'When the forged reports reach the HoloNet\'s newsrooms, the Council is ready for them. Its archivists show where each document was altered, and the story is pulled before it airs.',
      apply: function (Q) {
        var named = SW.jediTies(Q) >= 0.3;
        Q.jedi_standing -= 12; Q.jedi_relation -= 5; Q.jedi_suspicion = Math.max(0, Q.jedi_suspicion - 1.5);
        if (named) SW.momentum(Q, -0.5, 'forgeries that name us as the Order\'s friends');
        return 'Forged reports accuse ' + (Q.jedi_generals ? 'Jedi generals' : 'Jedi peacekeepers') + ' of atrocities, with holorecordings that pass every test the HoloNet runs on them. The Council spends the season answering the charges, and has no time to spare for its own inquiries.' +
          (named ? ' The same reports name the Caucus as the Order\'s friends in the Senate, and our senators spend the season answering for it.' : '');
      }
    },
    guilds: {
      weight: function (Q) { return (Q.trade_tax || Q.tf_broken_up || Q.anti_corruption) ? 0.8 : 0.2; },
      foresee: 'A pilot from the Caucus\'s speeder pool reports that the guilds\' chief lobbyists were all collected from their offices on the same evening and flown to the same building in the Chancellery district. Nobody has told us what was said there.',
      counter: 'Reassure the guilds',
      foiled: 'The Caucus asks the guilds\' lobbyists to breakfast before anyone else can talk to them again, and promises them a fair hearing on every bill that touches their members. Whatever they were told in the Chancellery district, they decide to wait and see.',
      apply: function (Q) {
        Q.guild_embargo += 2; Q.guild_relation -= 5;
        return 'Someone has convinced the guilds that the Caucus means to ruin them. The Banking Clan freezes the credit lines of the worlds that vote with us, one world at a time and without announcing it, and their governors learn of it from their own treasuries.';
      }
    },
    bury_bill: {
      weight: function (Q) { return (Q.rc_in_govt || Q.rc_chairs > 0) ? 0.6 + SW.reformCount(Q) * 0.15 : 0; },
      foresee: 'A committee clerk we trust leaves a memorandum on our desk without a covering note. It comes from the Vice Chair\'s office, and it tells the Senate\'s clerks which bills to lose in the filing.',
      counter: 'Work the committee staff',
      foiled: 'The Caucus talks to the committee clerks first, one by one, and reminds them who will still be in the Senate after the next election. The memorandum from the Vice Chair\'s office goes into a drawer and stays there.',
      apply: function (Q) {
        Q.bureau_relation -= 15;
        return 'The Senate\'s clerks receive new instructions from the Vice Chair\'s office. Caucus bills start to lose their place on the order paper, and our amendments go missing somewhere between one committee and the next.';
      }
    },
    fan_separatists: {
      weight: function (Q) { return (!Q.war && Q.date >= 96) ? 0.6 + (Q.outer_sep + Q.midrim_sep) / 200 : 0; },
      foresee: 'Our sector officials on the Rim report the same thing from three different worlds: offworlders in good clothes hiring halls and paying for rallies, with credits drawn on no bank anyone can trace.',
      counter: 'Answer the agitators',
      foiled: 'Caucus envoys reach the halls first and listen to the crowds before the paid speakers arrive. The agitators find their audiences already spoken for, and move on.',
      apply: function (Q) {
        Q.outer_sep += 6; Q.midrim_sep += 4;
        return 'Agents with no known employer tour the Rim, paying for rallies and printing pamphlets that blame Coruscant for every shortage. Separatist feeling rises on every world they visit.';
      }
    },
    turn_senator: {
      weight: function (Q) { return 0.4 + Math.max(0, (Q.rc_votes || 0) - 15) * 0.08; },
      foresee: function (Q) { return 'Several Caucus senators have been seen dining with ' + Q.pal_people + '.'; },
      counter: 'Keep them on side',
      foiled: 'The Caucus finds the senators better committee seats and a little more of the leadership\'s time. They stay, and the dinners stop.',
      apply: function (Q) {
        for (var i = 0; i < SW.REGIONS.length; i++) { var r = SW.REGIONS[i]; var mv = Q[r + '_rc'] * 0.03; Q[r + '_rc'] -= mv; Q[r + '_pal'] += mv; }
        return 'Several Caucus senators cross the floor to the ' + SW.name(Q, 'pal') + ', citing "the needs of the hour". None of them will say who has been buying their dinners.';
      }
    }
  };
  SW.threat = function (Q) {
    return Q.evidence * 0.5 + Q.jedi_suspicion * 0.3 + (Q.rc_r || 0) / 5 + SW.reformCount(Q) * 0.8 + Q.senate_resolve * 0.4 +
      (Q.rc_chancellor ? 3 : 0) + Q.peace_talks * 0.5 + SW.jediTies(Q) * 5;
  };
  // called each turn: Sidious picks his next move
  SW.schemeTick = function (Q) {
    if (SW.off('schemes')) return;
    if (Q.finale || Q.sidious_defeated || Q.sidious_gone || Q.sidious_fled || Q.date < 12 || Q.scheme_pending) return;
    if (Q.scheme_timer > 0) return;
    var ids = [], ws = [], tot = 0;
    for (var id in SW.SCHEMES) { var w = Math.max(0, SW.SCHEMES[id].weight(Q)); if (w > 0) { ids.push(id); ws.push(w); tot += w; } }
    if (!tot) return;
    var r = SW.rnd() * tot, pick = ids[0];
    for (var i = 0; i < ids.length; i++) { r -= ws[i]; if (r <= 0) { pick = ids[i]; break; } }
    var threat = SW.threat(Q);
    Q.scheme_pending = pick;
    Q.scheme_due = Q.time + 1;
    Q.scheme_countered = 0; Q.scheme_warned = 0;
    Q.scheme_foreseen = (Q.hunt_informant || Q.compor || Q.jedi_suspicion >= 4 || Q.evidence >= 5 || (Q.time - (Q.investigated_at || -99)) <= 2) ? 1 : 0;
    var fs = SW.SCHEMES[pick].foresee;
    Q.scheme_foresee = typeof fs === 'function' ? fs(Q) : fs;
    Q.scheme_counter = SW.SCHEMES[pick].counter;
    Q.scheme_timer = threat >= 10 ? 3 + Math.floor(SW.rnd() * 2) : 5 + Math.floor(SW.rnd() * 2);
    Q.schemes_total = (Q.schemes_total || 0) + 1;
  };
  SW.resolveScheme = function (Q) {
    var sc = SW.SCHEMES[Q.scheme_pending];
    if (!sc) { Q.scheme_pending = ''; return; }
    var text;
    if (Q.scheme_countered) { text = sc.foiled; Q.evidence += 0.3; Q.schemes_foiled = (Q.schemes_foiled || 0) + 1; }
    else text = sc.apply(Q);
    Q.scheme_text = text;
    Q.scheme_was_foiled = Q.scheme_countered ? 1 : 0;
    if (!Q.misfortunes || !Q.misfortunes.push) Q.misfortunes = [];
    Q.misfortunes.push((Q.scheme_countered ? 'Foiled: ' : '') + text.split('. ')[0].replace(/\.$/, '') + ' (' + Q.date_label + ')');
    if (Q.misfortunes.length > 3) Q.misfortunes.shift();
    Q['scheme_seen_' + Q.scheme_pending] = (Q['scheme_seen_' + Q.scheme_pending] || 0) + 1;
    Q.scheme_pending = '';
  };

  // ------------------------------------------------------------------ the bureaucrats
  // "Enter the bureaucrats - the true rulers of the Republic. And on the payroll of the Trade Federation,
  // I might add." The Senate's permanent staff are shown as a relationship. Establishment coalitions
  // reassure them; reformers alarm them; success and squeezing the guilds turn them against the Caucus.
  SW.BUREAU_COMFORT = {guild: 0.8, pal: 0.8, mod: 0.6, sec: 0.4, ind: 0.2, rc: -1.2, rim: -0.8, rfc: -1.0, cis: 0};
  SW.bureauComfort = function (Q, blocs) {
    var s = 0;
    for (var i = 0; i < (blocs || []).length; i++) {
      var b = blocs[i];
      s += (b === 'rfc' && Q.rfc_kind) ? SW.RFC_COMFORT[Q.rfc_kind] : (SW.BUREAU_COMFORT[b] || 0);
    }
    return s;
  };
  SW.bureauReaction = function (c) {
    return c >= 0 ? 'The bureaucrats approve.' : (c > -1.5 ? 'The bureaucrats are wary.' : 'The bureaucrats are alarmed.');
  };
  SW.reformCount = function (Q) {
    return Q.emergency_sunset + Q.term_limits_protected + Q.army_oversight + Q.senate_guard_reformed + Q.jedi_independence +
      Q.banking_independent + Q.rim_enfranchised + Q.anti_corruption + Q.slavery_abolished + Q.tf_broken_up + SW.newReforms(Q);
  };
  // the later steps of the reform tracks (each 0 or 1)
  SW.NEW_REFORMS = ['bureau_reformed', 'rim_relief_act', 'rim_assembly', 'integrity_office', 'powers_review', 'senate_command', 'new_jedi_order',
    'slavery_report', 'slavery_enforced', 'patrol_fleets', 'pirates_crushed', 'syndicates_broken', 'sentience_rights', 'officer_corps',
    'hhc_investigated', 'hhc_discredited', 'anti_cartel', 'republic_bonds', 'senators_expelled', 'intel_oversight', 'compor',
    'judicial_charter', 'independent_speaker', 'jedi_service_act', 'jedi_compact'];
  SW.newReforms = function (Q) {
    var n = 0;
    for (var i = 0; i < SW.NEW_REFORMS.length; i++) n += Q[SW.NEW_REFORMS[i]] ? 1 : 0;
    return n;
  };
  // the Caucus enters a government: the bureaucrats take the measure of its partners at once
  SW.bureauJoin = function (Q, blocs) {
    Q.bureau_relation += 10 * SW.bureauComfort(Q, blocs);
    Q.bureau_reforms_seen = SW.reformCount(Q);
  };
  SW.bureauTick = function (Q) {
    if (SW.off('bureau')) return;
    var f = Q.months_per_turn > 0 ? Q.months_per_turn / 3 : 0.1;
    if (Q.bureau_reformed) {
      Q.bureau_relation += (60 - Q.bureau_relation) * 0.15 * f;
      Q.bureau_dossier = 0;
      Q.bureau_reforms_seen = SW.reformCount(Q);
      return;
    }
    var rcount = SW.reformCount(Q);
    var inGov = Q.rc_in_govt || Q.rc_chairs > 0;
    if (!inGov) {
      Q.bureau_relation += (45 - Q.bureau_relation) * 0.1 * f;
      Q.bureau_dossier = Math.max(0, (Q.bureau_dossier || 0) - f);
      Q.bureau_reforms_seen = rcount;
      return;
    }
    var comfort = Q.rc_in_govt ? SW.bureauComfort(Q, Q.govt_blocs) : -0.6;
    var loss = Math.max(0, ((Q.rc_votes || 0) - 15) / 3);
    loss += 4 * Math.max(0, rcount - (Q.bureau_reforms_seen || 0));
    loss += (Q.trade_tax ? 1 : 0) + (Q.tf_broken_up ? 1 : 0) + (Q.guild_embargo >= 3 ? 1 : 0);
    if (comfort < 0) loss -= comfort; else loss = Math.max(0, loss - comfort);
    if (Q.bureau_captured > 0) loss *= 1.5; else if (Q.bureau_captured < 0) loss *= 0.8;
    if ((Q.govt_seats || 0) >= 60) loss *= 0.5;
    var gain = (Q.anti_corruption ? 3 : 0) + ((Q.guild_relation || 0) - 30) / 10;
    Q.bureau_relation += f * (gain - loss);
    Q.bureau_reforms_seen = rcount;
    // while they are unhappy with us, they build a case: files, leaks, partners who could govern without us
    var r = Q.bureau_relation;
    Q.bureau_dossier = (Q.bureau_dossier || 0) + (r <= 10 ? 2 : (r < 25 ? 1 : -0.5)) * f;
    Q.bureau_dossier = SW.clamp(Q.bureau_dossier, 0, 6);
  };

  // ------------------------------------------------------------------ the Jedi Council
  // The Council keeps every senator at a distance. Our ties fade towards the Order's own reserve unless something
  // lasting holds them up, and the public's trust in the Order settles where the war puts it.
  // warmth above the Council's reserve fades (faster above 70); a grudge below it stays until we mend it
  SW.JEDI_DRIFT = {base: 55, rate: 0.015, wary: 0.04, trust: 0.05};
  SW.jediBase = function (Q) {
    return SW.JEDI_DRIFT.base + (Q.jedi_independence ? 10 : 0) + (Q.jedi_compact ? 6 : 0) + (Q.jedi_service_act ? 4 : 0) + (Q.new_jedi_order ? 6 : 0) +
      ((Q.adv_organa || Q.adv_bendon) ? 4 : 0) - (Q.jedi_generals ? 8 : 0);
  };
  SW.jediTrustBase = function (Q) { return !Q.war ? 62 : (Q.jedi_generals ? 40 : 50); };
  // how close we are to the Temple (0 at 50, 1 at 75), and how much that costs while the public distrusts the Order
  SW.jediTies = function (Q) { return SW.clamp(((Q.jedi_relation || 0) - 50) / 25, 0, 1); };
  SW.jediExposure = function (Q) { return SW.jediTies(Q) * SW.clamp((55 - (Q.jedi_standing || 0)) / 25, 0, 1); };
  // something the Council resents: the reason stays in the sidebar for two years
  SW.jediSlight = function (Q, d, why) {
    Q.jedi_relation += d;
    if (d < 0 && why) { Q.jedi_why = why; Q.jedi_why_date = Q.date; }
  };
  SW.jediTick = function (Q, rf) {
    if (SW.off('jedi') || Q.order66 || Q.finale) return;
    var gap = SW.jediBase(Q) - Q.jedi_relation;
    if (gap < 0) Q.jedi_relation += gap * (Q.jedi_relation > 70 ? SW.JEDI_DRIFT.wary : SW.JEDI_DRIFT.rate) * rf;
    Q.jedi_standing += (SW.jediTrustBase(Q) - Q.jedi_standing) * SW.JEDI_DRIFT.trust * rf;
    var e = Q.jedi_exposure = Math.round(SW.jediExposure(Q) * 100) / 100;
    // being the Order's friends costs us while the public distrusts it
    if (e > 0) {
      SW.momentum(Q, -0.1 * e * rf, 'our closeness to an unpopular Jedi Order');
      Q.sec_relation -= 1.5 * e * rf;
      Q.rad_hawk += e * rf;
    }
    Q.jedi_taint_ready = (Q.jedi_relation >= 60 && Q.jedi_standing < 45 && e >= 0.2 && Q.date - Q.jedi_taint_date >= 24) ? 1 : 0;
    SW.jediAskTick(Q);
  };
  // The Council asks only its friends, and each request costs us something elsewhere.
  // Each comes once; 0 = not yet asked, 1 = granted, -1 = refused.
  SW.JEDI_ASKS = {
    hearing: {ok: function (Q) { return !Q.war && Q.date >= 12; },
      grant: function (Q) { Q.jedi_relation += 6; Q.faith -= 1; Q.rad_rimward += 3; },
      refuse: function (Q) { SW.jediSlight(Q, -6, 'our hearings into a Jedi mission'); Q.jedi_standing -= 3; Q.faith += 1; }},
    corps: {ok: function (Q) { return Q.rim_hardship >= 38; },
      grant: function (Q) { Q.treasury -= 1; Q.jedi_relation += 5; Q.rim_hardship -= 3; Q.mod_relation -= 2; },
      refuse: function (Q) { SW.jediSlight(Q, -4, 'our refusal to fund the Agricultural Corps'); }},
    refusal: {ok: function (Q) { return Q.war && Q.jedi_generals; },
      grant: function (Q) { Q.jedi_relation += 6; Q.navy_loyalty -= 3; Q.sec_relation -= 3; Q.faith += 0.5; },
      refuse: function (Q) { SW.jediSlight(Q, -7, 'our silence at a Jedi general\'s court martial'); Q.navy_loyalty += 1; Q.sec_relation += 2; }}
  };
  SW.jediAskTick = function (Q) {
    if (Q.jedi_ask_ready && (Q.jedi_relation < 45 || !SW.JEDI_ASKS[Q.jedi_ask_ready] || !SW.JEDI_ASKS[Q.jedi_ask_ready].ok(Q))) Q.jedi_ask_ready = '';
    if (Q.jedi_ask_ready || Q.jedi_relation < 45 || Q.date - Q.jedi_ask_date < 18 || SW.rnd() >= 0.25) return;
    for (var k in SW.JEDI_ASKS) if (!Q['jedi_ask_' + k] && SW.JEDI_ASKS[k].ok(Q)) { Q.jedi_ask_ready = k; return; }
  };
  SW.jediAskOpen = function (Q) { Q.jedi_ask_ready = ''; Q.jedi_ask_date = Q.date; };
  SW.jediAskResolve = function (Q, k, grant) {
    Q['jedi_ask_' + k] = grant ? 1 : -1;
    SW.JEDI_ASKS[k][grant ? 'grant' : 'refuse'](Q);
  };
  // the HoloNet paints us as the Temple's party: stand by the Order, step back, or turn on its generals
  SW.jediTaintOpen = function (Q) {
    Q.jedi_taint_ready = 0; Q.jedi_taint_date = Q.date; Q.jedi_taints += 1;
  };
  SW.jediTaintResolve = function (Q, k) {
    if (k === 'stand') {
      Q.jedi_relation += 5; Q.jedi_standing += 3; Q.sec_relation -= 5; Q.pal_relation -= 5;
      SW.momentum(Q, -0.5, 'standing by an unpopular Jedi Order');
    } else if (k === 'distance') {
      SW.jediSlight(Q, -10, 'our silence when the Order needed friends');
      Q.sec_relation += 3; SW.momentum(Q, 0.2, 'our distance from the Temple');
    } else if (k === 'inquiry') {
      SW.jediSlight(Q, -15, 'our call for an inquiry into the Jedi command');
      Q.jedi_standing -= 5; Q.sec_relation += 6; Q.rad_pacifist += 3;
      SW.momentum(Q, 0.4, 'our call for an inquiry into the Jedi command');
    }
    Q.jedi_exposure = Math.round(SW.jediExposure(Q) * 100) / 100;
  };

  // The bureaucrats strike: a "reorganisation" ejects the Caucus from government, or, against a
  // Caucus Chancellor, a manufactured crisis and a no-confidence vote (Valorum's fate).
  SW.bureauPurge = function (Q) {
    Q.bureau_purges += 1;
    Q.bp_gov = 0; Q.bp_walkout = 0; Q.bp_chancellor = 0; Q.bp_vote = 0; Q.bp_fell = 0; Q.bp_saved = 0; Q.bp_survived = 0;
    Q.vote_html = ' ';
    if (Q.rc_chancellor) {
      // Valorum's fate: a manufactured crisis, and the coalition abandons the Chancellor
      Q.bp_chancellor = 1; Q.bureau_purge_kind = 'chancellor';
      Q.fear += 8; Q.faith -= 3;
      if (Q.constructive_vonc) {
        Q.bp_saved = 1;
      } else {
        Q.bp_fell = 1; Q.election_due = 1; Q.govt_fell_now = 1; Q.fall_reason = 'bureaucrats';
        Q.vc_passed = 1; Q.bureau_fell += 1;
        // the scandal follows our candidate into the next election
        for (var i = 0; i < SW.BLOCS.length; i++) Q['bonus_' + SW.BLOCS[i] + '_for_rc'] = (Q['bonus_' + SW.BLOCS[i] + '_for_rc'] || 0) - 10;
      }
    } else {
      Q.bp_gov = 1; Q.bureau_purge_kind = 'government';
      var blocs = (Q.govt_blocs || []).filter(function (b) { return b !== 'rc'; });
      if (blocs.length) {
        SW.setGovt(Q, blocs, Q.coalition_name);
        if (SW.walkout(Q, 12, Q.chancellor_bloc)) Q.bp_walkout = 1;
        if (Q.govt_seats < 50) SW.brokenSystem(Q, 'minority');
      }
      SW.assignChairs(Q);
      Q.rad_inst += 5; Q.rc_momentum -= 0.5;
    }
    Q.bureau_relation = 30;
    Q.bureau_dossier = 0;
  };

  // ------------------------------------------------------------------ votes
  // stance: {bloc: probability of voting yes}; rcYes: the Caucus's own vote (1/0/0.5)
  SW.REFORM_TOPICS = ['rim', 'regulate', 'oversight', 'peace', '-powers', '-army'];
  SW._notes = []; SW._tabled = 0;
  SW.vote = function (Q, stance, rcYes, topic) {
    var yes = 0, total = 0;
    if (rcYes === undefined) rcYes = 0.5;
    var topics = topic ? [].concat(topic) : [];
    // a vote on the Chancellor's powers is also a vote on centralising the Republic
    var vtopics = topics.slice();
    if (topics.indexOf('powers') >= 0 && topics.indexOf('centralise') < 0) vtopics.push('centralise');
    if (topics.indexOf('-powers') >= 0 && topics.indexOf('-centralise') < 0) vtopics.push('-centralise');
    SW._notes = []; SW._tabled = 0; SW._decreed = 0; Q.vote_tabled = 0;
    // a step enacted by our Chancellor's decree never reaches the floor
    if (Q.decree_mode) { Q.decree_mode = 0; SW._decreed = 1; Q.last_vote = 100; return 100; }
    var live = !Q.finale && !Q.sidious_defeated;
    var reformVote = rcYes === 1 && topics.some(function (t) { return SW.REFORM_TOPICS.indexOf(t) >= 0; });
    // the Vice Chair controls the agenda: once a year he rules a Caucus reform out of order
    if (!SW.off('gavel') && live && reformVote && !Q.rc_chancellor && !Q.amedda_arrested && !Q.amedda_removed && !Q.cir_lost_amedda && !Q.independent_speaker && (Q.pal_chancellor || Q.puppet_chancellor || (Q.govt_blocs || []).indexOf('pal') >= 0) &&
        Q.senate_resolve < 3 && !Q.senate_guard_reformed && Q.date - (Q.gavel_date === undefined ? -99 : Q.gavel_date) >= 24) {
      Q.gavel_date = Q.date; Q.vote_tabled = 1; SW._tabled = 1; Q.gavels = (Q.gavels || 0) + 1;
      Q.last_vote = 0;
      return 0;
    }
    // delegations on the Chancellery's payroll follow its line on powers and oversight
    var bought = 0;
    if (!SW.off('bought') && live && !Q.integrity_office && !Q.open_senate && !Q.hunt_frozen && topics.some(function (t) { return /powers|oversight/.test(t); })) {
      bought = SW.clamp((Q.corruption - 60) / 150 + Q.grand_plan / 600, 0, 0.2);
      if (bought >= 0.08) SW._notes.push('bought votes');
    }
    var palLine = stance.pal !== undefined ? stance.pal : (topics.indexOf('powers') >= 0 ? 1 : 0);
    if (topics.indexOf('powers') >= 0 && rcYes >= 0.75) Q.powers_rc_yes = 1;
    var lobbied = 0, backers = [];
    SW._lastP = {};
    for (var i = 0; i < Q.parties.length; i++) {
      var b = Q.parties[i];
      var s = Q[b + '_r'] || 0;
      var p;
      if (b === 'rc') p = rcYes;
      else if (stance[b] !== undefined) p = stance[b];
      else if (b === 'rfc' && SW.splinterWing && SW.splinterWing(Q)) { var px = SW.WINGS[Q.rfc_kind].bloc; p = stance[px] !== undefined ? stance[px] : 0.5; }
      else if (b === 'rfc') p = rcYes * 0.8 + 0.1;
      else p = 0.5;
      if (b !== 'rc') {
        // a bloc's leader colours its vote: their views on the topic, and how firmly the bloc holds its line
        var V = SW.blocViews(Q, b);
        for (var t = 0; t < vtopics.length; t++) {
          var tp = vtopics[t], sign = 1;
          if (tp.charAt(0) === '-') { sign = -1; tp = tp.slice(1); }
          p += sign * (V[tp] || 0);
        }
        p = SW.wingVote(Q, b, p, topics, reformVote, palLine, rcYes);
        p = 0.5 + (p - 0.5) * (0.7 + 0.6 * SW.firm(Q, b));
        if (Q.guild_lobby && reformVote && SW.GUILD_LOBBY_LEAN[b]) { p -= SW.GUILD_LOBBY_LEAN[b] * Q.guild_lobby; lobbied = 1; }
        if (Q['vote_boost_' + b] && reformVote) { p += Q['vote_boost_' + b]; Q['vote_boost_' + b] = 0; SW._notes.push(SW.name(Q, b) + ' kept their word'); }
        if (bought > 0 && b !== 'pal' && b !== 'cis') p = p * (1 - bought) + palLine * bought;
      }
      p = SW.clamp(p, 0, 1);
      SW._lastP[b] = p;
      if (b !== 'rc' && p >= 0.5) backers.push([b, p]);
      yes += s * p;
      total += s;
    }
    // a bloc that backs what one of its wings opposes radicalises that wing
    if (live && vtopics.length) {
      var rt = vtopics.filter(function (x) { return x !== 'confidence'; });
      for (var bk = 0; bk < backers.length; bk++) SW.radicalise(Q, backers[bk][0], rt, 0.3 + 1.4 * (backers[bk][1] - 0.5));
      if (rcYes >= 0.75 && SW.radicaliseCaucus) SW.radicaliseCaucus(Q, rt, 0.5);
    }
    if (live && rcYes >= 0.75 && topics.indexOf('powers') >= 0) { Q.rc_powers_votes = (Q.rc_powers_votes || 0) + 1; SW.jediSlight(Q, -2, 'our votes for emergency powers'); }
    if (lobbied) SW._notes.push('guild lobbying');
    if (total <= 0) total = 1;
    var share = SW.round1(100 * yes / total);
    // cold bureaucrats lose Caucus bills in committee
    if (!SW.off('committee') && live && reformVote && Q.committee_smooth) { Q.committee_smooth = 0; SW._notes.push('smoothed through committee'); }
    else if (!SW.off('committee') && live && reformVote && !Q.bureau_reformed && Q.bureau_relation < 25 && (Q.rc_in_govt || Q.rc_chairs > 0)) {
      share = SW.round1(Math.max(0, share - 3));
      SW._notes.push('\u22123, lost in committee');
    }
    // the Rim Radicals obstruct every other bill the government brings
    var obs = live && rcYes === 1 && (Q.rc_in_govt || Q.rc_chancellor) ? SW.rimObstruct(Q) : 0;
    if (obs > 0 && topics.length && !topics.some(function (t) { return SW.RIM_TOPICS.indexOf(t.replace('-', '')) >= 0; })) {
      share = SW.round1(Math.max(0, share - 2 * obs)); SW._notes.push('\u2212' + SW.round1(2 * obs) + ', the Rim Radicals obstruct');
    }
    var prog = live && rcYes === 1 ? SW.programmeBonus(Q, topics) : 0;
    if (prog) { share = SW.round1(SW.clamp(share + prog, 0, 100)); SW._notes.push((prog > 0 ? '+' : '\u2212') + Math.abs(prog) + ', our programme'); }
    var weight = live ? SW.officeWeight(Q, rcYes, topics) : 0;
    if (weight > 0) { share = SW.round1(Math.min(100, share + weight)); SW._notes.push('+' + weight + ', the Chancellery\u2019s weight'); }
    // a Caucus minority's own bill voted down: its supporters lose patience (the budget has its own price; confidence votes are their own reckoning)
    if (live && rcYes === 1 && share < 50 && SW.isCaucusMinority(Q) && topics.length && topics.indexOf('confidence') < 0) {
      Q.coalition_dissent = (Q.coalition_dissent || 0) + 1; Q.minority_defeats = (Q.minority_defeats || 0) + 1;
      Q.coalition_mood_v = Q.coalition_dissent + (4 - (Q.collapse_at || 4));
      SW._notes.push('the government\u2019s supporters lose patience');
    }
    Q.last_vote = share;
    return share;
  };

  // Build a stance table for a vote. base: {bloc: probability}; relations with the
  // Caucus shift each bloc a little; reform votes also respond to faith and resolve.
  SW.stance = function (Q, base, reform) {
    var st = {};
    for (var i = 0; i < Q.parties.length; i++) {
      var b = Q.parties[i];
      if (b === 'rc') continue;
      var p = base[b] !== undefined ? base[b] : 0.4;
      if (b !== 'pal' && b !== 'cis') p += ((Q[b + '_relation'] || 40) - 45) / 150 * (1.4 - 0.8 * SW.firm(Q, b));
      if (reform) p += (Q.faith - 50) / 250 + Q.senate_resolve * 0.02 + Math.min(3, Q.new_ruusan || 0) * 0.015;
      st[b] = SW.clamp(p, 0, 1);
    }
    return st;
  };

  // HTML banner for a Senate vote result.
  SW.voteBanner = function (label, share, threshold) {
    threshold = threshold || 50;
    if (SW._decreed) {
      SW._decreed = 0; SW._notes = [];
      return '<div class="vote vote-pass">' + label + ': <b>enacted by decree</b>. The Senate is not asked.</div>';
    }
    if (SW._tabled) {
      SW._tabled = 0;
      return '<div class="vote vote-fail">' + label + ': <b>ruled out of order</b> by the Vice Chair. The bill never reaches the floor. <i>(Mas Amedda can do this once every two years while the Chancellery controls the agenda. A Senate whose resolve is at least alarmed, a reformed Senate Guard or an independent Speaker will stop him.)</i></div>';
    }
    var pass = share >= threshold;
    var notes = SW._notes.length ? ' <span class="vote-note">(' + SW._notes.join('; ') + ')</span>' : '';
    SW._notes = [];
    return '<div class="vote ' + (pass ? 'vote-pass' : 'vote-fail') + '">' + label + ': <b>' + share.toFixed(1) + '%</b> in favour' +
      (threshold !== 50 ? ' (needs ' + threshold + '%)' : '') + ' — <b>' + (pass ? 'passed' : 'defeated') + '</b>' + notes + '</div>';
  };

  // ------------------------------------------------------------------ drift each turn
  SW.ANAKIN_WAR = 0.08;       // Anakin's slide toward the dark side per quarter of war
  SW.PAL_DATE = 0.55;         // share of Palpatine's yearly growth that still comes from nowhere (the rest now comes from the bleeding centre)
  SW.PAL_GROWTH = 75; // months for Palpatine's bloc to gain one more 'natural size'
  // campaigns: how much one moves a region, how much lasting presence a region can hold, how fast it fades
  SW.CAMPAIGN_SIZE = 8;
  SW.PRESENCE_CAP = 14;
  SW.PRESENCE_DECAY = 0.96;    // per quarter
  SW.RC_BASE = 1;              // the Caucus's natural level, before campaigns
  SW.drift = function (Q) {
    var m = Q.months_per_turn;
    var f = m > 0 ? m / 3 : 0.15;
    var noise = function () { return (SW.rnd() - 0.5) * 0.6 * f; };

    // corruption, fear, faith
    Q.corruption += f * (0.26 + Q.emergency_powers * 0.08 - Q.anti_corruption * 0.6 + (Q.war ? 0.25 : 0) + ((Q.guild_r || 20) - 20) * 0.02 +
      (Q.guild_hold || 0) * 0.08 - (Q.integrity_office ? 0.6 : 0));
    var targetFear = 18 + (Q.dooku_movement ? 14 : 0) + (Q.war ? 14 + Math.max(0, -Q.war_balance) * 1.5 + Math.max(0, -SW.front(Q, 'core')) * 2 - Math.max(0, SW.front(Q, 'core')) + Math.min(5, Q.war_turns * 0.25) + (Q.war_aim === 'victory' ? 5 : 0) : 0) + (Q.secession_recent || 0) * 2;
    Q.fear += (targetFear - Q.fear) * 0.25 * f;
    Q.secession_recent = 0;
    var reforms = Q.emergency_sunset + Q.term_limits_protected + Q.army_oversight + Q.senate_guard_reformed +
      Q.jedi_independence + Q.banking_independent + Q.rim_enfranchised + Q.anti_corruption;
    var bigReforms = (Q.bureau_reformed ? 1 : 0) + (Q.rim_assembly ? 1 : 0) + (Q.integrity_office ? 1 : 0) + (Q.powers_review ? 1 : 0) + (Q.senate_command ? 1 : 0) +
      (Q.new_jedi_order ? 1 : 0) + (Q.slavery_enforced ? 1 : 0) + (Q.syndicates_broken ? 1 : 0) + (Q.hhc_discredited ? 1 : 0);
    var targetFaith = 80 - Q.corruption * 0.45 - Q.fear * 0.15 - Q.war_weariness * 0.1 + reforms * 2.5 + bigReforms * 1.5 - Q.emergency_powers * 1.2 + (Q.rc_r || 0) * 0.2;
    Q.faith += (targetFaith - Q.faith) * 0.12 * f;

    // the Outer Rim
    Q.rim_hardship += f * (0.4 + Q.guild_embargo * 0.25 + (Q.war ? 0.8 : 0) - Q.rim_relief * 0.35 - (Q.slavery_abolished ? 0.3 : 0) - (Q.rim_enfranchised ? 0.4 : 0));

    // separatism: Dooku can only exploit real grievances, and reforms take them away
    SW.grievances(Q);
    var regionsSep = ['outer', 'midrim', 'corporate'];
    for (var i = 0; i < regionsSep.length; i++) {
      var r = regionsSep[i];
      var d;
      if (r !== 'corporate') {
        // separatism is the default: it grows while hardship or corruption is above its line, faster the further above
        d = SW.sepPressure(Q.rim_hardship, SW.SEP_HARDSHIP_LINE, 60) + SW.sepPressure(Q.corruption, SW.SEP_CORRUPTION_LINE, 80) + (Q.dooku_movement ? 1.4 * Q.rim_grievance : 0.1)
          - Q.rim_enfranchised * 1.5 - Q.slavery_abolished * 0.3 - Math.min(Q.rim_relief, 3) * 0.15;
        // a reformed Rim slowly settles back toward loyalty
        if (Q.rim_enfranchised && Q[r + '_sep'] > 15) d -= (Q[r + '_sep'] - 15) * 0.04;
        d += SW.leaderSum(Q, 'rimSep', ['rim', 'rfc']);
      } else {
        d = (Q.corruption - 55) / 50 + (Q.dooku_movement ? 1.2 * Q.guild_grievance : 0.05) - (Q.guild_relation - 30) / 60;
      }
      d -= Q.federal_compact * 2 + Q.peace_talks * 0.3 + Q.anti_corruption * 0.3;
      if (Q.war && Q.war_balance > 4) d -= 1;
      // every year the Rim is left to them, the Separatists' cause gathers pace
      d += SW.SEP_PUSH * (Q.sep_momentum || 0) * (r === 'corporate' ? ((Q.guild_patience === undefined ? 60 : Q.guild_patience) < 50 ? 0.6 : 0.3) : 1);
      if (Q.rim_assembly && r !== 'corporate' && Q[r + '_sep'] > 10) d -= (Q[r + '_sep'] - 10) * 0.03;
      Q[r + '_sep'] += f * d;
    }

    // evidence goes stale above 'circumstantial': witnesses vanish, records are wiped
    if (Q.evidence > 5 && !Q.evidence_secured && !Q.compor) Q.evidence -= f * (0.12 + Q.grand_plan / 800) * (Q.free_press ? 0.7 : 1);

    // Sidious's hidden progress
    var palInPower = Q.pal_chancellor || Q.puppet_chancellor;
    var hostilePowers = Q.rc_chancellor ? 0 : Q.emergency_powers;
    Q.grand_plan += f * ((0.6 + Q.corruption / 130 + Q.fear / 130 + hostilePowers * 0.12 + (Q.pal_chancellor ? 0.5 : 0) +
      (Q.war ? 0.4 : 0)) * (palInPower ? 1 : 0.6) - Q.evidence * 0.04 - Q.senate_resolve * 0.05 - (Q.jedi_suspicion > 5 ? 0.3 : 0) -
      (Q.rc_chancellor ? 0.25 : 0));

    // regional support drifts toward targets set by the state of the galaxy
    var mult = {
      rc: SW.RC_BASE * Math.max(0.3, 1 + (Q.faith - 50) / 40 - ((Q.caucus_unrest || 0) - 0.15) * 1.2 + (Q.rc_in_govt ? 0.05 : 0) + 0.04 * SW.clamp(Q.rc_momentum || 0, -5, 5)),
      mod: Math.max(0.2, 1 + (50 - Q.corruption) / 40 - (Q.valorum_scandal && Q.mod_leader === 'Finis Valorum' ? 0.3 : 0)),
      // Sidious's agents work the Senate every year, in office or not; a clean Senate only slows them
      pal: 1 + Math.max(-0.2, (Q.corruption - 55) / 25) + Math.max(-0.2, (Q.fear - 25) / 20) + Q.grand_plan / (palInPower ? 40 : 70) +
        (Q.pal_chancellor ? 0.8 : 0) - Q.evidence_public * 0.4 - (Q.rc_chancellor ? 0.3 : 0),
      guild: Math.max(0.3, 1 - (Q.tf_broken_up ? 0.3 : 0) + Q.guild_embargo * 0.03),
      rim: 1, sec: Math.max(0.2, 1 + (Q.fear - 20) / 25 + (Q.war ? 0.3 : 0)), ind: 1
    };
    // Palpatine's agents work hardest where power lies: the Core and the Inner Rim
    var palDate = Q.sidious_defeated || Q.pal_disgraced ? 0 : Q.date / SW.PAL_GROWTH * (SW.off('bleed') ? 1 : SW.PAL_DATE);
    // the Moderates and the Independents lose their natural support over the years; the Security Bloc to Palpatine
    var bleed = SW.off('bleed') ? 0 : SW.bleedFrac(Q), share = SW.bleedShare(Q), subv = SW.off('bleed') ? 0 : SW.secSubversion(Q);
    var cisIn = Q.cis_formed && Q.parties.indexOf('cis') >= 0, rimIn = Q.parties.indexOf('rim') >= 0;
    for (var j = 0; j < SW.REGIONS.length; j++) {
      var rg = SW.REGIONS[j];
      var S0 = START_SUPPORT[rg];
      var extra = SW.bleedExtra(Q, rg, bleed, share, cisIn, rimIn);
      extra.pal += S0.sec * mult.sec * subv;
      // a bloc absorbed by another brings its natural support with it
      if (Q.merged_sec === 'pal') extra.pal += S0.sec * mult.sec * 0.8;
      if (Q.merged_rim === 'cis') extra.cis += S0.rim * 0.6;
      for (var bi = 0; bi < 7; bi++) {
        var b = ['rc', 'mod', 'pal', 'guild', 'rim', 'sec', 'ind'][bi];
        if (Q['merged_' + b]) { Q[rg + '_' + b] = 0.3; continue; }
        var m2 = mult[b];
        if (b === 'rim' && (rg === 'outer' || rg === 'midrim')) m2 = Math.max(0.3, 1 + (Q.rim_hardship - 30) / 30);
        if (b === 'pal') m2 = Math.max(0.3, m2 + palDate * (SW.off('palregion') ? 1 : SW.PAL_REGION[rg]));
        m2 *= 1 + SW.leaderPull(Q, b);
        var target = S0[b] * m2;
        if (b === 'mod' || b === 'ind') target *= 1 - bleed;
        if (b === 'sec') target *= 1 - subv;
        target += extra[b] || 0;
        // splinters take a share of the Caucus
        if (b === 'rc') {
          target *= Math.max(0.3, 1 - (Q.split_share_total || 0));
          // where the Caucus has campaigned, its organisation holds support up for years
          target += Q['cm_presence_' + rg] || 0;
        }
        if (Q['split_gain_' + b]) target += START_SUPPORT[rg].rc * Q['split_gain_' + b];
        Q[rg + '_' + b] += (target - Q[rg + '_' + b]) * 0.08 * f + noise();
      }
      if (cisIn) {
        var tc = ((rg === 'core' || rg === 'colonies') ? 0.5 : (Q[rg + '_sep'] || 0) / 2.5 * (1 + 0.03 * (Q.sep_momentum || 0))) + extra.cis;
        Q[rg + '_cis'] += (tc - Q[rg + '_cis']) * 0.25 * f;
      }
      for (var b2 = 0; b2 < SW.BLOCS.length; b2++) {
        var k = rg + '_' + SW.BLOCS[b2];
        Q[k] = SW.clamp(Q[k], 0.3, 150);
      }
    }

    // war
    if (Q.war) {
      Q.war_turns += 1;
      var wst = SW.warStrength(Q), rep = wst.rep, cis = wst.cis;
      // Sidious keeps the war going: the front drifts back toward a slow Republic advance
      // while he rules the Republic; out of office he no longer holds the droid armies back, and strength counts for more;
      // once he is gone, strength alone decides; at the Confederacy's head, he drives it on
      var hand = SW.sidiousHand(Q);
      var drift_target = (hand === 'republic' ? 0.5 + Math.max(0, Q.date - 135) / 30 : (hand === 'confederacy' ? -2.5 : 0)) +
        (Q.war_aim === 'victory' ? 0.8 : (Q.war_aim === 'peace' ? -0.5 : 0));
      var pull = {republic: 0.18, confederacy: 0.18, presses: 0.12, none: 0.06}[hand], edge = (rep - cis) * {republic: 0.08, confederacy: 0.08, presses: 0.11, none: 0.14}[hand];
      Q.war_balance += f * (edge + (drift_target - Q.war_balance) * pull + (SW.rnd() - 0.5) * 1.2);
      Q.war_weariness += f * 3;
      Q.treasury -= f * (1.0 + Q.clones * 0.08);
      if (Q.jedi_generals) { Q.jedi_strength -= f * 0.12; Q.jedi_standing -= f * 0.6; }
      if (Q.anakin_found) Q.anakin_fall += f * SW.ANAKIN_WAR;
      if (Q.kamino_army && Q.clones > 0 && Q.clones < 10) Q.clones += f * 0.35;
      if (!Q.kamino_army) Q.clones = 0;
      if (Q.droid_armies > 0) Q.droid_armies += f * 0.15;
      SW.frontsTick(Q, f);
      SW.warWorldsTick(Q, f);
    }
    SW.economyTick(Q, f);
    SW.emergencyCheck(Q);
    Q.rc_momentum = (Q.rc_momentum || 0) * Math.pow(0.8, f);
    for (var gr = 0; gr < SW.REGIONS.length; gr++) {
      Q['grievance_' + SW.REGIONS[gr]] = (Q['grievance_' + SW.REGIONS[gr]] || 0) * Math.pow(0.9, f);
      Q['cm_presence_' + SW.REGIONS[gr]] = (Q['cm_presence_' + SW.REGIONS[gr]] || 0) * Math.pow(SW.PRESENCE_DECAY, f);
    }
    SW.clampAll(Q);
  };

  // The Rim's separatism grows while Rim hardship is above 20 or corruption above 40, faster the further above;
  // below its line, each eases it back slowly.
  SW.SEP_HARDSHIP_LINE = 20;
  SW.SEP_CORRUPTION_LINE = 40;
  SW.sepPressure = function (x, line, k) {
    var e = (x || 0) - line;
    return e > 0 ? (e / k) * (1 + e / 30) : e / k;
  };

  // How much real grievance Dooku's movement can feed on (0 = none, ~1.5 = the Rim is furious).
  SW.grievances = function (Q) {
    Q.rim_grievance = SW.clamp((Q.rim_hardship - SW.SEP_HARDSHIP_LINE) / 30 + (Q.corruption - SW.SEP_CORRUPTION_LINE) / 45 - Q.rim_enfranchised * 0.8 -
      Q.slavery_abolished * 0.2 - Math.min(Q.rim_relief, 3) * 0.1 - Q.anti_corruption * 0.2 - Q.federal_compact +
      SW.leaderSum(Q, 'rimGriev', ['rim', 'rfc']), 0, 1.6);
    Q.guild_grievance = SW.clamp(Q.guild_embargo * 0.12 + (Q.trade_tax ? 0.2 : 0) +
      (40 - Q.guild_relation) / 50 + (Q.corruption - 50) / 80 + SW.leaderSum(Q, 'guildGriev', ['guild']) +
      Math.max(0, 60 - (Q.guild_patience === undefined ? 60 : Q.guild_patience)) / 120, 0, 1.6);
  };

  // Secession: regions with strong separatism lose delegations.
  SW.secession = function (Q) {
    if (!Q.dooku_movement) return 0;
    var lost = 0;
    var regs = ['outer', 'midrim', 'corporate'];
    var m = Q.months_per_turn > 0 ? Q.months_per_turn / 3 : 0;
    for (var i = 0; i < regs.length; i++) {
      var r = regs[i];
      var s = Q[r + '_sep'];
      if (s > 50 && Q[r + '_seceded'] < 0.65) {
        var frac = Math.min(0.65 - Q[r + '_seceded'], (s - 50) / 100 * 0.5 * m);
        if (Q.ref_ready && Q.ref_region === r) frac *= 0.5;
        Q[r + '_seceded'] += frac;
        lost += frac * SW.BASE_WEIGHTS[r];
        Q[r] = SW.BASE_WEIGHTS[r] * (1 - Q[r + '_seceded']);
      }
    }
    var tot = 0, base = 0;
    for (var j = 0; j < SW.REGIONS.length; j++) {
      tot += SW.BASE_WEIGHTS[SW.REGIONS[j]] * Q[SW.REGIONS[j] + '_seceded'];
      base += SW.BASE_WEIGHTS[SW.REGIONS[j]];
    }
    Q.seceded_total = Math.round(100 * tot / base);
    var where = [];
    if (Q.corporate_seceded > 0.02) where.push('corporate');
    if (Q.midrim_seceded > 0.02) where.push('midrim');
    if (Q.outer_seceded > 0.02) where.push('outer');
    Q.secession_where = where.join(',');
    Q.droid_armies = Math.max(Q.droid_armies, Q.war ? 2 + Q.seceded_total / 6 : 0);
    if (lost > 0) Q.secession_recent = SW.round1(lost);
    return lost;
  };


  // ------------------------------------------------------------------ the war: three fronts and a War Council
  // war_balance is the overall front; each front is war_balance plus an offset, and the offsets sum to zero,
  // so every older effect on war_balance still moves all three fronts together.
  SW.FRONTS = ['outer', 'mid', 'core'];
  SW.FRONT_NAMES = {outer: 'the Outer Rim Sieges', mid: 'the Hydian Way', core: 'the Core approaches'};
  SW.FRONT_SHORT = {outer: 'Outer Rim Sieges', mid: 'Hydian Way and Mid Rim', core: 'Core approaches'};
  SW.FRONT_BATTLES = {
    outer: [['Christophsis', 'the crystal world of Christophsis'], ['Ryloth', 'the Twi\'lek homeworld of Ryloth'], ['Saleucami', 'the desert world of Saleucami'], ['Felucia', 'the jungle world of Felucia'], ['Mygeeto', 'the crystal-banking world of Mygeeto']],
    mid: [['Malastare', 'the fuel world of Malastare'], ['Rodia', 'Onaconda Farr\'s homeworld of Rodia'], ['Hypori', 'the droid foundries of Hypori'], ['Kashyyyk', 'the Wookiee world of Kashyyyk'], ['Umbara', 'the shadow world of Umbara']],
    core: [['Anaxes', 'the shipyards of Anaxes'], ['Kuat', 'the Kuat Drive Yards'], ['Corellia', 'the Corellian shipyards'], ['Kamino', 'the cloning world of Kamino'], ['Ord Mantell', 'the staging world of Ord Mantell']]
  };
  SW.front = function (Q, f) { return (Q.war_balance || 0) + (Q['war_off_' + f] || 0); };
  // move one front against the other two (the war as a whole is unchanged)
  SW.shiftFront = function (Q, f, amt) {
    for (var i = 0; i < SW.FRONTS.length; i++) {
      var g = SW.FRONTS[i];
      Q['war_off_' + g] = (Q['war_off_' + g] || 0) + (g === f ? amt : -amt / 2);
    }
  };
  // move one front on its own (the war as a whole moves by a third as much)
  SW.pushFront = function (Q, f, amt) {
    Q.war_balance += amt / 3;
    SW.shiftFront(Q, f, amt * 2 / 3);
  };
  SW.weakestFront = function (Q) {
    var w = 'outer';
    for (var i = 0; i < SW.FRONTS.length; i++) if (SW.front(Q, SW.FRONTS[i]) < SW.front(Q, w)) w = SW.FRONTS[i];
    return w;
  };
  SW.frontLabel = function (Q, f) { return SW.label ? SW.label('war', SW.front(Q, f)) : String(SW.round1(SW.front(Q, f))); };

  // each war turn: the fronts feed the rest of the galaxy
  SW.frontsTick = function (Q, f) {
    for (var i = 0; i < SW.FRONTS.length; i++) Q['war_off_' + SW.FRONTS[i]] *= Math.pow(0.9, f);
    if (Q.war_aim === 'rim') SW.shiftFront(Q, 'outer', 0.3 * f);
    var fo = SW.front(Q, 'outer'), fm = SW.front(Q, 'mid');
    // the Outer Rim sieges: hunger and separatism, or relief
    Q.rim_hardship += f * (fo < 0 ? -fo * 0.15 : -Math.min(fo, 5) * 0.06);
    if (fo < -2) Q.outer_sep += f * 0.25;
    // the Hydian Way: the Republic's trade
    Q.trade = (Q.trade || 60) + f * fm * 0.6;
    if (fm < -2) Q.midrim_sep += f * 0.25;
    // war aims pull the factions and the talks
    if (Q.war_aim === 'victory') { Q.peace_talks = Math.max(0, Q.peace_talks - 0.1 * f); Q.rad_hawk -= 0.3 * f; Q.rad_pacifist += 0.3 * f; }
    if (Q.war_aim === 'peace') { Q.peace_talks += 0.05 * f; Q.rad_pacifist -= 0.3 * f; Q.rad_hawk += 0.3 * f; }
    if (Q.war_aim === 'rim') {
      Q.rad_rimward -= 0.3 * f;
      if (Q.rim_enfranchised && fo > 0) Q.outer_seceded = Math.max(0, Q.outer_seceded - 0.01 * f);
    }
    // a front that breaks, or a front that is won
    if (!Q.front_ev_ready) {
      for (var j = 0; j < SW.FRONTS.length; j++) {
        var fr = SW.FRONTS[j], v = SW.front(Q, fr);
        if (Q.date - (Q['front_ev_' + fr] || -99) < 24) continue;
        if (v <= -6) { Q.front_ev_ready = 1; Q.front_ev = fr; Q.front_ev_kind = 'collapse'; break; }
        if (v >= 6) { Q.front_ev_ready = 1; Q.front_ev = fr; Q.front_ev_kind = 'liberation'; break; }
      }
    }
    for (var k = 0; k < SW.FRONTS.length; k++) Q['front_' + SW.FRONTS[k]] = SW.round1(SW.front(Q, SW.FRONTS[k]));
  };

  SW.frontEvent = function (Q) {
    var fr = Q.front_ev, lib = Q.front_ev_kind === 'liberation';
    Q.front_ev_ready = 0; Q['front_ev_' + fr] = Q.date;
    Q.fe_name = SW.FRONT_SHORT[fr]; Q.fe_lib = lib ? 1 : 0; Q.fe_front = fr;
    Q.fe_heading = lib ? 'Breakthrough: ' + SW.FRONT_SHORT[fr] : 'Collapse: ' + SW.FRONT_SHORT[fr];
    if (fr === 'outer') {
      if (lib) { Q.outer_seceded = Math.max(0, Q.outer_seceded - 0.1); Q.rim_relation += 5; Q.outer_sep -= 5; Q.rad_rimward -= 4; }
      else { Q.outer_seceded = Math.min(0.9, Q.outer_seceded + 0.08); Q.rim_hardship += 5; Q.fear += 3; Q.rad_rimward += 5; }
    } else if (fr === 'mid') {
      if (lib) { Q.midrim_seceded = Math.max(0, Q.midrim_seceded - 0.1); Q.trade += 10; Q.midrim_sep -= 5; Q.guild_relation += 3; }
      else { Q.midrim_seceded = Math.min(0.9, Q.midrim_seceded + 0.08); Q.trade -= 10; Q.fear += 3; Q.guild_relation -= 3; }
    } else {
      if (lib) { Q.fear -= 6; Q.faith += 2; Q.rad_hawk -= 4; }
      else { Q.fear += 8; Q.faith -= 2; Q.navy_loyalty -= 5; Q.rad_hawk += 5; }
    }
    // the front settles after a breakthrough or a collapse
    Q['war_off_' + fr] *= 0.4;
    SW.secession(Q);
  };

  SW.warCommand = function (Q) { return (Q.rc_chancellor || Q.chair_security === 'rc') ? 1 : 0; };
  SW.governmentWarPlan = function (Q) {
    if (Q.chancellor_bloc === 'pal') return 'core';  // Sidious keeps the Core safe and the war going
    if (Q.chancellor_bloc === 'rim') return 'outer';
    return SW.weakestFront(Q);
  };
  SW.WAR_PLAN_TEXT = {outer: 'relieve the Outer Rim sieges', mid: 'secure the Hydian Way', core: 'fortify the Core approaches', hold: 'hold the line everywhere'};

  // the season's battle, fought where the Confederacy chooses to strike
  SW.warCouncilOpen = function (Q) {
    Q.battle_timer = 2;
    Q.wc_command = SW.warCommand(Q);
    Q.wc_gov_plan = SW.governmentWarPlan(Q);
    Q.wc_gov_text = SW.WAR_PLAN_TEXT[Q.wc_gov_plan];
    // the Confederacy strikes the weakest front more often than not
    var target = SW.rnd() < 0.55 ? SW.weakestFront(Q) : SW.FRONTS[Math.floor(SW.rnd() * 3)];
    Q.battles_fought = (Q.battles_fought || 0) + 1;
    var list = SW.FRONT_BATTLES[target].filter(function (b) { return !(b[0] === 'Kamino' && !Q.kamino_army); });
    var bt = list[(Q['battles_' + target] || 0) % list.length];
    Q['battles_' + target] = (Q['battles_' + target] || 0) + 1;
    var swing = (SW.rnd() - 0.45) * 3 + Q.clones * 0.08 + Q.member_forces * 0.05 - Q.droid_armies * 0.08 + (Q.war_priority === target ? 0.8 : 0);
    SW.pushFront(Q, target, swing);
    Q.war_weariness += 2;
    Q.battle_won = swing >= 0 ? 1 : 0;
    Q.battle_name = bt[0]; Q.battle_desc = bt[1]; Q.battle_front = SW.FRONT_NAMES[target];
    Q.wc_fronts = SW.FRONTS.map(function (fr) { return SW.FRONT_SHORT[fr] + ': ' + SW.frontLabel(Q, fr).replace(/<[^>]+>/g, ''); }).join(' · ');
    for (var k = 0; k < SW.FRONTS.length; k++) Q['front_' + SW.FRONTS[k]] = SW.round1(SW.front(Q, SW.FRONTS[k]));
  };

  // the season's priority: chosen front +2 against the other two; side effects on the systems each front feeds
  SW.warCouncilPriority = function (Q, choice) {
    Q.wc_lobby_failed = 0;
    var plan = choice;
    if (!Q.wc_command && choice !== 'accept') {
      Q.capital -= 1;
      var chance = 0.3 + (Q.rc_in_govt ? 0.15 : 0) + ((Q[Q.chancellor_bloc + '_relation'] || 30) - 40) / 100 + Q.senate_resolve * 0.03;
      if (SW.rnd() >= SW.clamp(chance, 0.1, 0.8)) { plan = Q.wc_gov_plan; Q.wc_lobby_failed = 1; }
    }
    if (choice === 'accept') plan = Q.wc_gov_plan;
    Q.war_priority = plan;
    Q.wc_plan_text = SW.WAR_PLAN_TEXT[plan];
    if (plan === 'hold') { for (var i = 0; i < SW.FRONTS.length; i++) Q['war_off_' + SW.FRONTS[i]] *= 0.5; Q.war_balance += 0.3; Q.treasury -= 1; Q.war_weariness += 1; }
    else SW.shiftFront(Q, plan, 2);
    if (plan === 'outer') { Q.rim_relation += 3; Q.rad_rimward -= 2; Q.fear += 1; }
    if (plan === 'mid') { Q.guild_relation += 3; Q.trade = (Q.trade || 60) + 4; }
    if (plan === 'core') { Q.sec_relation += 3; Q.fear -= 3; Q.rim_relation -= 3; Q.rad_rimward += 3; }
    for (var k = 0; k < SW.FRONTS.length; k++) Q['front_' + SW.FRONTS[k]] = SW.round1(SW.front(Q, SW.FRONTS[k]));
    SW.pickDilemma(Q);
  };

  // ---------------------------------------------------- war dilemmas: each ripples into other systems
  // options: [label, subtitle, apply(Q), result text]; def is what the government does if the Caucus does not prevail
  SW.DILEMMAS = {
    umbara: {title: 'General Krell\'s Orders', when: function (Q) { return Q.date >= 150; },
      text: 'The reports from Umbara come up through the clone chain of command, and they do not agree with the general\'s. Jedi Master Pong Krell has sent his troopers against the Umbaran guns in one frontal assault after another, and on the last night of the campaign he told two of his own battalions that the other was the enemy in disguise. They fought each other in the dark for an hour before anyone realised.</p><p>His surviving officers want him relieved and questioned. The hawks point out that the capital has nearly fallen, and that the Senate does not usually second-guess a general who is winning.',
      def: 'a', options: {
        a: ['Back the general.', 'The front gains, at a cost to the Jedi\'s good name.', function (Q) { SW.pushFront(Q, 'mid', 1.5); Q.jedi_standing -= 5; Q.anakin_fall += 0.5; Q.clone_trust -= 1; Q.krell_backed = 1; },
          'Umbara falls within the week, and the casualty lists on the HoloNet run to several screens. Krell is posted to a quiet sector without a hearing. Nobody in the War Room asks why so many of his mistakes worked to the enemy\'s advantage, and the troopers who served under him stop expecting anyone to.'],
        b: ['Demand an inquiry.', 'The front slips, and the inquiry may find more than a bad general.', function (Q) { SW.pushFront(Q, 'mid', -0.5); Q.jedi_standing += 2; Q.clone_trust += 1; Q.faith += 0.5; Q.evidence += 0.5; },
          'The inquiry sits in closed session for three weeks. Its last witness is a clone captain who kept a copy of every order Krell gave. The orders and Krell\'s own comm logs show that he meant to go over to Count Dooku once Umbara was lost, and that his posting there was approved by an office in the Chancellery that nobody on the committee will name.']}},
    ryloth: {title: 'Free Ryloth', when: function (Q) { return Q.date >= 140 && SW.front(Q, 'outer') < 3; },
      text: 'Twi\'lek fighters under Cham Syndulla hold the hills outside Lessu, and they have been fighting the droid occupation of Ryloth with whatever weapons they can steal. Syndulla offers to put his people under Republic command for the liberation, in exchange for arms and a promise that Ryloth will govern itself once the droids are gone.</p><p>Ryloth\'s senator, Orn Free Taa, wants nothing of the kind. He calls Syndulla a bandit, and warns the committee that any promise made to him will be held against the Republic for a generation.',
      def: 'b', options: {
        a: ['Arm Cham Syndulla.', 'The Outer Rim front gains, and the Rim will be grateful.', function (Q) { SW.pushFront(Q, 'outer', 1.5); Q.rim_relation += 4; Q.outer_sep -= 2; Q.free_ryloth = 1; },
          'Republic gunships carry Syndulla\'s fighters into Lessu, and the city falls after two days of fighting in its streets. Syndulla\'s banner flies beside the Republic\'s over the governor\'s palace. Orn Free Taa learns of the agreement from the HoloNet, and spends the next session of the Senate telling anyone who will listen that he was never consulted.'],
        b: ['Leave it to the Republic\'s forces.', 'A slower liberation, and the Twi\'leks will resent it.', function (Q) { SW.pushFront(Q, 'outer', 0.5); Q.rim_relation -= 2; Q.outer_sep += 1; },
          'Clone battalions retake Ryloth street by street over a long season. When the droids are gone the garrison stays, and the fighters in the hills are told to hand in their weapons. Most of them keep them.']}},
    blockade: {title: 'Siege or Corridors', when: function (Q) { return SW.front(Q, 'outer') <= 2; },
      text: 'The blockade of the Separatist-held worlds is working. Their foundries are running short of ore, and in their cities the ration queues grow longer every week. Relief agencies on Alderaan ask the Senate for humanitarian corridors through the lines, with truce flags on the freighters and Jedi to inspect the holds.</p><p>The admirals say that corridors are how droid armies get resupplied, and that every freighter let through adds a week to the siege.',
      def: 'a', options: {
        a: ['Tighten the blockade.', 'The front gains, and the Rim goes hungry.', function (Q) { SW.pushFront(Q, 'outer', 1); Q.rim_hardship += 3; Q.faith -= 1; Q.outer_sep += 2; Q.bacta += 5; },
          'The Navy closes the last gaps in the line, and the sieges grind on through the season. On the blockaded worlds the Confederacy\'s broadcasts show the empty shelves every night, and name the Republic as the reason for them.'],
        b: ['Open humanitarian corridors.', 'The front slips, and the hunger eases.', function (Q) { SW.pushFront(Q, 'outer', -0.5); Q.faith += 1; Q.rim_hardship -= 2; Q.peace_talks += 0.2; },
          'Relief convoys cross the lines under truce flags. Some droid parts get through in the holds despite the inspections. So do letters, from families on both sides of the line, and from officials on the other side who would like the war to end and want someone on Coruscant to know it.']}},
    mandalore: {title: 'Mandalore\'s Neutrality', when: function (Q) { return Q.date >= 146 && !Q.mandalore_pressed; },
      text: 'Duchess Satine Kryze has kept Mandalore out of the war, and her Council of Neutral Systems now speaks for some fifteen hundred systems. She refuses to let Republic forces through Mandalorian space, or to let them build bases there.</p><p>The hawks want the bases, neutrality or not. Satine\'s friends in the Senate warn that pressure on Mandalore will hand recruits to Death Watch, the old warrior clans who would like the Duchess gone.',
      def: 'b', options: {
        a: ['Respect Mandalore\'s neutrality.', 'The neutral worlds will be grateful.', function (Q) { SW.pushFront(Q, 'core', -0.5); Q.ind_relation += 6; Q.satine_friend = 1; Q.peace_talks += 0.1; },
          'The Republic keeps its word to the neutrals, and its fleets go the long way round. Satine sends her thanks to the Caucus by her own courier. She keeps a channel open to both sides of the war, and now one to us as well.'],
        b: ['Press Mandalore for bases.', 'The front gains, and the neutral worlds will be furious.', function (Q) { SW.pushFront(Q, 'core', 1.5); Q.ind_relation -= 8; Q.mandalore_pressed = 1; Q.fear += 1; },
          'Republic cruisers take station over Sundari. Satine protests to the Senate in person, and is heard politely. In the cities below, Death Watch tells anyone who will listen that the Duchess has let the Republic in, and more people are listening than were a year ago.']}},
    levy: {title: 'The Member-World Fleets', when: function (Q) { return !Q.fleet_levy; },
      text: 'Corellia, Kuat and Mon Calamari could each raise a fleet for the Republic from their own yards and their own crews. Their governments will do it if the Senate pays, and if the ships fly their own flags and answer to their own admirals.</p><p>The Chancellery would rather spend the money on the Grand Army, which answers to the Chancellor. The unaligned worlds would rather it were not spent at all.',
      def: 'b', options: {
        a: ['Levy the member-world fleets.', 'A heavy cost to the treasury, for fleets loyal to the Senate.', function (Q) { Q.treasury -= 2; Q.member_forces += 1.5; Q.navy_loyalty += 5; Q.fleet_levy = 1; Q.war_balance += 0.5; Q.tibanna += 8; },
          'Corellian and Mon Calamari squadrons join the line under their own flags, and the Kuat yards work double shifts. The new fleets answer to their worlds, and their worlds answer to the Senate. The Chancellor\'s staff in the War Room note that these are ships the Chancellery cannot send anywhere without asking.'],
        b: ['Leave defence to the Grand Army.', 'No cost to the treasury, and the Chancellor\'s army grows instead.', function (Q) { Q.sec_relation += 2; Q.grand_plan += 1; if (Q.kamino_army) Q.clones += 0.5; },
          'The member worlds keep their ships at home to guard their own systems. The war is left to the Grand Army, whose orders come from the Chancellor\'s office and from nowhere else.']}},
    clone_surge: {title: 'A Surge from Kamino', when: function (Q) { return Q.kamino_army && Q.clones > 0; },
      text: 'Lama Su, the Prime Minister of Kamino, writes to the Senate\'s procurement committee. Tipoca City can double its output of clone troopers, if the Republic pays for the new growth chambers in advance.</p><p>The generals want every trooper they can get. Our Pacifists ask the question nobody on the committee will answer, which is who these soldiers obey, and who decided it.',
      def: 'a', options: {
        a: ['Order the surge.', 'A cost to the treasury. The war goes better on every front.', function (Q) { Q.clones += 1.5; Q.war_balance += 1; Q.grand_plan += 2; Q.treasury -= 1; Q.bacta += 5; },
          'New legions march out of Tipoca City every month, faster than the Navy can build transports to carry them. Every one of the new troopers carries an organic chip in the brain, put there in the growth chambers under a clause of the original contract that nobody in the Senate has read.'],
        b: ['Hold production where it is.', 'The war goes slower, and our Pacifists approve.', function (Q) { Q.war_balance -= 0.5; Q.rad_pacifist -= 2; Q.rad_hawk += 2; Q.mil_cuts = (Q.mil_cuts || 0) + 1; },
          'Kamino\'s new production lines stand idle, and Lama Su lets the committee know that the Republic\'s order may not be held open for ever. The hawks call it disarmament in wartime, and say so on every channel that will have them.']}},
    refugees: {title: 'Refugees from the Sieges', when: function (Q) { return SW.front(Q, 'outer') < 0; },
      text: 'Millions are fleeing the sieges of the Outer Rim in anything that will make the jump to lightspeed, towards the Colonies and the Core. The camps on the Rimward edge of the Colonies are full, and the freighters keep coming.</p><p>The Core Moderates want the hyperlanes closed to them before the camps spread further in. The Rim\'s senators ask the chamber what the Republic is for, if not this.',
      def: 'b', options: {
        a: ['Open the Core worlds to them.', 'A cost to the treasury. The Rim will be grateful.', function (Q) { Q.treasury -= 1; Q.faith += 1; Q.rim_relation += 5; Q.mod_relation -= 4; Q.rim_hardship -= 2; },
          'Refugee ships land at Corellia, Chandrila and Alderaan, and the Senate votes the money to house them. Bail Organa meets the first ship at the Aldera spaceport himself, with the HoloNet watching. The Core Moderates complain about the cost in committee, and say less about it in public.'],
        b: ['Turn them back.', 'The Core Moderates approve, and the Rim will remember it.', function (Q) { Q.mod_relation += 3; Q.rim_relation -= 6; Q.outer_sep += 3; Q.faith -= 1; },
          'Patrol cruisers turn the refugee convoys back at the edge of the Colonies. Most of the ships go back into the war. Some set course for Raxus instead, where the Confederacy has promised to take in anyone the Republic will not.']}},
    zygerria: {title: 'The Zygerrian Slavers', when: function (Q) { return Q.date >= 148; },
      text: 'The Confederacy\'s Zygerrian allies have emptied the Togruta colony on Kiros. Its people were taken off in slave ships while the Separatist garrison looked on, and the slave markets of Zygerria, closed by the Jedi centuries ago, are open again.</p><p>A rescue would take a Jedi task force and its ships off the front for months. The admirals advise the Senate to stay on strategy.',
      def: 'b', options: {
        a: ['Mount a rescue.', 'A cost to the treasury. The case against slavery gains.', function (Q) { Q.treasury -= 1; Q.faith += 1; Q.slavery_campaign += 0.5; Q.jedi_standing += 2; SW.pushFront(Q, 'outer', -0.3); },
          'A Jedi task force reaches Zygerria and frees the people of Kiros from the auction pens, and the colonists come home in Republic transports. The HoloNet carries the pictures from the slave markets for weeks, and the campaign against slavery on the Rim finds senators willing to sign it who had never signed it before.'],
        b: ['Stay on strategy.', 'Our Rimward wing will be appalled.', function (Q) { Q.rad_rimward += 4; Q.faith -= 0.5; },
          'The fleet holds its positions. The people of Kiros are sold in lots in the markets of Zygerria, and a Togruta senator reads their names into the record of a chamber that is half empty.']}},
    jedi_stretch: {title: 'The Jedi Are Overstretched', when: function (Q) { return Q.jedi_generals && Q.jedi_strength < 7; },
      text: 'A tenth of the Jedi Order has died in command since the war began, and the Knights who are left lead armies they were never trained to lead. The Council asks the Senate to let it withdraw its Knights from the front lines and return them to keeping the peace.</p><p>The War Room says the clone officers are not ready to command alone, and that the Separatists will notice the difference within a season.',
      def: 'b', options: {
        a: ['Let them withdraw.', 'The Order is spared, and the war goes harder.', function (Q) { Q.jedi_generals = 0; Q.jedi_strength += 0.5; Q.war_balance -= 0.7; Q.jedi_relation += 5; Q.anakin_fall -= 0.3; },
          'Jedi Masters hand their commands to clone officers and come back to Coruscant a few at a time. In the Temple the Council begins, slowly, to remember what the Order was for before it had armies.'],
        b: ['Keep them at the front.', 'The war goes better, and the Order bleeds.', function (Q) { Q.war_balance += 0.5; Q.jedi_strength -= 0.5; Q.jedi_standing -= 3; Q.anakin_fall += 0.3; SW.jediSlight(Q, -3, 'our choice to keep the Jedi at the front'); },
          'The Jedi stay at the front, because the war needs them, the Senate says. Fewer come back each season. The young ones who do come back have learned to command, and some of them have learned to like it.']}},
    citadel: {title: 'The Citadel', when: function (Q) { return Q.date >= 150 && (Q.tarkin_rising > 0 || Q.sec_leader_id === 'tarkin') && !Q.citadel; },
      text: 'Wilhuff Tarkin proposes the Citadel, a fortress prison on Lola Sayu for Separatist commanders and for Jedi the Navy calls deserters. It would be run by the military, and its prisoners would be held beyond the reach of the courts.</p><p>Tarkin\'s friends say the civilian courts are too slow for a war and too open for its secrets. The Senate\'s own legal counsel advises that the proposal has no basis in the Republic\'s constitution.',
      def: 'a', options: {
        a: ['Approve the Citadel.', 'Tarkin and the hawks gain, at a cost to faith in the law.', function (Q) { Q.sec_relation += 5; Q.citadel = 1; Q.faith -= 1; Q.tarkin_rising += 1; Q.fear -= 1; },
          'The Citadel opens on Lola Sayu with a garrison of commandos and a warden chosen by Tarkin. Its first prisoners are brought in under military warrant, and none of them sees a judge.'],
        b: ['Insist on the courts.', 'The hawks will be angry, and the law holds.', function (Q) { Q.sec_relation -= 5; Q.faith += 1; Q.senate_resolve += 0.3; },
          'Prisoners of war will be tried in open court, the Senate rules, and held where their lawyers can find them. Tarkin tells a dinner at the Naval Academy that the Republic is a debating society that has found itself at war.']}},
    bacta: {title: 'The Bacta Convoys', when: function (Q) { return (Q.bacta || 0) >= 25; },
      text: 'Separatist raiders are hitting the bacta convoys from Thyferra. The field hospitals on the Rim are rationing time in the tanks, and the Xucphra and Zaltin cartels, who make the Republic\'s bacta between them, have raised their prices twice since the raids began.</p><p>The Navy can escort the convoys with ships taken from the Outer Rim. The cartels say they would be happy to hire escorts of their own, at the Republic\'s expense.',
      def: 'b', options: {
        a: ['Escort the convoys.', 'A cost to the treasury. The bacta flows again.', function (Q) { Q.treasury -= 1; Q.bacta -= 20; SW.pushFront(Q, 'outer', -0.5); },
          'Republic frigates shepherd the tankers out of Thyferra in convoys of twenty, and the wounded get their tanks. On the Outer Rim, the sieges the frigates were taken from wait a little longer.'],
        b: ['Let the cartels pay for escorts.', 'The guilds are pleased, and the price of bacta rises.', function (Q) { Q.bacta += 10; Q.guild_relation += 2; Q.corruption += 1; },
          'The cartels hire mercenary escorts and pass the cost on to the Republic, with a margin. The invoices go through the procurement committee without a question asked.']}},
    hydian: {title: 'The Hydian Way Convoys', when: function (Q) { return SW.front(Q, 'mid') < 1 || (Q.trade || 60) < 50; },
      text: 'Separatist raiders are strangling the Hydian Way, the trade road that runs the length of the galaxy from the Corporate Sector to the far Rim. Freight rates have tripled, and the merchant captains want armed escorts or compensation.</p><p>The Navy can run convoys, at a price. Or the freight can take the long way round by the Perlemian Trade Route, and the worlds along the Hydian Way can wait.',
      def: 'b', options: {
        a: ['Run armed convoys.', 'A cost to the treasury. Trade recovers.', function (Q) { Q.treasury -= 1; Q.trade = (Q.trade || 60) + 8; SW.pushFront(Q, 'mid', 0.5); },
          'Convoys run the Hydian Way under escort, a hundred freighters at a time, and freight rates fall within the season. The escorts trace two raider bases in the Mid Rim from the raiders\' own transmissions, and destroy them.'],
        b: ['Reroute along the Perlemian.', 'No cost to the treasury, but trade suffers.', function (Q) { Q.trade = (Q.trade || 60) - 4; Q.guild_relation -= 2; },
          'Freighters take the long way round by the Perlemian, and the extra weeks show up in every price on Coruscant. The Mid Rim worlds along the Hydian Way are left to make their own arrangements with the raiders.']}}
  };
  SW.pickDilemma = function (Q) {
    Q.wd_id = ''; Q.wd_has = 0; Q.wd_heading = 'The Season\'s Orders';
    var pool = [];
    for (var id in SW.DILEMMAS) {
      if (Q['wd_seen_' + id]) continue;
      var ok = false;
      try { ok = SW.DILEMMAS[id].when(Q); } catch (e) { ok = false; }
      if (ok) pool.push(id);
    }
    if (!pool.length) return;
    var id2 = pool[Math.floor(SW.rnd() * pool.length)];
    var D = SW.DILEMMAS[id2];
    Q.wd_id = id2; Q.wd_has = 1; Q['wd_seen_' + id2] = 1; Q.wd_heading = D.title;
    Q.wd_title = D.title; Q.wd_text = D.text;
    Q.wd_a_label = D.options.a[0]; Q.wd_a_sub = D.options.a[1];
    Q.wd_b_label = D.options.b[0]; Q.wd_b_sub = D.options.b[1];
    Q.wd_def = D.def;
    var dl = D.options[D.def][0].replace(/\.$/, '');
    Q.wd_def_label = dl.charAt(0).toLowerCase() + dl.slice(1);
  };
  // when the Caucus does not command, its choice needs a Senate majority; otherwise the government's choice stands
  SW.dilemmaResolve = function (Q, key) {
    var D = SW.DILEMMAS[Q.wd_id];
    if (!D) return;
    Q.wd_overruled = 0;
    var pick = key;
    if (!Q.wc_command && key !== D.def) {
      var chance = 0.35 + (Q.rc_in_govt ? 0.15 : 0) + Q.senate_resolve * 0.03 + ((Q.rc_votes || 15) - 15) / 100;
      if (SW.rnd() >= SW.clamp(chance, 0.1, 0.8)) { pick = D.def; Q.wd_overruled = 1; }
    }
    D.options[pick][2](Q);
    Q.wd_result = D.options[pick][3];
    Q.dilemmas_decided = (Q.dilemmas_decided || 0) + 1;
  };

  // war aims: set once, when the war begins
  SW.WAR_AIM_TEXT = {victory: 'total victory', peace: 'a negotiated peace', rim: 'the liberation of the Rim'};
  SW.setWarAim = function (Q, aim) {
    Q.wa_overruled = 0;
    var gov = Q.chancellor_bloc === 'rim' ? 'rim' : 'victory';
    var chosen = aim;
    if (!SW.warCommand(Q) && aim !== gov) {
      var st = SW.stance(Q, {pal: 0.1, sec: 0.15, mod: aim === 'peace' ? 0.45 : 0.5, guild: aim === 'peace' ? 0.55 : 0.3, ind: aim === 'peace' ? 0.7 : 0.45, rim: aim === 'rim' ? 0.85 : 0.55, rfc: 0.8, cis: 0}, true);
      Q.wa_vote = SW.vote(Q, st, 1, aim === 'peace' ? 'peace' : 'rim');
      Q.vote_html = SW.voteBanner('War aims: ' + SW.WAR_AIM_TEXT[aim], Q.wa_vote);
      if (Q.wa_vote < 50) { chosen = gov; Q.wa_overruled = 1; }
    } else Q.vote_html = ' ';
    Q.war_aim = chosen;
    Q.war_aim_text = SW.WAR_AIM_TEXT[chosen];
  };


  // ------------------------------------------------------------------ the Republic's purse
  // The Republic runs on a standing budget: spending programmes and taxes that roll over every year until a budget
  // changes them, two changes at a time. Shortfalls are lent by the InterGalactic Banking Clan, whose debts buy it
  // influence. Trade along the hyperlanes feeds the budget; bacta, Tibanna gas and spice markets can each tip into crisis.
  SW.react = function (Q, line) { (Q._reactions = Q._reactions || []).push(line); };
  var times = function (n) { return n <= 1 ? '' : (n === 2 ? ' (second year running)' : ' (' + n + ' years running)'); };
  // a one-off measure tires the public more each year in a row it is used
  SW.fatigue = function (Q, src) { return 1 + 0.5 * Math.max(0, (Q['rev_streak_' + src] || 0) - 1); };
  SW.cap = function (s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; };
  SW.BL_PROG = ['relief', 'defence', 'subsidies', 'repay'];
  SW.BL_TAX = ['tariffs', 'levy', 'spice'];
  // earmarks: one project for a bloc's worlds, standing until a budget cuts it (G, invented)
  SW.EARMARKS = {sec: 'a cruiser contract for the yards at Kuat', rim: 'a medcenter on Ryloth', mod: 'a new spaceport ring on Brentaal',
    guild: 'refinery credits for the Techno Union on Skako', pal: 'a renovation of the Senate District', ind: 'a hyperspace relay on the Perlemian Trade Route',
    rfc: 'fuel depots on Malastare'};
  SW.EM_BLOCS = Object.keys(SW.EARMARKS);
  SW.BL_EM = SW.EM_BLOCS.map(function (b) { return 'em_' + b; });
  SW.EARMARK_LIMIT = 3;
  SW.BL_SPEND = SW.BL_PROG.concat(SW.BL_EM);
  SW.BL_IDS = SW.BL_PROG.concat(SW.BL_TAX).concat(SW.BL_EM);
  SW.BL_MEASURE_IDS = ['bonds', 'print'];
  SW.BUDGET_LIMIT = 2;
  // the Caucus answers for the Republic's taxes while it holds the pen or sits in government
  SW.budgetOwned = function (Q) { return !!(Q.rc_chancellor || Q.chair_finance === 'rc' || Q.rc_in_govt); };
  // a programme cut after years of funding hurts more: a quarter more for each year it has run, up to six
  SW.cutWeight = function (Q, id) { return 1 + 0.25 * Math.min(6, Q['bly_' + id] || 0); };
  // corruption wastes what the Republic spends: programmes do less, and cost the same
  SW.budgetEff = function (Q) { return SW.clamp(1 - Math.max(0, (Q.corruption || 0) - 45) / 100, 0.55, 1); };
  SW.BUDGET_LINES = {
    relief: {kind: 'spend', max: 2, name: 'Rim relief',
      cost: function (Q) { return 1.5 + Math.max(0, (Q.rim_hardship || 0) - 40) / 20; },
      year: function (Q, lv, e) {
        Q.rim_hardship -= 2 * lv * e; Q.trade = (Q.trade || 60) + 3 * lv * e; Q.rim_relation += 1.5 * lv; Q.mod_relation -= lv;
        Q.rim_donors = Math.min(2, (Q.rim_donors || 0) + 1);
      },
      up: function (Q) { SW.react(Q, 'The Rim is grateful, and Rim worlds start sending small donations to the Caucus. The Core Moderates grumble about paying for the Rim.'); },
      cut: function (Q, m, own) {
        Q.rim_hardship += 2 * m; Q.rim_relation -= 3 * m;
        if (own) { SW.grieve(Q, 'midrim', 1.5 * m); SW.grieve(Q, 'outer', 1.5 * m); }
        SW.react(Q, (Q.bly_relief >= 3 ? 'Relief the Rim has counted on for years is cut. ' : 'Relief for the Rim is cut. ') + 'Hardship rises, and the Rim feels betrayed.');
      }},
    defence: {kind: 'spend', max: 2, name: 'defence',
      // the war's own cost, the Grand Army's included, is paid month by month outside the budget
      cost: function (Q) { return 1.5 + ((Q.tibanna || 0) >= 55 ? 0.5 : 0); },
      // a modest level keeps the cruisers flying; only a generous one builds the forces in peace, or helps the front in war.
      // In wartime the war itself sets the price of Tibanna gas.
      year: function (Q, lv, e) {
        if (!Q.war) Q.tibanna += lv;
        Q.sec_relation += lv; Q.rad_pacifist += lv;
        if (lv >= 2) { if (Q.war) SW.pushFront(Q, SW.weakestFront(Q), 0.5 * e); else Q.judicial_forces += 0.3 * e; }
      },
      // in peacetime a raise buys cruisers at once; in wartime it buys the Grand Army's contracts, felt at the front over the year
      up: function (Q) {
        if (Q.war) { SW.react(Q, 'The hawks approve and our Pacifists do not. The money goes to the Grand Army\'s contracts.'); return; }
        Q.judicial_forces += 0.35; Q.tibanna += 3;
        SW.react(Q, 'The hawks approve and our Pacifists do not. Tibanna gas grows dearer.');
      },
      cut: function (Q, m, own) {
        Q.sec_relation -= 3 * m; Q.rad_hawk += 2 * m;
        if (own) { Q.mil_cuts = (Q.mil_cuts || 0) + 1; if (Q.war) SW.grieve(Q, 'colonies', 1.5); }
        SW.react(Q, 'The hawks call the cuts to defence reckless, and the Security Bloc takes note.');
      }},
    subsidies: {kind: 'spend', max: 2, name: 'subsidies for the Core and the guilds',
      cost: function () { return 1; },
      year: function (Q, lv, e) {
        Q.mod_relation += 2 * lv; Q.guild_relation += 2 * lv; SW.guildPatience(Q, 5 * lv * e); Q.patrons_goodwill += 3 * lv * e; Q.corruption += 0.25 * lv; Q.rad_rimward += lv;
      },
      up: function (Q) { SW.react(Q, 'The guilds and the Core\'s patrons are pleased. Our Rimward wing calls it a handout to the rich.'); },
      cut: function (Q, m) {
        SW.guildPatience(Q, -6 * m, 'cuts to their subsidies'); Q.patrons_goodwill -= 4 * m; Q.mod_relation -= 2 * m; Q.guild_relation -= 2 * m;
        SW.react(Q, 'The guilds and the Core\'s patrons lose their subsidies, and their patience with it.');
      }},
    repay: {kind: 'spend', max: 2, name: 'repaying the Banking Clan',
      cost: function () { return 1.5; },
      year: function (Q, lv, e, paid) { Q.debt -= paid; Q.patrons_goodwill += 1.5 * lv; },
      up: function (Q) { SW.react(Q, 'The Core\'s bankers approve of a Republic that pays its debts.'); },
      cut: function (Q, m) { Q.patrons_goodwill -= 2 * m; SW.react(Q, 'The Core\'s bankers note that the Republic has stopped paying down its debt.'); }},
    tariffs: {kind: 'tax', max: 2, name: 'trade-route tariffs',
      yield: function (Q) { return 0.5 + (Q.trade || 60) / 50; },
      keep: function (Q, lv, own) { SW.guildPatience(Q, -4 * lv * (own ? 1 : 0.35), 'the tariffs'); Q.trade -= 0.75 * lv; Q.guild_relation -= lv; },
      up: function (Q, own) {
        SW.guildPatience(Q, -8 * (own ? 1 : 0.35), 'new tariffs'); Q.guild_relation -= 4; Q.patrons_goodwill -= 3; Q.rim_hardship += 1;
        SW.react(Q, 'The guilds\' patience wears thinner over the new tariffs, and shippers pass the cost on to the Rim.');
      },
      cut: function (Q) { SW.guildPatience(Q, 8); Q.trade += 2; SW.react(Q, 'The guilds welcome lower tariffs, and freighters crowd the trade routes again.'); }},
    levy: {kind: 'tax', max: 2, name: 'the Core levy',
      yield: function () { return 1.5; },
      keep: function (Q, lv, own) { Q.patrons_goodwill -= (own ? 5 : 2) * lv; Q.core_rc *= 1 - (own ? 0.01 : 0.003) * lv; Q.mod_relation -= 1.5 * lv; },
      up: function (Q, own) {
        Q.patrons_goodwill -= own ? 8 : 3; Q.core_rc *= 1 - (own ? 0.02 : 0.006); Q.colonies_rc *= 0.99; Q.mod_relation -= 3; Q.ind_relation -= 2;
        SW.react(Q, own ? 'Our own Core patrons pay the higher levy, and their goodwill falls with their donations.' : 'The Core pays a higher levy, and our patrons mostly blame the Chancellery.');
      },
      cut: function (Q) { Q.patrons_goodwill += 6; Q.mod_relation += 2; SW.react(Q, 'The Core\'s patrons welcome a lighter levy.'); }},
    spice: {kind: 'tax', max: 1, name: 'the spice duty',
      yield: function () { return 2; },
      keep: function (Q, lv) { Q.corruption += 0.75 * lv; if (Q.corruption > 65) Q.grand_plan += 0.25; },
      up: function (Q) { Q.corruption += 0.5; SW.react(Q, 'The spice trade pays its duty, and buys a few officials along the way.'); },
      cut: function (Q) { SW.react(Q, 'The spice duty ends, and the Kessel trade keeps its money.'); }}
  };
  SW.EM_BLOCS.forEach(function (b) {
    SW.BUDGET_LINES['em_' + b] = {kind: 'spend', em: b, max: 1, name: SW.EARMARKS[b],
      cost: function () { return 0.5; },
      year: function (Q, lv) { Q.corruption += 0.2 * lv; },
      up: function (Q) { Q[b + '_relation'] += 3; SW.react(Q, 'The ' + SW.name(Q, b) + ' have their project: ' + SW.EARMARKS[b] + '.'); },
      cut: function (Q, m) { Q[b + '_relation'] -= 4 * m; SW.react(Q, 'The ' + SW.name(Q, b) + ' lose their project, ' + SW.EARMARKS[b] + ', and take it badly.'); }};
  });
  SW.BUDGET_MEASURES = {
    bonds: {name: 'war bonds', ok: function (Q) { return !!Q.war; },
      yield: function (Q) { var y = 1 + Q.faith / 25; return Q.faith >= 45 ? y : y / 2; },
      apply: function (Q, fat, n) {
        if (Q.faith < 45) { Q.faith -= 1; SW.react(Q, 'Too few citizens have faith in the Republic to buy its bonds. The drive is undersubscribed, and the failure is public.'); }
        else { Q.war_weariness -= 1; SW.react(Q, 'Citizens buy war bonds' + times(n) + '.'); }
        if (n >= 3) { Q.war_weariness += 1; SW.react(Q, 'Each year the bond drives feel more like a tax.'); }
      }},
    print: {name: 'debasing the Republic credit', ok: function () { return true; },
      yield: function () { return 4; },
      apply: function (Q, fat, n) {
        Q.inflation = (Q.inflation || 0) + 15 * fat; Q.patrons_goodwill -= 10;
        SW.react(Q, 'The Treasury prints credits' + times(n) + ': prices rise across the Republic, and Core savers are furious.');
      }}
  };
  SW.lineCost = function (Q, id, lv) {
    if (!lv) return 0;
    if (id === 'repay') return Math.min(1.5 * lv, Math.max(0, Q.debt || 0));
    return lv * SW.BUDGET_LINES[id].cost(Q);
  };
  SW.lineOn = function (Q, id) { return (Q['bl_' + id] || 0) >= 1; };
  // the lowest level a law allows a line to fall to
  SW.mcaStands = function (Q) { return Q.mca_result === 'passed' || Q.mca_result === 'oversight'; };
  SW.lineFloor = function (Q, id) { return ((id === 'relief' && Q.rim_relief_act) || (id === 'defence' && SW.mcaStands(Q))) ? 1 : 0; };
  // a shortfall the Banking Clan lends; once the Chancellery controls the banks, the Chancellor's hold grows with every loan
  SW.borrow = function (Q) {
    if (!(Q.treasury < 0)) return;
    var amt = -Q.treasury;
    Q.debt += amt; Q.treasury = 0;
    if (Q.banks_seized && !Q.rc_chancellor) Q.grand_plan += 0.05 * amt;
  };
  // what the budget screens say about the Banking Clan, the Military Creation Act and waste
  SW.budgetNotes = function (Q) {
    var n = [], w = Math.round(100 * (1 - SW.budgetEff(Q)));
    if (w >= 5) n.push('Corruption wastes about ' + w + '% of what the Republic spends on its programmes' +
      (Q.war && Q.profiteering_unchecked ? ', and much of it goes to Kuat Drive Yards and Rothana Heavy Engineering on contracts nobody has investigated' : '') + '.');
    if (SW.mcaStands(Q)) n.push('The Military Creation Act keeps defence funded' + (Q.army_oversight ? ', and the Senate oversees the army it pays for.' : '.'));
    if (Q.banking_dereg) n.push('Since the banks were deregulated, the Banking Clan lends the Republic whatever it asks, at a lower rate.');
    if (Q.banks_seized && !Q.rc_chancellor) n.push('The Republic now borrows from a Banking Clan that answers to the Chancellery.');
    return n.join(' ');
  };
  // a committee card or an event that moves a standing line: the new level stands, and the rest of the year's money is paid now.
  // quiet: no backlash from the cut (the event has its own)
  SW.budgetCard = function (Q, tok, quiet) {
    var id = tok.slice(0, -1), up = tok.charAt(tok.length - 1) === '+', L = SW.BUDGET_LINES[id], lv = Q['bl_' + id] || 0;
    if (!L || (up ? lv >= L.max : lv <= SW.lineFloor(Q, id))) return 0;
    var frac = SW.clamp(13 - (Q.month || 1), 0, 12) / 12, c = L.kind === 'spend' ? SW.lineCost(Q, id, 1) : -L.yield(Q);
    Q['bl_' + id] = lv + (up ? 1 : -1);
    if (up) Q['blr_' + id] = (Q['blr_' + id] || 0) + 1;
    Q.treasury += SW.round1((up ? -c : c) * frac);
    if (!up && !quiet) L.cut(Q, L.kind === 'spend' ? SW.cutWeight(Q, id) : 1, 1);
    if (Q['bl_' + id] === 0) Q['bly_' + id] = 0;
    Q.trade_tax = Q.bl_tariffs >= 1 ? 1 : 0;
    return 1;
  };
  // the debt crisis's austerity: relief and the subsidies each fall a level, and stay there
  SW.austerity = function (Q) {
    var cut = [];
    if (SW.budgetCard(Q, 'relief-', 1)) cut.push('Rim relief');
    if (SW.budgetCard(Q, 'subsidies-', 1)) cut.push('subsidies');
    Q.aus_cuts = cut.length; Q.aus_cut_text = cut.length ? 'less for ' + cut.join(' and for ') : '';
  };
  SW.reliefOn = function (Q) { return !!(Q.bl_relief >= 1 || Q.rim_relief_act); };
  SW.budgetShape = function (Q) { return SW.BL_PROG.concat(SW.BL_TAX).map(function (id) { return id.charAt(0) + (Q['bl_' + id] || 0); }).join(''); };
  SW.pendList = function (s) { return String(s || '').split(',').filter(function (x) { return !!x; }); };
  // the standing levels after a list of changes: 'relief+' or 'levy-' moves a line one level; 'm:bonds' is a one-off measure
  SW.budgetPlan = function (Q, pend) {
    var p = {lv: {}, m: [], ch: SW.pendList(pend), up: [], down: []};
    for (var i = 0; i < SW.BL_IDS.length; i++) p.lv[SW.BL_IDS[i]] = Q['bl_' + SW.BL_IDS[i]] || 0;
    for (var j = 0; j < p.ch.length; j++) {
      var c = p.ch[j];
      if (c.indexOf('m:') === 0) { p.m.push(c.slice(2)); continue; }
      var id = c.slice(0, -1), up = c.charAt(c.length - 1) === '+', L = SW.BUDGET_LINES[id];
      if (!L) continue;
      p.lv[id] = SW.clamp(p.lv[id] + (up ? 1 : -1), 0, L.max);
      (up ? p.up : p.down).push(id);
    }
    return p;
  };
  // next year's money under a plan. net counts the war's running cost, which the treasury pays turn by turn;
  // money is what the budget itself pays in or out when it is enacted.
  SW.budgetForecast = function (Q, plan) {
    plan = plan || SW.budgetPlan(Q, '');
    var f = {income: SW.baseIncome(Q), taxes: 0, oneoff: 0, spend: 0, upkeep: SW.upkeep(Q), interest: SW.interestDue(Q), war: 0};
    for (var i = 0; i < SW.BL_TAX.length; i++) { var t = SW.BL_TAX[i]; if (plan.lv[t]) f.taxes += plan.lv[t] * SW.BUDGET_LINES[t].yield(Q); }
    for (var j = 0; j < SW.BL_SPEND.length; j++) f.spend += SW.lineCost(Q, SW.BL_SPEND[j], plan.lv[SW.BL_SPEND[j]]);
    for (var k = 0; k < plan.m.length; k++) f.oneoff += SW.BUDGET_MEASURES[plan.m[k]].yield(Q);
    if (Q.war) f.war = 4 * (1 + (Q.clones || 0) * 0.08);
    f.money = SW.round1(f.income + f.taxes + f.oneoff - f.spend - f.upkeep - f.interest);
    f.net = SW.round1(f.money - f.war);
    return f;
  };
  SW.forecastText = function (f) {
    return f.net >= 0.3 ? 'a surplus of ' + SW.round1(f.net) : (f.net > -0.3 ? 'books that roughly balance' : 'a deficit of ' + SW.round1(-f.net));
  };
  SW.LEVEL_WORDS = {spend: ['none', 'modest', 'generous'], tax: ['none', 'low', 'high']};
  // the standing budget as a list, for the budget screens and the Economy tab
  SW.budgetLinesHtml = function (Q, plan) {
    plan = plan || SW.budgetPlan(Q, '');
    var f = SW.budgetForecast(Q, plan), out = [], rows = [];
    var row = function (id) {
      var L = SW.BUDGET_LINES[id], lv = plan.lv[id], was = Q['bl_' + id] || 0, yrs = Q['bly_' + id] || 0;
      if (!lv && !was) return;
      var amt = L.kind === 'spend' ? SW.round1(SW.lineCost(Q, id, lv)) : SW.round1(lv * L.yield(Q));
      var nm = id === 'defence' && (Q.clones || 0) > 0 ? (Q.army_oversight ? 'defence and the Senate\'s army' : 'defence and the Grand Army') : L.name;
      var s = L.em ? '<b>' + SW.cap(L.name) + '</b>, for the ' + SW.name(Q, L.em) + (lv ? ' (costs ' + amt + ' a year)' : '') :
        '<b>' + SW.cap(nm) + '</b>: ' + SW.LEVEL_WORDS[L.kind][lv] + (lv ? ' (' + (L.kind === 'spend' ? 'costs ' : 'raises ') + amt + ' a year' + (yrs >= 2 && was ? ', ' + yrs + ' years running' : '') + ')' : '');
      if (lv !== was) s += ' <span class="warn">' + (lv > was ? 'raised' : 'cut') + '</span>';
      rows.push(s);
    };
    for (var i = 0; i < SW.BL_PROG.length; i++) row(SW.BL_PROG[i]);
    for (var j = 0; j < SW.BL_TAX.length; j++) row(SW.BL_TAX[j]);
    for (var k = 0; k < SW.BL_EM.length; k++) row(SW.BL_EM[k]);
    out.push('<ul class="reactions"><li>' + (rows.length ? rows.join('</li><li>') : 'No programmes and no new taxes.') + '</li></ul>');
    out.push('<p class="sb-note">Trade and the old taxes bring in ' + SW.round1(f.income) + '. Running the Republic and its forces costs ' + f.upkeep + ', and the interest comes to ' + f.interest + '.' +
      (f.war ? ' The war' + ((Q.clones || 0) > 0 ? ' and the Grand Army' : '') + ' cost about ' + SW.round1(f.war) + ' more over the year, paid month by month.' : '') + '</p>');
    return out.join('');
  };

  // ---------------------------------------------------- the guilds' patience: the Trade Federation's playbook
  SW.GUILD_STEPS = [50, 35, 20, 10, 5];
  SW.GUILD_LOBBY_LEAN = {guild: 0.1, ind: 0.05, mod: 0.03};
  SW.GUILD_STEP_NAMES = ['lobbying against our bills', 'a shipping slowdown', 'a credit strike', 'a blockade', 'defection to the Separatists'];
  SW.guildPatience = function (Q, delta, why) {
    var p = Q.guild_patience === undefined ? 60 : Q.guild_patience;
    Q.guild_patience = SW.clamp(p + delta, 0, 100);
    if (delta < 0) { Q.guild_hurt_turn = Q.time; if (why) Q.guild_patience_why = why; }
  };
  // Cutting regulation: the guilds are delighted, the Rim pays, and grateful donors open their purses.
  // Three rounds of it and the guilds' security forces will answer the Caucus in the Last Days.
  SW.cutRegulation = function (Q) {
    Q.treasury -= 1;
    Q.outer_rc -= 1; Q.midrim_rc -= 1; Q.rim_relation -= 4;
    Q.guild_relation += 10; SW.guildPatience(Q, 15);
    Q.trade = (Q.trade || 60) + 6;
    Q.dereg_count = (Q.dereg_count || 0) + 1;
    Q.corp_donors_ready = 1;
    if (Q.dereg_count >= 3) Q.corporate_security = 1;
    SW.computeSupport(Q);
  };
  SW.guildTick = function (Q, f) {
    // with the Trade Federation broken up, the guilds can no longer threaten the Republic: no escalation, no embargo, no lobby
    if (Q.tf_broken_up) { Q.guild_step_ready = 0; Q.guild_lobby = 0; Q.guild_embargo = 0; return; }
    var p = Q.guild_patience;
    // patience returns when the pressure stops; a pleased guild slowly forgets its gratitude
    if (Q.guild_hurt_turn !== Q.time) {
      if (p < 60) Q.guild_patience = Math.min(60, p + 2.5 * f * (SW.guildWing(Q) === 'confederates' ? 0.5 : 1));
      else if (p > 60) Q.guild_patience = Math.max(60, p - 1 * f);
    }
    p = Q.guild_patience;
    for (var i = 0; i < SW.GUILD_STEPS.length; i++) if (p > SW.GUILD_STEPS[i] + 15) Q['guild_step_' + (i + 1)] = 0;
    if (p > 65) Q.guild_lobby_halved = 0;
    Q.guild_lobby = p < 50 ? (Q.guild_lobby_halved ? 0.5 : 1) : 0;
    if (!Q.guild_step_ready && SW.guildEscalates(Q)) {
      for (var j = 0; j < SW.GUILD_STEPS.length; j++) {
        if (p < SW.GUILD_STEPS[j] && !Q['guild_step_' + (j + 1)]) { Q.guild_step_ready = j + 1; break; }
      }
    }
    // guild-funded HoloNet campaigns against the Caucus
    if (p < 35) {
      for (var k = 0; k < SW.REGIONS.length; k++) {
        var r = SW.REGIONS[k];
        Q[r + '_rc'] -= 0.15 * f * ((r === 'core' || r === 'corporate') ? 2 : 1);
      }
    }
  };
  SW.guildStepOpen = function (Q) {
    var s = Q.guild_step_ready;
    Q.guild_step_ready = 0; Q['guild_step_' + s] = 1; Q.gs_step = s;
    Q.guild_steps_total = (Q.guild_steps_total || 0) + 1;
    Q['guild_step_count_' + s] = (Q['guild_step_count_' + s] || 0) + 1;
    Q.gs_leader = Q.guild_leader || 'the guilds';
    Q.gs_why = Q.guild_patience_why || 'the Caucus\'s policies';
    Q.gs_world = 'Rodia';
    Q.gs_heading = ['The Lobbyists Arrive', 'The Freighters Stop', 'A Credit Strike', 'The Blockade of Rodia', 'The Guilds Go Over'][s - 1];
    if (s === 2) { Q.trade -= 10; Q.rim_hardship += 2; }
    if (s === 3) { Q.guild_embargo += 3; Q.embargo_timer = 0; }
    if (s === 4) { Q.fear += 3; Q.trade -= 8; Q.rim_hardship += 3; Q.midrim_rc -= 1.5; Q.guild_blockades = (Q.guild_blockades || 0) + 1; }
    if (s === 5) {
      Q.guild_defections = (Q.guild_defections || 0) + 1;
      if (Q.dooku_movement) { Q.corporate_sep += 15; if (Q.war || Q.dooku_movement) Q.droid_armies += 1; Q.gs_open = 1; Q.gs_split = SW.guildsDefect(Q) > 0 ? 1 : 0; }
      else { Q.grand_plan += 2; Q.corporate_sep += 10; Q.gs_open = 0; }
    }
  };
  SW.guildPatienceLabel = function (p) {
    return p >= 75 ? '<span class="good">generous</span>' : (p >= 50 ? 'patient' : (p >= 35 ? '<span class="warn">wearing thin</span>' : (p >= 20 ? '<b class="bad">exhausted</b>' : (p >= 10 ? '<b class="bad">hostile</b>' : '<b class="bad">at war with us</b>'))));
  };
  SW.guildNextStep = function (Q) {
    for (var k = 0; k < SW.GUILD_STEPS.length; k++) if (Q.guild_patience < SW.GUILD_STEPS[k] && !Q['guild_step_' + (k + 1)]) return 'Coming: ' + SW.GUILD_STEP_NAMES[k] + '.';
    for (var i = 0; i < SW.GUILD_STEPS.length; i++) if (Q.guild_patience >= SW.GUILD_STEPS[i]) return 'Next, below ' + SW.GUILD_STEPS[i] + ': ' + SW.GUILD_STEP_NAMES[i] + '.';
    return 'They have nothing left to try but the Separatists.';
  };

  // ---------------------------------------------------- the budget must pass the Senate
  // how each bloc feels about raising a line (cutting one reverses it; half as strongly for taxes, which nobody loves)
  SW.BUDGET_LEANS = {
    line: {tariffs: {guild: -0.5, ind: -0.1, rim: 0.1, rfc: 0.1}, levy: {mod: -0.45, ind: -0.1}, spice: {ind: -0.05},
      relief: {rim: 0.3, rfc: 0.3, mod: -0.1}, defence: {sec: 0.3, ind: -0.05}, subsidies: {mod: 0.15, guild: 0.25, rim: -0.15, rfc: -0.15},
      repay: {mod: 0.1, guild: 0.1}},
    m: {print: {mod: -0.2, guild: -0.15}, bonds: {sec: 0.1}}
  };
  SW.EM_BLOCS.forEach(function (b) { var o = {}; o[b] = 0.25; SW.BUDGET_LEANS.line['em_' + b] = o; });
  // partners' demands: while we govern, each bloc in the government insists on one thing in our budgets
  var dem = function (ok, want, bad) { return {ok: !!ok, want: want, bad: bad}; };
  SW.BUDGET_DEMANDS = {
    rim: function (Q, p) { return dem(p.lv.relief >= 1, 'relief for the Rim kept', 'no relief for the Rim'); },
    rfc: function (Q, p) { return dem(p.lv.relief >= 1, 'relief for the Rim kept', 'no relief for the Rim'); },
    sec: function (Q, p) { return Q.war ? dem(p.lv.defence >= 2, 'generous spending on defence while the war lasts', 'too little for defence') : dem(p.lv.defence >= 1, 'money for defence kept', 'no money for defence'); },
    mod: function (Q, p) { return dem(!p.lv.levy, 'no levy on the Core', 'the Core levy'); },
    guild: function (Q, p) { return dem(!p.lv.tariffs, 'no tariffs on the trade routes', 'the tariffs'); },
    ind: function (Q, p) { return dem(!p.up.some(function (id) { return SW.BUDGET_LINES[id].kind === 'tax'; }), 'no new taxes', 'a new tax'); },
    pal: function (Q, p) { return Q.war ? dem(p.lv.defence >= 1, 'money for defence kept', 'no money for defence') : dem(p.lv.subsidies >= 1, 'subsidies for the Core kept', 'no subsidies for the Core'); }
  };
  SW.budgetPartners = function (Q) {
    if (!Q.rc_in_govt) return [];
    return (Q.govt_blocs || []).filter(function (b) { return SW.BUDGET_DEMANDS[b] && (Q.parties || []).indexOf(b) >= 0; });
  };
  SW.demandSpeaker = function (Q, b) { return Q[b + '_leader'] ? Q[b + '_leader'] + ' of the ' + SW.name(Q, b) : 'The ' + SW.name(Q, b); };
  // the partners whose demand a plan breaks
  SW.demandsBroken = function (Q, plan) {
    return SW.budgetPartners(Q).filter(function (b) { return !SW.BUDGET_DEMANDS[b](Q, plan).ok; });
  };
  SW.demandsText = function (Q, plan, what) {
    return SW.budgetPartners(Q).map(function (b) {
      var d = SW.BUDGET_DEMANDS[b](Q, plan);
      return SW.demandSpeaker(Q, b) + ' wants ' + d.want + (d.ok ? '.' : '. <span class="warn">' + (what || 'This draft') + ' breaks it.</span>');
    }).join(' ');
  };
  // what a plan breaks: our pledges, and our partners' demands
  SW.budgetBreaks = function (Q, plan) {
    var t = SW.pledgesBrokenBy(Q, plan), br = SW.demandsBroken(Q, plan);
    if (br.length) t += (t ? ' ' : '') + 'Breaks the demand of ' + br.map(function (b) { return SW.demandSpeaker(Q, b).replace(/^The /, 'the '); }).join(' and of ') + '.';
    return t;
  };
  // what a budget's changes mean to the wings that resent them (for radicalism; the budget's odds have their own leans)
  SW.BUDGET_TOPICS = {tariffs: 'trade_tax', levy: 'core_tax', relief: 'rim', defence: 'army', subsidies: '-regulate'};
  SW.budgetTopics = function (plan) {
    var t = [];
    for (var i = 0; i < plan.up.length; i++) if (SW.BUDGET_TOPICS[plan.up[i]]) t.push(SW.BUDGET_TOPICS[plan.up[i]]);
    for (var j = 0; j < plan.down.length; j++) {
      var d = SW.BUDGET_TOPICS[plan.down[j]];
      if (d) t.push(d.charAt(0) === '-' ? d.slice(1) : '-' + d);
    }
    return t;
  };
  // the change a bloc likes least, as a phrase for the vote's line-up
  SW.changeName = function (c) {
    if (c.indexOf('m:') === 0) return SW.BUDGET_MEASURES[c.slice(2)].name;
    var id = c.slice(0, -1), up = c.charAt(c.length - 1) === '+', L = SW.BUDGET_LINES[id];
    if (!L) return '';
    if (L.em) return up ? L.name : 'cancelling ' + L.name;
    if (L.kind === 'tax') return (up ? 'a higher ' : 'a lower ') + (id === 'levy' ? 'Core levy' : (id === 'spice' ? 'spice duty' : 'tariff'));
    return (up ? 'more for ' : 'cuts to ') + L.name;
  };
  SW.budgetChangeText = function (plan) {
    if (!plan.ch.length) return 'last year\'s budget again';
    return plan.ch.map(SW.changeName).join(' and ');
  };
  SW.budgetStance = function (Q, plan, emerg) {
    var st = {}, why = {}, f = SW.budgetForecast(Q, plan);
    for (var i = 0; i < Q.parties.length; i++) {
      var b = Q.parties[i];
      if (b === 'rc') continue;
      var p = 0.5 + ((Q.govt_blocs || []).indexOf(b) >= 0 ? 0.25 : -0.1), worst = 0, wn = '';
      for (var c = 0; c < plan.ch.length; c++) {
        var ch = plan.ch[c], l = 0;
        if (ch.indexOf('m:') === 0) l = (SW.BUDGET_LEANS.m[ch.slice(2)] || {})[b] || 0;
        else {
          var id = ch.slice(0, -1), up = ch.charAt(ch.length - 1) === '+', L = SW.BUDGET_LINES[id];
          l = ((SW.BUDGET_LEANS.line[id] || {})[b] || 0) * (up ? 1 : (L && L.kind === 'tax' ? -0.5 : -1));
        }
        p += l;
        if (l < worst) { worst = l; wn = SW.changeName(ch); }
      }
      // a partner whose demand the budget breaks
      if (SW.budgetPartners(Q).indexOf(b) >= 0) {
        var dd = SW.BUDGET_DEMANDS[b](Q, plan);
        if (!dd.ok) { p -= 0.3; if (worst > -0.3) { worst = -0.3; wn = dd.bad; } }
      }
      // the Core's sound-money blocs dislike a budget that leaves the Republic deep in deficit
      if (f.net <= -2 && (b === 'mod' || b === 'ind')) { p -= b === 'mod' ? 0.1 : 0.05; if (worst > -0.1) { worst = -0.1; wn = 'the deficit'; } }
      // a second budget in a year: the Senate resents being asked twice
      if (emerg) p -= 0.12;
      if (SW.CONTEST_BLOCS.indexOf(b) >= 0 && Q[b + '_leader_id']) p += 0.03 * SW.leaderMood(Q, b).score;
      // Bana Breemu chairs the appropriations committee with the Moderates' blessing: the Core's blocs back budgets more readily
      if (Q.ls_breemu_approp && (b === 'mod' || b === 'guild')) p += 0.08;
      // Chancellor Breemu settled the budget with our partners before it was tabled
      if (Q.ab_breemu_budget && (Q.govt_blocs || []).indexOf(b) >= 0) p += 0.12;
      if (b === 'cis') p = 0;
      st[b] = SW.clamp(p, 0, 1);
      why[b] = worst <= -0.1 ? wn : '';
    }
    Q._budget_why = why;
    return st;
  };
  // put a budget to the Senate. A defeated budget leaves last year's standing budget in place.
  SW.budgetPropose = function (Q, pend, rcYes, writer, emerg) {
    Q._reactions = [];
    Q._owns = (writer || rcYes) ? 1 : 0;
    var plan = SW.budgetPlan(Q, pend), st = SW.budgetStance(Q, plan, emerg), why = Q._budget_why, f0 = emerg ? SW.budgetForecast(Q) : null;
    Q.bd_vote = SW.vote(Q, st, rcYes);
    var bt = SW.budgetTopics(plan);
    // a budget that passes is the whole government's: its partners own its taxes and spending, whatever their senators voted
    if (bt.length) for (var bb in SW._lastP) {
      var bp = SW._lastP[bb], gv = Q.bd_vote >= 50 && (Q.govt_blocs || []).indexOf(bb) >= 0;
      if (bb !== 'rc' && (bp >= 0.5 || gv)) SW.radicalise(Q, bb, bt, Math.max(gv ? 0.6 : 0, 0.3 + 1.4 * (bp - 0.5)));
    }
    Q.vote_html = SW.voteBanner((emerg ? 'The emergency budget: ' : 'The budget: ') + SW.budgetChangeText(plan), Q.bd_vote);
    // how the blocs lined up, and coalition partners' red lines
    var lines = [];
    for (var b in st) {
      if (b === 'cis') continue;
      var word = st[b] >= 0.65 ? 'for' : (st[b] <= 0.35 ? 'against' : 'split');
      lines.push(SW.name(Q, b) + ' ' + word + (word === 'against' && why[b] ? ' (' + why[b] + ')' : ''));
    }
    // a draft of ours that breaks a partner's demand strains the coalition, whatever the vote
    if ((writer || Q.bd_amend) && rcYes) {
      var brk = SW.demandsBroken(Q, plan);
      for (var di = 0; di < brk.length; di++) {
        var db = brk[di];
        Q.coalition_dissent += 1; Q[db + '_relation'] -= 6;
        SW.react(Q, SW.demandSpeaker(Q, db) + ' wanted ' + SW.BUDGET_DEMANDS[db](Q, plan).want + '. The coalition strains.');
      }
    }
    Q.bd_stances = lines.join(' · ');
    Q.bd_failed = Q.bd_vote >= 50 ? 0 : 1;
    Q.bd_last_n = 0; Q.bd_last_cuts = '';
    if (!emerg) for (var mi = 0; mi < SW.BL_MEASURE_IDS.length; mi++) {
      var mk = SW.BL_MEASURE_IDS[mi];
      Q['rev_streak_' + mk] = (!Q.bd_failed && plan.m.indexOf(mk) >= 0) ? (Q['rev_streak_' + mk] || 0) + 1 : 0;
    }
    Q.bd_last_text = Q.bd_failed ? 'the budget was defeated, and last year\'s stayed in force' : 'the budget passed: ' + SW.budgetChangeText(plan);
    Q.bd_pass_text = SW.budgetChangeText(plan);
    var linesHtml = SW.budgetLinesHtml(Q, Q.bd_failed ? undefined : plan);
    if (!Q.bd_failed) {
      SW.budgetEnact(Q, plan, Q._owns, writer);
      if (emerg) { SW.budgetProrate(Q, plan, f0); if (Q.rc_chancellor) Q.bd_emerg_ok = (Q.bd_emerg_ok || 0) + 1; }
      Q.bd_last_n = plan.ch.length; Q.bd_last_cuts = plan.down.join(',');
      if (writer) Q.budget_defeats = 0;
    } else if (writer) {
      Q.budget_defeats = (Q.budget_defeats || 0) + 1; Q.budget_defeats_total = (Q.budget_defeats_total || 0) + 1;
      Q.faith -= 0.5;
      if (emerg) Q.rc_momentum = (Q.rc_momentum || 0) - 0.5;
      if (Q.rc_in_govt) Q.coalition_dissent += 1.5;
      SW.react(Q, 'Our budget is defeated. Last year\'s budget stays in force, and the Senate wonders whether the Caucus can govern.');
      if (Q.budget_defeats >= 2 && Q.rc_chancellor && !Q.constructive_vonc && !Q.election_due) {
        Q.election_due = 1; Q.govt_fell_now = 1; Q.fall_reason = 'budget'; Q.budget_falls = (Q.budget_falls || 0) + 1;
        SW.walkout(Q, 24);
        SW.react(Q, 'A second defeated budget in a row: the government of Chancellor ' + Q.chancellor + ' falls.');
      } else if (Q.budget_defeats >= 2 && Q.rc_chancellor && Q.constructive_vonc) {
        SW.react(Q, 'A second defeat in a row, but the constructive no-confidence rule keeps our Chancellor in office.');
      }
    } else SW.react(Q, 'The government\'s budget is defeated, and last year\'s budget stays in force.');
    if (!emerg) SW.budgetYear(Q);
    else if (Q.bd_failed) Q.bd_summary = 'Nothing changes before the next budget';
    Q.bd_reactions = Q._reactions.length ? '<ul class="reactions"><li>' + Q._reactions.join('</li><li>') + '</li></ul>' : ' ';
    Q._reactions = [];
    Q.ab_breemu_budget = 0;
    Q.bd_pend = ''; Q.bd_changes = 0; Q.bd_amend = 0; Q.bd_base = ''; Q.bd_first = 0;
    Q.bd_lines_html = linesHtml;
  };
  // a passed budget's changes: the new levels, the one-off reactions to each, and what the Caucus owns
  SW.budgetEnact = function (Q, plan, own, writer) {
    for (var i = 0; i < plan.ch.length; i++) {
      var c = plan.ch[i];
      if (c.indexOf('m:') === 0) {
        var mk = c.slice(2), M = SW.BUDGET_MEASURES[mk], n = Q['rev_streak_' + mk] || 1;
        Q.treasury += M.yield(Q); M.apply(Q, SW.fatigue(Q, mk), n);
        continue;
      }
      var id = c.slice(0, -1), up = c.charAt(c.length - 1) === '+', L = SW.BUDGET_LINES[id], k = 'bl_' + id;
      if (!L) continue;
      if (up) {
        Q[k] = Math.min(L.max, (Q[k] || 0) + 1);
        Q['blr_' + id] = (Q['blr_' + id] || 0) + 1;
        L.up(Q, own);
        // a budget the Caucus wrote that funds what a bloc wants earns its gratitude
        if (writer && L.kind === 'spend') {
          if (id === 'relief') SW.deliver(Q, Q.parties.indexOf('rim') >= 0 ? 'rim' : 'rfc', 10, 'relief for the Rim');
          if (id === 'defence') { SW.deliver(Q, 'sec', 10, 'money for the fleet'); Q.mil_invest = (Q.mil_invest || 0) + 1; Q.rad_hawk = Math.max(0, (Q.rad_hawk || 0) - 4); }
          if (id === 'subsidies') { SW.deliver(Q, 'guild', 8, 'subsidies for trade'); SW.deliver(Q, 'mod', 5, 'subsidies for the Core'); }
          if (id === 'repay') { SW.deliver(Q, 'mod', 6, 'a sound treasury'); SW.deliver(Q, 'ind', 4, 'a sound treasury'); }
        }
      } else {
        var m = L.kind === 'spend' ? SW.cutWeight(Q, id) : 1;
        Q[k] = Math.max(0, (Q[k] || 0) - 1);
        L.cut(Q, m, own);
      }
    }
    Q.trade_tax = Q.bl_tariffs >= 1 ? 1 : 0;
    if (own) { SW.checkBudgetPledges(Q, plan); SW.budgetGrievances(Q, plan); }
  };
  SW.budgetOutlook = function (Q, plan, emerg) {
    var st = SW.budgetStance(Q, plan, emerg), yes = 0, tot = 0;
    for (var b in st) { var s = SW.seats(Q, [b]); yes += s * st[b]; tot += s; }
    var rcs = SW.seats(Q, ['rc']);
    return SW.round1(100 * (yes + rcs) / (tot + rcs));
  };

  // ---------------------------------------------------- money is politics
  SW.patronsLabel = function (g) { return g >= 70 ? '<span class="good">generous</span>' : (g >= 45 ? 'steady' : (g >= 25 ? '<span class="warn">resentful</span>' : '<b class="bad">in revolt</b>')); };
  SW.inflationLabel = function (v) { return v < 15 ? 'stable' : (v < 30 ? 'rising' : (v < 50 ? '<span class="warn">high</span>' : '<b class="bad">ruinous</b>')); };
  // the guilds and the Banking Clan bankroll the candidates they like
  // ---------------------------------------------------- campaigning: a message, in a region, at a moment
  SW.CAMPAIGN_MESSAGES = {
    clean: {name: 'clean government', mult: function (Q, r) {
      var m = SW.clamp(1 + (Q.corruption - 55) / 30, 0.4, 1.8) * ((r === 'core' || r === 'colonies') ? 1.2 : 0.8);
      if (Q.scandal_ours_until > Q.date) m *= 0.4;
      return m; }},
    relief: {name: 'Rim relief', mult: function (Q, r) {
      if (r !== 'midrim' && r !== 'outer') return 0.5;
      var m = SW.clamp(0.6 + (Q.rim_hardship - 30) / 25, 0.4, 2);
      if (!(Q.rim_relief >= 1 || SW.reliefOn(Q) || Q.rim_enfranchised)) m *= 0.6;
      return m; }},
    security: {name: 'security', mult: function (Q, r) {
      return SW.clamp(0.6 + (Q.fear - 25) / 30, 0.4, 1.8) * (r === 'colonies' ? 1.2 : (r === 'outer' ? 0.7 : 1)); }},
    peace: {name: 'peace', mult: function (Q) {
      if (Q.fear > 55) return -(Q.fear - 55) / 10;
      return SW.clamp(0.6 + (Q.war_weariness || 0) / 50 + (Q.peace_talks || 0) * 0.1, 0.4, 1.8); }},
    republic: {name: 'the Republic', mult: function () { return 0.9; }}
  };
  SW.campaignWord = function (m) { return m < 0 ? 'may backfire' : (m >= 1.4 ? 'strong' : (m >= 0.9 ? 'solid' : (m >= 0.55 ? 'weak' : 'poor'))); };
  SW.campaignPreview = function (Q) {
    for (var k in SW.CAMPAIGN_MESSAGES) Q['cm_word_' + k] = SW.campaignWord(SW.CAMPAIGN_MESSAGES[k].mult(Q, Q.cm_region));
  };
  // A campaign moves a region at once and leaves a presence that holds the gain for years.
  // Each campaign in the same region adds less presence than the last.
  SW.addPresence = function (Q, r, amount) {
    var k = 'cm_presence_' + r, p = Q[k] || 0;
    if (amount >= 0) p += amount * Math.max(0.25, 1 - p / SW.PRESENCE_CAP);
    else p += amount;
    Q[k] = SW.clamp(p, 0, SW.PRESENCE_CAP);
  };
  SW.campaignRun = function (Q, msg) {
    var M = SW.CAMPAIGN_MESSAGES[msg], r = Q.cm_region;
    var m = M.mult(Q, r), eff = SW.CAMPAIGN_SIZE * SW.unity(Q) * m;
    Q[r + '_rc'] += eff;
    SW.addPresence(Q, r, eff);
    if (msg === 'security') Q.rad_pacifist += 2;
    if (msg === 'peace') Q.rad_hawk += 2;
    if (msg === 'relief' && (r === 'core' || r === 'colonies')) Q.mod_relation -= 1;
    Q.cm_effect = SW.round1(eff); Q.cm_backfired = eff < 0 ? 1 : 0; Q.cm_word = SW.campaignWord(m); Q.cm_msg_name = M.name;
    Q.cm_region_name = SW.REGION_NAMES[r];
    if (m >= 1.4) SW.momentum(Q, 0.3, 'a strong campaign in the ' + Q.cm_region_name);
    if (eff < 0) SW.momentum(Q, -0.5, 'a campaign that backfired');
    Q.campaigns_run = (Q.campaigns_run || 0) + 1;
  };

  // ---------------------------------------------------- campaign violence, and who protects the Caucus
  SW.disruptorName = function (Q, r) {
    if (Q.war && r === 'outer' && (Q.mandalore_pressed || Q.date >= 150) && SW.rnd() < 0.3) return 'Death Watch commandos';
    if (Q.guild_patience < 35) return 'thugs hired by the guilds';
    if (Q.war) return 'bounty hunters';
    if (Q.dooku_movement) return 'Separatist agitators';
    return 'Nebula Front militants';
  };
  // will this rally be attacked? (sets the disruptor, their strength, and our local security in that region)
  SW.rallyRisk = function (Q, region, extra) {
    Q.cm_disrupted = 0; Q.cm_protect_won = 0; Q.cm_force_note = 0;
    var risk = 0.06 + Q.fear * 0.002 + (Q.dooku_movement ? 0.08 : 0) + (Q.guild_patience < 35 ? 0.1 : 0) + (Q.war ? 0.06 : 0) + (Q.date < 30 ? 0.05 : 0) + (extra || 0);
    if (region === 'core') risk -= 0.1 * ((Q.csf_loyalty >= 0 ? Q.csf_loyalty : 0.5) - 0.5);
    if (SW.rnd() >= SW.clamp(risk, 0, 0.5)) return 0;
    Q.cm_disrupted = 1; Q.disruptions = (Q.disruptions || 0) + 1;
    Q.cm_region = region; Q.cm_region_name = SW.REGION_NAMES[region];
    Q.cm_disruptor = SW.disruptorName(Q, region);
    Q.cm_threat = SW.round1(1.5 + Q.fear / 30 + (Q.dooku_movement ? 0.5 : 0) + (Q.war ? 1 : 0) + SW.rnd() * 1.5);
    Q.cm_local = SW.round1((Q[region + '_rc_share'] || 10) / 6 + ((region === 'core' || region === 'colonies') ? 1 : 0) + (region === 'core' ? 3 * ((Q.csf_loyalty >= 0 ? Q.csf_loyalty : 0.5) - 0.5) : 0));
    Q.jf_txt = SW.round1(Q.judicial_forces || 0);
    return 1;
  };
  SW.rallyProtect = function (Q, how) {
    var str = 0;
    if (how === 'judicials') str = (Q.judicial_forces || 0);
    if (how === 'guard') str = 5;
    if (how === 'local') str = Q.cm_local;
    str *= 0.8 + SW.rnd() * 0.4;
    Q.cm_protect_won = (how !== 'cancel' && str >= Q.cm_threat) ? 1 : 0;
    if (how === 'judicials' || how === 'guard') {
      Q.force_uses = (Q.force_uses || 0) + 1;
      if (Q.force_uses >= 3) { Q.rad_pacifist += 3; Q.force_uses = 0; Q.cm_force_note = 1; } else Q.cm_force_note = 0;
    }
    if (how === 'cancel') { SW.momentum(Q, -0.2, 'a cancelled rally'); return 0; }
    if (Q.cm_protect_won) { Q.faith += 0.3; Q.fear -= 1; Q.protects_won = (Q.protects_won || 0) + 1; }
    else { Q[Q.cm_region + '_rc'] -= 1; Q.fear += 2; SW.momentum(Q, -0.5, 'a rally broken up by ' + Q.cm_disruptor); Q.protects_lost = (Q.protects_lost || 0) + 1; }
    return Q.cm_protect_won;
  };
  // the free, volunteer-run campaign in a random region
  SW.shoestring = function (Q) {
    var r = SW.REGIONS[Math.floor(SW.rnd() * SW.REGIONS.length)];
    var eff = SW.CAMPAIGN_SIZE * 0.3 * SW.unity(Q);
    Q[r + '_rc'] += eff;
    SW.addPresence(Q, r, eff / 2);
    Q.shoestring_region = SW.REGION_NAMES[r];
  };
  SW.campaignStart = function (Q, msg) {
    Q.cm_msg = msg;
    if (!SW.rallyRisk(Q, Q.cm_region)) SW.campaignRun(Q, msg);
  };
  SW.campaignProtect = function (Q, how) {
    if (SW.rallyProtect(Q, how)) SW.campaignRun(Q, Q.cm_msg);
  };

  // ---------------------------------------------------- world and sector elections
  // dates are months since the start (33 BBY); each contest is held once, if its premise still holds
  SW.WORLD_ELECTIONS = {
    malastare: {name: 'the Malastare sector elections', world: 'Malastare', region: 'midrim', from: 84, to: 104, adv: 'chuchi',
      ours: 'Caucus-backed reformers', theirs: function (Q) { return Q.dooku_movement ? 'Separatist radicals' : 'Ainlee Teem\'s populists'; },
      stakes: 'The mood of the Mid Rim, and how loudly it talks of leaving.', ok: function () { return 1; },
      win: function (Q) { Q.midrim_rc += 1.5; Q.midrim_sep -= 5; }, lose: function (Q) { Q.midrim_sep += 5; Q.midrim_rim = (Q.midrim_rim || 0) + 1; }},
    chandrila: {name: 'Chandrila\'s senatorial mandate', world: 'Chandrila', region: 'core', from: 72, to: 92, adv: 'mothma',
      ours: 'Mon Mothma', theirs: function () { return 'a Core Moderate backed by the shipping lines'; },
      stakes: 'Mon Mothma\'s seat. If she loses it, she is out of Caucus life for a year.', ok: function (Q) { return (Q.mothma_joined || Q.date >= 36) && !(Q.rc_chancellor && Q.rc_chancellor_id === 'mothma'); },
      win: function (Q) { Q.core_rc += 2; Q.rad_pacifist -= 3; }, lose: function (Q) { Q.mothma_out_until = Q.date + 12; if (Q.adv_mothma) Q.wv_lost_adv = 'Mon Mothma'; SW.leaderLeaves(Q, 'mothma', 1); Q.core_rc -= 1; }},
    naboo: {name: 'Naboo\'s royal election', world: 'Naboo', region: 'midrim', from: 96, to: 112, adv: 'amidala',
      ours: 'Queen Jamillia', theirs: function (Q) { return 'a loyalist of ' + ((Q && Q.pal_title) || 'Senator Palpatine'); },
      stakes: 'Palpatine\'s home world, and its delegations across the Chommell sector.', ok: function (Q) { return !Q.sidious_defeated && !Q.pal_disgraced; },
      win: function (Q) { Q.midrim_rc += 2; Q.midrim_pal *= 0.9; Q.pal_relation -= 5; }, lose: function (Q) { Q.midrim_pal += 1.5; Q.grand_plan += 1; }},
    corellia: {name: 'the Corellian Diet', world: 'Corellia', region: 'core', from: 100, to: 120, adv: 'bel_iblis',
      ours: 'Garm Bel Iblis\'s allies', theirs: function () { return 'hawks who want the Corellian fleet under the Navy\'s command'; },
      stakes: 'The Corellian fleet, which a friendly Diet would lend to the Republic\'s member forces.', ok: function (Q) { return Q.date >= 24; },
      win: function (Q) { Q.member_forces += 1; Q.core_rc += 1; },
      lose: function (Q) { if (!(Q.rc_chancellor && Q.rc_chancellor_id === 'bel_iblis')) { Q.bel_iblis_out_until = Q.date + 12; if (Q.adv_bel_iblis) Q.wv_lost_adv = 'Garm Bel Iblis'; SW.leaderLeaves(Q, 'bel_iblis', 1); } Q.core_sec += 1; }},
    rodia: {name: 'Rodia\'s senatorial election', world: 'Rodia', region: 'midrim', from: 118, to: 140, adv: 'farr',
      ours: 'Onaconda Farr', theirs: function () { return 'a guild-backed challenger'; },
      stakes: 'Farr\'s mandate, and the Rim\'s trust in the Caucus.', ok: function (Q) { return !Q.farr_dead && !(Q.rc_chancellor && Q.rc_chancellor_id === 'farr'); },
      win: function (Q) { Q.midrim_rc += 1.5; Q.rim_relation += 4; Q.rad_rimward -= 3; }, lose: function (Q) { Q.midrim_guild = (Q.midrim_guild || 0) + 1; Q.rad_rimward += 4; }},
    kuat: {name: 'the Kuat succession', world: 'Kuat', region: 'core', from: 132, to: 152, adv: '',
      ours: 'the reform-minded heirs of Kuat of Kuat', theirs: function () { return 'an ally of Wilhuff Tarkin'; },
      stakes: 'The greatest shipyards in the Republic, and whose advice the hawks take.', ok: function () { return 1; },
      win: function (Q) { Q.member_forces += 1; Q.sec_relation += 4; Q.core_rc += 1; }, lose: function (Q) { Q.grand_plan += 2; Q.core_sec += 1.5; }},
    ryloth: {name: 'the Ryloth assembly', world: 'Ryloth', region: 'outer', from: 130, to: 165, adv: 'chuchi',
      ours: 'Cham Syndulla\'s movement', theirs: function () { return 'Senator Orn Free Taa\'s machine'; },
      stakes: 'Whether the Twi\'leks trust the Republic enough to fight for it.', ok: function (Q) { return Q.war; },
      win: function (Q) { Q.outer_rc += 1.5; Q.free_ryloth = 1; Q.outer_sep -= 3; }, lose: function (Q) { Q.outer_sep += 3; Q.corruption += 1; }},
    mandalore: {name: 'the Mandalorian elections', world: 'Mandalore', region: 'outer', from: 140, to: 170, adv: '',
      ours: 'Duchess Satine\'s New Mandalorians', theirs: function () { return 'Death Watch sympathisers'; },
      stakes: 'Mandalore\'s neutrality, and the Council of Neutral Systems behind it.', ok: function (Q) { return Q.war; },
      win: function (Q) { Q.outer_sep -= 3; Q.satine_friend = 1; Q.war_weariness -= 2; }, lose: function (Q) { Q.mandalore_pressed = 1; Q.war_balance -= 0.5; Q.fear += 2; }}
  };
  SW.worldElectionCheck = function (Q) {
    if (Q.wv_ready || Q.world_election_timer > 0 || Q.finale || Q.game_ending || Q.time < 3 || Q.sidious_defeated) return;
    for (var id in SW.WORLD_ELECTIONS) {
      var W = SW.WORLD_ELECTIONS[id];
      if (Q['we_done_' + id] || Q.date < W.from || Q.date > W.to || !W.ok(Q)) continue;
      Q.wv_ready = 1; Q.wv_id = id; Q['we_done_' + id] = 1;
      return;
    }
  };
  SW.worldPoll = function (Q, region) {
    return SW.clamp(0.42 + ((Q[region + '_rc_share'] || 0) - 18) / 60 + SW.clamp(Q.rc_momentum || 0, -5, 5) * 0.04 + (Q.faith - 50) / 300, 0.15, 0.85);
  };
  SW.worldElectionOpen = function (Q) {
    var W = SW.WORLD_ELECTIONS[Q.wv_id];
    Q.wv_ready = 0; Q.world_election_timer = 3;
    Q.wv_name = W.name; Q.wv_world = W.world; Q.wv_region = W.region; Q.wv_region_name = SW.REGION_NAMES[W.region];
    Q.wv_ours = W.ours; Q.wv_theirs = W.theirs(Q); Q.wv_stakes = W.stakes; Q.wv_lost_adv = '';
    Q.wv_chance = SW.worldPoll(Q, W.region); Q.wv_boost = 0;
    if (Q.wv_id === 'naboo' && Q.naboo_aid) Q.wv_chance = SW.clamp(Q.wv_chance + 0.17, 0.05, 0.95);
    Q.wv_adv = W.adv && Q['adv_' + W.adv] ? W.adv : ''; Q.wv_adv_name = Q.wv_adv ? SW.ADVISOR_NAMES[Q.wv_adv] : '';
    Q.wv_has_adv = Q.wv_adv ? 1 : 0;
    Q.wv_poll = Math.round(50 + (Q.wv_chance - 0.5) * 30);
    Q.wv_heading = W.world + ' Goes to the Polls';
  };
  // how: 'hard' (2 capital), 'advisor', 'money', 'none'; 'hard' may be disrupted first
  SW.worldCampaign = function (Q, how) {
    if (how === 'hard') { Q.capital -= 2; Q.wv_boost += 0.15; }
    if (how === 'advisor') { Q.advisor_action_timer = 5; Q.wv_boost += Q.wv_has_adv ? 0.2 : 0.1; }
    if (how === 'money') { Q.wv_boost += 0.12; Q.corruption += 1; Q.rad_rimward += 4; Q.guild_relation += 2; }
  };
  SW.worldResolve = function (Q) {
    var W = SW.WORLD_ELECTIONS[Q.wv_id];
    var p = SW.clamp(Q.wv_chance + Q.wv_boost, 0.05, 0.95);
    Q.wv_won = SW.rnd() < p ? 1 : 0;
    Q.wv_ours_pct = Math.round(SW.clamp(50 + (p - 0.5) * 30 + (SW.rnd() * 10 - 5) + (Q.wv_won ? 3 : -3), 20, 80));
    if ((Q.wv_won && Q.wv_ours_pct <= 50) || (!Q.wv_won && Q.wv_ours_pct >= 50)) Q.wv_ours_pct = Q.wv_won ? 51 + Math.floor(SW.rnd() * 4) : 46 + Math.floor(SW.rnd() * 4);
    if (Q.wv_won) { W.win(Q); SW.momentum(Q, Q.wv_boost > 0 ? 0.8 : 0.4, 'winning ' + W.name); Q.world_wins = (Q.world_wins || 0) + 1; }
    else { W.lose(Q); SW.momentum(Q, Q.wv_boost > 0 ? -0.8 : -0.3, 'losing ' + W.name); Q.world_losses = (Q.world_losses || 0) + 1; }
    SW.countAdvisors(Q);
  };

  // ---------------------------------------------------- secession referendums
  SW.REFERENDUMS = {
    malastare: {world: 'Malastare', region: 'midrim', ok: function () { return 1; }},
    ordmantell: {world: 'Ord Mantell', region: 'midrim', ok: function () { return 1; }},
    bothawui: {world: 'Bothawui', region: 'midrim', ok: function () { return 1; }},
    onderon: {world: 'Onderon', region: 'outer', ok: function (Q) { return Q.war; }},
    moncala: {world: 'Mon Cala', region: 'outer', ok: function () { return 1; }},
    tion: {world: 'the Tion Cluster', region: 'outer', ok: function () { return 1; }},
    corporate: {world: 'the Corporate Sector', region: 'corporate', ok: function () { return 1; }}
  };
  SW.referendumCheck = function (Q) {
    if (Q.ref_ready || Q.referendum_timer > 0 || !Q.dooku_movement || Q.finale || Q.game_ending || Q.sidious_defeated) return;
    var best = '', bestS = 44;
    for (var id in SW.REFERENDUMS) {
      var R = SW.REFERENDUMS[id];
      if (Q['ref_done_' + id] || !R.ok(Q)) continue;
      var sep = Q[R.region + '_sep'] || 0;
      if (Q[R.region + '_seceded'] >= 0.6) continue;
      if (sep > bestS) { best = id; bestS = sep; }
    }
    if (!best) return;
    Q.ref_ready = 1; Q.ref_id = best; Q['ref_done_' + best] = 1;
    var Rb = SW.REFERENDUMS[best];
    Q.ref_world = Rb.world; Q.ref_region = Rb.region; Q.ref_region_name = SW.REGION_NAMES[Rb.region];
    SW.referendumPoll(Q);
  };
  SW.referendumPoll = function (Q) {
    var r = Q.ref_region, sep = Q[r + '_sep'] || 0;
    Q.ref_chance = SW.clamp(0.66 - (sep - 45) / 60 - Q.rim_hardship / 220 + (Q.rim_enfranchised ? 0.12 : 0) + Math.min(Q.rim_relief || 0, 3) * 0.03 +
      (Q.federal_compact ? 0.1 : 0) + ((Q[r + '_rc_share'] || 0) - 15) / 150, 0.1, 0.9);
    Q.ref_poll = Math.round(50 + (Q.ref_chance - 0.5) * 30);
    Q.ref_poll_word = Q.ref_poll >= 55 ? 'Stay ahead' : (Q.ref_poll > 45 ? 'too close to call' : 'Leave ahead');
  };
  SW.referendumOpen = function (Q) {
    SW.referendumPoll(Q);
    Q.ref_boost = 0; Q.referendum_timer = 4;
    Q.ref_region_name = SW.REGION_NAMES[Q.ref_region]; Q.ref_world = Q.ref_world || SW.REFERENDUMS[Q.ref_id].world;
    Q.ref_bonteri = (Q.ref_id === 'onderon' && Q.bonteri_contact && !Q.bonteri_dead) ? 1 : 0;
    var figs = ['farr', 'chuchi', 'amidala', 'organa'];
    Q.ref_fig = ''; for (var i = 0; i < figs.length; i++) if (!Q.ref_fig && Q['adv_' + figs[i]]) Q.ref_fig = figs[i];
    Q.ref_fig_name = Q.ref_bonteri ? 'Lux Bonteri' : (Q.ref_fig ? SW.ADVISOR_NAMES[Q.ref_fig] : 'one of our advisors');
    Q.ref_heading = Q.ref_world + ' Votes on Secession';
    Q.ref_campaign_ok = Q.capital >= 1 ? 1 : 0;
  };
  SW.referendumCampaign = function (Q, how) {
    if (how === 'relief') { Q.treasury -= 2; Q.rim_hardship -= 1; Q.ref_boost += 0.12; }
    if (how === 'figure') { Q.advisor_action_timer = 5; Q.ref_boost += Q.ref_bonteri ? 0.22 : (Q.ref_fig ? 0.15 : 0.08); }
    if (how === 'expose') { Q.ref_boost += 0.15; Q.dooku_doubt = (Q.dooku_doubt || 0) + 0.3; }
    if (how === 'autonomy') { Q.ref_boost += 0.15; Q.peace_talks = (Q.peace_talks || 0) + 0.3; Q.rad_inst += 3; Q.mod_relation -= 3; }
    if (how === 'campaign') { Q.capital -= 1; Q.ref_boost += 0.1; }
  };
  SW.referendumResolve = function (Q) {
    var r = Q.ref_region, p = SW.clamp(Q.ref_chance + Q.ref_boost, 0.05, 0.95);
    Q.ref_stayed = SW.rnd() < p ? 1 : 0;
    Q.ref_stay_pct = Math.round(SW.clamp(50 + (p - 0.5) * 30 + (SW.rnd() * 8 - 4), 25, 75));
    if ((Q.ref_stayed && Q.ref_stay_pct <= 50) || (!Q.ref_stayed && Q.ref_stay_pct >= 50)) Q.ref_stay_pct = Q.ref_stayed ? 51 + Math.floor(SW.rnd() * 4) : 46 + Math.floor(SW.rnd() * 4);
    Q.ref_leave_pct = 100 - Q.ref_stay_pct;
    if (Q.ref_stayed) { Q[r + '_sep'] -= 6; SW.momentum(Q, 1, Q.ref_world + ' voting to stay'); Q.rim_relation += 3; Q.referendums_won = (Q.referendums_won || 0) + 1; }
    else {
      var frac = Math.min(0.05, 0.65 - (Q[r + '_seceded'] || 0));
      if (frac > 0) { Q[r + '_seceded'] += frac; Q[r] = SW.BASE_WEIGHTS[r] * (1 - Q[r + '_seceded']); Q.secession_recent = SW.round1(frac * SW.BASE_WEIGHTS[r]); }
      Q[r + '_sep'] += 3; Q.grand_plan += 1; Q.droid_armies += 0.3;
      SW.momentum(Q, -1, Q.ref_world + ' voting to leave'); Q.referendums_lost = (Q.referendums_lost || 0) + 1;
    }
    Q.ref_ready = 0;
  };

  // ---------------------------------------------------- grievances and recalls
  // a region builds a grievance when the Caucus backs measures that hurt it; at 6, its worlds recall Caucus senators
  SW.grieve = function (Q, r, v) { Q['grievance_' + r] = (Q['grievance_' + r] || 0) + v; };
  SW.budgetGrievances = function (Q, plan) {
    if (plan.up.indexOf('levy') >= 0) SW.grieve(Q, 'core', 3);
    if (plan.m.indexOf('print') >= 0) { SW.grieve(Q, 'core', 2.5); SW.grieve(Q, 'outer', 2); }
    if (plan.up.indexOf('tariffs') >= 0) SW.grieve(Q, 'corporate', 2.5);
    if (Q.war && !(plan.lv.defence >= 1)) SW.grieve(Q, 'colonies', 1.5);
  };
  SW.recallCheck = function (Q) {
    Q.recall_ready = 0;
    if (Q.recall_timer > 0 || Q.finale || Q.game_ending) return;
    var best = '', bv = 5.99;
    for (var i = 0; i < SW.REGIONS.length; i++) { var r = SW.REGIONS[i]; if ((Q['grievance_' + r] || 0) > bv) { best = r; bv = Q['grievance_' + r]; } }
    if (!best) return;
    Q.recall_ready = 1; Q.recall_region = best; Q.recall_region_name = SW.REGION_NAMES[best];
    Q.recall_why = {core: 'levies and a debased credit that fall on the Core', outer: 'a debased credit and cuts to Rim relief', midrim: 'cuts to Rim relief',
      corporate: 'the tariffs that fall on the corporate worlds', colonies: 'budgets that starve the war effort'}[best];
  };
  SW.recallResolve = function (Q, how) {
    var r = Q.recall_region, loss = 0.15;
    if (how === 'apologise') { Q.capital -= 1; loss = 0.07; Q['grievance_' + r] = 1; }
    if (how === 'campaign') { Q.capital -= 1; loss = 0.1; Q['grievance_' + r] = 2; if (r === 'core' || r === 'colonies') Q.mod_relation += 2; else Q.rim_relation += 2; }
    if (how === 'accept') { Q['grievance_' + r] = 2; }
    Q.recall_lost = SW.round1((Q[r + '_rc'] || 0) * loss);
    Q[r + '_rc'] -= Q.recall_lost;
    var gain = {core: 'mod', colonies: 'mod', midrim: 'rim', outer: 'rim', corporate: 'guild'}[r];
    if (Q.parties.indexOf(gain) < 0) gain = 'ind';
    Q[r + '_' + gain] = (Q[r + '_' + gain] || 0) + Q.recall_lost * 0.7;
    SW.momentum(Q, -0.6, 'recalls in the ' + SW.REGION_NAMES[r]);
    Q.recalls = (Q.recalls || 0) + 1; Q.recall_timer = 4; Q.recall_ready = 0;
  };

  // ---------------------------------------------------- a fresh mandate: the Caucus Chancellor calls a confidence vote
  SW.confidenceStance = function (Q) {
    var base = {};
    for (var i = 0; i < Q.parties.length; i++) {
      var b = Q.parties[i];
      if (b === 'rc') continue;
      base[b] = (Q.govt_blocs || []).indexOf(b) >= 0 ? 0.75 - Q.coalition_dissent * 0.04 : (b === 'pal' || b === 'cis' ? 0.05 : 0.3);
    }
    var st = SW.stance(Q, base, false);
    var lift = SW.clamp(Q.rc_momentum || 0, -5, 5) * 0.03 + (Q.faith - 50) / 250;
    for (var k in st) if (k !== 'pal' && k !== 'cis') st[k] = SW.clamp(st[k] + lift, 0, 1);
    return st;
  };
  SW.confidenceOutlook = function (Q) {
    var st = SW.confidenceStance(Q), yes = 0, tot = 0;
    for (var b in st) { var s2 = SW.seats(Q, [b]); yes += s2 * st[b]; tot += s2; }
    var rcs = SW.seats(Q, ['rc']);
    Q.cv_outlook = SW.round1(100 * (yes + rcs) / (tot + rcs || 1));
    return Q.cv_outlook;
  };
  SW.confidenceVote = function (Q) {
    Q.mandate_term = Q.elections_held;
    Q.cv_vote = SW.vote(Q, SW.confidenceStance(Q), 1, 'confidence');
    Q.vote_html = SW.voteBanner('Confidence in Chancellor ' + Q.chancellor + '\'s government', Q.cv_vote);
    Q.cv_won = Q.cv_vote >= 50 ? 1 : 0;
    if (Q.cv_won) {
      Q.next_election_date = Q.date + 48; Q.coalition_dissent = 0; Q.budget_defeats = 0; Q.rc_terms = (Q.rc_terms || 0) + 1; if (Q.rc_chancellor && Q.rc_chancellor_id) Q['terms_' + Q.rc_chancellor_id] = (Q['terms_' + Q.rc_chancellor_id] || 0) + 1; Q.bureau_dossier = Math.max(0, (Q.bureau_dossier || 0) - 1);
      SW.momentum(Q, 1, 'a fresh mandate'); Q.mandates_won = (Q.mandates_won || 0) + 1;
    } else {
      Q.election_due = 1; Q.govt_fell_now = 1; Q.fall_reason = 'confidence';
      SW.momentum(Q, -1, 'losing a confidence vote'); Q.mandates_lost = (Q.mandates_lost || 0) + 1;
    }
  };

  // ---------------------------------------------------- the campaign trail: in election season, a moment every other turn
  SW.trailRival = function (Q) {
    var c = SW.electionCandidates(Q, '_votes').filter(function (b) { return b !== 'rc'; });
    c.sort(function (a, b) { return (Q[b + '_votes'] || 0) - (Q[a + '_votes'] || 0); });
    return c[0] || '';
  };
  SW.ENDORSERS = {
    satine: {name: 'Duchess Satine Kryze of Mandalore', ok: function (Q) { return Q.date >= 48 && !Q.satine_dead; },
      pitch: 'The pacifist ruler of Mandalore will speak for the Caucus as the party of peace.', price: 'Our Hawks will grumble at a pacifist\'s blessing.'},
    moncal: {name: 'the Mon Calamari', ok: function (Q) { return Q.parties.indexOf('rim') >= 0 || Q.parties.indexOf('rfc') >= 0; },
      pitch: 'The shipbuilders of Dac, proud and independent, will back the Caucus if our leaders come to them.', price: '−1 political capital. Our leaders must make the journey to Dac.'},
    kdy: {name: 'Kuat Drive Yards', ok: function (Q) { return Q.date >= 60 || Q.war; },
      pitch: 'The Republic\'s greatest shipyard will lend its name, and its money, to the Caucus.', price: 'The yards will expect contracts in return, and our Pacifists will object.'},
    jedi: {name: 'the Jedi Order', ok: function (Q) { return Q.jedi_relation >= 45 && !Q.order66_seen; },
      pitch: 'Friends in the Temple suggest a word from Master Yoda would carry weight with the Senate.', price: 'The Order does not take sides in elections. Asking would embarrass our friends.'}
  };
  SW.trailAvail = function (Q) {
    var out = [], f = Q.next_election_date;
    var ok = {debate: 1, endorse: 0, research: SW.trailRival(Q) ? 1 : 0, gaffe: 1, smear: (!Q.sidious_defeated && Q.grand_plan >= 15) ? 1 : 0};
    for (var e in SW.ENDORSERS) if (SW.ENDORSERS[e].ok(Q)) ok.endorse = 1;
    for (var k in ok) if (ok[k] && Q['trail_' + k + '_for'] !== f) out.push(k);
    return out;
  };
  SW.trailCheck = function (Q) {
    Q.trail_ready = (Q.election_season && Q.elections_held >= 1 && !(Q.trail_timer > 0) && !Q.finale && !Q.game_ending && !Q.election_due && Q.time >= 3 && SW.trailAvail(Q).length) ? 1 : 0;
  };
  SW.trailOpen = function (Q) {
    var avail = SW.trailAvail(Q), W = {debate: 3, endorse: 2.5, research: 2, gaffe: 1 + 2 * (Q.caucus_unrest || 0), smear: 1 + Q.grand_plan / 40};
    var tot = 0, i;
    for (i = 0; i < avail.length; i++) tot += W[avail[i]];
    var r = SW.rnd() * tot, kind = avail[0];
    for (i = 0; i < avail.length; i++) { r -= W[avail[i]]; if (r <= 0) { kind = avail[i]; break; } }
    Q.trail_kind = kind; Q['trail_' + kind + '_for'] = Q.next_election_date; Q.trail_timer = 2; Q.trail_ready = 0;
    Q.tr_speaker = Q.rc_leader;
    var rv = SW.trailRival(Q);
    Q.tr_rival = rv; Q.tr_rival_name = rv ? SW.candidateName(Q, rv) : ''; Q.tr_rival_bloc = rv ? SW.name(Q, rv) : '';
    Q.tr_rival_pal = rv === 'pal' ? 1 : 0; Q.tr_has_rival = rv ? 1 : 0;
    Q.tr_title = {debate: 'The HoloNet Debate', endorse: 'An Endorsement', research: 'Opposition Research', gaffe: 'A Gaffe', smear: 'A Smear'}[kind];
    Q.tr_result = '';
    if (kind === 'endorse') {
      var es = [];
      for (var e in SW.ENDORSERS) if (SW.ENDORSERS[e].ok(Q)) es.push(e);
      var pick = es[Math.floor(SW.rnd() * es.length)];
      var E = SW.ENDORSERS[pick];
      Q.tr_endorser = pick; Q.tr_endorser_name = E.name; Q.tr_pitch = E.pitch; Q.tr_price = E.price; Q.tr_jedi = pick === 'jedi' ? 1 : 0;
    }
    if (kind === 'gaffe') {
      var G = [['core', 'joked that the Core "could stand to lose a few banks"', 'mod'], ['outer', 'called the Outer Rim "the back end of the galaxy"', 'rim'],
        ['colonies', 'said the Judicial Forces "could not guard a cantina"', 'sec'], ['corporate', 'called the guilds "licensed pirates"', 'guild']];
      var g = G[Math.floor(SW.rnd() * G.length)];
      Q.tr_gaffe_region = g[0]; Q.tr_gaffe_text = g[1]; Q.tr_gaffe_bloc = g[2]; Q.tr_gaffe_bloc_name = SW.name(Q, g[2]);
      Q.tr_gaffe_region_name = SW.REGION_NAMES[g[0]];
    }
  };
  var bonusRc = function (Q, b, v) { if (Q.parties.indexOf(b) >= 0) Q['bonus_' + b + '_for_rc'] = (Q['bonus_' + b + '_for_rc'] || 0) + v; };
  SW.trailResolve = function (Q, choice) {
    var k = Q.trail_kind, u = SW.unity(Q), t = '';
    if (k === 'debate') {
      var fit = {reform: Q.corruption > 60, rim: Q.rim_hardship > 40, security: Q.fear > 45, attack: Q.tr_rival !== 'pal' || Q.evidence >= 3}[choice] ? 0.15 : 0;
      var p = 0.25 + 0.3 * u + fit + ((SW.LEADERS[Q.rc_acting_id || SW.rcFigure(Q)] || {}).orator ? 0.1 : 0);
      var won = SW.rnd() < p;
      Q.tr_won = won ? 1 : 0;
      if (choice === 'reform') { if (won) { bonusRc(Q, 'mod', 4); bonusRc(Q, 'ind', 4); Q.core_rc += 0.6; } else bonusRc(Q, 'mod', -2); }
      if (choice === 'rim') { if (won) { bonusRc(Q, 'rim', 5); bonusRc(Q, 'rfc', 5); Q.midrim_rc += 0.6; Q.outer_rc += 0.6; } bonusRc(Q, 'mod', -3); }
      if (choice === 'security') { if (won) { bonusRc(Q, 'sec', 5); Q.colonies_rc += 0.6; } Q.rad_pacifist += 3; }
      if (choice === 'attack') {
        if (won) { for (var i = 0; i < Q.parties.length; i++) if (Q.parties[i] !== Q.tr_rival) Q['bonus_' + Q.parties[i] + '_for_' + Q.tr_rival] = (Q['bonus_' + Q.parties[i] + '_for_' + Q.tr_rival] || 0) - 5; }
        else { Q.faith -= 0.5; if (Q.tr_rival === 'pal') Q.premature_accusations += 0.5; }
      }
      SW.momentum(Q, won ? (choice === 'attack' ? 0.4 : 0.6) : (choice === 'attack' ? -0.7 : -0.4), won ? 'a strong debate' : 'a poor debate');
      Q.debates_won = (Q.debates_won || 0) + (won ? 1 : 0);
    }
    if (k === 'endorse') {
      var e = Q.tr_endorser;
      if (choice === 'accept') {
        if (e === 'satine') { bonusRc(Q, 'ind', 6); Q.rad_pacifist -= 3; Q.rad_hawk += 3; Q.outer_rc += 0.5; SW.momentum(Q, 0.5, 'Duchess Satine\'s endorsement'); }
        if (e === 'moncal') { Q.capital -= 1; bonusRc(Q, 'rim', 5); bonusRc(Q, 'rfc', 5); Q.outer_rc += 1.5; SW.momentum(Q, 0.5, 'the Mon Calamari endorsement'); }
        if (e === 'kdy') { bonusRc(Q, 'sec', 8); Q.core_rc += 1; Q.rad_pacifist += 4; Q.corruption += 1; SW.momentum(Q, 0.4, 'Kuat Drive Yards\' endorsement'); }
        if (e === 'jedi') { SW.jediSlight(Q, -6, 'our attempt to draw the Order into the election'); Q.jedi_standing -= 2; SW.momentum(Q, -0.2, 'an embarrassing approach to the Jedi'); }
        Q.endorsements = (Q.endorsements || 0) + (e === 'jedi' ? 0 : 1);
      } else if (e === 'jedi') { Q.jedi_relation += 3; Q.faith += 0.3; }
    }
    if (k === 'research') {
      var credible = Q.tr_rival !== 'pal' || Q.evidence >= 3;
      if (choice === 'publish') {
        if (credible) { for (var j = 0; j < Q.parties.length; j++) if (Q.parties[j] !== Q.tr_rival) Q['bonus_' + Q.parties[j] + '_for_' + Q.tr_rival] = (Q['bonus_' + Q.parties[j] + '_for_' + Q.tr_rival] || 0) - 6; Q.faith -= 0.5; Q.rad_inst += 3; Q[Q.tr_rival + '_relation'] -= 8; Q.tr_won = 1; }
        else { Q.premature_accusations += 0.5; SW.momentum(Q, -0.6, 'a smear that backfired'); Q.tr_won = 0; }
      }
      if (choice === 'hold') { Q['bonus_' + Q.tr_rival + '_for_rc'] = (Q['bonus_' + Q.tr_rival + '_for_rc'] || 0) + 4; }
      if (choice === 'burn') { Q.faith += 0.3; Q.rad_inst -= 2; SW.momentum(Q, 0.2, 'a clean campaign'); }
    }
    if (k === 'gaffe') {
      var reg = Q.tr_gaffe_region, gb = Q.tr_gaffe_bloc;
      if (choice === 'apologise') { SW.momentum(Q, -0.3, 'a gaffe on the trail'); Q[reg + '_rc'] -= 0.3; }
      if (choice === 'double') {
        if (SW.rnd() < 0.4) { SW.momentum(Q, 0.4, 'standing by a blunt remark'); Q.tr_won = 1; }
        else { SW.momentum(Q, -1, 'a gaffe made worse'); Q[reg + '_rc'] -= 1; bonusRc(Q, gb, -6); Q.tr_won = 0; }
      }
      if (choice === 'ignore') { SW.momentum(Q, -0.7, 'a gaffe left to fester'); Q[reg + '_rc'] -= 0.6; bonusRc(Q, gb, -3); }
    }
    if (k === 'smear') {
      if (choice === 'rebut') { Q.capital -= 1; if (Q.evidence >= 2) { Q.evidence += 0.3; SW.momentum(Q, 0.2, 'a smear rebutted'); Q.tr_won = 1; } else { SW.momentum(Q, -0.3, 'a smear that stuck'); Q.tr_won = 0; } }
      if (choice === 'counter') {
        if (Q.evidence >= 4) { SW.momentum(Q, 0.4, 'turning a smear on its authors'); bonusRc(Q, 'ind', 3); for (var m = 0; m < Q.parties.length; m++) if (Q.parties[m] !== 'pal') Q['bonus_' + Q.parties[m] + '_for_pal'] = (Q['bonus_' + Q.parties[m] + '_for_pal'] || 0) - 4; Q.tr_won = 1; }
        else { Q.premature_accusations += 0.5; Q.faith -= 0.5; SW.momentum(Q, -0.6, 'an accusation without proof'); Q.tr_won = 0; }
      }
      if (choice === 'ignore') { SW.momentum(Q, -0.8, 'a smear left unanswered'); Q.scandal_ours_until = Q.date + 6; }
    }
  };

  // momentum: what the galaxy thinks of the Caucus's direction; it fades unless renewed
  SW.momentum = function (Q, delta, why) {
    Q.rc_momentum = SW.clamp((Q.rc_momentum || 0) + delta, -5, 5);
    if (why) { Q.momentum_why = why; Q.momentum_why_sign = delta >= 0 ? 1 : -1; }
  };
  SW.momentumLabel = function (m) { return m >= 1.5 ? '<span class="good">surging</span>' : (m >= 0.4 ? '<span class="good">rising</span>' : (m > -0.4 ? 'steady' : (m > -1.5 ? '<span class="warn">falling</span>' : '<b class="bad">collapsing</b>'))); };
  SW.warChest = function (Q) {
    var notes = [];
    Q.el_chest_offer = 0; Q.el_chest_taken = 0;
    var add = function (a, c, v) { Q['bonus_' + a + '_for_' + c] = (Q['bonus_' + a + '_for_' + c] || 0) + v; };
    var mo = SW.clamp(Q.rc_momentum || 0, -5, 5);
    Q.el_mom_note = 0;
    if (Math.abs(mo) >= 0.5) {
      for (var mi = 0; mi < Q.parties.length; mi++) if (Q.parties[mi] !== 'rc') add(Q.parties[mi], 'rc', 2 * mo);
      Q.el_mom_note = 1;
      Q.el_mom_text = mo > 0 ? 'The Caucus has momentum (' + SW.momentumLabel(mo).replace(/<[^>]+>/g, '') + '), and the blocs warm to a party on the rise.' : 'The Caucus is on the back foot (momentum ' + SW.momentumLabel(mo).replace(/<[^>]+>/g, '') + '), and the blocs keep their distance.';
    }
    if (Q.guild_patience < 35) {
      add('guild', 'rc', -10); add('ind', 'rc', -6); add('mod', 'rc', -4); add('guild', 'pal', 4); add('ind', 'pal', 4);
      notes.push('The guilds, whose patience with the Caucus is exhausted, are bankrolling our rivals.');
    } else if (Q.guild_patience >= 60 && !Q.integrity_office) {
      Q.el_chest_offer = 1;
      notes.push('The guilds, pleased with the Caucus, have offered to fund our campaign.');
    }
    if ((Q.debt || 0) >= 25) { add('guild', 'pal', 4); add('mod', 'pal', 2); notes.push('The Banking Clan, owed a fortune, backs the Chancellery\'s candidate.'); }
    if ((Q.patrons_goodwill || 60) < 30) { add('mod', 'rc', -4); notes.push('Our own Core patrons, angry at the levy, keep their purses shut.'); }
    Q.el_warchest_text = notes.join(' ');
    Q.el_warchest = notes.length ? 1 : 0;
  };
  SW.interestRate = function (Q) {
    return (0.05 + (Q.debt || 0) / 600) * (Q.banking_independent ? 0.5 : 1) * (Q.banking_dereg ? 0.85 : 1) * (Q.debt_refinanced ? 0.8 : 1) * (Q.republic_bonds ? 0.7 : 1) * (Q.debt_premium_until > Q.date ? 1.3 : 1);
  };
  SW.interestDue = function (Q) { return SW.round1((Q.debt || 0) * SW.interestRate(Q)); };
  // the fixed cost of running the Republic and keeping its forces
  SW.upkeep = function (Q) { return SW.round1(1.5 + (Q.judicial_forces || 0) * 0.15 + (Q.member_forces || 0) * 0.15); };
  // taxes paid in a debased credit buy less: inflation takes its share of the income, up to half
  SW.baseIncome = function (Q) { return SW.round1((2 + (Q.trade || 60) / 30 - Q.guild_embargo / 3) * (1 - Math.min(0.5, (Q.inflation || 0) / 100))); };
  SW.budgetWriter = function (Q) { return (Q.rc_chancellor || Q.chair_finance === 'rc') ? 1 : 0; };
  // What each bloc's government wants from the standing budget: the programmes it funds, the tax it prefers
  // ('' borrows instead) and the programme it cuts first when the books run short.
  SW.GOV_PROFILE = {
    pal: {want: ['subsidies', 'defence'], lv: {subsidies: 1, defence: 1}, war: {defence: 2, subsidies: 1}, tax: 'levy', tax2: 'tariffs', warTax: '', cut: 'relief'},
    mod: {want: ['repay', 'subsidies'], lv: {repay: 1, subsidies: 1}, tax: 'levy', tax2: 'tariffs', cut: 'relief'},
    rim: {want: ['relief'], lv: {relief: 2}, tax: 'tariffs', tax2: 'levy', cut: 'subsidies'},
    rfc: {want: ['relief'], lv: {relief: 2}, tax: 'tariffs', tax2: 'levy', cut: 'subsidies'},
    sec: {want: ['defence'], lv: {defence: 2}, tax: 'levy', tax2: 'tariffs', warTax: '', cut: 'relief'},
    guild: {want: ['subsidies'], lv: {subsidies: 2}, tax: '', cut: 'relief'},
    ind: {want: ['repay'], lv: {repay: 1}, tax: 'levy', tax2: 'tariffs', cut: 'subsidies'}
  };
  // whether a change can join a budget, and why not ('' if it can)
  SW.budgetBlock = function (Q, tok, pend) {
    var list = SW.pendList(pend === undefined ? Q.bd_pend : pend);
    if (list.indexOf(tok) >= 0) return 'Already in this budget.';
    if (tok.indexOf('m:') === 0) {
      var M = SW.BUDGET_MEASURES[tok.slice(2)];
      if (!M || !M.ok(Q)) return 'Not possible now.';
    } else {
      var id = tok.slice(0, -1), up = tok.charAt(tok.length - 1) === '+', L = SW.BUDGET_LINES[id], lv = Q['bl_' + id] || 0;
      if (!L) return 'Not possible now.';
      for (var i = 0; i < list.length; i++) if (list[i].slice(0, -1) === id) return 'This budget already changes it.';
      if (up && lv >= L.max) return 'It is as high as it goes.';
      if (!up && lv <= 0) return 'There is nothing to cut.';
      if (id === 'spice' && up && !Q.spice_legal) return 'Spice is not legal.';
      if (id === 'tariffs' && up && Q.date < Q.tariff_ban_until) return 'We promised the guilds no new tariffs for now.';
      if (id === 'tariffs' && up && Q.guild_hold > 0) return 'The guilds whose money we took will not allow it.';
      if (id === 'levy' && up && Q.date < Q.levy_ban_until) return 'We promised the Core no new levy for now.';
      if (id === 'repay' && up && (Q.debt || 0) < 1) return 'The Republic owes the Banking Clan almost nothing.';
      if (id === 'relief' && !up && lv <= SW.lineFloor(Q, id)) return 'The Rim Relief Act requires it.';
      if (id === 'defence' && !up && lv <= SW.lineFloor(Q, id)) return 'The Military Creation Act requires it.';
      if (L.em && up) {
        if ((Q.parties || []).indexOf(L.em) < 0) return 'The bloc is gone.';
        if ((Q[L.em + '_relation'] || 0) < 10) return 'Our relations with the ' + SW.name(Q, L.em) + ' are too poor.';
        var plv = SW.budgetPlan(Q, list.join(',')).lv, nem = 0;
        for (var e = 0; e < SW.BL_EM.length; e++) if (plv[SW.BL_EM[e]] >= 1) nem++;
        if (nem >= SW.EARMARK_LIMIT) return 'Three projects already stand.';
      }
    }
    if (list.length >= SW.budgetLimit(Q)) return Q.bd_amend ? 'An amendment can change only one thing.' : 'This budget already makes two changes.';
    return '';
  };
  // an amendment keeps the government's first change and adds one of ours
  SW.budgetLimit = function (Q) { return Q.bd_amend ? SW.pendList(Q.bd_base).length + 1 : SW.BUDGET_LIMIT; };
  SW.govBudget = function (Q, emerg) {
    var P = SW.GOV_PROFILE[Q.chancellor_bloc] || SW.GOV_PROFILE.ind, lv = (Q.war && P.war) || P.lv, ch = [];
    var can = function (tok) { return !SW.budgetBlock(Q, tok, ch.join(',')); };
    // the debt first, when it is heavy and the treasury can carry it
    if ((Q.debt || 0) >= 22 && Q.treasury >= 4 && !SW.lineOn(Q, 'repay') && can('repay+')) ch.push('repay+');
    // an emergency budget is for money, except a wartime Chancellor who borrows for the army
    else if (emerg && !(Q.war && P.warTax === '')) { /* no new programme */ }
    else for (var i = 0; i < P.want.length; i++) {
      var id = P.want[i];
      if ((Q['bl_' + id] || 0) < (lv[id] || 0) && can(id + '+')) { ch.push(id + '+'); break; }
    }
    var f = SW.budgetForecast(Q, SW.budgetPlan(Q, ch.join(','))), tax = (Q.war && P.warTax !== undefined) ? P.warTax : P.tax;
    // a deficit: any government acts on a large one, and on a small one once the treasury runs low
    // a wartime Chancellor who borrows for the army leaves the deficit to the Banking Clan
    if (!(Q.war && P.warTax === '') && (f.net <= -1.5 || (f.net < -0.3 && Q.treasury < 6))) {
      // governments only raise new money when the treasury runs low: their own tax first, then their second choice
      var taxes = tax && Q.treasury < 6 ? [tax, P.tax2] : [], done = 0;
      for (var x = 0; x < taxes.length && !done; x++) if (taxes[x] && can(taxes[x] + '+')) { ch.push(taxes[x] + '+'); done = 1; }
      // otherwise a cut: the programme it likes least, then any it does not want, never the army in wartime
      var cuts = [P.cut].concat(SW.BL_PROG.filter(function (c) { return c !== P.cut && P.want.indexOf(c) < 0; }));
      for (var y = 0; y < cuts.length && !done; y++) {
        var cid = cuts[y];
        if (cid && !(cid === 'defence' && Q.war) && (Q['bl_' + cid] || 0) > (lv[cid] || 0) && can(cid + '-')) { ch.push(cid + '-'); done = 1; }
      }
    } else if (f.net >= 2) {
      // a comfortable surplus: drop the tax this government likes least
      for (var t = 0; t < SW.BL_TAX.length; t++) {
        var tx = SW.BL_TAX[t];
        if (tx !== P.tax && SW.lineOn(Q, tx) && can(tx + '-')) { ch.push(tx + '-'); break; }
      }
    }
    return ch.slice(0, SW.BUDGET_LIMIT).join(',');
  };
  SW.budgetOpen = function (Q, emerg) {
    // an emergency budget's year runs from the day it sits, not the day it was called
    if (!emerg) Q.budget_due = 0; else { Q.bd_emerg_due = 0; Q.bd_emerg_date = Q.date; }
    Q.bd_emerg = emerg ? 1 : 0;
    Q.bd_write = SW.budgetWriter(Q);
    if (!Q.spice_legal) Q.bl_spice = 0;
    // a debt repaid between budgets leaves nothing to repay
    if ((Q.bl_repay || 0) >= 1 && (Q.debt || 0) < 0.05) { Q.bl_repay = 0; Q.bly_repay = 0; }
    Q.bd_pend = ''; Q.bd_amend = 0; Q.bd_base = ''; Q.bd_first = 1;
    Q.bd_gov_pend = Q.bd_write ? '' : SW.govBudget(Q, emerg);
    Q.bd_gov_n = SW.pendList(Q.bd_gov_pend).length;
    var gp = SW.budgetPlan(Q, Q.bd_gov_pend);
    Q.bd_gov_text = SW.budgetChangeText(gp);
    Q.bd_gov_fc = SW.forecastText(SW.budgetForecast(Q, gp));
    Q.bd_gov_outlook = SW.budgetOutlook(Q, gp, Q.bd_emerg);
    Q.bd_gov_breaks = SW.pledgesBrokenBy(Q, gp); Q.bd_gov_breaks_n = Q.bd_gov_breaks ? 1 : 0;
    Q.gp_label = SW.guildPatienceLabel(Q.guild_patience); Q.pg_label = SW.patronsLabel(Q.patrons_goodwill === undefined ? 60 : Q.patrons_goodwill);
    SW.econStrings(Q);
    SW.budgetHub(Q);
  };
  // amending the government's budget: we keep its first change and choose the second
  SW.budgetAmend = function (Q) {
    Q.bd_amend = 1;
    Q.bd_base = SW.pendList(Q.bd_gov_pend).slice(0, 1).join(',');
    Q.bd_pend = Q.bd_base;
    SW.budgetHub(Q);
  };
  SW.budgetAdd = function (Q, tok) {
    if (SW.budgetBlock(Q, tok)) return 0;
    Q.bd_pend = Q.bd_pend ? Q.bd_pend + ',' + tok : tok;
    SW.budgetHub(Q);
    return 1;
  };
  SW.budgetClear = function (Q) { Q.bd_pend = Q.bd_base || ''; SW.budgetHub(Q); };
  // every number and warning the budget screens show, for the pending budget and for each change we could add to it
  SW.budgetHub = function (Q) {
    var plan = SW.budgetPlan(Q, Q.bd_pend), f = SW.budgetForecast(Q, plan);
    Q.bd_draft = (Q.bd_write || Q.bd_amend) ? 1 : 0;
    Q.bd_limit = SW.budgetLimit(Q);
    Q.bd_can_restart = String(Q.bd_pend || '') !== String(Q.bd_base || '') ? 1 : 0;
    Q.bd_changes = plan.ch.length;
    // without the pen, the screen shows the government's bill
    Q.bd_lines_html = SW.budgetLinesHtml(Q, Q.bd_draft ? plan : SW.budgetPlan(Q, Q.bd_gov_pend));
    Q.bd_fc_text = SW.forecastText(f);
    Q.bd_pend_text = SW.budgetChangeText(plan);
    Q.bd_outlook = SW.budgetOutlook(Q, plan, Q.bd_emerg);
    Q.bd_pend_breaks = SW.budgetBreaks(Q, plan); Q.bd_pend_breaks_n = Q.bd_pend_breaks ? 1 : 0;
    Q.bd_demands = SW.demandsText(Q, plan); Q.bd_dem_n = Q.bd_demands ? 1 : 0;
    Q.bd_waste = Math.round(100 * (1 - SW.budgetEff(Q)));
    Q.bd_notes = SW.budgetNotes(Q); Q.bd_notes_n = Q.bd_notes ? 1 : 0;
    for (var eb = 0; eb < SW.EM_BLOCS.length; eb++) { var emb = SW.EM_BLOCS[eb]; Q['bd_bname_' + emb] = SW.name(Q, emb); Q['bd_em_name_' + emb] = SW.EARMARKS[emb]; }
    Q.bd_spend = SW.round1(f.spend); Q.bd_upkeep = f.upkeep; Q.bd_interest = f.interest; Q.bd_income_base = SW.round1(f.income); Q.bd_taxes = SW.round1(f.taxes);
    var opt = function (key, tok) {
      var why = SW.budgetBlock(Q, tok), id = tok.indexOf('m:') === 0 ? '' : tok.slice(0, -1), up = tok.charAt(tok.length - 1) === '+';
      var L = SW.BUDGET_LINES[id], lv = id ? (Q['bl_' + id] || 0) : 0;
      // shown unless the line cannot move that way at all; choosable only if nothing blocks it
      Q['bd_v_' + key] = (!id || (up ? lv < L.max : lv > 0)) && (id !== 'spice' || Q.spice_legal || lv > 0) &&
        (!L || !L.em || !up || ((Q.parties || []).indexOf(L.em) >= 0 && L.em !== 'cis')) ? 1 : 0;
      Q['bd_ok_' + key] = why ? 0 : 1; Q['bd_why_' + key] = why || ' ';
      var p2 = SW.budgetPlan(Q, Q.bd_pend ? Q.bd_pend + ',' + tok : tok);
      Q['bd_f_' + key] = SW.forecastText(SW.budgetForecast(Q, p2));
      Q['bd_o_' + key] = SW.budgetOutlook(Q, p2, Q.bd_emerg);
      Q['bd_b_' + key] = SW.budgetBreaks(Q, p2); Q['bd_bn_' + key] = Q['bd_b_' + key] ? 1 : 0;
    };
    for (var i = 0; i < SW.BL_IDS.length; i++) {
      var id = SW.BL_IDS[i], L = SW.BUDGET_LINES[id];
      opt(id + '_up', id + '+'); opt(id + '_down', id + '-');
      Q['bd_c_' + id] = SW.round1(L.kind === 'spend' ? SW.lineCost(Q, id, 1) || L.cost(Q) : L.yield(Q));
    }
    for (var j = 0; j < SW.BL_MEASURE_IDS.length; j++) {
      var mk = SW.BL_MEASURE_IDS[j];
      opt('m_' + mk, 'm:' + mk);
      Q['bd_c_m_' + mk] = SW.round1(SW.BUDGET_MEASURES[mk].yield(Q));
    }
  };
  // an emergency budget's changes take effect at once: the rest of the year's money and effects, paid now
  SW.budgetProrate = function (Q, plan, f0) {
    var months = SW.clamp(13 - (Q.month || 1), 0, 12), frac = months / 12, f1 = SW.budgetForecast(Q);
    var dm = SW.round1((f1.money - f0.money) * frac), e = SW.budgetEff(Q), own = SW.budgetOwned(Q);
    Q.treasury += dm;
    for (var i = 0; i < plan.up.length; i++) {
      var id = plan.up[i], L = SW.BUDGET_LINES[id];
      if (L.kind === 'spend') L.year(Q, frac, e, id === 'repay' ? Math.min(1.5, Math.max(0, Q.debt || 0)) * frac : 0); else L.keep(Q, frac, own);
    }
    SW.repaidCheck(Q);
    Q.bd_borrowed = 0;
    if (Q.treasury < 0) { Q.bd_borrowed = SW.round1(-Q.treasury); SW.borrow(Q); SW.react(Q, 'The Banking Clan lends the shortfall of ' + Q.bd_borrowed + '.'); }
    Q.trade_tax = Q.bl_tariffs >= 1 ? 1 : 0;
    Q.bd_summary = 'With ' + months + ' months to the next budget, the changes ' + (dm >= 0 ? 'bring in about ' + dm : 'cost about ' + SW.round1(-dm)) + ' before then';
    SW.econStrings(Q);
  };
  // why our Chancellor cannot call an emergency budget now ('' if it can)
  SW.emergencyWhy = function (Q) {
    if (Q.budget_due) return 'The yearly budget is due.';
    if ((Q.month || 1) <= 1) return 'The yearly budget has only just passed.';
    if (Q.date < (Q.bd_emerg_date === undefined ? -99 : Q.bd_emerg_date) + 12) return 'The Senate sat for an emergency budget less than a year ago.';
    return '';
  };
  SW.emergencyCall = function (Q) {
    Q.bd_emerg_date = Q.date; Q.bd_emerg_n = (Q.bd_emerg_n || 0) + 1;
    SW.budgetOpen(Q, 1);
  };
  // another Chancellor short of money calls one, at most once a year
  SW.emergencyCheck = function (Q) {
    if (Q.rc_chancellor || Q.finale || Q.game_ending || Q.bd_emerg_due || !Q.chancellor_bloc || Q.chancellor_bloc === 'rc' || !(Q.budgets >= 1)) return;
    var f0 = SW.budgetForecast(Q);
    if (SW.emergencyWhy(Q) || Q.treasury >= 1 || f0.net > -4) return;
    // when we chair Finance, we write it; otherwise the Chancellor needs a bill worth calling the Senate back for:
    // a supplementary appropriation for the army in wartime, or one that mends the books
    if (!SW.budgetWriter(Q)) {
      var pend = SW.govBudget(Q, 1);
      if (!pend) return;
      if (!(Q.war && pend.indexOf('defence+') >= 0) && SW.budgetForecast(Q, SW.budgetPlan(Q, pend)).net < f0.net + 1) return;
    }
    Q.bd_emerg_due = 1; Q.bd_emerg_date = Q.date; Q.bd_emerg_ai = (Q.bd_emerg_ai || 0) + 1;
  };
  // once the debt is repaid in full, the repayments end
  SW.repaidCheck = function (Q) {
    if ((Q.bl_repay || 0) >= 1 && (Q.debt || 0) < 0.05) {
      Q.debt = Math.max(0, Q.debt || 0); Q.bl_repay = 0; Q.bly_repay = 0;
      SW.react(Q, 'The Republic has repaid the Banking Clan in full, and the repayments end.');
    }
  };
  // a year under the standing budget: its money into or out of the treasury, and each line's effects
  SW.budgetYear = function (Q) {
    var f = SW.budgetForecast(Q), e = SW.budgetEff ? SW.budgetEff(Q) : 1, own = SW.budgetOwned(Q), paid = SW.lineCost(Q, 'repay', Q.bl_repay || 0);
    for (var i = 0; i < SW.BL_IDS.length; i++) {
      var id = SW.BL_IDS[i], L = SW.BUDGET_LINES[id], lv = Q['bl_' + id] || 0;
      if (lv > 0) {
        if (L.kind === 'spend') L.year(Q, lv, e, paid); else L.keep(Q, lv, own);
        Q['bly_' + id] = (Q['bly_' + id] || 0) + 1;
      } else Q['bly_' + id] = 0;
    }
    SW.repaidCheck(Q);
    if (SW.lineOn(Q, 'relief')) Q.pri_n_relief = (Q.pri_n_relief || 0) + 1;
    if (SW.lineOn(Q, 'defence')) Q.pri_n_defence = (Q.pri_n_defence || 0) + 1;
    Q.treasury += f.money;
    Q.bd_borrowed = 0;
    if (Q.treasury < 0) { Q.bd_borrowed = SW.round1(-Q.treasury); SW.borrow(Q); SW.react(Q, 'The Banking Clan lends the shortfall of ' + Q.bd_borrowed + '.'); }
    Q.trade_tax = Q.bl_tariffs >= 1 ? 1 : 0;
    Q.bd_income = SW.round1(f.income + f.taxes); Q.bd_cost = SW.round1(f.spend + f.upkeep); Q.bd_interest = f.interest; Q.bd_net = f.money;
    Q.bd_summary = 'Income ' + Q.bd_income + ' · spending ' + Q.bd_cost + ' (upkeep ' + f.upkeep + ') · interest ' + f.interest + ' · ' +
      (f.money >= 0 ? 'surplus ' + f.money : 'deficit ' + SW.round1(-f.money)) + (f.war ? ' · the war costs about ' + SW.round1(f.war) + ' more over the year' : '');
    Q.budgets = (Q.budgets || 0) + 1;
    Q.budget_shape = SW.budgetShape(Q);
    Q.em_count = SW.BL_EM.filter(function (id) { return SW.lineOn(Q, id); }).length;
    SW.econStrings(Q);
  };
  SW.econStrings = function (Q) {
    Q.treasury_txt = SW.round1(Q.treasury); Q.debt_txt = SW.round1(Q.debt || 0);
    Q.debt_label = SW.debtLabel(Q.debt || 0); Q.trade_label = SW.tradeLabel(Q.trade || 60);
  };
  SW.debtLabel = function (d) { return d < 8 ? 'light' : (d < 16 ? 'manageable' : (d < 25 ? '<span class="warn">heavy</span>' : (d < 35 ? '<b class="bad">crushing</b>' : '<b class="bad">owned by the Banking Clan</b>'))); };
  SW.tradeLabel = function (t) { return t >= 70 ? '<span class="good">thriving</span>' : (t >= 55 ? 'steady' : (t >= 40 ? '<span class="warn">disrupted</span>' : '<b class="bad">strangled</b>')); };
  SW.marketLabel = function (p) { return p < 30 ? 'steady' : (p < 50 ? 'tight' : (p < 65 ? '<span class="warn">scarce</span>' : '<b class="bad">in crisis</b>')); };

  // every turn: trade drifts toward what the galaxy allows; markets move; empty treasuries borrow
  SW.economyTick = function (Q, f) {
    var tTarget = 60 + (Q.rim_enfranchised ? 5 : 0) + (Q.federal_compact ? 10 : 0) - Q.guild_embargo * 3 - (Q.rim_hardship > 45 ? 5 : 0) - (Q.war ? 5 : 0);
    Q.trade = (Q.trade || 60) + (tTarget - (Q.trade || 60)) * 0.1 * f;
    Q.rim_hardship += f * Math.max(0, 50 - Q.trade) / 60;
    Q.bacta += f * (Q.war ? 4.5 + Math.max(0, -Q.war_balance) * 0.5 : -2);
    Q.tibanna += f * ((Q.war ? 4.5 : 0) + (Q.judicial_forces > 5 ? 1 : 0) - 1);
    Q.spice += f * ((Q.rim_hardship - 38) / 14 + (Q.corruption - 62) / 30 - (Q.spice_legal ? 1.5 : 0));
    if (Q.debt > 28) { Q.faith -= 0.06 * f; Q.corporate_sep += 0.1 * f; }
    // the Banking Clan's money buys officials: heavy debt breeds corruption
    // once the banks are deregulated, it buys them half as fast again
    if (Q.debt > 20) { var dcor = f * (Q.debt - 20) / 100 * (Q.banking_dereg ? 1.5 : 1); Q.corruption += dcor; Q.debt_corruption = (Q.debt_corruption || 0) + dcor; }
    SW.borrow(Q);
    SW.guildTick(Q, f);
    // a debased credit: prices rise from the first credit printed, the Rim suffers first, trade slows and Core savers
    // lose faith; it fades over about three years (and the treasury's income shrinks with it, in SW.baseIncome)
    Q.inflation = Math.max(0, (Q.inflation || 0) - 1.25 * f);
    if (Q.inflation > 0) { var inf = Q.inflation; Q.rim_hardship += f * inf / 40; Q.faith -= f * inf / 300; Q.trade -= f * inf / 60; }
    // Core patrons drift back toward their usual generosity, less of it while their savings lose value
    var pg = Q.patrons_goodwill === undefined ? 60 : Q.patrons_goodwill, pt = 60 - (Q.inflation || 0) / 2;
    Q.patrons_goodwill = pg + (pg < pt ? Math.min(0.5 * f, pt - pg) : -Math.min(0.5 * f, pg - pt));
    if (Q.patrons_goodwill < 30) Q.core_rc -= 0.1 * f;
  };

  SW.clampAll = function (Q) {
    var bounded = {
      grand_plan: [0, 100], emergency_powers: [0, 10], evidence: [0, 12], jedi_suspicion: [0, 10],
      senate_resolve: [0, 10], corruption: [0, 100], faith: [0, 100], fear: [0, 100], rim_hardship: [0, 100],
      guild_embargo: [0, 10], outer_sep: [0, 100], midrim_sep: [0, 100], corporate_sep: [0, 100],
      war_balance: [-10, 10], war_weariness: [0, 100], anakin_fall: [0, 10], dooku_doubt: [0, 10],
      jedi_strength: [0, 10], jedi_standing: [0, 100], jedi_relation: [0, 100], jedi_exposure: [0, 1], judicial_forces: [0, 10],
      member_forces: [0, 10], clones: [0, 10], navy_loyalty: [0, 100], droid_armies: [0, 12],
      coalition_dissent: [0, 10], capital: [-5, 40], treasury: [-10, 30], leverage: [0, 60], bureau_relation: [0, 100], bureau_dossier: [0, 6], guild_patience: [0, 100], patrons_goodwill: [0, 100], inflation: [0, 100], trade: [0, 100], bacta: [0, 100], tibanna: [0, 100], spice: [0, 100], debt: [0, 80]
    };
    for (var k in bounded) Q[k] = SW.clamp(Q[k], bounded[k][0], bounded[k][1]);
    for (var gi = 0; gi < SW.REGIONS.length; gi++) Q['grievance_' + SW.REGIONS[gi]] = SW.clamp(Q['grievance_' + SW.REGIONS[gi]] || 0, 0, 12);
    var rels = SW.BLOCS;
    for (var i = 0; i < rels.length; i++) {
      if (rels[i] === 'rc') continue;
      Q[rels[i] + '_relation'] = SW.clamp(Q[rels[i] + '_relation'], 0, 100);
    }
    Q.sep_total = Math.round((Q.outer_sep * 27 + Q.midrim_sep * 22 + Q.corporate_sep * 16) / 65);
  };

  // ------------------------------------------------------------------ forces
  // ------------------------------------------------------------------ Anakin
  // Anakin falls unless something holds him: his mother saved, a reformed Order, or friends who warned him
  // (the Jedi kept out of command, a warning about Palpatine that was heard, and action on slavery, all three).
  SW.anakinAnchor = function (Q) {
    if (Q.shmi_freed) return 'mother';
    if (Q.jedi_reformed || Q.new_jedi_order) return 'order';
    var slavery = (Q.slavery_campaign || 0) > 0 || Q.slavery_report || Q.slavery_abolished;
    if (!Q.jedi_generals && Q.anakin_warned && slavery) return 'friends';
    return '';
  };
  SW.ANCHOR_NAMES = {mother: 'His mother, free', order: 'A reformed Order', friends: 'Friends who warned him', '': 'Nothing'};
  // Without an anchor, the dark side rises under him: his slide cannot go below a line that climbs from month 96 to 8 by month 168.
  SW.anakinFloor = function (Q) {
    if (SW.anakinAnchor(Q)) return 0;
    return SW.clamp((Q.date - 96) / 9, 0, 8);
  };
  SW.anakinTick = function (Q) {
    Q.anakin_anchor = SW.anakinAnchor(Q);
    Q.anakin_anchor_name = SW.ANCHOR_NAMES[Q.anakin_anchor];
    var fl = (Q.anakin_found && !Q.anakin_fallen) ? SW.anakinFloor(Q) : 0;
    Q.anakin_floor = Math.round(fl * 10) / 10;
    if (Q.anakin_fall < fl) Q.anakin_fall = fl;
  };

  SW.forces = function (Q) {
    var chips = Q.chips_removed ? 1 : 0;
    var ours = Q.rc_chancellor ? 1 : 0;
    var his = (Q.pal_chancellor || Q.puppet_chancellor) ? 1 : 0;
    var oversight = Q.army_oversight || ours;
    var anakinGood = Q.anakin_found && Q.anakin_fall <= 4 && !Q.anakin_fallen;
    var anakinBad = Q.anakin_found && (Q.anakin_fall >= 8 || Q.anakin_fallen);
    var rep = {
      jedi: Q.jedi_strength * (0.5 + Q.jedi_standing / 200) * (Q.order66 ? 0.15 : 1),
      judicials: Q.judicial_forces,
      members: Q.member_forces * (Q.pact_formed ? 1 : 0.5),
      guard: (Q.senate_guard_reformed || ours) ? 2 : (his ? (Q.hunt_mapped ? 1 : 0) : 1),
      csf: Math.max(0, ((Q.csf_loyalty >= 0 ? Q.csf_loyalty : 0.5) - 0.5) * 4),
      circle: SW.circleForces ? SW.circleForces(Q).ours : 0,
      clones: Q.clones * ((Q.senate_command || Q.officer_oath) ? (chips ? 0.9 : 0.4) : (chips ? (oversight ? 0.8 : 0.6) : (oversight ? 0.15 : 0.05) + (Q.clone_trust || 0) * 0.02)),
      navy: Q.clones > 0 ? Q.navy_loyalty / 100 * 4 : 0,
      anakin: anakinGood ? 3 : 0,
      corporate: Q.corporate_forces || 0,
      hawks: Q.hawks_fleets || 0,
      // a Republic made whole: the worlds that came home stand with the Senate
      returned: (Q.road_rimward || 0) >= 3 ? (Q.member_forces || 0) * 0.5 + 1 : 0
    };
    var sith = {
      clones: Q.clones * ((Q.senate_command || Q.officer_oath) ? (chips ? 0.1 : 0.6) : (chips ? (oversight ? 0.2 : 0.4) : (oversight ? 0.85 : 0.95))),
      guard: (Q.senate_guard_reformed || ours) ? 0 : (his ? (Q.hunt_mapped ? 1 : 2) : 0.5),
      csf: Math.max(0, (0.5 - (Q.csf_loyalty >= 0 ? Q.csf_loyalty : 0.5)) * 4),
      circle: SW.circleForces ? SW.circleForces(Q).his : 0,
      navy: Q.clones > 0 ? (1 - Q.navy_loyalty / 100) * 4 * (SW.circleLost && SW.circleLost(Q, 'admiralty') ? 0.5 : 1) : 0,
      governors: (Q.governors && his) ? 2 : 0,
      sith: 3 + (anakinBad ? 3 : 0),
      security_bloc: ((Q.sec_r || 0) / 10 + (Q.sec_folded ? 1.5 : 0)) * (Q.sec_folded ? 1 : (Q.sec_wing === 'human_first' ? 1.5 : (Q.sec_wing === 'const_hawks' ? 0.3 : 1))) * (SW.circleLost && SW.circleLost(Q, 'tarkin') ? 0.5 : 1),
      militias: Q.militias ? 2 : 0,
      black_sun: SW.blackSun(Q),
      secret_army: (Q.kamino_army && Q.clones === 0 && !Q.army_oversight && Q.date >= 132) ? 4 : 0
    };
    var r = 0, s = 0, k;
    for (k in rep) r += rep[k];
    for (k in sith) s += sith[k];
    return {rep: SW.round1(r), sith: SW.round1(s), ratio: s > 0 ? Math.round(100 * r / s) / 100 : 9, repParts: rep, sithParts: sith};
  };

  // Which cards still have something meaningful to offer (fallback options don't count).
  SW.cardAvailability = function (Q) {
    var c = {};
    c.rim = (Q.rim_hardship > 15) || (!Q.slavery_abolished && Q.slavery_campaign < 2) || Q.outer_sep > 12 || (Q.dooku_movement && Q.outer_sep > 20);
    c.jedi = Q.jedi_relation < 85 || (Q.date >= 18 && Q.jedi_suspicion < 9 && !Q.sidious_known) || Q.jedi_standing < 85 ||
      ((Q.date >= 108 || Q.war) && Q.jedi_reform < 3 && !Q.jedi_reformed) || (Q.anakin_found && Q.date >= 20 && Q.anakin_fall > 0.5);
    // the Order's institutional reforms belong to the Jedi Affairs committee
    c.jediaffairs = ((Q.date >= 108 || Q.war) && Q.jedi_reform < 3 && !Q.jedi_reformed) || (Q.jedi_reform >= 3 && !Q.jedi_reformed) ||
      (Q.jedi_reformed && Q.anakin_light && !Q.new_jedi_order) || !Q.jedi_independence || (Q.jedi_independence && !Q.jedi_service_act) ||
      (Q.jedi_service_act && !Q.jedi_compact);
    c.media = Q.corruption > 20 || Q.faith < 85 || (!Q.rc_chancellor && Q.senate_resolve < 10);
    c.investigate = !Q.sidious_known && !Q.sidious_defeated && (Q.evidence < 11.5 || (Q.archive_gap_known && !Q.kamino_known) || (Q.sith_stage === 3 && SW.openSuspects(Q).length > 0) || (Q.sith_named && !Q.hunt_routes));
    c.hunt = Q.sith_named && !Q.sidious_defeated && !Q.sidious_fled && !Q.finale;
    c.confront = !Q.rc_chancellor && !Q.rc_in_govt && Q.senate_resolve < 9.5;
    c.pact = !Q.pact_formed || Q.member_forces < 8;
    c.peace = !Q.federal_compact && !Q.peace_achieved && !Q.recognized_cis;
    c.civil = Q.faith < 85 || Q.free_press < 3 || (Q.clones > 0 && Q.clone_trust < 8);
    c.finance = (Q.corruption > 25 && Q.guild_relation > 5) || (!Q.tf_broken_up && (Q.gunray_convicted || Q.evidence >= 4 || Q.naboo_free)) ||
      !Q.banking_audit || (!Q.banking_independent && Q.date >= 120) || Q.treasury < 6 ||
      ((Q.guild_regulations || 0) >= 1 && !Q.anti_cartel) || (Q.banking_independent && !Q.republic_bonds) || true; // cutting regulation is always on offer
    var pork = SW.porkOk(Q);
    c.judiciary = (Q.bureau_relation < 70 && Q.bureau_reform_timer <= 0) || Q.corruption > 20 || !Q.anti_corruption || Q.intel_runs < 3 || (Q.gunray_stage >= 1 && Q.gunray_stage <= 4 && !Q.gunray_convicted) ||
      (Q.evidence >= 7 && !Q.warrant) || (Q.bureau_reviewed && !Q.bureau_reformed) || (Q.bureau_reformed && !Q.amedda_arrested && !Q.sidious_defeated) ||
      (Q.anti_corruption && !Q.integrity_office) || !Q.hhc_investigated || (Q.pirates_crushed && !Q.syndicates_broken && !Q.hutt_deal) ||
      (Q.integrity_office && !Q.senators_expelled) || ((Q.intel_runs || 0) >= 1 && !Q.intel_oversight) || (Q.intel_oversight && !Q.compor) || pork || SW.ideaReady(Q, 'opensenate');
    c.security = Q.judicial_forces < 8 || (!Q.army_oversight && (Q.clones > 0 || Q.kamino_known)) || !Q.senate_guard_reformed ||
      (Q.clones > 0 && Q.navy_loyalty < 90) || Q.security_audits < 3 || (Q.army_oversight && !Q.senate_command) ||
      (!Q.pirates_crushed && !Q.hutt_deal) || !Q.officer_corps || (Q.senate_guard_reformed && !Q.judicial_charter) || pork || Q.judicial_forces >= 1 || SW.ideaReady(Q, 'warboard');
    c.rimaffairs = Q.rim_hardship > 15 || !Q.slavery_report || (Q.slavery_report && !Q.slavery_abolished) || !Q.rim_enfranchised || !Q.rim_relief_act ||
      (Q.rim_enfranchised && !Q.rim_assembly) || (Q.slavery_abolished && !Q.slavery_enforced) || !Q.sentience_rights || pork || SW.ideaReady(Q, 'devbank');
    c.constitution = !Q.emergency_sunset || !Q.term_limits_protected || !Q.constructive_vonc || !Q.rim_enfranchised ||
      (Q.emergency_sunset && !Q.powers_review) || (Q.constructive_vonc && !Q.independent_speaker);
    c.clones = !Q.chips_found || (Q.chips_found && !Q.chips_removed) || (Q.clones > 0 && !Q.clone_citizenship) || Q.clones > 6;
    for (var k in c) Q['cardok_' + k] = c[k] ? 1 : 0;
    for (var ii = 0; ii < SW.IDEA_IDS.length; ii++) Q['idea_' + SW.IDEA_IDS[ii] + '_ok'] = SW.ideaReady(Q, SW.IDEA_IDS[ii]) ? 1 : 0;
    // the news of an idea waits while its wing is out of the Caucus
    Q.idea_news_ok = (Q.idea_news_ready && SW.IDEAS[Q.idea_news] && SW.ideaLive(Q, Q.idea_news)) ? 1 : 0;
    // a ready idea whose committee we do not chair can still be brought to the floor
    Q.ideas_floor = 0;
    var floorNames = [];
    for (var fi = 0; fi < SW.IDEA_IDS.length; fi++) { var fid = SW.IDEA_IDS[fi]; Q['idea_' + fid + '_floor'] = (SW.ideaReady(Q, fid) && Q['chair_' + SW.IDEAS[fid].card] !== 'rc') ? 1 : 0; if (Q['idea_' + fid + '_floor']) { Q.ideas_floor = 1; floorNames.push(SW.IDEAS[fid].name); } }
    Q.ideas_floor_html = floorNames.length > 1 ? floorNames.slice(0, -1).join(', ') + ' and ' + floorNames[floorNames.length - 1] : (floorNames[0] || ' ');
    Q.ideas_html = SW.ideasHTML(Q) || ' ';
  };

  // ------------------------------------------------------------------ every visit
  // Names and phrases for Palpatine that follow whether he (or his bloc) actually holds the Chancellery.
  SW.palStrings = function (Q) {
    var bloc = Q.chancellor_bloc === 'pal';
    Q.pal_name = bloc ? 'Chancellor\'s Bloc' : 'Chommell Circle';
    Q.pal_title = Q.chancellor === 'Palpatine' ? 'Chancellor Palpatine' : 'Senator Palpatine';
    Q.pal_office = bloc ? 'the Chancellery' : 'Palpatine\'s office';
    Q.pal_people = bloc ? 'the Chancellor\'s people' : 'Palpatine\'s people';
    // who stands for Palpatine's bloc when he cannot: his Vice Chair, or, once Amedda has fallen, his aide
    Q.pal_standin_title = (Q.amedda_arrested || Q.amedda_removed) ? 'Palpatine\'s aide <b>Sate Pestage</b>' : 'Vice Chair <b>Mas Amedda</b>';
    Q.pal_cand_title = Q.pal_can_run === 0 ? SW.palStandin(Q) : Q.pal_title;
  };
  SW.palStandin = function (Q) { return (Q.amedda_arrested || Q.amedda_removed) ? 'Sate Pestage' : 'Mas Amedda'; };

  SW.everyVisit = function (Q) {
    SW.scaleChanges(Q);
    SW.normCaucus(Q);
    // our partners' open terms, for the Senate tab and the coalition card
    SW.termsLapse(Q);
    Q.csf_word = SW.csfWord(Q.csf_loyalty >= 0 ? Q.csf_loyalty : 0.5);
    // a queued world election whose conditions have lapsed (a wartime vote after peace) waits for another day
    if (Q.wv_ready && SW.WORLD_ELECTIONS[Q.wv_id] && !SW.WORLD_ELECTIONS[Q.wv_id].ok(Q)) { Q.wv_ready = 0; Q['we_done_' + Q.wv_id] = 0; }
    Q.circle_html = SW.circleHTML(Q) || ' ';
    Q.circle_live = SW.circleLive(Q) && !Q.finale ? 1 : 0;
    var clt = SW.circleTarget(Q, 'leak'), cct = SW.circleTarget(Q, 'court');
    Q.circle_leak_name = clt ? SW.CIRCLE[clt].name : ' '; Q.circle_court_name = cct ? SW.CIRCLE[cct].name : ' ';
    Q.circle_leak_ok = clt && ((Q.evidence || 0) >= 3 || (Q.bureau_relation || 0) >= 55) ? 1 : 0;
    Q.circle_court_ok = cct ? 1 : 0;
    Q.circle_fall_text = (Q.circle_fall_id && SW.CIRCLE_LOST_TEXT[Q.circle_fall_id]) || ' ';
    Q.csc_lead_name = SW.cscLead(Q) ? SW.name(Q, SW.cscLead(Q)) : ' ';
    Q.terms_open = SW.termsOpen(Q).length;
    Q.terms_html = SW.termsHTML(Q) || ' ';
    Q.terms_can_extend = SW.termsCanExtend(Q).length ? 1 : 0;
    Q.reunion_home_ok = SW.reunionHomeOk(Q) ? 1 : 0;
    if (Q.union_ready && !SW.unionPossible(Q)) Q.union_ready = 0;
    if (Q.reunion_ready && !SW.reunionPossible(Q)) Q.reunion_ready = 0;
    SW.mergerNames(Q);
    if (Q.bureau_relation >= 35) Q.bureau_warn_cold = 0;
    if (Q.bureau_relation >= 20 && (Q.bureau_dossier || 0) < 2) Q.bureau_warn_hostile = 0;
    SW.computeSupport(Q);
    SW.recomputeGovt(Q);
    SW.syncSupporters(Q);
    SW.syncMinisters(Q);
    Q.decree_mode = 0;
    SW.chancellery(Q);
    Q.war_shadows_ready = SW.shadowsReady(Q) ? 1 : 0;
    SW.palStrings(Q);
    SW.econStrings(Q);
    SW.leaderMomentCheck(Q);
    var rcn = SW.reformCount(Q);
    if (rcn > (Q.momentum_reforms_seen || 0)) SW.momentum(Q, 0.3 * (rcn - (Q.momentum_reforms_seen || 0)), 'a reform passed');
    Q.momentum_reforms_seen = rcn;
    SW.pledgeTick(Q);
    Q.election_season = (!Q.finale && !Q.election_suspended && Q.next_election_date > Q.date && Q.next_election_date - Q.date <= 12) ? 1 : 0;
    SW.trailCheck(Q);
    SW.worldElectionCheck(Q);
    SW.referendumCheck(Q);
    SW.recallCheck(Q);
    SW.updateSithStage(Q); Q.sith_alarm_word = SW.alarmWord(Q);
    var groundwork = (Q.warrant ? 1 : 0) + (Q.chair_judiciary === 'rc' ? 1 : 0) + (Q.dooku_turned ? 1 : 0) + ((Q.evidence_public || 0) >= 2 ? 1 : 0) + (Q.case_briefed ? 1 : 0);
    Q.case_ready = (((Q.evidence >= 9 && groundwork >= 1) || (Q.evidence >= 8.5 && groundwork >= 2)) && SW.caseBuilt(Q) && Q.sith_named && !Q.sidious_known && !Q.finale && !Q.game_ending && !(Q.case_timer > 0) && Q.date >= 60 && !Q.sidious_defeated) ? 1 : 0;
    Q.mandate_ok = (Q.rc_chancellor && Q.mandate_term !== Q.elections_held && !Q.election_due && !Q.election_suspended && Q.next_election_date - Q.date > 12) ? 1 : 0;
    SW.cardAvailability(Q);
    SW.grievances(Q);
    SW.leaderPressure(Q);
    SW.congressCheck(Q);
    SW.syncChair(Q);
    SW.chairPledgeTick(Q);
    SW.storyTick(Q);
    SW.caucusCongressCheck(Q);
    SW.wingState(Q);
    // a Republic made whole gives no cause for more than two emergency powers without a war, or four with one; a disarmed Republic keeps no clone army
    if ((Q.road_rimward || 0) >= 3 && Q.emergency_powers > (Q.war ? 4 : 2)) Q.emergency_powers = Q.war ? 4 : 2;
    if (Q.disarm_date >= 0) Q.clones = Q.date >= Q.disarm_date + 12 ? 0 : Math.min(Q.clones || 0, Q.disarm_cap || 0);
    SW.roadConditions(Q);
    // changing roads loses the groundwork laid for the old one
    var rw = SW.roadWing(Q) || '';
    if (Q.road_lead && rw !== Q.road_lead) Q['road_gw_' + Q.road_lead] = 0;
    Q.road_lead = rw;
    Q.road_card_ok = (Q.road_lead && (Q['road_' + Q.road_lead] || 0) < 3 && !Q.finale && !Q.game_ending) ? 1 : 0;

    // our wings' mood, for A Divided Caucus
    var cwAngry = SW.FACTIONS.filter(function (f) { return SW.factionActive(Q, f) && (Q['rad_' + f] || 0) >= 35; }).sort(function (a, b) { return Q['rad_' + b] - Q['rad_' + a]; });
    Q.cw_furious = cwAngry.some(function (f) { return Q['rad_' + f] >= 65; }) ? 1 : 0;
    Q.cw_divided = cwAngry.length ? cwAngry.map(function (f) {
      var g = SW.caucusGrievance(Q, f), w = Q['rad_' + f] >= 80 ? 'on the brink' : (Q['rad_' + f] >= 65 ? 'furious' : 'restless');
      return 'The ' + SW.factionSpan(f) + (f === 'rimward' ? ' is ' : ' are ') + w + (g ? ' ' + g : '') + '.';
    }).join(' ') + ' Left alone, the angriest may walk out after our next congress.' : 'The Caucus is at peace with itself.';
    Q.chan_peace_ok = SW.chanPeaceOk(Q) ? 1 : 0;
    Q.rc_lead_name = SW.rcLead(Q) ? SW.FACTION_NAMES[SW.rcLead(Q)] : '';
    // a Jedi Order remade around him: Anakin will not fall. Without anything to hold him, the dark side rises under him.
    if (Q.new_jedi_order) Q.anakin_fall = 0;
    // laws that hold whatever else happens: no guild embargo after the break-up, no Jedi generals under the Service Act
    if (Q.tf_broken_up) Q.guild_embargo = 0;
    if (Q.jedi_service_act) Q.jedi_generals = 0;
    // an Act suspended for the war comes back into force when the war ends
    if (Q.jedi_service_suspended && !Q.war) { Q.jedi_service_suspended = 0; Q.jedi_service_act = 1; Q.jedi_generals = 0; }
    SW.anakinTick(Q);
    Q.rim_radical_word = SW.RADICAL_WORDS[Q.rim_radical || 0] || '';
    var fb = SW.forces(Q);
    Q.force_rep = fb.rep; Q.force_sith = fb.sith; Q.force_ratio = fb.ratio;
    SW.trackLevels(Q);
    var ws = SW.warStrength(Q);
    Q.war_rep = SW.round1(ws.rep); Q.war_cis = SW.round1(ws.cis); Q.war_ratio = Math.round(ws.ratio * 100) / 100;
    Q.war_state = Q.war ? SW.warStateWord(Q) : '';
    Q.rim_addressed = Math.round(SW.rimAddressed(Q) * 100);
    Q.unease = Math.floor(Q.grand_plan / 20);
    for (var pb = 0; pb < SW.BLOCS.length; pb++) Q['parties_has_' + SW.BLOCS[pb]] = Q.parties.indexOf(SW.BLOCS[pb]) >= 0 ? 1 : 0;
    Q.pal_display = SW.name(Q, 'pal');
    Q.chancellor_color = SW.color(Q.chancellor_bloc);
    // display helpers
    Q.capital_label = Q.capital;
    Q.faith_r = Math.round(Q.faith);
    Q.corruption_r = Math.round(Q.corruption);
    Q.fear_r = Math.round(Q.fear);
    Q.hardship_r = Math.round(Q.rim_hardship);
    Q.sep_total_r = Math.round(Q.sep_total);
    Q.war_weariness_r = Math.round(Q.war_weariness);
    Q.clones_r = Math.round(Q.clones);
    Q.jedi_strength_r = Math.round(Q.jedi_strength);
    Q.evidence_r = Math.round(Q.evidence);
  };

  // ------------------------------------------------------------------ turn advance
  SW.advanceTurn = function (Q, engine) {
    SW.advanceCalendar(Q);
    // how long Palpatine (or his puppet) has held the Chancellery: the longer, the deeper his grip on the state
    if (Q.pal_chancellor || Q.puppet_chancellor) Q.pal_office_months = (Q.pal_office_months || 0) + (Q.months_per_turn > 0 ? Q.months_per_turn : 0);
    SW.roadNeglect(Q);
    for (var i = 0; i < Q.timers.length; i++) {
      var key = Q.timers[i] + '_timer';
      if (Q[key] > 0) Q[key] -= 1;
    }
    // relations with other blocs fade back toward their natural attitude unless tended
    // leaders' memories of the Caucus fade
    var rf0 = Q.months_per_turn > 0 ? Q.months_per_turn / 3 : 0.1;
    for (var lg in SW.LEADER_START) {
      Q[lg + '_favour'] = Math.max(0, (Q[lg + '_favour'] || 0) - 0.25 * rf0);
      Q[lg + '_grudge'] = Math.max(0, (Q[lg + '_grudge'] || 0) - 0.25 * rf0);
    }
    var REL_BASE = {mod: 42, pal: 38, guild: 22, rim: 32, sec: 28, ind: 40, cis: 12, rfc: 40};
    var rf = Q.months_per_turn > 0 ? Q.months_per_turn / 3 : 0.1;
    for (var rb in REL_BASE) {
      var lb = SW.leader(Q, rb).relBase;
      var base = lb !== undefined ? lb : REL_BASE[rb];
      if (rb === 'pal') base -= SW.jediTies(Q) * 12;
      Q[rb + '_relation'] += (base - Q[rb + '_relation']) * 0.07 * rf;
    }
    SW.relTick(Q, rf);
    SW.wingTick(Q, rf);
    SW.wingEffects(Q, rf);
    SW.programmeTick(Q, rf);
    SW.bureauTick(Q);
    SW.jediTick(Q, rf);
    SW.schemeTick(Q);
    Q.assassination_roll = Math.random();
    var leanOn = (Q.govt_blocs || []).filter(function (b) { return b !== 'rc'; }).concat(Q.minority_support || []);
    if (Q.rc_in_govt && (leanOn.length || SW.isCaucusMinority(Q))) {
      var strain = 0.12;
      for (var gb = 0; gb < leanOn.length; gb++) strain += 0.25 * (SW.firm(Q, leanOn[gb]) - 0.5);
      // a minority with nobody it can count on
      if (SW.isCaucusMinority(Q) && !(Q.minority_support || []).length) strain += 0.2;
      Q.coalition_dissent += Math.max(0.04, strain);
    }
    SW.termsTick(Q);
    SW.mergerCheck(Q);
    SW.cscTick(Q, rf);
    SW.circleTick(Q, rf);
    SW.ideasTick(Q, rf);
    SW.drift(Q);
    SW.secession(Q);
    SW.threatsTurn(Q);
    SW.ministryTurn(Q);
    SW.chancelleryTurn(Q);
    if (Q.months_per_turn > 0 || !Q.finale) {
      SW.computeSupport(Q);
      var rec = {t: Q.date};
      for (var p = 0; p < Q.parties.length; p++) rec[Q.parties[p]] = Q[Q.parties[p] + '_votes'];
      if (!Q.support_records) Q.support_records = [];
      Q.support_records.push(rec);
      if (Q.support_records.length > 200) Q.support_records.shift();
    }
    if (engine && engine.state && engine.state.currentHands && Q.clear_hand) {
      engine.state.currentHands.main = [];
      engine.state.currentHands.main_story = [];
      Q.clear_hand = 0;
    }
  };

  SW.ADVISOR_FACTION = {
    antilles: 'inst', organa: 'inst', breemu: 'inst', valorum: 'inst',
    bendon: 'pacifist', papanoida: 'pacifist', mothma: 'pacifist', amidala: 'pacifist',
    bel_iblis: 'hawk', darsana: 'hawk', farr: 'rimward', tills: 'rimward', chuchi: 'rimward'
  };
  SW.ADVISOR_NAMES = {
    antilles: 'Bail Antilles', organa: 'Bail Organa', breemu: 'Bana Breemu', valorum: 'Finis Valorum',
    bendon: 'Tendau Bendon', papanoida: 'Chi Eekway Papanoida', mothma: 'Mon Mothma', amidala: 'Padmé Amidala',
    bel_iblis: 'Garm Bel Iblis', darsana: 'Darsana', farr: 'Onaconda Farr', tills: 'Meena Tills', chuchi: 'Riyo Chuchi'
  };
  // a leader can join our circle while in the Senate and in the Caucus, and not while serving as our Chancellor
  SW.advisorOk = function (Q, id) {
    var L = SW.LEADERS[id];
    if (!L || SW.CAUCUS_IDS.indexOf(id) < 0) return false;
    if (!SW.factionActive(Q, L.group) || Q['left_' + id] || (Q.rc_chancellor && Q.rc_chancellor_id === id)) return false;
    try { return L.advOk ? !!L.advOk(Q) : (!L.ok || !!L.ok(Q)); } catch (e) { return false; }
  };
  // one of our own senators can take a ministry while free to advise us (other Caucus senators always can)
  SW.ministerFree = function (Q, id) { return SW.CAUCUS_IDS.indexOf(id) < 0 || SW.advisorOk(Q, id); };
  SW.advisorsOfFaction = function (Q, f) {
    var n = 0;
    for (var a in SW.ADVISOR_FACTION) if (Q['adv_' + a] && SW.ADVISOR_FACTION[a] === f) n++;
    return n;
  };
  SW.dropWingAdvisors = function (Q, f) {
    for (var a in SW.ADVISOR_FACTION) if (SW.ADVISOR_FACTION[a] === f && a !== 'valorum') Q['adv_' + a] = 0;
    SW.countAdvisors(Q);
  };
  SW.countAdvisors = function (Q) {
    var n = 0;
    for (var a in SW.ADVISOR_FACTION) if (Q['adv_' + a]) n++;
    Q.n_advisors = n;
    return n;
  };

  // ================================================================== the Separatist threat, reforms in steps,
  // guild money with strings, and blocs that bleed

  // ------------------------------------------------------------------ reform tracks
  // A track is a series of decisions, each a bigger and more lasting change. Its level is read from the
  // flags those decisions set, so the existing reforms keep working as the first steps of their tracks.
  // Each committee's reform paths. committee: the committee whose card passes it ('' = across the committees).
  SW.TRACKS = {
    guilds: {name: 'The guilds', committee: 'finance', steps: ['Regulating the trade guilds', 'Anti-Cartel Legislation', 'Breaking up the Trade Federation'],
      level: function (Q) { return Q.tf_broken_up ? 3 : (Q.anti_cartel ? 2 : ((Q.guild_regulations || 0) >= 1 ? 1 : 0)); }},
    banks: {name: 'The banks', committee: 'finance', steps: ['An audit of the Banking Clan', 'The Banking Clan\'s independence', 'Republic bonds'],
      level: function (Q) { return Q.republic_bonds ? 3 : (Q.banking_independent ? 2 : (Q.banking_audit ? 1 : 0)); }},
    corruption: {name: 'Corruption', committee: 'judiciary', steps: ['The ethics law', 'The Office of Public Integrity', 'Expelling corrupt senators'],
      level: function (Q) { return Q.senators_expelled ? 3 : (Q.integrity_office ? 2 : (Q.anti_corruption ? 1 : 0)); }},
    bureau: {name: 'The bureaucracy', committee: 'judiciary', steps: ['A civil service review', 'The Civil Service Act'],
      level: function (Q) { return Q.bureau_reformed ? 2 : (Q.bureau_reviewed ? 1 : 0); }},
    intelligence: {name: 'Intelligence', committee: 'judiciary', steps: ['An intelligence review', 'The Intelligence Oversight Act', 'The Commission for the Protection of the Republic'],
      level: function (Q) { return Q.compor ? 3 : (Q.intel_oversight ? 2 : ((Q.intel_runs || 0) >= 1 ? 1 : 0)); }},
    military: {name: 'Command of the army', committee: 'security', steps: ['Senate oversight of the army', 'The Senate Command Act'],
      level: function (Q) { return Q.senate_command ? 2 : (Q.army_oversight ? 1 : 0); }},
    guard: {name: 'The Senate\'s guard', committee: 'security', steps: ['The Senate Guard returned to the Senate', 'The Judicial Forces Charter'],
      level: function (Q) { return Q.judicial_charter ? 2 : (Q.senate_guard_reformed ? 1 : 0); }},
    syndicates: {name: 'The syndicates', committee: 'security', steps: ['Patrol fleets on the Rim', 'The campaign against the pirate fleets', 'Breaking the syndicates'],
      level: function (Q) { return Q.syndicates_broken ? 3 : (Q.pirates_crushed ? 2 : (Q.patrol_fleets ? 1 : 0)); }},
    rim: {name: 'The Rim', committee: 'rimaffairs', steps: ['The Rim Relief Act', 'Rim enfranchisement', 'The Rim Assembly'],
      level: function (Q) { return Q.rim_assembly ? 3 : (Q.rim_enfranchised ? 2 : (Q.rim_relief_act ? 1 : 0)); }},
    slavery: {name: 'Slavery', committee: 'rimaffairs', steps: ['A Senate report on slavery', 'Abolition', 'Enforcing abolition'],
      level: function (Q) { return Q.slavery_enforced ? 3 : (Q.slavery_abolished ? 2 : (Q.slavery_report ? 1 : 0)); }},
    powers: {name: 'Emergency powers', committee: 'constitution', steps: ['Sunset clauses', 'The Powers Review Act'],
      level: function (Q) { return Q.powers_review ? 2 : (Q.emergency_sunset ? 1 : 0); }},
    office: {name: 'The office of Chancellor', committee: 'constitution', steps: ['Term limits entrenched', 'A constructive vote of no confidence', 'An independent Speaker'],
      level: function (Q) { return (Q.term_limits_protected ? 1 : 0) + (Q.constructive_vonc ? 1 : 0) + (Q.independent_speaker ? 1 : 0); },
      // its first two steps can pass in either order: name the latest one actually passed
      label: function (Q) { return Q.independent_speaker ? 'An independent Speaker' : (Q.constructive_vonc ? 'A constructive vote of no confidence' : 'Term limits entrenched'); }},
    jedi: {name: 'The Order\'s future', committee: 'jedi', steps: ['A campaign for reform', 'The Council accepts attachment', 'A New Jedi Order'],
      level: function (Q) { return Q.new_jedi_order ? 3 : (Q.jedi_reformed ? 2 : ((Q.jedi_reform || 0) >= 3 ? 1 : 0)); }},
    jedi_independence: {name: 'The Order\'s independence', committee: 'jedi', steps: ['The Jedi Independence Amendment', 'The Jedi Service Act', 'A Senate–Jedi Compact'],
      level: function (Q) { return Q.jedi_compact ? 3 : (Q.jedi_service_act ? 2 : (Q.jedi_independence ? 1 : 0)); }},
    hhc: {name: 'High Human Culture', committee: '', steps: ['The Rights of Sentience', 'A diverse officer corps', 'Human-first groups investigated', 'High Human Culture discredited'],
      level: function (Q) { return Q.hhc_discredited ? 4 : ((Q.sentience_rights ? 1 : 0) + (Q.officer_corps ? 1 : 0) + (Q.hhc_investigated ? 1 : 0)); }}
  };
  SW.trackSteps = function (Q, ids) {
    var n = 0;
    for (var i = 0; i < ids.length; i++) n += SW.TRACKS[ids[i]].level(Q);
    return n;
  };
  SW.trackLevels = function (Q) {
    var tot = 0;
    for (var id in SW.TRACKS) { var l = SW.TRACKS[id].level(Q); Q['track_' + id] = l; tot += l; }
    Q.track_total = tot;
    return tot;
  };

  // ------------------------------------------------------------------ the Separatists grow every year
  SW.SEP_GROWTH = 1;          // momentum gained in a year in which nothing is done for the Rim
  SW.SEP_PUSH = 0.1;          // separatism added per quarter for each point of momentum
  SW.PAL_REGION = {core: 1.4, colonies: 1.3, midrim: 0.8, outer: 0.5, corporate: 0.6};
  // How far the Caucus has addressed the Rim's grievances (0 = not at all, 1 = fully).
  SW.rimAddressed = function (Q) {
    if (Q.rim_assembly) return 1;
    var a = SW.TRACKS.rim.level(Q) * 0.2 + SW.TRACKS.slavery.level(Q) * 0.08 + SW.TRACKS.syndicates.level(Q) * 0.08 +
      (Q.anti_corruption ? 0.05 : 0) + (Q.bl_relief >= 1 ? 0.05 : 0) + (Q.federal_compact ? 0.3 : 0) +
      Math.min(Q.rim_relief || 0, 3) * 0.07 + Math.min(Q.slavery_campaign || 0, 2) * 0.04 + SW.clamp(((Q.rim_relation || 30) - 40) / 200, -0.05, 0.15);
    return SW.clamp(a, 0, 1);
  };
  SW.separatistYear = function (Q) {
    var a = SW.rimAddressed(Q);
    Q.rim_addressed = Math.round(a * 100);
    if (Q.date < 24 || Q.federal_compact || Q.peace_achieved || Q.war_won || Q.recognized_cis || SW.off('sepgrow')) { Q.sep_growing = 0; return; }
    Q.sep_momentum = (Q.sep_momentum || 0) + SW.SEP_GROWTH * (1 - a) * (Q.rim_charter ? 0.5 : 1);
    if (a >= 0.6) Q.sep_momentum *= 0.85;
    if (Q.war) Q.droid_armies += 0.5 * (1 - a);
    Q.sep_growing = a < 0.6 ? 1 : 0;
  };

  // ------------------------------------------------------------------ the war: strength, worlds lost and won
  SW.warStrength = function (Q) {
    var rep = Q.clones * 0.6 + Q.judicial_forces * 0.25 + Q.member_forces * 0.2 + Q.jedi_strength * 0.25 + (Q.navy_loyalty - 50) / 50 +
      (Q.hutt_deal ? 0.6 : 0) + (Q.senate_command ? 0.3 : 0) + (Q.new_jedi_order ? 0.3 : 0);
    var cis = Q.droid_armies + (Q.guild_embargo * 0.2);
    return {rep: rep, cis: cis, ratio: cis > 0 ? Math.max(0, rep) / cis : 2};
  };
  // Whose side the Sith Lord's hand is on: he holds the droid armies back while he rules the Republic.
  SW.sidiousHand = function (Q) {
    if (Q.sidious_fled) return 'confederacy';
    if (Q.sidious_defeated || Q.sidious_gone) return 'none';
    if (Q.pal_chancellor || Q.puppet_chancellor) return 'republic';
    return 'presses';
  };
  // How the war stands, all things counted: the front, the two sides' strength and the worlds already lost.
  // Positive: the Republic is winning. Negative: the Confederacy is.
  SW.warScore = function (Q) {
    if (!Q.war) return 9;
    var ws = SW.warStrength(Q);
    return Q.war_balance + (Math.min(1.5, ws.ratio) - 1) * 6 - (Q.worlds_lost || 0) * 0.5;
  };
  // How the war stands, in a word, for the Forces tab.
  SW.warStateWord = function (Q) {
    var sc = SW.warScore(Q);
    return sc >= SW.SITH_SCORE + 1 ? 'won' : (sc > SW.FALL_SCORE ? 'balance' : 'lost');
  };
  // Loyalist worlds on each front, from the edge of the war toward the Core, and the region whose delegations they hold.
  SW.LOYAL_WORLDS = {
    outer: [['Christophsis', 'outer'], ['Ryloth', 'outer'], ['Saleucami', 'outer'], ['Felucia', 'outer'], ['Mygeeto', 'outer']],
    mid: [['Rodia', 'midrim'], ['Malastare', 'midrim'], ['Bothawui', 'midrim'], ['Kashyyyk', 'midrim'], ['Naboo', 'midrim']],
    core: [['Anaxes', 'core'], ['Ord Mantell', 'colonies'], ['Kuat', 'core'], ['Corellia', 'core'], ['Alderaan', 'core']]
  };
  SW.FRONT_DEPTH = {outer: 0, mid: 0.5, core: 1};
  SW.BREAKTHROUGH = 1.2;      // chance of a breakthrough each quarter, per point the Confederacy's strength exceeds ours (as a share)
  SW.recountSecession = function (Q) {
    var tot = 0, base = 0;
    for (var j = 0; j < SW.REGIONS.length; j++) {
      var r = SW.REGIONS[j];
      Q[r] = SW.BASE_WEIGHTS[r] * (1 - (Q[r + '_seceded'] || 0));
      tot += SW.BASE_WEIGHTS[r] * (Q[r + '_seceded'] || 0); base += SW.BASE_WEIGHTS[r];
    }
    Q.seceded_total = Math.round(100 * tot / base);
  };
  // Each quarter of war (and each day of the finale), a stronger Confederacy may break through somewhere.
  SW.warWorldsTick = function (Q, f) {
    if (!Q.war || Q.world_fall_ready || Q.world_lib_ready || Q.game_ending || SW.off('worlds')) return;
    var ws = SW.warStrength(Q);
    var weak = null, wv = 99;
    for (var i = 0; i < SW.FRONTS.length; i++) {
      var fr = SW.FRONTS[i], v = SW.front(Q, fr);
      if ((Q['lost_' + fr] || 0) < 5 && v < wv) { wv = v; weak = fr; }
    }
    var p = 0;
    if (ws.ratio < 1) p += (1 - ws.ratio) * SW.BREAKTHROUGH;
    if (wv <= -3) p += Math.min(0.3, (-wv - 2) * 0.06);
    p = Math.min(0.6, p) * f;
    if (weak && p > 0 && SW.rnd() < p) { Q.world_fall_ready = 1; Q.world_fall_front = weak; return; }
    // liberation: when we are clearly stronger, a front that is advancing retakes its last lost world
    if (ws.ratio >= 1.1) {
      for (var k = 0; k < SW.FRONTS.length; k++) {
        var fl = SW.FRONTS[k];
        if ((Q['lost_' + fl] || 0) > 0 && SW.front(Q, fl) >= 2 && SW.rnd() < 0.35 * f) { Q.world_lib_ready = 1; Q.world_lib_front = fl; return; }
      }
    }
  };
  SW.worldFalls = function (Q) {
    var fr = Q.world_fall_front, k = Q['lost_' + fr] || 0, w = SW.LOYAL_WORLDS[fr][Math.min(4, k)], d = SW.FRONT_DEPTH[fr];
    Q['lost_' + fr] = k + 1;
    Q.fear += 3 + 5 * d; Q.faith -= 1 + 2 * d; Q.jedi_standing -= 2 + 2 * d;
    SW.pushFront(Q, fr, -1); Q.war_balance -= 0.3;
    var r = w[1];
    Q[r + '_seceded'] = Math.min(0.9, (Q[r + '_seceded'] || 0) + 0.03);
    SW.recountSecession(Q);
    Q.world_fall_name = w[0]; Q.world_fall_region = SW.REGION_NAMES[r]; Q.world_fall_front_name = SW.FRONT_NAMES[fr];
    Q.worlds_lost = (Q.worlds_lost || 0) + 1;
    Q.worlds_lost_list = SW.lostWorldsList(Q);
    if (fr === 'core' && Q.lost_core >= 5) Q.coruscant_falls = 1;
    Q.world_fall_ready = 0;
    SW.computeSupport(Q);
  };
  SW.worldLiberated = function (Q) {
    var fr = Q.world_lib_front, k = (Q['lost_' + fr] || 1) - 1, w = SW.LOYAL_WORLDS[fr][Math.max(0, k)], d = SW.FRONT_DEPTH[fr];
    Q['lost_' + fr] = Math.max(0, k);
    Q.fear -= 2 + 2 * d; Q.faith += 1 + d; Q.jedi_standing += 1;
    SW.pushFront(Q, fr, 0.5); Q.war_balance += 0.3;
    var r = w[1];
    Q[r + '_seceded'] = Math.max(0, (Q[r + '_seceded'] || 0) - 0.03);
    SW.recountSecession(Q);
    Q.world_lib_name = w[0]; Q.world_lib_front_name = SW.FRONT_NAMES[fr];
    Q.worlds_liberated = (Q.worlds_liberated || 0) + 1;
    Q.worlds_lost_list = SW.lostWorldsList(Q);
    Q.world_lib_ready = 0;
    SW.computeSupport(Q);
  };
  SW.lostWorldsList = function (Q) {
    var out = [];
    for (var i = 0; i < SW.FRONTS.length; i++) {
      var fr = SW.FRONTS[i];
      for (var k = 0; k < (Q['lost_' + fr] || 0) && k < 5; k++) out.push(SW.LOYAL_WORLDS[fr][k][0]);
    }
    return out.join(', ');
  };

  // ------------------------------------------------------------------ one bloc absorbed by another
  // The bloc's worlds go over to the bloc that absorbs it. If that bloc is not in the Senate (the Separatists
  // after Geonosis), its delegations leave the Republic instead.
  SW.mergeBloc = function (Q, from, into) {
    var seated = Q.parties.indexOf(into) >= 0;
    var lost = 0;
    for (var i = 0; i < SW.REGIONS.length; i++) {
      var r = SW.REGIONS[i], v = Q[r + '_' + from] || 0;
      if (seated) Q[r + '_' + into] = (Q[r + '_' + into] || 0) + v;
      else {
        var tot = 0;
        for (var p = 0; p < Q.parties.length; p++) tot += Q[r + '_' + Q.parties[p]] || 0;
        var sd = Q[r + '_seceded'] || 0, add = (1 - sd) * (tot > 0 ? v / tot : 0);
        Q[r + '_seceded'] = Math.min(0.9, sd + add);
        lost += add * SW.BASE_WEIGHTS[r];
      }
      Q[r + '_' + from] = 0.3;
    }
    Q.parties = Q.parties.filter(function (b) { return b !== from; });
    if ((Q.csc_govt || []).indexOf(from) >= 0) {
      Q.csc_govt = Q.csc_govt.map(function (b) { return b === from ? into : b; }).filter(function (b, i, a) { return b !== 'cis' && a.indexOf(b) === i; });
      if ((Q.csc_govt || []).length && SW.CSC_WEIGHTS[into] && SW.CSC_WEIGHTS[from]) Q['csc_' + into] = (Q['csc_' + into] || 0) + (Q['csc_' + from] || 0);
      Q['csc_' + from] = 0;
    }
    Q['merged_' + from] = into;
    Q['parties_has_' + from] = 0;
    var vacated = false;
    for (var c = 0; c < SW.COMMITTEES.length; c++) if (Q['chair_' + SW.COMMITTEES[c]] === from) { Q['chair_' + SW.COMMITTEES[c]] = ''; vacated = true; }
    if (Q.chancellor_bloc === from) {
      if (seated && into !== 'cis') Q.chancellor_bloc = into;
      else { Q.election_due = 1; Q.govt_fell_now = 1; Q.fall_reason = 'defection'; }
    }
    if ((Q.govt_blocs || []).indexOf(from) >= 0) {
      Q.govt_blocs = Q.govt_blocs.filter(function (b) { return b !== from; });
      if (seated && into !== 'cis' && Q.chancellor_bloc === into && Q.govt_blocs.indexOf(into) < 0) Q.govt_blocs.push(into);
      if (Q.rc_in_govt) Q.coalition_dissent += 1;
    }
    if (Q.walkout_bloc === from) Q.walkout_bloc = '';
    if (Q.strain_bloc === from) Q.strain_bloc = '';
    if (vacated && (Q.govt_blocs || []).length) SW.assignChairs(Q);
    if (lost > 0) {
      SW.recountSecession(Q);
      Q.secession_recent = (Q.secession_recent || 0) + lost / 10;
      if (Q.war) Q.droid_armies += lost / 12;
    }
    SW.senateSession(Q);
  };

  // Our own Rimward wing goes over to the Separatists (or, after Geonosis, leaves the Senate with them).
  SW.wingDefects = function (Q) {
    var share = SW.clamp((Q.rimward_strength || 0) / 100 * 0.5, 0.04, 0.4);
    var seated = Q.parties.indexOf('cis') >= 0;
    for (var i = 0; i < SW.REGIONS.length; i++) {
      var r = SW.REGIONS[i];
      var k = (r === 'outer' || r === 'midrim') ? share * 1.4 : share * 0.6;
      var mv = Q[r + '_rc'] * Math.min(0.8, k);
      if (seated) Q[r + '_cis'] += mv;
      else {
        var tot = 0;
        for (var p = 0; p < Q.parties.length; p++) tot += Q[r + '_' + Q.parties[p]] || 0;
        var sd = Q[r + '_seceded'] || 0;
        Q[r + '_seceded'] = Math.min(0.9, sd + (1 - sd) * (tot > 0 ? mv / tot : 0));
      }
      Q[r + '_rc'] -= mv;
    }
    SW.recountSecession(Q);
    Q.split_share_total = (Q.split_share_total || 0) + share;
    Q.rimward_split = 1; Q.rimward_defected = 1;
    Q.rimward_strength *= 0.25; Q.rad_rimward = 20;
    SW.dropWingAdvisors(Q, 'rimward'); Q.corvane_sway = 0;
    // the wing's leaders go with it
    for (var wl = 0; wl < SW.CAUCUS_IDS.length; wl++) if (SW.LEADERS[SW.CAUCUS_IDS[wl]].group === 'rimward') Q['left_' + SW.CAUCUS_IDS[wl]] = 1;
    SW.countAdvisors(Q);
    SW.normCaucus(Q);
    SW.senateSession(Q);
  };

  // ------------------------------------------------------------------ threats of defection
  // A warning gives the Caucus a few turns. The threat passes only through the normal channels: better relations
  // (for our own wing, a calmer wing), a reform step on the tracks that matter to them, or a rival we backed
  // winning their next leadership challenge. Otherwise it happens.
  SW.THREAT_TURNS = 4;
  SW.maxRimSep = function (Q) { return Math.max(Q.outer_sep || 0, Q.midrim_sep || 0); };
  SW.THREATS = {
    rim: {group: 'rim', kind: 'bloc', into: 'cis', tracks: ['rim', 'slavery', 'syndicates'], hard: ['ardana'],
      start: function (Q) {
        if (Q.parties.indexOf('rim') < 0 || !Q.dooku_movement || Q.rim_defected) return false;
        if (Q.rim_leader_id === 'ardana') return SW.maxRimSep(Q) >= 40 || (Q.rim_radical || 0) >= 3;
        return SW.maxRimSep(Q) >= 55 && Q.rim_relation < 25 && SW.rel(Q, 'rim', 'cis') >= 40;
      }},
    rfc: {group: 'rfc', kind: 'bloc', into: 'cis', tracks: ['rim', 'slavery', 'syndicates'], hard: ['tandeth', 'corvane'],
      start: function (Q) {
        return Q.parties.indexOf('rfc') >= 0 && Q.rfc_kind === 'rimward' && Q.dooku_movement && !Q.rfc_defected &&
          ['tandeth', 'corvane'].indexOf(Q.rfc_leader_id) >= 0 && (SW.maxRimSep(Q) >= 45 || (Q.rim_radical || 0) >= 3);
      }},
    // Jessa Corvane does not lead the wing: she speaks for its radicals, and the Separatists' envoys come to her
    rimward: {group: 'rimward', kind: 'faction', into: 'cis', tracks: ['rim', 'slavery', 'syndicates'], hard: [],
      start: function (Q) {
        return !Q.rimward_split && Q.dooku_movement && Q.corvane_sway &&
          ((Q.rim_radical || 0) >= 3 || (Q.rad_rimward >= 35 && SW.maxRimSep(Q) >= 50));
      }},
    sec: {group: 'sec', kind: 'bloc', into: 'pal', tracks: ['military'], hard: ['tarkin'],
      start: function (Q) {
        return Q.parties.indexOf('sec') >= 0 && !Q.sec_folded && Q.sec_leader_id === 'tarkin' && Q.sec_relation < 25 &&
          Q.parties.indexOf('pal') >= 0 && !Q.pal_disgraced && !Q.sidious_defeated &&
          (Q.pal_chancellor || Q.puppet_chancellor || Q.fear >= 45 || Q.grand_plan >= 50);
      }}
  };
  SW.threatOnGroup = function (Q, g) {
    for (var id in SW.THREATS) if (SW.THREATS[id].group === g && Q[id + '_threat']) return id;
    return '';
  };
  SW.threatTick = function (Q) {
    if (Q.finale || Q.game_ending || !(Q.months_per_turn > 0) || SW.off('threats')) return;
    for (var id in SW.THREATS) {
      var T = SW.THREATS[id];
      if (Q[id + '_threat']) {
        var gone = T.kind === 'bloc' ? Q.parties.indexOf(T.group) < 0 : Q.rimward_split;
        if (gone) { Q[id + '_threat'] = 0; continue; }
        if (Q.time >= Q[id + '_threat_until'] && !Q.threat_due_ready) { Q.threat_due_ready = 1; Q.threat_due_id = id; }
        continue;
      }
      if (Q.threat_warn_ready || Q[id + '_done'] || (Q[id + '_threat_cool'] || 0) > Q.time) continue;
      if (T.start(Q)) { Q.threat_warn_ready = 1; Q.threat_warn_id = id; }
    }
  };
  // display text only: what drives the leader behind a threat, from SW.LEADER_MINDS and SW.LEADERS
  SW.threatMind = function (Q, T) {
    var lid = T.kind === 'bloc' ? Q[T.group + '_leader_id'] : 'corvane';
    var L = SW.LEADERS[lid] || {}, M = SW.LEADER_MINDS[lid] || {};
    Q.threat_motive = M.motive || L.blurb || ' ';
    Q.threat_demand = L.demand ? 'What ' + (L.name || 'their leader') + ' asks of the Caucus is ' + L.demand + '.' : ' ';
  };
  SW.threatBegin = function (Q) {
    var id = Q.threat_warn_id, T = SW.THREATS[id];
    Q.threat_warn_ready = 0;
    if (!T) return;
    Q[id + '_threat'] = 1;
    Q[id + '_threat_until'] = Q.time + SW.THREAT_TURNS;
    Q[id + '_threat_steps'] = SW.trackSteps(Q, T.tracks);
    Q[id + '_threat_dissent'] = Q.rad_rimward || 0;
    Q[id + '_threat_rival'] = 0;
    // a crisis brings the next leadership challenge forward
    if (T.kind === 'bloc') SW.callCongress(Q, T.group, 'crisis'); else Q.faction_leader_timer = 0;
    Q.threat_id = id;
    Q.threat_group_name = T.kind === 'bloc' ? SW.name(Q, T.group) : 'our Rimward wing';
    Q.threat_leader = T.kind === 'bloc' ? (Q[T.group + '_leader'] || SW.leader(Q, T.group).name || '') : 'Jessa Corvane';
    Q[id + '_threat_leader_name'] = Q.threat_leader;
    Q.threats_seen = (Q.threats_seen || 0) + 1;
    SW.threatMind(Q, T);
  };
  // Called at the deadline. Returns '' if the threat comes to pass, or how it was averted.
  SW.threatAverted = function (Q, id) {
    var T = SW.THREATS[id];
    if (Q[id + '_threat_rival']) return 'leader';
    var hard = id === 'rim' && SW.wingRules(Q, 'rim', 'radicals');
    if (SW.trackSteps(Q, T.tracks) > (Q[id + '_threat_steps'] || 0) + (hard ? 1 : 0)) return 'reform';
    if (T.kind === 'bloc' && (Q[T.group + '_relation'] || 0) >= (hard ? 55 : 40)) return 'relations';
    if (T.kind === 'faction' && ((Q.rad_rimward || 0) <= (Q[id + '_threat_dissent'] || 0) - 12 || (Q.rad_rimward || 0) < 30)) return 'relations';
    if (!T.start(Q)) return 'cooled';
    return '';
  };
  SW.threatResolve = function (Q) {
    var id = Q.threat_due_id, T = SW.THREATS[id];
    Q.threat_due_ready = 0;
    if (!T) return;
    Q.threat_id = id;
    Q.threat_group_name = T.kind === 'bloc' ? SW.name(Q, T.group) : 'our Rimward wing';
    Q.threat_leader = T.kind === 'bloc' ? (Q[T.group + '_leader'] || SW.leader(Q, T.group).name || '') : 'Jessa Corvane';
    Q.threat_old_leader = Q[id + '_threat_leader_name'] || Q.threat_leader;
    SW.threatMind(Q, T);
    var how = SW.threatAverted(Q, id);
    Q[id + '_threat'] = 0;
    Q.threat_how = how;
    Q.threat_averted = how ? 1 : 0;
    if (how) { Q[id + '_threat_cool'] = Q.time + 10; Q.threats_averted = (Q.threats_averted || 0) + 1; if (id === 'rimward') Q.corvane_sway = 0; return; }
    Q[id + '_done'] = 1;
    Q.threats_happened = (Q.threats_happened || 0) + 1;
    Q.threat_left_senate = Q.parties.indexOf('cis') < 0 && id !== 'sec' ? 1 : 0;
    if (id === 'rim') { SW.mergeBloc(Q, 'rim', 'cis'); Q.rim_defected = 1; Q.fear += 3; }
    else if (id === 'rfc') { SW.mergeBloc(Q, 'rfc', 'cis'); Q.rfc_defected = 1; Q.fear += 2; }
    else if (id === 'rimward') { SW.wingDefects(Q); Q.fear += 2; }
    else if (id === 'sec') { SW.mergeBloc(Q, 'sec', 'pal'); Q.sec_folded = 1; Q.navy_loyalty -= 6; Q.grand_plan += 3; }
  };

  // ------------------------------------------------------------------ blocs that bleed
  // Over the years the Core Moderates and the Independents lose their natural support, to the Caucus or to Palpatine
  // (the Independents also to the Separatists and the Rimward Coalition); the Security Bloc bleeds to Palpatine.
  SW.BLEED = 0.5;             // share of their natural size the Moderates and Independents have lost by 19 BBY
  SW.bleedFrac = function (Q) { return SW.BLEED * SW.clamp((Q.date || 0) / 168, 0, 1); };
  SW.bleedShare = function (Q) {
    return SW.clamp(0.55 + ((Q.mod_relation || 45) - 45) / 100 + 0.06 * SW.clamp(Q.rc_momentum || 0, -5, 5) + 0.06 * Math.min(3, Q.evidence_public || 0) +
      0.02 * Math.min(10, SW.reformCount(Q)) - (Q.pal_chancellor ? 0.08 : 0) - Math.max(0, Q.corruption - 70) / 300 - Math.max(0, Q.fear - 40) / 300, 0.2, 0.8);
  };
  // Where the support the Moderates and Independents lose in a region goes.
  SW.bleedExtra = function (Q, rg, bleed, share, cisIn, rimIn) {
    var S0 = START_SUPPORT[rg], extra = {rc: 0, pal: 0, rim: 0, cis: 0};
    var lostMod = S0.mod * bleed, lostInd = S0.ind * bleed;
    extra.rc += lostMod * share; extra.pal += lostMod * (1 - share);
    var sepR = (rg === 'outer' || rg === 'midrim' || rg === 'corporate') ? (Q[rg + '_sep'] || 0) : 0;
    var wCis = cisIn ? 0.35 * Math.min(1, sepR / 60) : 0;
    var wRim = rimIn && (rg === 'outer' || rg === 'midrim') ? 0.3 * Math.min(1, Q.rim_hardship / 50) : 0;
    var wRP = Math.max(0.3, 1 - wCis - wRim);
    extra.rc += lostInd * wRP * share; extra.pal += lostInd * wRP * (1 - share);
    extra.rim += lostInd * wRim; extra.cis += lostInd * wCis;
    return extra;
  };
  // The shares of Palpatine's bloc made up of centrists who drifted to him, and of Security Bloc hawks he
  // absorbed or subverted. Once he is unmasked they vote by their own lights again.
  SW.palBorrowed = function (Q) {
    if (SW.off('bleed')) return {centre: 0, hawks: 0};
    var bleed = SW.bleedFrac(Q), share = SW.bleedShare(Q), got = 0, hawks = 0, all = 0;
    for (var j = 0; j < SW.REGIONS.length; j++) {
      var rg = SW.REGIONS[j], w = Q[rg] || 0, S0 = START_SUPPORT[rg];
      got += w * SW.bleedExtra(Q, rg, bleed, share, false, false).pal;
      // (the Security Bloc's natural size, swollen by fear and war, as in the drift)
      var secSize = S0.sec * Math.max(0.2, 1 + (Q.fear - 20) / 25 + (Q.war ? 0.3 : 0));
      hawks += w * secSize * ((Q.merged_sec === 'pal' ? 0.8 : 0) + (Q.pal_was_chancellor ? 0.08 : 0));
      all += w * (Q[rg + '_pal'] || 0);
    }
    if (all <= 0) return {centre: 0, hawks: 0};
    var c = SW.clamp(got / all, 0, 0.6), h = SW.clamp(hawks / all, 0, 0.6 - c);
    return {centre: c, hawks: h};
  };
  SW.secSubversion = function (Q) {
    if (Q.sidious_defeated || Q.pal_disgraced) return 0;
    return SW.clamp(((Q.pal_chancellor || Q.puppet_chancellor) ? 0.08 : 0) + Math.max(0, Q.fear - 45) / 250 + (Q.grand_plan || 0) / 800, 0, 0.2);
  };

  // ------------------------------------------------------------------ High Human Culture, pirates, Sidious's flight
  SW.hhcPush = function (Q) { return Q.hhc_discredited ? 0 : Math.min(0.2, (Q.hhc_heat || 0) * 0.03); };
  SW.HHC_KINDS = ['core', 'senate', 'military'];
  SW.hhcEvent = function (Q) {
    Q.core_pal += 0.4; Q.colonies_pal += 0.3;
    Q.sep_momentum = (Q.sep_momentum || 0) + 0.15;
    Q.hhc_heat = (Q.hhc_heat || 0) + 1 + (SW.wingRules(Q, 'mod', 'old_families') ? 0.5 : 0);
    Q.hhc_events = (Q.hhc_events || 0) + 1;
    if (Q.hhc_kind === 'military') Q.navy_loyalty -= 1;
    if (Q.hhc_kind === 'core') Q.fear += 1;
    if (Q.hhc_kind === 'senate') Q.pal_relation += 2;
    Q.hhc_ready = 0;
    SW.computeSupport(Q);
  };
  // ------------------------------------------------------------------ the Rim radicalises
  // Before Dooku's declaration, stories from the Rim show where hardship and corruption are driving it. Each is told once.
  SW.RIM_STORIES = {
    ordmantell: {cause: 'hardship', region: 'midrim', heading: 'Bread Lines on Ord Mantell'},
    kessel: {cause: 'hardship', region: 'outer', heading: 'The Kessel Mines Go Quiet'},
    rodia: {cause: 'hardship', region: 'midrim', heading: 'Fever Season on Rodia'},
    ryloth: {cause: 'hardship', region: 'outer', heading: 'The Ryloth Convoy'},
    vote: {cause: 'corruption', region: 'outer', heading: 'A Vote for Sale'},
    customs: {cause: 'corruption', region: 'midrim', heading: 'The Hydian Way Customs Scandal'},
    relief: {cause: 'corruption', region: 'outer', heading: 'Relief That Never Came'},
    census: {cause: 'corruption', region: 'midrim', heading: 'The Census Fraud'}
  };
  // The story for whichever driver is further over its line (relative to the line); '' if none is left to tell.
  SW.pickRimStory = function (Q) {
    var h = (Q.rim_hardship - SW.SEP_HARDSHIP_LINE) / SW.SEP_HARDSHIP_LINE, c = (Q.corruption - SW.SEP_CORRUPTION_LINE) / SW.SEP_CORRUPTION_LINE;
    var causes = [];
    if (h > 0) causes.push(['hardship', h]);
    if (c > 0) causes.push(['corruption', c]);
    causes.sort(function (a, b) { return b[1] - a[1]; });
    for (var i = 0; i < causes.length; i++) {
      for (var id in SW.RIM_STORIES) if (SW.RIM_STORIES[id].cause === causes[i][0] && !Q['rim_story_done_' + id]) return id;
    }
    return '';
  };
  SW.rimStoryTick = function (Q) {
    if (Q.dooku_movement || Q.finale || Q.game_ending || Q.date < 24 || !(Q.months_per_turn > 0) || SW.off('rimradical')) return;
    if (!Q.rim_story_next) Q.rim_story_next = Q.time + 3;
    if (Q.time < Q.rim_story_next || Q.rim_story_ready) return;
    var id = SW.pickRimStory(Q);
    if (!id) return;
    var S = SW.RIM_STORIES[id];
    Q.rim_story_ready = 1; Q.rim_story = id; Q.rim_story_heading = S.heading; Q.rim_story_region = S.region; Q.rim_story_cause = S.cause;
    Q['rim_story_done_' + id] = 1;
    Q.rim_story_next = Q.time + 3 + Math.floor(SW.rnd() * 3);
  };
  SW.rimStoryEvent = function (Q) {
    var r = Q.rim_story_region || 'outer', other = r === 'outer' ? 'midrim' : 'outer';
    Q[r + '_sep'] += 3; Q[other + '_sep'] += 1;
    Q.rim_stories = (Q.rim_stories || 0) + 1;
    Q.rim_story_ready = 0;
  };

  // The Rim's politicians radicalise: every year from month 60 in which the Caucus has neither tackled slavery nor
  // enfranchised the Rim, our Rimward wing and the Rimward Coalition move a step closer to Dooku (0 to 3).
  SW.RADICAL_WORDS = ['', 'Losing patience with the Caucus', 'Led by radicals', 'Looking for a way out'];
  SW.RADICAL_HEADINGS = ['', 'The Rim Loses Patience', 'The Radicals Take Over', 'The Rim Looks for a Way Out'];
  SW.rimTackled = function (Q) {
    return !!(Q.slavery_report || Q.slavery_abolished || (Q.slavery_campaign || 0) >= 1 || Q.rim_enfranchised);
  };
  SW.rimRadicalGroups = function (Q) {
    return {
      wing: !Q.rimward_split && !Q.rimward_defected,
      coalition: Q.parties.indexOf('rim') >= 0,
      rfc: Q.parties.indexOf('rfc') >= 0 && Q.rfc_kind === 'rimward'
    };
  };
  SW.rimRadicalYear = function (Q) {
    if (Q.date < 60 || Q.finale || Q.game_ending || SW.off('rimradical')) return;
    var g = SW.rimRadicalGroups(Q);
    if (!g.wing && !g.coalition && !g.rfc) return;
    if (SW.rimTackled(Q)) { if ((Q.rim_radical || 0) > 0) Q.rim_radical -= 1; if (Q.rim_radical < 2 && !Q.rimward_threat) Q.corvane_sway = 0; return; }
    if ((Q.rim_radical || 0) >= 3) return;
    Q.rim_radical = (Q.rim_radical || 0) + 1;
    Q.rim_radical_ready = 1;
  };
  SW.rimRadicalEvent = function (Q) {
    var lv = Q.rim_radical || 0, g = SW.rimRadicalGroups(Q);
    Q.rim_radical_ready = 0; Q.rr_level = lv; Q.rr_heading = SW.RADICAL_HEADINGS[Math.min(3, lv)] || '';
    Q.rr_wing = g.wing ? 1 : 0; Q.rr_coalition = g.coalition ? 1 : 0; Q.rr_rfc = g.rfc ? 1 : 0;
    Q.rr_corvane_new = 0; Q.rr_ardana_new = 0; Q.rr_tandeth_new = 0;
    if (lv === 1) {
      if (g.wing) Q.rad_rimward += 8;
      if (g.coalition) Q.rim_relation -= 6;
      if (g.rfc) Q.rfc_relation -= 6;
    } else if (lv === 2) {
      if (g.wing) { if (!Q.corvane_sway) { Q.corvane_sway = 1; Q.rr_corvane_new = 1; } Q.rad_rimward += 6; }
      if (g.coalition) { if (Q.rim_leader_id !== 'ardana') { SW.setLeader(Q, 'rim', 'ardana'); Q.rr_ardana_new = 1; } Q.rim_relation -= 4; }
      if (g.rfc) { if (['tandeth', 'corvane'].indexOf(Q.rfc_leader_id) < 0) { SW.setLeader(Q, 'rfc', 'tandeth'); Q.rr_tandeth_new = 1; } Q.rfc_relation -= 4; }
    } else if (lv >= 3) {
      if (g.wing) Q.rad_rimward += 6;
      if (g.coalition) Q.rim_relation -= 4;
      if (g.rfc) Q.rfc_relation -= 4;
    }
    SW.normCaucus(Q);
  };
  SW.PIRATE_ROUTES = ['the Corellian Run', 'the Hydian Way', 'the Perlemian Trade Route', 'the Rimma Trade Route', 'the Triellus Trade Route'];
  SW.PIRATE_GANGS = ['Weequay raiders', 'Nikto corsairs', 'a Hutt-backed pirate fleet', 'Black Sun privateers', 'Zygerrian slavers'];
  SW.pirateRaid = function (Q) {
    var cb = Q.chancellor_bloc;
    var regs = ['outer', 'midrim', 'colonies'];
    for (var i = 0; i < regs.length; i++) {
      if (cb && Q[regs[i] + '_' + cb] !== undefined) Q[regs[i] + '_' + cb] *= 0.975;
      if (Q.parties.indexOf('sec') >= 0) Q[regs[i] + '_sec'] += 0.4;
    }
    Q.trade = (Q.trade || 0) - 3;
    Q.rim_hardship += 1;
    Q.pirate_raids = (Q.pirate_raids || 0) + 1;
    Q.pirates_ready = 0;
    SW.computeSupport(Q);
  };
  // the Republic's treaty with the Hutt clans: fast lanes to the Rim, and the syndicates beyond the law's reach
  // does the government want the deal? Palpatine's always does; others only when the war is going badly
  SW.huttGovWants = function (Q) { return Q.chancellor_bloc === 'pal' || SW.warStrength(Q).ratio < 0.8 ? 1 : 0; };
  SW.huttDeal = function (Q, forced) {
    Q.hutt_deal = 1; Q.hutt_deal_forced = forced ? 1 : 0;
    Q.corruption += forced ? 2 : 8; Q.trade = (Q.trade || 0) + 8;
    SW.pushFront(Q, 'outer', 3);
    Q.rim_hardship -= 2;
  };
  // Black Sun's enforcers on Coruscant, for hire to a Sith Lord, for as long as the syndicates stand
  SW.blackSun = function (Q) {
    if (!Q.finale || Q.syndicates_broken || Q.sidious_fled || Q.hunt_frozen || SW.off('blacksun')) return 0;
    return Math.max(0.4, 1 - 0.3 * SW.TRACKS.syndicates.level(Q));
  };
  SW.FLEE_SCORE = 0;          // a cornered Sith Lord escapes to the Confederacy when the war stands below this
  SW.SITH_SCORE = 1;          // with Sidious at its head, the Confederacy wins unless the war stands at least this well
  SW.FALL_SCORE = -2;         // with Sidious gone, the Republic still falls if the war stands this badly
  // Beaten on Coruscant, does he get away to a Confederacy that is winning its war?
  SW.sidiousEscapes = function (Q) {
    if (!Q.war || Q.sidious_gone || Q.sidious_fled || Q.hunt_routes || SW.off('flee')) return false;
    if (SW.warScore(Q) >= SW.FLEE_SCORE) return false;
    SW.sidiousFlees(Q); Q.sidious_escaped = 1;
    return true;
  };
  SW.sidiousFlees = function (Q) {
    Q.sidious_fled = 1; Q.sidious_flee_ready = 0;
    Q.pal_disgraced = 1;
    for (var i = 0; i < SW.REGIONS.length; i++) Q[SW.REGIONS[i] + '_pal'] *= 0.7;
    Q.droid_armies += 1.5; Q.fear += 5;
    if (Q.finale) Q.finale_day = 13;
    SW.computeSupport(Q);
  };

  // ------------------------------------------------------------------ the search for the Sith
  // The Caucus does not know who the Sith Lord is. What it knows moves through stages, each needing the one before:
  // 0 rumours, 1 a Sith presence, 2 a hidden hand behind the crises, 3 close to power (a shortlist of suspects),
  // 4 a name. Evidence is the weight of proof; the stage is what the Caucus knows. The search never goes backwards.
  SW.STAGE_NAMES = ['Rumours', 'A Sith presence', 'A hidden hand', 'Close to power', 'A name'];
  SW.SUSPECT_IDS = ['amedda', 'pestage', 'free_taa', 'dod'];
  SW.SUSPECTS = {
    amedda: {name: 'Mas Amedda', role: 'the Vice Chair of the Senate',
      finding: 'The Vice Chair has sold places on the Senate\'s agenda for years, through a cousin on Champala who keeps the accounts. But the calendar shows a man who takes his instructions from someone else, by appointment and late in the evening, and never gives any of his own.'},
    pestage: {name: 'Sate Pestage', role: 'a fixer in the Senate\'s back offices',
      finding: 'Pestage sells appointments in the Senate\'s back offices to anyone who can pay, and keeps careful accounts of who paid what. One name in his accounts never pays at all. In his calendar it is a standing meeting, twice a week, with someone he calls only "the client".'},
    free_taa: {name: 'Orn Free Taa', role: 'the Senator of Ryloth',
      finding: 'Orn Free Taa takes money from the spice cartels and the slavers of Ryloth, and spends it in the bars of the Uscru district. The trail is long, and every step of it is ordinary greed. None of it leads anywhere near a Sith.'},
    dod: {name: 'Lott Dod', role: 'the Trade Federation\'s senator',
      finding: 'Lott Dod\'s accounts show money from Damask Holdings arriving every quarter for years, in sums that rose with every Trade Federation vote he delivered. He was being paid. Whoever paid him is still at the other end of the transfers.'}
  };
  SW.sithPresence = function (Q) { return !!(Q.sith_presence || Q.sith_told || Q.gunray_testified || Q.gunray_convicted || Q.jedi_suspicion >= 3 || Q.dooku_turned); };
  SW.sithPattern = function (Q) { return !!(Q.damask_seen || (Q.money_trail || 0) >= 2 || Q.gunray_testified || Q.gunray_convicted || Q.tf_probe || Q.banking_audit || Q.ff_exposed); };
  SW.sithCoruscant = function (Q) {
    return !!(Q.labyrinth_seen || Q.kamino_traced || (Q.slicer_runs || 0) >= 2 || Q.intel_runs >= 1 || Q.valorum_networks_used || Q.gunray_result === 'talked' ||
      (Q.geonosis_seen && Q.jedi_relation >= 50) || Q.jedi_suspicion >= 6);
  };
  SW.sithStage = function (Q) {
    if (Q.sith_named) return 4;
    var s = 0;
    if (SW.sithPresence(Q)) s = 1;
    if (s === 1 && Q.evidence >= 3 && SW.sithPattern(Q)) s = 2;
    if (s === 2 && Q.evidence >= 5 && SW.sithCoruscant(Q)) s = 3;
    return Math.max(s, Math.min(3, Q.sith_stage_max || 0));
  };
  SW.updateSithStage = function (Q) {
    var s = SW.sithStage(Q);
    Q.sith_stage = s; Q.sith_stage_max = Math.max(Q.sith_stage_max || 0, s);
    Q.sith_stage_name = SW.STAGE_NAMES[s];
    var open = SW.openSuspects(Q);
    Q.suspects_open = open.length;
    Q.suspects_open_text = open.map(function (id) { return SW.SUSPECTS[id].name + ', ' + SW.SUSPECTS[id].role; }).join('; ');
    return s;
  };
  SW.openSuspects = function (Q) { return SW.SUSPECT_IDS.filter(function (s) { return !Q['suspect_' + s]; }); };
  SW.nextOpenSuspect = function (Q) { return SW.openSuspects(Q)[0] || ''; };
  // A suspect is cleared: guilty of something, but not of this. how: 'look', 'review', 'arrest' or 'raid'.
  SW.clearSuspect = function (Q, s, how) {
    if (!SW.SUSPECTS[s] || Q['suspect_' + s]) return false;
    Q['suspect_' + s] = 1;
    if (s === 'free_taa') { Q.evidence += 0.2; Q.corruption -= 1; } else Q.evidence += 0.4;
    if (s === 'dod') Q.guild_relation -= 3;
    Q.suspect_last = s; Q.suspect_last_name = SW.SUSPECTS[s].name; Q.suspect_last_finding = SW.SUSPECTS[s].finding;
    // the Vice Chair's files: found by investigation, they can be leaked; an arrest is already public
    if (s === 'amedda' && how !== 'arrest' && !Q.amedda_arrested && !Q.amedda_removed) Q.amedda_files_ready = 1;
    if (!SW.openSuspects(Q).length && !Q.sith_named) Q.sith_name_ready = 1;
    Q.suspects_open = SW.openSuspects(Q).length;
    return true;
  };
  // the Shadow Investigation is always on the table once it is open: each line of inquiry takes the turn, and the investigators need two more
  SW.investigateAct = function (Q) { Q.turn_actions = (Q.turn_actions || 0) + 1; Q.investigate_timer = 2; Q.investigated_at = Q.time; };
  // after he is named, the case against him: briefed to senators and justices, and the money or his records followed once more
  SW.caseWork = function (Q) { if (Q.sith_named) Q.case_work = (Q.case_work || 0) + 1; SW.caseBuilt(Q); };
  SW.caseBuilt = function (Q) { Q.case_built = (Q.case_briefed && (Q.case_work || 0) >= 1) ? 1 : 0; return !!Q.case_built; };
  SW.nameSith = function (Q, how) {
    Q.sith_named = 1; Q.sith_named_by = how || 'elimination'; Q.sith_name_ready = 0;
    for (var i = 0; i < SW.SUSPECT_IDS.length; i++) Q['suspect_' + SW.SUSPECT_IDS[i]] = 1;
    SW.updateSithStage(Q);
  };

  // ------------------------------------------------------------------ the hunt for Darth Sidious
  // How much Sidious knows of the hunt (0-10). At 5 he brings his plans forward; at 8 he moves at once.
  SW.FINALE_DATE = 171;
  SW.raiseAlarm = function (Q, amt, atLeast) {
    Q.sith_alarm = SW.clamp(Math.max((Q.sith_alarm || 0) + (amt || 0), atLeast || 0), 0, 10);
    if (Q.sith_alarm >= 5 && !Q.sith_forward) {
      Q.sith_forward = 1; Q.grand_plan += 8; Q.scheme_timer = 0;
      Q.finale_date = Math.min(Q.finale_date || SW.FINALE_DATE, Math.max(Q.date + 12, 159));
      Q.sith_alarm_ready = 1;
    }
    if (Q.sith_alarm >= 8 && !Q.sith_moving) {
      Q.sith_moving = 1;
      Q.finale_date = Math.min(Q.finale_date || SW.FINALE_DATE, Q.date + 1);
      Q.sith_alarm_ready = 1;
    }
    Q.sith_alarm_word = SW.alarmWord(Q);
  };
  // a risky operation: raises his alarm by amt with probability p
  SW.riskAlarm = function (Q, amt, p) { if (SW.rnd() < (p === undefined ? 1 : p)) { SW.raiseAlarm(Q, amt); return 1; } return 0; };
  SW.alarmWord = function (Q) {
    var a = Q.sith_alarm || 0;
    return a >= 8 ? 'He is moving' : (a >= 5 ? 'He knows we are close' : (a >= 2 ? 'He is watchful' : 'He suspects nothing'));
  };
  // How the balance of forces weighs on an arrest: everyone who would answer to him against everyone who would answer to us.
  // Coruscant's own police hold the streets around the Senate when he is arrested: a loyal Force adds as much as a
  // warrant, a disloyal one takes as much away
  SW.csfArrest = function (Q) {
    var c = Q.csf_loyalty >= 0 ? Q.csf_loyalty : 0.5;
    if (SW.off('csf_arrest')) return {score: 0, note: ''};
    return c >= 0.6 ? {score: 0.5, note: ''} : (c < 0.4 ? {score: -0.5, note: 'Coruscant\'s Security Force held the streets for him'} : {score: 0, note: ''});
  };
  SW.arrestForces = function (Q) {
    var r = SW.forces(Q).ratio, sc, note = '';
    if (r >= 1) sc = 1;
    else if (r >= 0.75) sc = 0;
    else if (r >= 0.5) { sc = -1; note = 'his forces outnumbered ours'; }
    else if (r >= 0.33) { sc = -2; note = 'his forces outnumbered ours two to one'; }
    else { sc = -3; note = 'his forces outnumbered ours three to one'; }
    Q.arrest_forces_score = sc; Q.arrest_forces_note = note;
    return {score: sc, note: note, ratio: r};
  };
  // A Caucus Chancellor orders the Sith Lord's arrest. He may flee to a Confederacy at war with us, be taken,
  // or turn his forces on the arrest and force the final showdown.
  SW.chancellorArrest = function (Q) {
    Q.cha_arrest_done = 1;
    var fleeP = 0;
    if (!Q.hunt_routes && Q.war && !SW.off('flee')) fleeP = SW.clamp(0.15 + (Q.sith_alarm || 0) * 0.05 + Math.max(0, -SW.warScore(Q)) * 0.05, 0, 0.7);
    Q.cha_flee_odds = Math.round(fleeP * 100);
    if (fleeP > 0 && SW.rnd() < fleeP) {
      Q.cha_arrest_result = 'fled';
      SW.sidiousFlees(Q); Q.sidious_escaped = 1; Q.sidious_known = 1; Q.evidence_public += 4;
      return;
    }
    // the Last Days begin with the order: everyone who still answers to him, Black Sun included, is called out
    Q.finale = 1; Q.finale_day = 1; Q.months_per_turn = 0; Q.clear_hand = 1;
    // as with the Jedi's arrest, a path carried through counts for more than any one preparation (the Hawks' strike is its own)
    var s = 1.5, miss = [];
    if (Q.warrant) s += 0.5; else miss.push('there was no warrant');
    if (Q.judicial_forces >= 4) s += 0.5; else miss.push('the Judicial Forces were too weak');
    if (Q.senate_jedi_pact || Q.jedi_relation >= 60) s += 0.5; else miss.push('the Jedi were not with us');
    if (Q.evidence >= 10) s += 0.5;
    if (Q.hunt_informant) s += 0.5;
    if (SW.pathDone(Q)) s += 3; else if (!Q.sword_strike) miss.push(SW.PATH_MISSING);
    if (Q.anakin_found && Q.anakin_fall <= 4) s += 1.5;
    else if (Q.anakin_found && Q.anakin_fall >= 6.5) { s -= 2; miss.push('Anakin Skywalker had already gone over to him'); }
    var af = SW.arrestForces(Q), cf = SW.csfArrest(Q);
    s += af.score + cf.score; if (af.note) miss.push(af.note); if (cf.note) miss.push(cf.note);
    // the Senate's own forces moving on a sitting Chancellor: much of the Republic sees a coup, fewer with the officers sworn to the Senate
    if (Q.sword_strike) { s -= Q.officer_oath ? 1 : 2; miss.push('much of the Republic took the Senate\'s own forces for a coup'); }
    s -= (Q.sith_alarm || 0) * 0.3;
    if (Q.grand_plan >= 80) s -= 1;
    s += SW.rnd() * 1.5;
    Q.cha_arrest_score = Math.round(s * 10) / 10;
    Q.cha_arrest_missing = miss.length ? 'It went wrong from the start: ' + miss.join('; ') + '.' : 'Nothing was missing. He was simply ready for us.';
    Q.sidious_known = 1; Q.evidence_public += 4; Q.gambit = 1;
    if (s >= 3.5) {
      Q.cha_arrest_result = 'arrested';
      Q.gambit_kind = 'arrested'; Q.gambit_response_seen = 1; Q.gambit_resolved = 1;
      Q.sidious_defeated = 1; Q.sidious_gone = 1; Q.sidious_method = (Q.sword_strike && Q.evidence < 7) ? 'held' : 'trial'; Q.arrest_result = 'success';
      if (Q.sword_strike) Q.sword_success = 1;
      if (Q.clones >= 3 && !Q.chips_removed && SW.rnd() < SW.clamp((Q.grand_plan - 70) / 60 - (Q.army_oversight ? 0.2 : 0), 0, 0.6)) Q.contingency = 1;
    } else {
      Q.cha_arrest_result = 'resisted';
      Q.gambit_kind = 'resists'; Q.pal_reach_low = (Q.pal_office_months || 0) < 12 ? 1 : 0; Q.fear += 8;
    }
    SW.updateDate(Q);
  };

  // ------------------------------------------------------------------ the turn's checks for all of the above
  SW.threatsTurn = function (Q) {
    SW.threatTick(Q);
    if (SW.off('hutt')) Q.hutt_deal_seen = 1;
    var live = !Q.game_ending && !Q.sidious_defeated;
    // before Dooku's declaration, the Rim radicalises while hardship or corruption is over its line
    SW.rimStoryTick(Q);
    // High Human Culture shows itself every few turns until it is discredited
    if (!Q.hhc_discredited && !Q.finale && !Q.game_ending && Q.date >= 18 && Q.months_per_turn > 0 && !SW.off('hhc')) {
      if (!Q.hhc_next) Q.hhc_next = Q.time + 3;
      if (Q.time >= Q.hhc_next && !Q.hhc_ready) {
        Q.hhc_ready = 1;
        Q.hhc_kind = SW.HHC_KINDS[(Q.hhc_events || 0) % 3];
        Q.hhc_next = Q.time + 5 + Math.floor(SW.rnd() * 3);
      }
    }
    // pirates raid the trade lanes while nothing is done about them, more often as the years go by
    if (!Q.patrol_fleets && !Q.syndicates_broken && !Q.finale && !Q.game_ending && Q.date >= 12 && Q.months_per_turn > 0 && !SW.off('pirates')) {
      if (!Q.pirate_next) Q.pirate_next = Q.time + 5;
      if (Q.time >= Q.pirate_next && !Q.pirates_ready) {
        Q.pirates_ready = 1;
        Q.pirate_route = SW.PIRATE_ROUTES[Math.floor(SW.rnd() * SW.PIRATE_ROUTES.length)];
        Q.pirate_gang = SW.PIRATE_GANGS[Math.floor(SW.rnd() * SW.PIRATE_GANGS.length)];
        Q.pirate_next = Q.time + Math.max(5, 10 - Math.floor(Q.date / 30)) + Math.floor(SW.rnd() * 3);
      }
    }
    // the front gives way: a warning when the war turns against the Republic (again, if it recovers and turns once more)
    if (Q.war && !Q.game_ending) {
      var sc = SW.warScore(Q);
      if (sc < SW.FLEE_SCORE && !Q.war_turning_armed && !Q.war_turning_ready) { Q.war_turning_ready = 1; Q.war_turning_armed = 1; Q.war_turning_count = (Q.war_turning_count || 0) + 1; }
      if (sc >= 2) Q.war_turning_armed = 0;
    }
    // an exposed or escaped Sith Lord, with the Confederacy winning, goes to them
    var ws = SW.warStrength(Q);
    if (live && Q.war && !Q.sidious_fled && !Q.finale && !Q.hunt_routes && SW.warScore(Q) < SW.FLEE_SCORE && !SW.off('flee') && !Q.pal_chancellor && !Q.puppet_chancellor &&
        (Q.sidious_free || (Q.sidious_known && Q.evidence_public >= 3) || (Q.premature_accusations >= 1 && Q.evidence_public >= 3))) Q.sidious_flee_ready = 1;
    // even with Palpatine gone, admirals with a navy that answers to them may take the Republic
    if (Q.finale && Q.sidious_defeated && !Q.game_ending && !Q.admirals_coup && Q.navy_loyalty < 50 && !Q.hhc_discredited && !SW.wingRules(Q, 'sec', 'const_hawks') &&
        Q.emergency_powers > 0 && !Q.admirals_strike_ready && SW.rnd() < (Q.cir_lost_admiralty ? 0.45 : 0.3)) Q.admirals_strike_ready = 1;
  };

  // ------------------------------------------------------------------ endings
  SW.safeguardCount = function (Q) {
    // a disbanded clone army counts as the army safeguard
    return Q.emergency_sunset + Q.term_limits_protected + ((Q.army_oversight || !Q.kamino_army) ? 1 : 0) + Q.senate_guard_reformed + Q.jedi_independence +
      Q.banking_independent + Q.rim_enfranchised + Q.anti_corruption + (Q.integrity_office ? 1 : 0) + (Q.powers_review ? 1 : 0) + (Q.senate_command ? 1 : 0);
  };
  // The Federal Compact: a Senate bill that ends (or forestalls) the war, if it survives someone's sabotage
  SW.compactSabotage = function (Q) {
    if (Q.dooku_turned) return 0;
    return SW.clamp(0.3 + Q.grand_plan / 300 - (Q.evidence >= 6 ? 0.15 : 0) - (Q.jedi_suspicion >= 6 ? 0.1 : 0) - (Q.satine_mediation ? 0.1 : 0), 0.05, 0.9);
  };
  SW.federalCompact = function (Q) {
    var st = SW.stance(Q, {mod: 0.55, guild: 0.5, rim: 0.8, sec: 0.15, ind: 0.75, pal: 0.1, cis: 0.9}, true);
    var lift = (Q.war_weariness - 25) / 120 + (Q.satine_mediation ? 0.05 : 0) + (Q.dooku_turned ? 0.1 : 0) + (Q.war && Q.war_balance < 0 ? 0.05 : 0);
    st.mod += lift + Q.rim_enfranchised * 0.1; st.ind += lift + Q.rim_enfranchised * 0.1; st.guild += lift / 2;
    if (SW.wingRules(Q, 'ind', 'neutralists')) st.ind += 0.1;
    if (SW.wingRules(Q, 'guild', 'mic')) st.guild -= 0.15;
    for (var sb in st) st[sb] = SW.clamp(st[sb], 0, 1);
    Q.fc_vote = SW.vote(Q, st, 1, 'peace');
    Q.vote_html = SW.voteBanner('The Federal Compact', Q.fc_vote);
    Q.fc_passed = Q.fc_vote >= 50 ? 1 : 0;
    Q.fc_sabotaged = 0;
    if (!Q.fc_passed) return;
    if (SW.rnd() < SW.compactSabotage(Q)) { Q.fc_sabotaged = 1; Q.peace_talks = 1; Q.fear += 6; Q.war_weariness += 3; }
    else { Q.federal_compact = 1; Q.war = 0; Q.peace_achieved = 1; Q.outer_sep -= 20; Q.midrim_sep -= 15; Q.corporate_sep -= 15; Q.fear -= 10; Q.faith += 5; }
  };
  // the odds that charges before the Senate stick: strong evidence, a warrant, the Jedi's suspicion and our own committee help
  SW.chargesOdds = function (Q) {
    var p = 0.2 + (Q.evidence - 7) * 0.2 + (Q.warrant ? 0.1 : 0) + (Q.jedi_suspicion >= 6 ? 0.1 : 0) + (Q.chair_judiciary === 'rc' ? 0.1 : 0) +
      (Q.senate_resolve >= 3 ? 0.05 : 0) - ((Q.evidence_public || 0) < 1 ? 0.1 : 0);
    if (Q.dooku_turned) p = Math.max(p, 0.9);
    return SW.clamp(p, 0.05, Q.dooku_turned ? 0.95 : 0.92);
  };
  // Palpatine's reach into the state: guards, admirals, governors and the army follow a man who has held power
  SW.palReach = function (Q) { return SW.clamp(0.85 + (Q.pal_office_months || 0) / 160, 0.85, 1); };
  SW.routeEnding = function (Q) {
    Q.cis_negotiated = 0; Q.shadow_remains = 0;
    if (Q.cis_victory) return Q.sidious_fled ? 'sith_confederacy' : 'republic_falls';
    if (Q.dissolved) return 'dissolved';
    if (Q.admirals_coup) return 'admirals';
    if (Q.civil_war_result === 'long') {
      if (Q.war && SW.warScore(Q) <= SW.FALL_SCORE && !SW.off('fall')) { Q.fell_divided = 1; return Q.sidious_fled ? 'sith_confederacy' : 'republic_falls'; }
      return 'divided';
    }
    if (Q.empire_declared && Q.civil_war_result !== 'won') return 'empire';
    if (Q.jedi_coup) return 'protectorate';
    // our Chancellor ruled by decree and kept the office's powers: we became what we fought
    if (!Q.hollow_crown && SW.hollowCrownDecrees(Q)) { Q.hollow_crown = 1; Q.hc_decrees = 1; }
    if (Q.hollow_crown) return 'hollow_crown';
    // a war still raging at the end decides the ending, unless Sidious has fallen and the front holds
    var score = SW.warScore(Q);
    if (Q.war && Q.sidious_fled) return score < SW.SITH_SCORE ? 'sith_confederacy' : 'endless_war';
    // with the Sith Lord gone, a Republic far weaker than the Confederacy still loses the war
    // (worlds that have just ratified a new Charter hold to the Republic until the war is lost badly)
    if (Q.war && Q.sidious_defeated && score <= SW.FALL_SCORE - (Q.charter_ratified ? 2 : 0) && !SW.off('fall')) return 'republic_falls';
    if (Q.war && !(Q.sidious_defeated && Q.war_balance >= -2)) {
      // a Confederacy far stronger than the Republic does not negotiate: it conquers
      if (Q.war_balance <= -7 || (Q.war_balance <= -4 && SW.warStrength(Q).ratio < 0.7)) return 'republic_falls';
      if (Q.war_balance <= -4) { Q.cis_negotiated = 1; return 'confederacy'; }
      return 'endless_war';
    }
    // (a ratified Charter outlaws the powers he left behind, and officers sworn to the Senate will not take them up)
    if (Q.sidious_defeated && !Q.restoration_passed && !Q.charter_ratified && !Q.officer_oath && Q.emergency_powers >= 5) return 'admirals';
    if (Q.civil_war_result === 'won') return 'blood';
    // the Sith Lord was never stopped: only a stripped, exposed Chancellery leaves the Republic standing
    var contained = !Q.sidious_defeated && Q.emergency_powers <= 2 && Q.evidence_public >= 4 && Q.term_limits_protected;
    if (contained) Q.shadow_remains = 1;
    // saving the Republic takes a path carried through: without one, his fall changes nothing that lasts
    if ((Q.sidious_defeated || contained) && !SW.pathDone(Q)) return 'unchanged';
    if (Q.sidious_defeated && Q.restoration_passed && Q.faith >= 50 && (Q.corruption < 65 || Q.anti_corruption) &&
        Q.sidious_method === 'trial' && SW.safeguardCount(Q) >= 1) return 'reborn';
    if (Q.sidious_defeated) {
      if (Q.sword_success) return 'senate_sword';
      if (Q.charter_ratified) return 'second_reformation';
      if ((Q.road_rimward || 0) >= 3) return 'republic_whole';
      if ((Q.road_pacifist || 0) >= 3) return 'long_peace';
      return 'endures';
    }
    if (contained) return 'endures';
    return 'empire';
  };

  SW.ENDING_TITLES = {
    reborn: 'The Republic Reborn', endures: 'The Republic Endures', blood: 'Victory in Blood',
    divided: 'The Galaxy Divided', protectorate: 'The Jedi Protectorate', admirals: 'The Admirals\' Republic',
    hollow_crown: 'The Hollow Crown', confederacy: 'Confederacy Triumphant', dissolved: 'A Republic Dissolved', endless_war: 'The Endless War',
    empire: 'The Galactic Empire', sith_confederacy: 'The Sith Confederacy', republic_falls: 'The Fall of the Republic',
    second_reformation: 'The Second Reformation', republic_whole: 'The Republic Whole', long_peace: 'The Long Peace', senate_sword: 'The Senate\'s Sword',
    unchanged: 'The Republic Unchanged'
  };

  // ------------------------------------------------------------------ ideas to imagine
  // Each of our wings carries an idea of its own. A hidden pool grows each quarter with what the idea
  // answers to, faster the more delegates the wing has. At 100 the galaxy hears of it; at 200 it can be
  // put to the Senate from the wing's committee card. A failed vote sets it back.
  SW.IDEA_HEARD = 100;
  SW.IDEA_RIPE = 200;
  SW.IDEAS = {
    recovery: {wing: 'pacifist', card: 'finance', name: 'the Recovery Plan', act: 'The Recovery Act', topic: 'rim', reform: true,
      stance: {mod: 0.55, guild: 0.35, rim: 0.75, sec: 0.3, ind: 0.55, pal: 0.3, rfc: 0.7, cis: 0.1},
      feed: function (Q, d) { return (Q.war_weariness || 0) / 4 + Math.max(0, (Q.debt || 0) - 8) / 2.5 + Math.max(0, 60 - (Q.faith || 0)) / 4 + (Q.adv_organa ? 2 : 0) + 25 * d.crises; },
      news: 'Our Pacifists have a plan for the peace. The Republic would borrow to rebuild what the crises and the war have broken, and pay the worlds of the Rim to rebuild their own. They call it the Recovery Plan, and the war-weary are listening.',
      does: 'Hardship on the Rim and war weariness fall, and faith in the Republic rises. The Republic borrows to pay for it.',
      apply: function (Q) { Q.rim_hardship -= 8; Q.war_weariness -= 12; Q.debt += 6; Q.faith += 4; }},
    devbank: {wing: 'rimward', card: 'rimaffairs', name: 'the Outer Rim Development Bank', act: 'The Development Bank Act', topic: 'rim', reform: true,
      stance: {mod: 0.45, guild: 0.15, rim: 0.85, sec: 0.35, ind: 0.5, pal: 0.3, rfc: 0.8, cis: 0.2},
      feed: function (Q, d) { return Math.max(0, (Q.rim_hardship || 0) - 20) / 6 + 4 * d.rimActs + (Q.rim_relief_act ? 1.5 : 0) + ((Q.adv_farr || Q.adv_chuchi) ? 1.5 : 0); },
      news: 'Our Rimward wing wants a bank for the Rim, lending Republic credit to Rim worlds at Core rates to build the roads and refineries the guilds never would. They call it the Outer Rim Development Bank. The guilds were against it before the first draft was finished.',
      does: 'For three years, hardship and separatist feeling on the Rim fall every quarter. The guilds lose patience.',
      apply: function (Q) { Q.devbank = 1; Q.devbank_left = 12; SW.guildPatience(Q, -5, 'the Development Bank'); }},
    warboard: {wing: 'hawk', card: 'security', name: 'the War Production Board', act: 'The War Production Act', topic: 'army', reform: false, war: true,
      stance: {mod: 0.5, guild: 0.6, rim: 0.35, sec: 0.85, ind: 0.5, pal: 0.6, rfc: 0.3, cis: 0},
      feed: function (Q, d) { return Math.max(0, (Q.fear || 0) - 20) / 4 + 2 * Math.max(0, -(Q.war_balance || 0)) + 0.8 * Math.min(6, Q.mil_invest || 0) + (Q.adv_bel_iblis ? 2 : 0) + (Q.war ? 2 : 0); },
      news: 'Our Hawks have a plan to win the war without handing it to the Chancellor. A War Production Board, answerable to the Senate, would run the shipyards and the foundries and place the contracts the Chancellery now hands out. The admirals are interested, and so are the guilds, who would rather deal with a board than with the Chancellor\'s friends.',
      does: 'The war goes better and the guilds grow more patient, at the cost of more debt. It can pass only in wartime.',
      apply: function (Q) { Q.war_balance += 1.5; Q.debt += 5; SW.guildPatience(Q, 8, 'the War Production Board'); Q.mil_invest = (Q.mil_invest || 0) + 1; }},
    opensenate: {wing: 'inst', card: 'judiciary', name: 'the Open Senate Act', act: 'The Open Senate Act', topic: 'corruption', reform: true,
      stance: {mod: 0.65, guild: 0.2, rim: 0.65, sec: 0.55, ind: 0.7, pal: 0.2, rfc: 0.7, cis: 0.1},
      feed: function (Q, d) { return Math.max(0, (Q.corruption || 0) - 60) / 10 + 0.25 * Math.min(10, Q.evidence_public || 0) + (Q.senators_expelled ? 2 : 0) + (Q.adv_mothma ? 1.5 : 0) + 8 * d.scandals; },
      news: 'Our Institutionalists want the Senate\'s business done in the open, with every vote recorded and every credit a delegation takes on the public record. They call it the Open Senate Act, and half the rotunda has found urgent business elsewhere.',
      does: 'Corruption falls and faith rises. No delegation can be paid again to vote the Chancellor new powers.',
      apply: function (Q) { Q.corruption -= 8; Q.open_senate = 1; Q.faith += 4; }}
  };
  SW.IDEA_IDS = ['recovery', 'devbank', 'warboard', 'opensenate'];
  SW.ideaStage = function (Q, id) { return Q['idea_' + id + '_stage'] || 0; };
  SW.ideaLive = function (Q, id) {
    var I = SW.IDEAS[id];
    return SW.factionActive(Q, I.wing) && SW.ideaStage(Q, id) < 3 && !Q.finale && !Q.sidious_defeated;
  };
  // can it be put to the vote now (the card's option)?
  SW.ideaReady = function (Q, id) {
    var I = SW.IDEAS[id];
    return SW.ideaStage(Q, id) === 2 && SW.ideaLive(Q, id) && (!I.war || Q.war) ? true : false;
  };
  SW.ideasTick = function (Q, rf) {
    var crises = (Q.bacta_crises || 0) + (Q.tibanna_crises || 0) + (Q.spice_crises || 0);
    var d = {
      crises: Math.max(0, crises - (Q.idea_crises_seen !== undefined ? Q.idea_crises_seen : crises)),
      rimActs: Math.max(0, (Q.rim_card_acts || 0) - (Q.idea_rim_acts_seen !== undefined ? Q.idea_rim_acts_seen : (Q.rim_card_acts || 0))),
      scandals: Math.max(0, (Q.scandals_n || 0) - (Q.idea_scandals_seen !== undefined ? Q.idea_scandals_seen : (Q.scandals_n || 0)))
    };
    Q.idea_crises_seen = crises; Q.idea_rim_acts_seen = Q.rim_card_acts || 0; Q.idea_scandals_seen = Q.scandals_n || 0;
    if (Q.idea_news_ready && !(SW.IDEAS[Q.idea_news] && SW.ideaLive(Q, Q.idea_news))) Q.idea_news_ready = 0;
    for (var i = 0; i < SW.IDEA_IDS.length; i++) {
      var id = SW.IDEA_IDS[i], I = SW.IDEAS[id], k = 'idea_' + id + '_pool';
      if (!SW.ideaLive(Q, id)) continue;
      // a wing with more delegates pushes its idea harder
      var w = SW.clamp((Q[I.wing + '_strength'] || 0) / 25, 0.4, 1.6);
      Q[k] = (Q[k] || 0) + Math.max(0, I.feed(Q, d)) * w * (rf || 1);
      var st = SW.ideaStage(Q, id);
      if (st === 1 && Q[k] >= SW.IDEA_RIPE) Q['idea_' + id + '_stage'] = 2;
    }
    // the galaxy hears of one idea at a time
    if (!Q.idea_news_ready) {
      for (var j = 0; j < SW.IDEA_IDS.length; j++) {
        var jd = SW.IDEA_IDS[j];
        if (SW.ideaStage(Q, jd) === 0 && (Q['idea_' + jd + '_pool'] || 0) >= SW.IDEA_HEARD && SW.ideaLive(Q, jd)) { Q.idea_news_ready = 1; Q.idea_news = jd; break; }
      }
    }
    // the Development Bank's loans
    if (Q.devbank_left > 0) {
      Q.devbank_left -= 1;
      Q.rim_hardship -= 1 * (rf || 1); Q.outer_sep -= 0.6 * (rf || 1); Q.midrim_sep -= 0.3 * (rf || 1);
    }
  };
  // the event An Idea Takes Shape
  SW.ideaHeard = function (Q) {
    var id = Q.idea_news, I = SW.IDEAS[id];
    Q.idea_news_ready = 0;
    if (!I) { Q.idea_news_html = ' '; return; }
    Q['idea_' + id + '_stage'] = 1;
    Q.idea_news_name = I.name.charAt(0).toUpperCase() + I.name.slice(1);
    Q.idea_news_wing = SW.FACTION_NAMES[I.wing];
    Q.idea_news_card = SW.COMMITTEE_NAMES[I.card];
    Q.idea_news_html = '<p>' + I.news + '</p><p class="sb-note">When it is ready, it can be put to the Senate from the ' + SW.COMMITTEE_NAMES[I.card] +
      ' committee\'s card while the Caucus holds that chair, or as a private member\'s bill at a higher cost. If it passes: ' + I.does + '</p>';
    if ((Q['idea_' + id + '_pool'] || 0) >= SW.IDEA_RIPE) Q['idea_' + id + '_stage'] = 2;
  };
  // championing it in the Caucus ripens it faster and pleases its wing
  SW.ideaChampion = function (Q) {
    var id = Q.idea_news, I = SW.IDEAS[id];
    if (!I) return;
    Q.capital -= 1;
    Q['idea_' + id + '_pool'] = (Q['idea_' + id + '_pool'] || 0) + 40;
    Q['rad_' + I.wing] = SW.clamp((Q['rad_' + I.wing] || 0) - 4, 0, 100);
    if (SW.ideaStage(Q, id) === 1 && Q['idea_' + id + '_pool'] >= SW.IDEA_RIPE) Q['idea_' + id + '_stage'] = 2;
  };
  // the vote on the committee card
  SW.ideaVote = function (Q, id, floor) {
    var I = SW.IDEAS[id];
    // without the committee's chair, a private member's bill costs more and starts behind
    Q.capital -= floor ? 2 : 1;
    if (floor) Q.idea_floor_bills = (Q.idea_floor_bills || 0) + 1;
    Q['idea_' + id + '_votes'] = (Q['idea_' + id + '_votes'] || 0) + 1;
    // an idea that has grown its own following carries some of the Senate with it
    var st = SW.stance(Q, I.stance, I.reform);
    for (var sb in st) if (sb !== 'pal' && sb !== 'cis') st[sb] = SW.clamp(st[sb] + 0.07 - (floor ? 0.04 : 0), 0, 1);
    var v = SW.vote(Q, st, 1, I.topic);
    Q.vote_html = SW.voteBanner(I.act, v);
    Q.idea_vote_name = I.act;
    if (v >= 50) {
      Q['idea_' + id + '_stage'] = 3; Q.idea_passed = 1; Q.ideas_enacted = (Q.ideas_enacted || 0) + 1;
      I.apply(Q);
      Q['rad_' + I.wing] = SW.clamp((Q['rad_' + I.wing] || 0) - 5, 0, 100);
      Q.idea_result = I.act + ' passes. ' + I.does;
    } else {
      Q.idea_passed = 0;
      Q['idea_' + id + '_stage'] = 1;
      Q['idea_' + id + '_pool'] = 140;
      Q['rad_' + I.wing] = SW.clamp((Q['rad_' + I.wing] || 0) + 3, 0, 100);
      Q.idea_result = I.act + ' fails. Its friends will have to win more of the Senate round before they try again.';
    }
    SW.clampAll && SW.clampAll(Q);
  };
  SW.ideasHTML = function (Q) {
    var out = [];
    for (var i = 0; i < SW.IDEA_IDS.length; i++) {
      var id = SW.IDEA_IDS[i], I = SW.IDEAS[id], st = SW.ideaStage(Q, id);
      if (!st) continue;
      var nm = I.name.charAt(0).toUpperCase() + I.name.slice(1);
      var word = st === 3 ? 'law' : (st === 2 ? (SW.ideaReady(Q, id) ? 'ready for a vote on ' + SW.COMMITTEE_NAMES[I.card] : (I.war && !Q.war ? 'ready, in wartime' : 'ready')) : 'taking shape');
      if (st < 3 && !SW.factionActive(Q, I.wing)) word = 'orphaned';
      out.push(nm + ' (' + SW.FACTION_NAMES[I.wing] + '): ' + word);
    }
    return out.length ? out.join('; ') + '.' : '';
  };

  // the endings where the Sith are stopped and the Republic stands
  SW.GOOD_ENDINGS =['reborn', 'endures', 'second_reformation', 'republic_whole', 'long_peace', 'senate_sword'];
  SW.goodEnding = function (Q) { return SW.GOOD_ENDINGS.indexOf(Q.ending) >= 0; };

  // The shape of the Senate the Republic is left with, told in the epilogue of the endings where it stands.
  // The share of the seats held by the blocs at the edges: the Rim's insurgents, the Rim Freedom Caucus,
  // the Human-Firsters, the guilds' Confederates and the Chancellor's New Order or cult.
  SW.radicalShare = function (Q) {
    var s = 0, has = function (b) { return (Q.parties || []).indexOf(b) >= 0; };
    if (has('rfc')) s += Q.rfc_r || 0;
    if (has('rim') && Q.rim_wing === 'radicals') s += Q.rim_r || 0;
    if (has('sec') && Q.sec_wing === 'human_first') s += Q.sec_r || 0;
    if (has('guild') && Q.guild_wing === 'confederates') s += Q.guild_r || 0;
    if (has('pal') && (Q.pal_wing === 'new_order' || Q.pal_wing === 'cult')) s += Q.pal_r || 0;
    return s;
  };
  SW.epilogueShape = function (Q) {
    if (!SW.goodEnding(Q)) return '';
    var rc = Q.rc_r || 0, pal = (Q.parties || []).indexOf('pal') >= 0 ? (Q.pal_r || 0) : 0;
    if (rc > 50) return 'dominant';
    if (Q.faith < 35 && rc < 20 && SW.radicalShare(Q) >= 30) return 'unstable';
    var stable = (Q.govt_blocs || []).length >= 2 && (Q.coalition_dissent || 0) < 4 && !Q.govt_fell_now;
    // a working coalition, faith that holds, and the Chancellor's old bloc a rump or out of power
    if (stable && Q.faith >= 55 && (pal < 15 || (Q.govt_blocs || []).indexOf('pal') < 0)) return 'blocs';
    return 'weak';
  };
  SW.EPILOGUE_TITLES = {dominant: 'A Caucus Republic', blocs: 'A Senate of Blocs', weak: 'A Fragile Republic', unstable: 'An Ungovernable Senate'};
  SW.epilogueHtml = function (Q) {
    var sh = SW.epilogueShape(Q);
    if (!sh) return ' ';
    var pal = (Q.parties || []).indexOf('pal') >= 0 ? Math.round(Q.pal_r || 0) : 0, t;
    if (sh === 'dominant') t = 'The ' + SW.name(Q, 'rc') + ' holds a majority of the Senate on its own, the first party to do so since the Ruusan Reformation. It governs without partners, and whatever the Republic becomes, the Caucus answers for it. Its opponents warn of a one-party Senate. Its friends reply that a party can be voted out, and a Sith Lord cannot.';
    else if (sh === 'blocs') t = 'No party rules the Senate alone, and none needs to. The ' + (Q.coalition_name || 'governing coalition') + ' governs as a working coalition, faith in the Republic holds, and the Chancellor\'s old bloc ' + (pal < 15 ? 'shrinks to a rump' : 'sits in opposition, its ' + pal + '% of the seats counting for less every year') + '. Laws take years to pass, and most are compromises that please no one entirely. They are passed by consent.';
    else if (sh === 'unstable') t = 'The Sith Lord is gone, but the Senate he leaves behind is close to ungovernable. The Caucus is one small party among many, the blocs at the edges hold the balance, and few senators still believe in the Republic. Every vote is a crisis, and every crisis brings talk of secession or a coup. The Republic goes on, governed from one emergency session to the next.';
    else t = 'The Republic stands, but its Senate is splintered and its governments short-lived. Coalitions form and fall within months' + (pal >= 15 ? ', the Chancellor\'s old bloc still holds ' + pal + '% of the seats,' : '') + ' and faith in the Republic is thin. Few on Coruscant expect it to last another century.';
    return '<p><b>' + SW.EPILOGUE_TITLES[sh] + '.</b> ' + t + '</p>';
  };

  // ------------------------------------------------------------------ episodes
  // The episodes replace the old difficulties. The later two begin with history already played
  // (history.js); all three play by the Senator rules, and Revenge of the Sith has no undo.
  SW.EPISODES = {
    1: {name: 'The Phantom Menace', numeral: 'I', date: 0, bby: 33},
    2: {name: 'Attack of the Clones', numeral: 'II', date: 108, bby: 24},
    3: {name: 'Revenge of the Sith', numeral: 'III', date: 156, bby: 20}
  };
  // While tools/build_history.js plays the set history (Q.in_history), a vote or roll the films settle takes its
  // canon result from SW.HISTORY_PINS (history.js): a range clamps a vote's share, any other value replaces it.
  // In play it returns the value unchanged.
  SW.HISTORY_PINS = SW.HISTORY_PINS || {};
  SW.historyFix = function (Q, key, value) {
    if (!Q || !Q.in_history || !Object.prototype.hasOwnProperty.call(SW.HISTORY_PINS, key)) return value;
    var pin = SW.HISTORY_PINS[key];
    return Array.isArray(pin) ? Math.min(pin[1], Math.max(pin[0], value)) : pin;
  };
  SW.NUM_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  SW.numWord = function (n) { n = Math.round(n); return SW.NUM_WORDS[n] || String(n); };

  // The opening crawl of a later episode: the galaxy as history left it.
  SW.crawlHtml = function (Q) {
    var ep = SW.EPISODES[Q.episode] || SW.EPISODES[1];
    var years = function (m) { var y = Math.max(1, Math.round(m / 12)); return SW.numWord(y) + (y === 1 ? ' year' : ' years'); };
    var pal = Q.chancellor_bloc === 'pal' && Q.chancellor === 'Palpatine';
    var since = Q.chancellor_since !== undefined && Q.chancellor_since > -12 ? Q.chancellor_since : 12;
    var powers = Q.emergency_powers || 0;
    var h = '<div class="crawl episode-crawl"><p class="crawl-intro"><i>A long time ago in a galaxy far, far away…</i></p>' +
      '<p class="crawl-title">Episode ' + ep.numeral + '<br><b>' + ep.name.toUpperCase() + '</b></p>';
    var p = [];
    if (Q.episode === 2) {
      p.push('<b>The Separatist Crisis.</b> ' + (pal ? 'Supreme Chancellor Palpatine has governed the Republic for ' + years(Q.date - since) +
        (powers > 0 ? ', and holds ' + SW.numWord(powers) + ' emergency power' + (powers === 1 ? '' : 's') : '') + '.' :
        'Supreme Chancellor ' + Q.chancellor + ' governs a Republic that is coming apart.') +
        ' Count Dooku, once a Jedi Master, is calling on the worlds the Republic has neglected to leave it, and' +
        ((Q.seceded_total || 0) >= 1 ? ' ' + Math.round(Q.seceded_total) + '% of the Senate\'s delegations have already walked out.' : ' system after system is listening.'));
      p.push('The Jedi are too few to keep the peace, and the Military Creation Act divides the Senate more bitterly every month. ' +
        (Q.kamino_known ? 'The Ruusan Caucus knows what the rotunda does not. On Kamino, a world missing from the Jedi Archives, an army is already being grown for the Republic, and no one will say who ordered it.' :
          'There are rumours that beyond the edge of the charts, someone has already begun to build one.'));
    } else {
      var wm = Q.war_began >= 0 ? Q.date - Q.war_began : 18;
      var wb = Q.war_balance || 0;
      var ww = wb < -7 ? 'facing catastrophe' : (wb < -3 ? 'losing ground' : (wb < -1 ? 'faltering' : (wb < 1 ? 'holding the line, no more' : (wb < 4 ? 'gaining ground' : (wb < 7 ? 'winning' : 'close to victory')))));
      p.push('<b>War!</b> The ' + (Q.war_name || 'Clone Wars') + ' have raged for ' + years(wm) + ', and the Republic is ' + ww + '. ' +
        (Q.kamino_army ? 'The clone army grown on Kamino fights on a thousand worlds, led by Jedi generals and answerable to the Chancellor.' : 'The Republic fights with the forces it has.'));
      p.push(pal ? 'Supreme Chancellor Palpatine has held office for ' + years(Q.date - since) + (Q.election_suspended ? ', long past the end of his term,' : '') + ' and holds ' + SW.numWord(powers) + ' emergency powers. ' +
        'No Chancellor before him has held so many.' :
        'Supreme Chancellor ' + Q.chancellor + ' governs a Republic at war, with ' + SW.numWord(powers) + ' emergency powers.');
    }
    var lead = Q.rc_lead && Q.rc_chair && SW.FACTION_NAMES[Q.rc_lead] ? Q.rc_chair + ' of the ' + SW.FACTION_NAMES[Q.rc_lead] : '';
    var blocs = (Q.parties || []).filter(function (b) { return b !== 'rc' && (Q[b + '_r'] || 0) >= 1; })
      .sort(function (a, b) { return (Q[b + '_r'] || 0) - (Q[a + '_r'] || 0); }).slice(0, 3)
      .map(function (b) { return 'the ' + SW.name(Q, b) + ' (' + Math.round(Q[b + '_r']) + '%)'; });
    p.push('The Ruusan Caucus holds ' + Math.round(Q.rc_r || 0) + '% of the Senate\'s seats and sits in ' + (Q.rc_in_govt ? 'government' : 'opposition') +
      (lead ? ', with ' + lead + ' in the chair' : '') + '.' + (blocs.length ? ' The largest blocs are ' + (blocs.length > 1 ? blocs.slice(0, -1).join(', ') + ' and ' + blocs[blocs.length - 1] : blocs[0]) + '.' : ''));
    p.push(Q.episode === 2 ? 'And on Coruscant, the Sith Lord who arranged all of this is waiting for the war he has prepared.' :
      'In the city below the Senate, the Sith Lord who arranged all of this is preparing his last move. No one in the Senate knows his name.');
    h += p.map(function (x) { return '<p>' + x + '</p>'; }).join('') + '</div>';
    return h;
  };

  // ------------------------------------------------------------------ charts
  SW.lineSetup = function (Q) {
    var keys = SW.BLOCS.filter(function (b) {
      var recs = Q.support_records || [];
      for (var i = 0; i < recs.length; i++) if (recs[i][b] !== undefined) return true;
      return false;
    });
    var colors = {}, names = {};
    for (var i = 0; i < SW.BLOCS.length; i++) { colors[SW.BLOCS[i]] = SW.color(SW.BLOCS[i]); names[SW.BLOCS[i]] = SW.BLOC_SHORT[SW.BLOCS[i]]; }
    return {keys: keys, colors: colors, names: names};
  };

  g.SW = SW;
  if (typeof module !== 'undefined' && module.exports) module.exports = SW;
})(typeof window !== 'undefined' ? window : globalThis);
