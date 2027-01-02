import test from "node:test";
import assert from "node:assert/strict";
import { createStandalonePresets, keepPresets, standalonePresetHelp } from "../ro-survivors-frontend-2026-12-02/standalone-presets.js";

const roster = "ro-survivors.characters.v1";
const data = { v: 1, j: "swordsman", s: [10, 1, 1, 1, 1, 1], t: {}, e: {}, d: 0, p: "" };
const entry = (slot, at, change) => ({ slot, at, data: { ...data, ...change } });

function browserCopy(all = {}) {
  return { all, read: () => all, drop(ids) { for (const id of ids) delete all[id]; } };
}

function fixture(heroes = [{ id: "alice" }, { id: "bob" }], old = browserCopy()) {
  const items = new Map([[roster, typeof heroes === "string" ? heroes : JSON.stringify(heroes)]]);
  const storage = { getItem: k => items.get(k) ?? null, setItem: (k, value) => items.set(k, value) };
  let prefix = "";
  const open = () => createStandalonePresets(storage, name => prefix + name, old);
  const hero = (id, slot = prefix) => JSON.parse(items.get(slot + roster)).find(hero => hero.id === id);
  return { items, old, open, hero, store: open(), setPrefix(value) { prefix = value; } };
}

test("three existing v1 presets survive adding slots four and five, including names and timestamps", () => {
  const old = [0, 1, 2].map(slot => ({ slot, at: 123 + slot, name: "Build " + slot, data }));
  const { store, open } = fixture(undefined, browserCopy({ alice: old }));
  assert.deepEqual(store.list("alice"), old);
  store.save("alice", 4, { ...data, d: 4 });
  store.save("alice", 3, { ...data, d: 3 });
  const entries = open().list("alice");
  assert.deepEqual(entries.slice(0, 3), old);
  assert.deepEqual(entries.map(entry => entry.slot), [0, 1, 2, 3, 4]);
  assert.deepEqual(entries.slice(3).map(entry => entry.data.d), [3, 4]);
  for (const text of standalonePresetHelp((...translations) => translations)) assert.match(text, /5/);
});

test("renaming, overwriting and clearing the fifth slot preserve the other character and namespace", () => {
  const { store, items, setPrefix } = fixture();
  items.set("other." + roster, items.get(roster));
  store.save("alice", 4, data);
  store.save("bob", 4, data);
  assert.equal(store.rename("alice", 4, "  Boss build  "), "Boss build");
  store.save("alice", 4, { ...data, d: 2 });
  assert.equal(store.list("alice")[0].name, "Boss build");
  assert.equal(store.list("alice")[0].data.d, 2);
  assert.equal(store.rename("alice", 4, " "), null);
  assert.equal(Object.hasOwn(store.list("alice")[0], "name"), false);
  store.save("alice", 4, null);
  assert.deepEqual(store.list("alice"), []);
  setPrefix("other.");
  assert.deepEqual(store.list("bob"), []);
  store.save("bob", 0, data);
  setPrefix("");
  assert.deepEqual(store.list("bob").map(entry => entry.slot), [4]);
});

test("invalid slots and missing rename targets leave existing presets intact", () => {
  const { store, items } = fixture([{ id: "hero" }]);
  store.save("hero", 0, data);
  const before = items.get(roster);
  for (const slot of [-1, 0.5, 5, "1", null]) {
    assert.throws(() => store.save("hero", slot, data), RangeError);
    assert.throws(() => store.rename("hero", slot, "Name"), RangeError);
  }
  assert.throws(() => store.rename("hero", 4, "Name"), /Missing/);
  assert.throws(() => store.save("gone", 0, data), /Missing/);
  assert.equal(items.get(roster), before);
});

test("an unreadable roster is never overwritten", () => {
  for (const raw of ["{broken", "null", "{}", "42"]) {
    const { store, items } = fixture(raw);
    assert.throws(() => store.list("alice"));
    assert.throws(() => store.save("alice", 0, data));
    assert.equal(items.get(roster), raw);
  }
});

test("an old browser copy fills free slots without replacing synced presets", () => {
  const alice = { id: "alice", level: 7, presets: [entry(0, 100), entry(2, 102)] };
  const old = browserCopy({ alice: [entry(0, 1), entry(1, 102), entry(3, 4)], bob: [entry(4, 5)], gone: [entry(0, 6)] });
  const { store, hero, items } = fixture([alice, { id: "bob" }], old);
  const places = id => store.list(id).map(({ slot, at }) => [slot, at]);
  const merged = [[0, 100], [1, 1], [2, 102], [3, 4]];
  const before = items.get(roster);
  assert.deepEqual(places("alice"), merged, "shown before the account has synced");
  assert.equal(items.get(roster), before, "reading writes nothing");
  store.moveOld();
  assert.deepEqual(Object.keys(old.all), ["gone"], "a character that is not in this save keeps its copy");
  assert.deepEqual(places("alice"), merged);
  assert.equal(hero("alice").level, 7);
  assert.deepEqual(places("bob"), [[4, 5]]);
  old.all.alice = [10, 11, 12].map((at, slot) => entry(slot, at));
  assert.deepEqual(store.list("alice").map(({ at }) => at), [100, 1, 102, 4, 10], "never more than five");
});

test("clearing the last preset leaves an empty list for other devices", () => {
  const { store, hero } = fixture();
  store.save("alice", 0, data);
  store.save("alice", 0, null);
  assert.deepEqual(hero("alice").presets, []);
  assert.equal(Object.hasOwn(hero("bob"), "presets"), false);
});

test("a save from before cloud presets keeps those of its own characters", () => {
  const save = heroes => ({ [roster]: heroes, other: 1 });
  const presets = [entry(0, 1)];
  const previous = new Map([[roster, JSON.stringify([{ id: "alice", level: 9, presets }, { id: "bob", presets }, { id: "carol" }])]]);
  const old = save([{ id: "alice", level: 2 }, { id: "carol" }]);
  assert.deepEqual(keepPresets(old, previous), save([{ id: "alice", level: 2, presets }, { id: "carol" }]));
  const cleared = save([{ id: "alice", presets: [] }]);
  assert.equal(keepPresets(cleared, previous), cleared, "an empty list is a deliberate choice");
  assert.equal(keepPresets(old, new Map()), old);
  assert.equal(keepPresets(old, new Map([[roster, "{broken"]])), old);
});

test("presets from an imported save cannot put markup in the window", () => {
  const bad = [{ s: ["<img src=x>"] }, { t: { a: "<b>" } }, { e: { weapon: ["uid", "<b>"] } }, { p: "<b>" }, { s: {} }];
  assert.deepEqual(fixture([{ id: "alice", presets: bad.map((change, slot) => entry(slot, slot, change)) }]).store.list("alice"), []);
});
