#!/usr/bin/env node
// Browser test of the offline copy and its "new version" bar (Playwright, Chromium).
//   node tools/offline_smoke.js [repo] [outdir] [scale=1]
// Build first (npm run build, then copy out/game.json into out/html). Serves a temporary copy of out/html
// the way GitHub Pages does (under a project path, with ETags and Cache-Control: max-age=600, so the
// browser may keep each file for 10 minutes), then checks that:
//   - a first visit and an unchanged game show no bar;
//   - after a new version is published, the game still opens at once from the offline copy, then
//     offers a reload, and the reload runs the new version (not files the browser kept from before);
//   - during a game the bar says the game is autosaved, the autosave is there, and the menus leave it alone;
//   - a new offline worker also offers a reload, and the game still starts with the network off.
// With an outdir it also saves screenshots of the bar there, in both themes.
'use strict';

var fs = require('fs');
var os = require('os');
var path = require('path');
var http = require('http');
var crypto = require('crypto');
var chromium = require('playwright').chromium;

var repo = path.resolve(process.argv[2] || path.join(__dirname, '..'));
var outDir = process.argv[3] ? path.resolve(process.argv[3]) : null;
var SCALE = +(process.argv[4] || 1);
var PREFIX = 'Thunderous Applause: An Alternate History of the Galactic Republic_isaacjlittle99-collab, after Autumn Chen_save';
var BASE = '/thunderous/';

var failures = 0;
function check(ok, msg) {
  console.log((ok ? 'ok   ' : 'FAIL ') + msg);
  if (!ok) failures++;
}

