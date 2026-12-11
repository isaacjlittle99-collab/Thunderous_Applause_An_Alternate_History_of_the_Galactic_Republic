#!/usr/bin/env node
// Puts the compiled game's scenes in a fixed order. The compiler collects the scene files in whatever order its
// reads finish, which differs from one checkout to another, and the order of the scenes decides which card a random
// draw lands on. Sorted, game n of a balance config is the same game in every checkout and on CI.
// Usage: node tools/sort_game.js [repo]   (npm run build runs it between compiling and packaging the game)
'use strict';
const fs = require('fs');
const path = require('path');
const repo = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const file = path.join(repo, 'out', 'game.json');
const sorted = (o) => { const r = {}; for (const k of Object.keys(o || {}).sort()) r[k] = o[k]; return r; };
const g = JSON.parse(fs.readFileSync(file, 'utf8'));
g.scenes = sorted(g.scenes);
g.qualities = sorted(g.qualities);
g.qdisplays = sorted(g.qdisplays);
g.tagLookup = sorted(g.tagLookup);
for (const t in g.tagLookup) g.tagLookup[t] = sorted(g.tagLookup[t]);
fs.writeFileSync(file, JSON.stringify(g));
