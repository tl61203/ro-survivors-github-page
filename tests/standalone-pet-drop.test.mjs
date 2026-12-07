import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const bundle = readFileSync(new URL(
  "../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url,
), "utf8");
function extract(start, end) {
  assert.equal(bundle.split(start).length - 1, 1, `unique start: ${start}`);
  const from = bundle.indexOf(start), to = bundle.indexOf(end, from + start.length);
  assert.ok(to > from, `following boundary: ${end}`);
  return bundle.slice(from, to);
}

// Exercise the shipped egg registry, kill-drop branch, settlement and restore
// code. Only the surrounding game state, RNG and storage are fixtures.
const implementations = [
  extract("function isStandaloneSnakePet(", "function un("),
  extract("function un(", "const fb="),
  "const " + extract("B5=Object.fromEntries(", ";function N_(") + ";",
  extract("function z_(", "function yb("),
  "function rollEgg(e,l=false,c=1){const guaranteed=false;" + extract(
    "const h=$n[e.def.id],snakeEgg=", "const m=e.def.boss===",
  ) + "}",
  "function restoreEggLocks(e){" + extract(
    "for(const i of this.runEggs)", "const t=this.weapons.find",
  ) + "}",
].join("\n");
const definitions = [
  { id: "dark_snake_lord", egg: 9148, secret: true },
  { id: "poring", egg: 9001 },
  { id: "moonlight", egg: 9112 },
  { id: "mastering", egg: 9069, from: "poring" },
  { id: "another_secret", egg: 9999, secret: true },
];

function fixture({ standalone = true, roll = 0, pets = {}, world = {} } = {}) {
  let state = { pets: structuredClone(pets) }, randomCalls = 0, writes = 0;
  const drops = [];
  const context = {
    Fo: definitions, $n: Object.fromEntries(definitions.map(p => [p.id, p])),
    isStandaloneGame: () => standalone,
    ge: () => { randomCalls++; return roll; }, Gn: 0,
    awardStandaloneShadowDyeForKill: () => false,
    Ln: () => structuredClone(state),
    ww: next => { state = next; writes++; },
    D5: 250, fb: 1000, O_: 5,
  };
  vm.createContext(context);
  vm.runInContext(implementations, context);
  const game = {
    localStageLoot: true, stageId: "louyang", script: { season: true },
    noEgg: new Set(Object.keys(pets)), runEggs: [],
    dropPickup: (...args) => drops.push(args),
    ...world,
  };
  return {
    context, game, drops, eggMap: vm.runInContext("B5", context),
    kill(id = "dark_snake_lord", { blocked = false, multiplier = 1, boss = "mvp" } = {}) {
      context.rollEgg.call(game, { def: { id, boss }, x: 10, y: 20 }, blocked, multiplier);
    },
    settle(eggs, active = null, seconds = 0) { context.z_(active, seconds, eggs); },
    restore(eggs, pickups = []) { game.runEggs = eggs; context.restoreEggLocks.call(game, { pickups }); },
    state: () => state, randomCalls: () => randomCalls, writes: () => writes,
  };
}

test("snake egg resolves only in standalone; ordinary boss and mob rates stay unchanged", () => {
  const local = fixture(), online = fixture({ standalone: false });
  assert.equal(local.eggMap[9148], "dark_snake_lord");
  assert.equal(online.eggMap[9148], undefined);
  assert.equal(local.eggMap[9001], "poring");
  assert.equal(online.eggMap[9001], "poring");
  assert.equal(local.eggMap[9069], undefined);
  assert.equal(local.eggMap[9999], undefined);
  assert.equal(local.context.un(true), .01);
  assert.equal(local.context.un(false), .001);
});

test("Evil Snake Lord drops its own pet egg below the 1% boundary, never automatically grants it", () => {
  const below = fixture({ roll: .009999 });
  below.kill();
  assert.deepEqual(below.drops, [["egg", 24, 24, 0, 9148, 0]]);
  assert.deepEqual(below.state(), { pets: {} });
  assert.equal(below.writes(), 0);
  for (const roll of [.01, .5, .999999]) {
    const missed = fixture({ roll }); missed.kill();
    assert.deepEqual(missed.drops, []);
    assert.equal(missed.randomCalls(), 1);
  }
});

test("the existing difficulty loot multiplier applies to the base egg chance", () => {
  const below = fixture({ roll: .019999 }); below.kill(undefined, { multiplier: 2 });
  assert.equal(below.drops.length, 1);
  const boundary = fixture({ roll: .02 }); boundary.kill(undefined, { multiplier: 2 });
  assert.equal(boundary.drops.length, 0);
});

test("the secret-pet exception requires the local Lantern Festival stage", () => {
  for (const options of [
    { standalone: false },
    { world: { localStageLoot: false } },
    { world: { stageId: "prontera" } },
  ]) {
    const f = fixture(options); f.kill();
    assert.deepEqual(f.drops, []);
    assert.equal(f.randomCalls(), 0);
  }
  const blocked = fixture(); blocked.kill(undefined, { blocked: true });
  assert.deepEqual(blocked.drops, []);
  assert.equal(blocked.randomCalls(), 0);
});

test("other secret/evolution pets and seasonal pet exclusions stay intact", () => {
  for (const id of ["another_secret", "mastering", "moonlight", "poring"]) {
    const f = fixture(); f.kill(id);
    assert.deepEqual(f.drops, []);
  }
  const regular = fixture({ world: { stageId: "prontera", script: {} } });
  regular.kill("poring", { boss: null });
  assert.equal(regular.drops[0][4], 9001);
});

test("only one egg may drop per run, and an already-owned snake pet never drops again", () => {
  const f = fixture(); f.kill(); f.kill();
  assert.equal(f.drops.length, 1);
  assert.equal(f.randomCalls(), 1);
  const owned = fixture({ pets: { dark_snake_lord: { intimacy: 910, at: 1 } } });
  owned.kill();
  assert.deepEqual(owned.drops, []);
  assert.equal(owned.randomCalls(), 0);
});

test("settling a collected egg hatches the snake pet and preserves other pets", () => {
  const f = fixture({ pets: { poring: { intimacy: 800, name: "Existing" } } });
  f.settle([9148]);
  assert.equal(f.state().pets.dark_snake_lord.intimacy, 250);
  assert.equal(typeof f.state().pets.dark_snake_lord.at, "number");
  assert.deepEqual(f.state().pets.poring, { intimacy: 800, name: "Existing" });
  assert.equal(f.writes(), 1);
  const connected = fixture({ standalone: false }); connected.settle([9148]);
  assert.equal(connected.state().pets.dark_snake_lord, undefined);
});

test("duplicate eggs never reset an existing snake pet's intimacy or name", () => {
  const pet = { intimacy: 910, at: 1, name: "My snake" };
  const f = fixture({ pets: { dark_snake_lord: pet } });
  f.settle([9148, 9148], "dark_snake_lord");
  assert.deepEqual(f.state().pets.dark_snake_lord, pet);
});

test("restoring a collected snake egg restores the per-run duplicate-drop lock", () => {
  const f = fixture(); f.restore([9148]);
  assert.equal(f.game.noEgg.has("dark_snake_lord"), true);
  f.kill();
  assert.deepEqual(f.drops, []);
  assert.equal(f.randomCalls(), 0);
});

test("an uncollected snake egg also keeps its drop lock after resuming", () => {
  const f = fixture();f.restore([], [{ kind: "egg", ref: 9148 }]);
  f.kill();
  assert.deepEqual(f.drops, []);
  assert.equal(f.randomCalls(), 0);
  assert.deepEqual(f.state(), { pets: {} });
});
