import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const main = readFileSync(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url), "utf8");
function section(start, end) {
  const from = main.indexOf(start), to = main.indexOf(end, from);
  assert.ok(from >= 0 && to > from, start);
  return main.slice(from, to);
}
// The shipped methods and the shipped part of updateEnemies, with the drawing left out.
const Game = new Function("H8", "yj", "XS", "JE", "limitFuryDamage", "subtractEnemyHp", "ge", "critWithBonus", `
  ${section("function trainerDualWield(", "// Never register the second swing")}
  ${section("function trainerSecondHit(", "function trainerAbsoluteEvade(")}
  return class {
  ${section("ignite(e,t,s,n=!1,o=H8){", ",e.burnNoChain=n}")}}
  ${section("addPoison(e,t,s,n,o", "spreadPoison(e){")}
  ${section("dotDue(enemy, clock", "deathEffects(e,t){")}
  tickDots(p, e, t) { for (let once = 0; once < 1; once++) {
    ${section("if(p.hiddenUntil>this.time&&this.holdDots(p,e),", "// Existing damage-over-time ticks")}
  } }
}`);

function battle() {
  const Battle = Game(10, { per: .01 }, 3, 1, (_, __, amount) => amount, (_, enemy, amount) => { enemy.hp -= amount; }, () => 1, () => 0);
  const game = Object.assign(new Battle(), {
    time: 100, burnRamp: { n: 0, until: 0 }, difficulty: { easy: 1 },
    stats: { dotDmg: 0, burnCrit: 0, poisonVuln: 0, poisonStack: 0, bleedLifesteal: 0 },
    petrifiedMult: () => 1, addNumber() {}, logDamage() {}, logPoisonDamage() {}, logBleedDamage() {},
    killEnemy(enemy) { enemy.dead = true; },
  });
  const enemy = { hp: 1e7, def: {}, hitBy: new Map(), hiddenUntil: 0, wound: 0, poisons: new Map(), updateView() {},
    burnUntil: 0, burnDps: 0, burnTick: 0, burnAcc: 0, bleedUntil: 0, bleedDps: 0, bleedTick: 0,
    poisonUntil: 0, poisonDps: 0, poisonTick: 0 };
  return { game, enemy, dealt: () => 1e7 - enemy.hp,
    // The game loop moves the clock first and then the enemies.
    run(seconds, step = 1 / 60) {
      for (let i = Math.round(seconds / step); i > 0; i--) { game.time += step; game.tickDots(enemy, step, step * 1000); }
    } };
}
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) <= expected * .001 + 1, `${label}: ${actual} of ${expected}`);
const effects = {
  burn: ({ game, enemy }, secs) => game.ignite(enemy, 1000 * secs, "magnum", false, secs),
  bleed: ({ game, enemy }, secs) => Object.assign(enemy, { bleedDps: 1000, bleedUntil: game.time + secs }),
  poison: ({ game, enemy }, secs) => game.addPoison(enemy, "envenom", "Veneno", 1000, secs),
};

for (const [name, start] of Object.entries(effects)) {
  test(`${name} deals its whole damage, the last tick included`, () => {
    for (const secs of [3, 5, 10]) for (const step of [1 / 30, 1 / 60, 1 / 144, .05]) {
      const b = battle();
      start(b, secs); b.run(secs + 2, step);
      near(b.dealt(), 1000 * secs, `${secs} s at ${step}`);
      // A later effect on the same enemy neither loses nor gains a tick.
      for (let i = 0; i < 4; i++) { start(b, secs); b.run(secs + .73, step); }
      near(b.dealt(), 5000 * secs, `five times ${secs} s at ${step}`);
    }
  });
  test(`${name} that starts between two ticks is not paid twice`, () => {
    for (const phase of [.1, .25, .45]) {
      const b = battle();
      b.enemy[name + "Tick"] = phase;
      start(b, 3); b.run(5);
      near(b.dealt(), 3000, `phase ${phase}`);
    }
  });
  test(`${name} stops after its last tick`, () => {
    const b = battle();
    start(b, 3); b.run(3.1);
    const dealt = b.dealt();
    b.run(5);
    assert.equal(b.dealt(), dealt);
    assert.equal(b.enemy[name + "Dps"], 0);
  });
}

test("a hit during a burn adds to what is left of it", () => {
  const b = battle();
  effects.burn(b, 5);
  for (let i = 0; i < 20; i++) { b.run(.25); b.game.ignite(b.enemy, 250, "magnum", false, 5); }
  b.run(7);
  assert.ok(Math.abs(b.dealt() - 10000) < 150, String(b.dealt()));
});
test("a wound keeps bleeding after the bleed has paid its last tick", () => {
  const b = battle();
  b.enemy.wound = 100;
  effects.bleed(b, 3); b.run(3.1);
  near(b.dealt(), 3300, "bleed and wound");
  b.run(5);
  near(b.dealt(), 3800, "wound alone");
});
test("each poison charge pays all its ticks and no more, whenever it lands", () => {
  // At most three at once: a fourth would push the oldest out.
  for (const step of [1 / 30, 1 / 60, 1 / 144]) for (const gap of [1, 1.3, 2.5, 3]) {
    const b = battle();
    for (let i = 0; i < 4; i++) { effects.poison(b, 3); b.run(gap, step); }
    b.run(5, step);
    near(b.dealt(), 12000, `every ${gap} s at ${step}`);
  }
});
test("only the strongest of two poisons hurts, and its last tick counts", () => {
  const b = battle();
  effects.poison(b, 3);
  b.game.addPoison(b.enemy, "venom_dust", "Veneno", 400, 5);
  b.run(7);
  near(b.dealt(), 3000 + 2 * 400, "strong, then weak");
});
test("the last tick can kill", () => {
  const b = battle();
  b.enemy.hp = 3000;
  effects.burn(b, 3); b.run(2.9);
  assert.ok(!b.enemy.dead);
  b.run(.2);
  assert.ok(b.enemy.dead);
});
