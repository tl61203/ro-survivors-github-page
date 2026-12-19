import assert from "node:assert/strict";
import test from "node:test";
import { GmMotion } from "../ro-survivors-frontend-2026-12-02/gm-motion.js";

test("render samples keep projectiles, FX anchors and actors separate from simulation", () => {
  const player = { x: 10, y: 10 }, shot = { x: 60, y: 70, travel: 10 };
  const fx = { anchor: { x: 3, y: 4 } }, view = { x: 1, y: 2 };
  const run = { player, entityLayer: {children: [view]}, enemies: [{view}],
    projectiles: [shot], fx: [fx], numbers: [] };
  const motion = new GmMotion();
  motion.capture(run);
  player.x = 14;
  shot.x = 68;
  shot.travel = 18;
  view.y = 10;
  fx.anchor = {x: 7, y: 8};
  const before = JSON.stringify(run);
  for (let frame = 0; frame < 4; ++frame) {
    motion.back = 1 - frame / 4;
    assert.equal(motion.point(player).x, 10 + frame);
    assert.equal(motion.point(view).y, 2 + frame * 2);
    assert.equal(motion.point(shot).travel, 10 + frame * 2);
    assert.equal(motion.point(fx, fx.anchor).x, 3 + frame);
  }
  assert.equal(JSON.stringify(run), before);
  player.x += 500;
  assert.equal(motion.point(player), player);
  run.projectiles.length = 0;
  motion.capture(run);
  assert.equal(motion.point(shot), shot);
  const justSpawned = {x:2,y:0};
  assert.equal(motion.point(justSpawned), justSpawned);
});
