import assert from "node:assert/strict";
import test from "node:test";
import { damageEffects } from "../ro-survivors-frontend-2026-12-02/standalone-boss-effects.js";
import { describeEffects } from "../ro-survivors-frontend-2026-12-02/extensions/boss-effects/index.js";

const boss = more => ({ burnUntil: 0, burnDps: 0, burnTick: 0, burnAcc: 0, bleedUntil: 0, bleedDps: 0, wound: 0, poisons: new Map(), ...more });
const poison = (...charges) => ({ charges: charges.map(([dps, until]) => ({ dps, until })) });

test("a boss without damage over time shows nothing", () => {
  assert.deepEqual(damageEffects(boss(), 100), {});
  assert.deepEqual(damageEffects(boss({ burnUntil: 99, burnDps: 50, bleedUntil: 100, bleedDps: 9, poisons: new Map([["a", poison([5, 99])]]) }), 100), {});
});
test("burn shows the damage still to come, and holds still between ticks", () => {
  const at = (time, tick) => damageEffects(boss({ burnUntil: 105, burnDps: 1000, burnTick: tick }), time).burn.left;
  assert.equal(at(100, 0), 5000);
  assert.equal(at(100.3, .3), 5000);
  assert.equal(at(100.5, 0), 4500);
  // A burn that starts between two ticks is still worth its whole damage.
  assert.equal(at(100, .25), 5000);
});
test("a raid tank sees the smaller damage that lands", () => {
  const effects = damageEffects(boss({ burnUntil: 105, burnDps: 1000, wound: 100 }), 100, { dealt: amount => amount * .8 });
  assert.deepEqual(effects, { burn: { left: 4000 }, bleed: { perSecond: 80 } });
});
test("bleed shows its seconds, a permanent wound does not", () => {
  assert.deepEqual(damageEffects(boss({ bleedUntil: 102.2, bleedDps: 250 }), 100).bleed, { perSecond: 250, seconds: 3 });
  assert.deepEqual(damageEffects(boss({ wound: 40 }), 100).bleed, { perSecond: 40 });
  assert.deepEqual(damageEffects(boss({ wound: 40, bleedUntil: 102, bleedDps: 250 }), 100).bleed, { perSecond: 290 });
});
test("poison shows the one that hurts, or all of them with the talent", () => {
  const enemy = boss({ poisons: new Map([["envenom", poison([100, 101], [100, 102.5], [100, 99])], ["venom_dust", poison([150, 108])]]) });
  assert.deepEqual(damageEffects(enemy, 100).poison, { layers: 2, seconds: 3 });
  assert.deepEqual(damageEffects(enemy, 100, { poisonsAddUp: true }).poison, { layers: 3, seconds: 8 });
  assert.equal(enemy.poisons.get("envenom").charges.length, 3, "reading changes nothing in the battle");
});
test("every language names all three", () => {
  const effects = { burn: { left: 12345 }, bleed: { perSecond: 250, seconds: 3 }, poison: { layers: 2, seconds: 4 } };
  assert.deepEqual(describeEffects(effects, "zh-TW").map(row => row.long), ["🔥 燃燒 剩餘 1.2萬", "🩸 流血 每秒 250 · 3 秒", "☠️ 中毒 2 層 · 4 秒"]);
  assert.deepEqual(describeEffects(effects, "zh-TW").map(row => row.short), ["🔥1.2萬", "🩸250/s", "☠️×2"]);
  const all = ["zh-TW", "en", "es", "pt-BR", "ja"].map(lang => describeEffects(effects, lang).map(row => row.long).join());
  assert.equal(new Set(all).size, 5);
  assert.deepEqual(describeEffects({ bleed: { perSecond: 40 } }, "zh-TW").map(row => row.long), ["🩸 流血 每秒 40"]);
});
