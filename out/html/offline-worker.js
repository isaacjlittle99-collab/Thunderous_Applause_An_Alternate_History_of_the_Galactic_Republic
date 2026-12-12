/*
 * offline-worker.js - lets the installed game start and play without an internet connection.
 * (Named so it is not confused with sw.js, which holds the game's simulation logic.)
 *
 * Strategy: precache the whole game on install; afterwards serve from the cache and check with
 * the server in the background. When the game's own files have changed, fetch the new version
 * whole, then tell the open pages, which offer a reload ("A new version of the game is ready").
 * Every fetch here asks the server, not the browser's HTTP cache, so a new version is never
 * mixed with files the browser kept from before (GitHub Pages lets browsers keep them 10 minutes).
 * Bump CACHE when the list of files changes.
 */
var CACHE = 'thunderous-applause-v9';
var SHELL = [
  "./",
  "index.html",
  "core.js",
  "mod_loader.js",
  "game.js",
  "game.css",
  "sw.js",
  "sw_ui.js",
  "history.js",
  "history_states.js",
  "jquery-1.11.1.min.js",
  "d3.v7.min.js",
  "d3-parliament.js",
  "d3-linegraph.js",
  "favicon.ico",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png"
];
var IMAGES = [
  "img/bg_galaxy.jpg",
  "img/adv_amidala.svg",
  "img/adv_antilles.svg",
  "img/adv_bel_iblis.svg",
  "img/adv_bendon.svg",
  "img/adv_breemu.svg",
  "img/adv_chuchi.svg",
  "img/adv_darsana.svg",
  "img/adv_farr.svg",
  "img/adv_mothma.svg",
  "img/adv_organa.svg",
  "img/adv_papanoida.svg",
  "img/adv_tills.svg",
  "img/adv_valorum.svg",
  "img/bg_senate.svg",
  "img/bg_stars.svg",
  "img/card_campaign.svg",
  "img/card_civil.svg",
  "img/card_clones.svg",
  "img/card_confront.svg",
  "img/card_credits.svg",
  "img/card_disunity.svg",
  "img/card_enemy.svg",
  "img/card_forces.svg",
  "img/card_holonet.svg",
  "img/card_jedi.svg",
  "img/card_law.svg",
  "img/card_pact.svg",
  "img/card_peace.svg",
  "img/card_platform.svg",
  "img/card_relations.svg",
  "img/card_rim.svg",
  "img/card_routine.svg",
  "img/card_senate.svg",
  "img/card_shadow.svg",
  "img/card_shuffle.svg",
  "img/deck_caucus.svg",
  "img/deck_last_days.svg",
  "img/deck_senate.svg",
  "img/ev_chancellery.svg",
  "img/ev_clones.svg",
  "img/ev_holonet.svg",
  "img/ev_jedi.svg",
  "img/ev_law.svg",
  "img/ev_naboo.svg",
  "img/ev_peace.svg",
  "img/ev_rim.svg",
  "img/ev_senate.svg",
  "img/ev_separatist.svg",
  "img/ev_shadow.svg",
  "img/ev_trade.svg",
  "img/ev_war.svg"
];

// the card and event editor: best-effort, so a build without it still installs
var EDITOR = [
  "editor.html",
  "editor/editor.js",
  "editor/editor.css",
  "editor/dry_model.js",
  "editor/names.js",
  "editor/compiler.js",
  "editor/sources.js",
  "editor/hashes.js"
];

// a request that goes to the server: 'reload' skips the HTTP cache, 'no-cache' revalidates with it.
// Built afresh from the address: Chrome ignores a new cache mode on a copy of the page's own request.
function fresh(u) { return new Request(u, {cache: 'reload'}); }
function revalidating(req) {
  return new Request(req.url, {cache: 'no-cache', credentials: 'same-origin',
    redirect: req.mode === 'navigate' ? 'manual' : 'follow'});
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // the shell must all succeed; images are best-effort
      return cache.addAll(SHELL.map(fresh)).then(function () {
        return Promise.all(IMAGES.concat(EDITOR).map(function (u) { return cache.add(fresh(u)).catch(function () {}); }));
      });
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

// the page and the game's own scripts and styles: when one of these changes, a new version is out
function isWatched(url) {
  var p = new URL(url).pathname;
  var scope = new URL(self.registration.scope).pathname;
  var rel = p.indexOf(scope) === 0 ? p.slice(scope.length) : p;
  return rel === '' || rel === 'index.html' || (/^[\w.-]+\.(js|css)$/.test(rel) && rel !== 'offline-worker.js');
}

// a file's version as the server labels it (ETag, else date and size); '' when it does not say
function versionOf(resp) {
  var h = resp.headers;
  if (h.get('ETag')) return h.get('ETag');
  return h.get('Last-Modified') ? h.get('Last-Modified') + '|' + (h.get('Content-Length') || '') : '';
}
function differs(a, b) {
  var va = versionOf(a), vb = versionOf(b);
  return !!(va && vb && va !== vb);
}

// What the page gets is marked for the browser to ask again each time: otherwise the browser's own memory
// keeps a script for the server's 10 minutes, and a reload would never reach this worker or a new version.
function servable(resp) {
  if (!resp || !resp.ok) return resp;
  var h = new Headers(resp.headers);
  h.set('Cache-Control', 'no-cache');
  return new Response(resp.body, {status: resp.status, statusText: resp.statusText, headers: h});
}

function announce() {
  return self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(function (list) {
    list.forEach(function (c) { c.postMessage({type: 'ta-update'}); });
  });
}

// Fetch the whole new version before storing any of it, so the cache never holds half of each.
var updating = null;
function takeNewVersion() {
  if (updating) return updating;
  updating = Promise.all(SHELL.map(function (u) {
    return fetch(fresh(u)).then(function (resp) {
      if (!resp.ok) throw new Error('Could not fetch ' + u);
      return [u, resp];
    });
  })).then(function (pairs) {
    return caches.open(CACHE).then(function (cache) {
      return Promise.all(pairs.map(function (p) { return cache.put(p[0], p[1]); })).then(function () {
        return Promise.all(EDITOR.map(function (u) {
          return fetch(fresh(u)).then(function (resp) { if (resp.ok) return cache.put(u, resp); }).catch(function () {});
        }));
      });
    });
  }).then(announce).catch(function () {}).then(function () { updating = null; });
  return updating;
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // custom art comes from the network first, so new art shows at once; offline, the last copy is used
  if (new URL(req.url).pathname.indexOf('/img/custom/') >= 0) {
    event.respondWith(
      fetch(revalidating(req)).then(function (resp) {
        if (resp && resp.ok) { var copy = resp.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
        return resp;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || new Response('{}', {headers: {'Content-Type': 'application/json'}});
        });
      })
    );
    return;
  }
  event.respondWith(
    caches.open(CACHE).then(function (cache) {
      return cache.match(req, {ignoreSearch: true}).then(function (cached) {
        var network = fetch(revalidating(req)).then(function (resp) {
          if (resp && resp.ok) {
            // a changed game file: take the whole new version, not this one file
            if (cached && isWatched(req.url) && differs(cached, resp)) return takeNewVersion().then(function () { return resp; });
            // one copy per file, whatever the address asked (?nomod, ?playtest=1), so none is left behind
            var key = new URL(req.url); key.search = '';
            return cache.put(key.href, resp.clone()).then(function () { return resp; });
          }
          return resp;
        }).catch(function () { return cached; });
        if (cached) {
          try { event.waitUntil(network); } catch (e) {}
          return servable(cached);
        }
        return network.then(servable);
      });
    })
  );
});
