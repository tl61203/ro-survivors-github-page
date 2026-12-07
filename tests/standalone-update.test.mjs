import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { updateControllerSource } from "./helpers/update-controller.mjs";

const source = await updateControllerSource();
const target = () => ({ listeners: new Map(), addEventListener(name, callback) { this.listeners.set(name, callback); } });
function fixture(scene = "town") {
  const messages = [], notices = [], timers = [], intervals = [], reloads = [];
  const serviceWorker = { ...target(), controller: {} };
  const registration = { ...target(), waiting: null, updates: 0, async update() { this.updates++; } };
  const document = { ...target(), visibilityState: "visible", dialogHidden: true, getElementById() { return { classList: { contains: () => this.dialogHidden } }; } };
  const window = { ...target() };
  const context = {
    NC: false, y4: false, W: scene === "battle" ? {} : null, ce: scene === "town" ? {} : null,
    navigator: { serviceWorker, onLine: true }, document, window,
    d: value => value, qe: (...args) => notices.push(args), location: { reload() { reloads.push(true); } },
    setTimeout(callback, delay) { const timer = { callback, delay, cancelled: false }; timers.push(timer); return timer; },
    clearTimeout(timer) { if (timer) timer.cancelled = true; },
    setInterval(callback, delay) { intervals.push({ callback, delay }); },
  };
  window.setTimeout = context.setTimeout;
  serviceWorker.register = async (_url, options) => { registration.options = options; return registration; };
  vm.runInNewContext(source, context);
  const worker = { state: "installed", postMessage: value => messages.push(value) };
  return { context, registration, worker, document, window, messages, notices, timers, intervals, reloads };
}

test("a ready update is announced in town without automatically replacing the running game", async () => {
  const f = fixture("town");
  await f.context.__pwa.register();
  f.context.__pwa.notify(f.worker);
  assert.equal(f.notices.length, 1);
  assert.equal(f.notices[0][0], "Versión nueva");
  assert.deepEqual(f.messages, []);
});

test("a battle or another dialog postpones the notice; the title screen can activate automatically", async () => {
  const f = fixture("battle");
  f.context.__pwa.notify(f.worker);
  assert.equal(f.notices.length, 0);
  assert.equal(f.timers.at(-1).delay, 5000);
  f.context.W = null; f.context.ce = {};
  f.document.dialogHidden = false;
  f.timers.at(-1).callback();
  assert.equal(f.notices.length, 0);
  f.document.dialogHidden = true;
  f.timers.at(-1).callback();
  assert.equal(f.notices.length, 1);
  const title = fixture("title");
  title.context.__pwa.notify(title.worker);
  assert.deepEqual(title.messages, ["skip-waiting"]);
  assert.equal(title.notices.length, 0);
});

test("visible pages check every minute and also check on focus, return and reconnection", async () => {
  const f = fixture();
  await f.context.__pwa.register();
  assert.equal(f.registration.options.updateViaCache, "none");
  assert.equal(f.intervals.length, 1);
  assert.equal(f.intervals[0].delay, 60000);
  f.intervals[0].callback();
  assert.equal(f.registration.updates, 1);
  f.document.visibilityState = "hidden";
  f.intervals[0].callback();
  assert.equal(f.registration.updates, 1);
  f.document.visibilityState = "visible";
  f.context.navigator.onLine = false;
  f.intervals[0].callback();
  assert.equal(f.registration.updates, 1);
  f.context.navigator.onLine = true;
  for (const event of ["focus", "online"]) f.window.listeners.get(event)();
  f.document.listeners.get("visibilitychange")();
  assert.equal(f.registration.updates, 4);
});

test("a first visit skips only the initial service-worker takeover, not every future update", async () => {
  const f = fixture("title");
  const serviceWorker = f.context.navigator.serviceWorker;
  serviceWorker.controller = null;
  await f.context.__pwa.register();
  serviceWorker.controller = {};
  serviceWorker.listeners.get("controllerchange")();
  assert.equal(f.reloads.length, 0, "first installation does not reload the page");
  serviceWorker.listeners.get("controllerchange")();
  assert.equal(f.reloads.length, 1, "a later activated update reloads even on the same first visit");
  serviceWorker.listeners.get("controllerchange")();
  assert.equal(f.reloads.length, 1, "one activation produces one reload");
});

test("a server request for fresh code cannot silently activate an update in town", async () => {
  const f = fixture();
  await f.context.__pwa.register();
  f.context.__pwa.requestFresh();
  await Promise.resolve(); await Promise.resolve();
  f.context.__pwa.notify(f.worker);
  assert.deepEqual(f.messages, []);
  assert.equal(f.notices.length, 1);
  assert.equal(f.reloads.length, 0);
});

test("activation in another tab keeps the town running until its own player accepts", async () => {
  const f = fixture();
  await f.context.__pwa.register();
  f.worker.state = "activated";
  f.context.navigator.serviceWorker.controller = f.worker;
  f.context.navigator.serviceWorker.listeners.get("controllerchange")();
  assert.equal(f.reloads.length, 0);
  assert.equal(f.notices.length, 1);
  f.notices[0][2][1].run();
  assert.equal(f.reloads.length, 1, "an already active update reloads only after this player's confirmation");
});

test("a waiting update reloads the consenting town only after activation", async () => {
  const f = fixture();
  await f.context.__pwa.register();
  f.context.__pwa.notify(f.worker);
  f.notices[0][2][1].run();
  assert.deepEqual(f.messages, ["skip-waiting"]);
  assert.equal(f.reloads.length, 0);
  f.worker.state = "activated";
  f.context.navigator.serviceWorker.controller = f.worker;
  f.context.navigator.serviceWorker.listeners.get("controllerchange")();
  assert.equal(f.reloads.length, 1);
});

test("activation in another tab also preserves a battle and postpones its notice", async () => {
  const f = fixture("battle");
  await f.context.__pwa.register();
  f.worker.state = "activated";
  f.context.navigator.serviceWorker.controller = f.worker;
  f.context.navigator.serviceWorker.listeners.get("controllerchange")();
  assert.equal(f.reloads.length, 0);
  assert.equal(f.notices.length, 0);
  f.context.W = null; f.context.ce = {};
  f.timers.at(-1).callback();
  assert.equal(f.notices.length, 1);
});