// ---------------------------------------------------------------- a server like GitHub Pages
var root = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-offline-'));
fs.cpSync(path.join(repo, 'out', 'html'), root, {recursive: true});
var TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'};
var server = http.createServer(function (req, res) {
  var u = new URL(req.url, 'http://localhost');
  if (u.pathname === BASE.slice(0, -1)) { res.writeHead(301, {Location: BASE}); return res.end(); }
  if (u.pathname.indexOf(BASE) !== 0) { res.writeHead(404); return res.end(); }
  var file = path.join(root, decodeURIComponent(u.pathname.slice(BASE.length)) || 'index.html');
  if (file.indexOf(root) !== 0 || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
  var body = fs.readFileSync(file);
  var etag = '"' + crypto.createHash('md5').update(body).digest('hex') + '"';
  var headers = {ETag: etag, 'Cache-Control': 'max-age=600', 'Last-Modified': fs.statSync(file).mtime.toUTCString()};
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
  headers['Content-Type'] = TYPES[path.extname(file)] || 'application/octet-stream';
  headers['Content-Length'] = body.length;
  res.writeHead(200, headers);
  res.end(body);
});
function publish(rel, line) { fs.appendFileSync(path.join(root, rel), line); }

// ---------------------------------------------------------------- the browser
async function ready(page) {
  await page.waitForFunction(function () { return window.dendryUI && window.dendryUI.dendryEngine && window.dendryUI.dendryEngine.state; }, null, {timeout: 30000});
}
async function bar(page) {
  return page.evaluate(function () {
    var b = document.getElementById('update-banner');
    return b && b.style.display !== 'none' ? b.textContent : '';
  });
}
async function waitForBar(page, re) {
  await page.waitForFunction(function (src) {
    var b = document.getElementById('update-banner');
    return b && b.style.display !== 'none' && new RegExp(src).test(b.textContent);
  }, re.source, {timeout: 20000}).catch(function () {});
  return bar(page);
}
async function version(page) { return page.evaluate(function () { return window.TA_TEST_VERSION || 1; }); }
async function shot(page, name) {
  if (!outDir) return;
  fs.mkdirSync(outDir, {recursive: true});
  await page.screenshot({path: path.join(outDir, name + '.png'), clip: {x: 0, y: 0, width: 1360, height: 330}});
}
async function themed(page, name) {
  await shot(page, name + '-light');
  await page.evaluate(function () { document.body.classList.add('dark-mode'); });
  await shot(page, name + '-dark');
  await page.evaluate(function () { if (!window.dendryUI.dark_mode) document.body.classList.remove('dark-mode'); });
}
async function clickChoice(page, text) {
  await page.locator('ul.choices li a', {hasText: text}).first().click();
  await page.waitForTimeout(300);
}

(async function main() {
  await new Promise(function (resolve) { server.listen(0, '127.0.0.1', resolve); });
  var url = 'http://127.0.0.1:' + server.address().port + BASE;
  var browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({executablePath: '/opt/pw-browsers/chromium'}); }
  var ctx = await browser.newContext({viewport: {width: 1360, height: 900}, deviceScaleFactor: SCALE});
  var page = await ctx.newPage();
  var errors = [];
  page.on('pageerror', function (e) { errors.push(e.message); });
  page.on('console', function (m) { if (m.type() === 'error') errors.push(m.text()); });

  // 1. a first visit installs the offline copy quietly
  await page.goto(url);
  await ready(page);
  await page.waitForFunction(function () { return !!navigator.serviceWorker.controller; }, null, {timeout: 30000});
  await page.waitForTimeout(1500);
  check(!(await bar(page)), 'a first visit installs the offline copy without a bar');

  // 2. nothing new
  await page.reload();
  await ready(page);
  await page.waitForTimeout(2000);
  check(await page.evaluate(function () { return !!navigator.serviceWorker.controller; }), 'the game is served by the offline copy');
  check(!(await bar(page)), 'with nothing new there is no bar');

  // 3. a new version is published while the browser still holds the old files
  publish('core.js', '\nwindow.TA_TEST_VERSION = 2;\n');
  await page.reload();
  await ready(page);
  check(await version(page) === 1, 'the game opens at once from the offline copy');
  var text = await waitForBar(page, /new version of the game is ready/);
  check(/new version of the game is ready\. Reload/.test(text) && !/autosaved/.test(text), 'then offers the new version: ' + text);
  await themed(page, 'update-bar');

  // 4. the reload runs the new version, and the bar does not come back
  await Promise.all([page.waitForNavigation(), page.click('#update-reload')]);
  await ready(page);
  check(await version(page) === 2, 'Reload runs the new version');
  await page.waitForTimeout(2000);
  check(!(await bar(page)), 'and the bar does not come back');

  // 5. during a game
  await clickChoice(page, 'Begin a new game');
  await clickChoice(page, 'The Phantom Menace');
  var scene = await page.evaluate(function () { return window.dendryUI.dendryEngine.state.sceneId; });
  publish('core.js', '\nwindow.TA_TEST_VERSION = 3;\n');
  await page.evaluate(function () { return fetch('core.js').then(function (r) { return r.text(); }); });
  text = await waitForBar(page, /autosaved/);
  check(scene !== 'root' && /Your game is autosaved: after reloading, load it from Save\/Load\./.test(text), 'during a game the bar says the game is autosaved: ' + text);
  var auto = await page.evaluate(function (pre) { return localStorage.getItem(pre + '_a0'); }, PREFIX);
  check(!!auto && JSON.parse(auto).sceneId === scene, 'and the autosave holds the page the player is on (' + scene + ')');
  await themed(page, 'update-bar-in-game');
  await Promise.all([page.waitForNavigation(), page.click('#update-reload')]);
  await ready(page);
  check(await version(page) === 3, 'Reload runs the newer version');
  await clickChoice(page, 'How to play');
  await page.reload();
  await ready(page);
  await clickChoice(page, 'Begin a new game');
  check(await page.evaluate(function (pre) { return localStorage.getItem(pre + '_a0'); }, PREFIX) === auto, 'reading the menus after the reload leaves the autosave alone');

  // 6. a new offline worker
  publish('offline-worker.js', '\n// a new worker\n');
  await page.reload();
  await ready(page);
  text = await waitForBar(page, /new version of the game is ready/);
  check(/new version/.test(text), 'a new offline worker also offers a reload');

  // 7. with the network off
  await ctx.setOffline(true);
  await page.reload();
  await ready(page);
  check(await version(page) === 3, 'with the network off the game still starts, at the newest version');
  await ctx.setOffline(false);

  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''));
  await browser.close();
  server.close();
  fs.rmSync(root, {recursive: true, force: true});
  console.log(failures ? failures + ' failure(s)' : 'all passed');
  process.exit(failures ? 1 : 0);
}()).catch(function (e) { console.error(e); try { fs.rmSync(root, {recursive: true, force: true}); } catch (e2) {} process.exit(1); });
