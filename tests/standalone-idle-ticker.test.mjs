import assert from "node:assert/strict";
import { test } from "node:test";
import { createIdlePause } from "../ro-survivors-frontend-2026-12-02/standalone-idle-ticker.js";

function setup(context) {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const ticker = { started: true, start() { this.started = true; }, stop() { this.started = false; } };
  const scene = { busy: false };
  return { ticker, scene, idlePause: createIdlePause(ticker, () => scene.busy) };
}

test("the canvas ticker stops with nothing to draw and wakes when a scene opens", context => {
  const { ticker, scene, idlePause } = setup(context);
  assert.equal(idlePause(), true);
  assert.equal(ticker.started, false);
  context.mock.timers.tick(500);
  assert.equal(ticker.started, false);
  scene.busy = true;
  context.mock.timers.tick(100);
  assert.equal(ticker.started, true);
  assert.equal(idlePause(), false);
  assert.equal(ticker.started, true);
});

test("a stop from elsewhere during an idle pause is not undone by the wake", context => {
  const { ticker, scene, idlePause } = setup(context);
  idlePause();
  ticker.stop();
  scene.busy = true;
  context.mock.timers.tick(500);
  assert.equal(ticker.started, false);
});

test("menu services keep running at idle, then both clocks resume on every return to town", context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const ticker = { started: true, start() { this.started = true; }, stop() { this.started = false; } };
  const system = { ...ticker, count: 0, update() { this.count++; } };
  let town = false;
  const pause = createIdlePause(ticker, () => town, 100, () => town ? null : system);
  for (let i = 0; i < 4; ++i) {
    town = false;
    assert.equal(pause(), true);
    for (let n=0; n<5; n++) context.mock.timers.tick(100);
    assert.equal(system.started, false);
    assert.equal(system.count, (i+1)*5);
    town = true;
    context.mock.timers.tick(100);
    assert.ok(ticker.started && system.started);
    assert.equal(pause(), false);
  }
});

test("explicit stop releases the menu clock, and an inactive system stays inactive", context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const ticker = { started: true, start() { this.started = true; }, stop() { this.started = false; } };
  const system = { ...ticker, update() {} };
  const pause = createIdlePause(ticker, () => false, 100, () => system);
  for (const active of [true,false]) {
    system.started = active;
    pause();
    context.mock.timers.tick(100);
    assert.equal(system.started, false);
    ticker.stop();
    context.mock.timers.tick(500);
    assert.equal(system.started, active);
    assert.equal(ticker.started, false);
  }
});
