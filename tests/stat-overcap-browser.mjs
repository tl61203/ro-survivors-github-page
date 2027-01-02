// Flee and damage reduction past their caps show the real total: 50% (67%).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const repo = new URL("../", import.meta.url), shots = process.env.SHOTS;
const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: fileURLToPath(repo) });
let browser;
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Game server did not start")), 10000);
    server.stdout.on("data", bytes => {
      const match = String(bytes).match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once("error", reject);
  });
  browser = await chromium.launch({ headless: true, executablePath: chrome, args: ["--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ locale: "zh-TW", serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("https://**", route => route.abort());
  const source = await readFile(new URL("ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", repo), "utf8");
  // Stand in for gear: add flee and damage reduction to the town panel's stats.
  const entry = "  keepUncapped$(stats);\n";
  assert.ok(source.includes(entry));
  const main = source.replace(entry, () => "stats.flee+=window.extra?.flee??0;stats.damageReduction+=window.extra?.reduction??0;\n" + entry);
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({
    contentType: "text/javascript", body: main + `
    window.overcap = {
      town(extra) {
        window.extra = extra;
        const hero = BI({ ...OI("assassin", true), job: "assassin", id: "overcap", name: "迴避流", slot: 0,
          look: { gender: "m", hair: 1, hairColor: 0, cloth: 0 }, record: II(), level: 99, jobLevel: 50, jobExp: 0,
          stats: { str: 1, agi: 1, vit: 1, int: 1, dex: 1, luk: 1 } });
        io(hero);
        Gt.hide();
        document.getElementById("splash").classList.add("hidden");
        LG("overcap", { onBack() {}, onChange() {} });
        return K5(st("overcap"));
      },
      async run(gear, buffs = {}) {
        if (!W) {
          document.getElementById("cp-back").click();
          await Zi(st("overcap"), undefined, An, "prontera");
          await W.world3d.whenReady();
          const real = W.buffValue.bind(W);
          W.buffValue = id => this.buffs[id] ?? real(id);
          const wear = W.loadout.applyStats.bind(W.loadout);
          W.loadout.applyStats = stats => {
            wear(stats);
            stats.flee += this.gear.flee;
            stats.damageReduction += this.gear.reduction;
          };
        }
        this.buffs = buffs;
        this.gear = gear;
        W.recomputeStats();
        if (yt.runStats.isOpen) yt.runStats.close();
        yt.runStats.toggle();
        return { flee: W.stats.flee, reduction: W.stats.damageReduction };
      },
    };`,
  }));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.overcap && !document.querySelector("#sp-play").disabled, null, { timeout: 90000 });

  const chip = name => page.locator("#cp-stats .stat-chip", { has: page.locator("span", { hasText: name }) }).locator("b").textContent();
  const row = name => page.evaluate(label => {
    const key = [...document.querySelectorAll("#run-stats .rs-k")].find(node => node.textContent === label);
    return key.nextElementSibling.nextElementSibling.nextElementSibling.textContent;
  }, name);
  const shot = name => shots && page.screenshot({ path: `${shots}/${name}.png` });

  // Town: nothing extra below the cap, the real total above it.
  await page.evaluate(() => window.overcap.town({ flee: .3, reduction: .2 }));
  const fleeLabel = "迴避", hurtLabel = "受到傷害";
  assert.equal(await chip(fleeLabel), "30%");
  assert.equal(await chip(hurtLabel), "-20%");
  const over = await page.evaluate(() => window.overcap.town({ flee: .67, reduction: .75 }));
  assert.equal(over.flee, .5);
  assert.equal(over.damageReduction, .6);
  assert.equal(await chip(fleeLabel), "50% (67%)");
  assert.equal(await chip(hurtLabel), "-60% (-75%)");
  await page.locator('#charpanel [data-tab="stats"]').click();
  const clipped = await page.locator("#cp-stats .stat-chip").evaluateAll(nodes => nodes
    .filter(node => node.scrollWidth > node.clientWidth || node.firstChild.scrollWidth > node.firstChild.clientWidth)
    .map(node => node.textContent));
  await page.locator("#cp-stats").scrollIntoViewIfNeeded();
  // The note ends flush with the chip's right padding, like every other value.
  const gaps = await page.locator("#cp-stats .stat-chip").evaluateAll(nodes => nodes.map(node =>
    Math.round(node.getBoundingClientRect().right - node.lastChild.getBoundingClientRect().right)));
  assert.equal(new Set(gaps).size, 1, `Values are not aligned: ${gaps}`);
  await shot("town");
  assert.ok(!clipped.some(text => text.includes("%)")), `Clipped: ${clipped}`);

  // In a run, with the caps still applied to the values that combat reads.
  const gear = { flee: .67, reduction: .75 };
  await page.evaluate(() => window.overcap.run({ flee: .3, reduction: .2 }));
  assert.equal(await row(fleeLabel), "30.3%");
  assert.equal(await row(hurtLabel), "-20%");
  const capped = await page.evaluate(gear => window.overcap.run(gear), gear);
  assert.deepEqual(capped, { flee: .5, reduction: .6 });
  assert.equal(await row(fleeLabel), "50% (67.3%)");
  assert.equal(await row(hurtLabel), "-60% (-75%)");
  await shot("run");
  // Buffs stack on the capped value: reduction may then reach 75%.
  await page.evaluate(gear => window.overcap.run(gear, { reduction: .1 }), gear);
  assert.equal(await row(hurtLabel), "-70% (-85%)");
  const box = await page.locator("#run-stats .rs-body").evaluate(node => [node.scrollWidth, node.clientWidth]);
  assert.ok(box[0] <= box[1], `The run panel overflows sideways: ${box}`);
  assert.deepEqual(errors, []);
  console.log("Both stat panels show the real total beside a capped stat.");
} finally {
  await browser?.close();
  server.kill();
}
