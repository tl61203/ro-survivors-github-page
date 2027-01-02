import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const repo = new URL("../", import.meta.url), results = fileURLToPath(new URL("test-results/boss-effects/", repo));
await mkdir(results, { recursive: true });
const main = await readFile(new URL("ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", repo), "utf8");
const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: repo });
let browser;
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Server startup timeout")), 10000);
    let output = "";
    server.stdout.on("data", data => {
      const match = (output += data).match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
  });
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}), args: ["--enable-unsafe-swiftshader"] });
  const views = [["desktop", 1280, 850], ["portrait", 390, 844, true], ["landscape", 844, 390, true]];
  await Promise.all(views.map(async ([name, width, height, phone]) => {
    const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block", locale: "zh-TW", ...(phone ? { hasTouch: true, isMobile: true } : {}) });
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (/\[boss-effects|\[extension/i.test(message.text())) errors.push(message.text()); });
    await page.route("**/*", route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    await page.route("**/cloud-save-config.json", route => route.fulfill({ json: {} }));
    await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({ contentType: "text/javascript", body: main + `
      window.bossTest = { world: () => W, stop: () => Es.ticker.stop(), draw() { W.renderWorld(); Es.render(); }, async start() {
        const hero = { ...OI("swordsman"), id: "boss-effects", name: "測試", slot: 0, job: "swordsman", look: { gender: "m", hair: 1, hairColor: 0, cloth: 0 }, record: II(), createdAt: Date.now(), level: 1, jobLevel: 1 };
        io(hero); window.dispatchEvent(new Event("ro-local-save-imported")); Gt.hide(); Ws();
        await Zi(st("boss-effects"), undefined, { ...An }, "prontera"); await W.world3d.whenReady();
      }, async raid() {
        cl(); await Zi(st("boss-effects"), undefined, { ...An, raidTank: false }, ABBEY_ID); await W.world3d.whenReady();
      } };` }));
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.bossTest && !document.querySelector("#sp-play").disabled, null, { timeout: 90000 });
    const state = await page.evaluate(async () => {
      await bossTest.start(); bossTest.stop();
      const g = bossTest.world(), wait = ms => new Promise(done => setTimeout(done, ms));
      g.god = true; g.spawn = () => {};
      for (const weapon of g.weapons) weapon.destroy(g);
      g.weapons = [];
      const { x, y } = g.player;
      const add = (id, dx) => {
        const boss = g.spawnEnemy(id, 1, false, { x: x + dx, y: y - 40 });
        boss.def = { ...boss.def, speed: 0, damage: 0 }; boss.hp = boss.maxHp = 1e7;
        g.bossBrains.delete(boss); g.bosses.push(boss); g.events.onBosses(g.bosses);
        return boss;
      };
      const bosses = [add("osiris", -90), add("ghostring", 90)];
      const step = n => { for (let i = 0; i < n; i++) { g.state = "playing"; g.tick(1 / 60); } bossTest.draw(); };
      const read = async () => {
        step(1); await wait(600); bossTest.draw();
        return { rows: [...document.querySelectorAll("#boss-bar .boss-row")].map(row => [...row.querySelectorAll(".boss-effects span")].map(chip => chip.textContent)),
          notes: bosses.map(boss => g.hpBars.get(boss)?.note?.text ?? "") };
      };
      step(2);
      const before = await read();
      g.ignite(bosses[0], 10000, "magnum", false, 5); const burn = await read();
      step(60); g.ignite(bosses[0], 5000, "magnum", false, 5); const more = await read();
      Object.assign(bosses[0], { bleedDps: 250, bleedUntil: g.time + 3, bleedSrc: { part: "Sangrado" } });
      g.addPoison(bosses[0], "envenom", "Veneno", 90, 4); g.addPoison(bosses[0], "envenom", "Veneno", 90, 4);
      bosses[1].wound = 40; bosses[1].woundSrc = "caltrops";
      const all = await read();
      window.finish = async () => {
        bosses[1].wound = 0; step(60 * 7); const after = await read();
        g.vanishEnemy(bosses[0]); step(1); const one = await read();
        return { after, one };
      };
      return { before, burn, more, all };
    });
    await page.screenshot({ path: results + name + ".png" });
    const shown = name === "desktop" ? "rows" : "notes", hidden = name === "desktop" ? "notes" : "rows";
    console.log(name, JSON.stringify(state));
    const end = await page.evaluate(() => window.finish());
    const flat = value => [value].flat(3).filter(Boolean);
    for (const moment of [...Object.values(state), ...Object.values(end)]) assert.deepEqual(flat(moment[hidden]), [], name + " shows them once");
    assert.deepEqual(flat(state.before[shown]), []);
    assert.match(flat(state.burn[shown])[0], /🔥.*1萬/);
    // 20% has burned: 8,000 left and 5,000 more.
    assert.match(flat(state.more[shown])[0], /🔥.*1\.3萬/);
    assert.equal(flat(state.all.rows).length, name === "desktop" ? 4 : 0);
    if (name === "desktop") assert.deepEqual(state.all.rows[1], ["🩸 流血 每秒 40"], "the second boss has its own row");
    else assert.match(state.all.notes[0], /🔥.*🩸250\/s.*×2/);
    assert.deepEqual(flat(end.after[shown]), [], "nothing stays after the effects end");
    // A raid hides the bar at the top, so its own panel shows them. On phones it shows none.
    const raid = await page.evaluate(async () => {
      await bossTest.raid();
      const g = bossTest.world();
      g.god = true; g.spawn = () => {};
      const step = () => { g.state = "playing"; g.tick(1 / 60); bossTest.draw(); };
      const read = async () => {
        step(); await new Promise(done => setTimeout(done, 600)); step();
        return { chips: [...document.querySelectorAll("#dark-lord-raid .boss-effects span")].map(chip => chip.textContent), note: g.hpBars.get(boss)?.note?.text ?? "", height: document.getElementById("dark-lord-raid").offsetHeight };
      };
      const boss = g.spawnBoss("beelzebub", g.player.x + 150, g.player.y);
      const before = await read();
      g.ignite(boss, 10000, "magnum", false, 8); boss.wound = 40; boss.woundSrc = "caltrops";
      g.addPoison(boss, "envenom", "Veneno", 90, 8);
      const all = await read();
      window.endRaidBoss = async () => { g.vanishEnemy(boss); g.bosses = g.bosses.filter(b => b !== boss); return read(); };
      return { before, all };
    });
    await page.screenshot({ path: results + name + "-raid.png" });
    const gone = await page.evaluate(() => window.endRaidBoss());
    console.log(name, "raid", JSON.stringify({ ...raid, gone }));
    assert.deepEqual(raid.before.chips, []); assert.equal(raid.before.note, "");
    assert.equal(raid.all.chips.length, phone ? 0 : 3, name + " raid panel");
    if (phone) assert.equal(raid.all.height, raid.before.height, name + " raid panel keeps its height");
    else assert.match(raid.all.chips[0], /燃燒 剩餘/);
    assert.equal(raid.all.note, "", "not over the head");
    assert.deepEqual(gone.chips, [], "nothing stays once the boss is gone");
    assert.deepEqual(errors, []);
    await context.close();
  }));
  console.log("Boss effects: OK");
} finally {
  await browser?.close();
  server.kill();
}
