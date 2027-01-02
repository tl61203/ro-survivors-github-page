// The Wall and Last Breath talents' damage buffs show their own icons and names, not those of Provoke and Endure.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const repo = fileURLToPath(new URL("../", import.meta.url));
const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: repo });
let browser; const kill = setTimeout(() => { server.kill(); console.error("timeout"); process.exit(1); }, 100000);
try {
  const url = await new Promise(r => server.stdout.on("data", b => { const m = String(b).match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) r(m[0]); }));
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}), args: ["--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ locale: "zh-TW", viewport: { width: 1280, height: 800 }, serviceWorkers: "block" }), errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", r => r.request().url().startsWith(url) ? r.continue() : r.abort());
  const main = await readFile(repo + "ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", "utf8");
  await page.route("**/build/main-B5fPZH1M.js", r => r.fulfill({ contentType: "text/javascript", body: main + `\nwindow.T={st,io,II,OI,Zi,An,It,re,W:()=>W,hide:()=>Gt.hide(),stop:()=>Es.ticker.stop(),hud:()=>yt,draw(){W.renderWorld();Es.render()}};` }));
  await page.goto(url);
  await page.waitForFunction(() => window.T && !document.querySelector("#sp-play")?.disabled, null, { timeout: 90000 });
  const r = await page.evaluate(async () => {
    T.hide();
    T.io({ ...T.OI("knight"), id: "a", name: "測試", slot: 0, job: "knight", level: 99, jobLevel: 80, promotion: "knight", look: { gender: "m", hair: 1, hairColor: 0, cloth: 0 }, record: T.II(), createdAt: Date.now(), mvpsDefeated: [],
      talents: Object.fromEntries(Object.entries(T.It).filter(([k]) => /^swordsman\.2\./.test(k) && !/shield_bash|bulldozer|shield_mastery|parry|endure_heal/.test(k)).map(([k, v]) => [k, v.maxRank ?? 1])) });
    await T.Zi(T.st("a"), undefined, { ...T.An }, "prontera"); await T.W().world3d.whenReady(); T.stop();
    const g = T.W(); g.spawn = () => {}; g.stats.flee = 0;
    const row = () => { T.hud().update(); return [...document.querySelectorAll("#active-buffs .buff")].map(b => ({ id: b.dataset.buff, wall: b.querySelector("img").src.endsWith(T.re.icons.get("lg_shieldpress")) || b.querySelector("img").getAttribute("src") === T.re.icons.get("lg_shieldpress"), text: b.innerText.trim() })); };
    g.freeCast("provoke"); const cast = row();
    g.hurtPlayer(50); g.hurtPlayer(50); g.addBuff("reduction", .2, 10, "endure"); const hit = row(), bonus = g.buffValue("wallRage");
    g.hurtPlayer(1e9); const saved = row(), breath = g.buffValue("lastBreath"), alive = g.hp > 0;
    const own = [...document.querySelectorAll("#active-buffs .buff")].find(b => b.dataset.buff === "swordsman.2.last_breath")?.querySelector("img").getAttribute("src") === T.re.icons.get("lg_kings_grace");
    g.god = true; g.state = "playing"; g.tick(1 / 60); T.draw(); T.hud().update();
    return { cast, hit, bonus, saved: saved.map(b => b.id), breath, alive, own };
  });
  await page.hover('#active-buffs [data-buff="swordsman.2.wall"]');
  const tip = (await page.locator("#skill-tip").innerText()).replace(/\s+/g, " ");
  await page.hover('#active-buffs [data-buff="swordsman.2.last_breath"]');
  const breathTip = (await page.locator("#skill-tip").innerText()).replace(/\s+/g, " ");
  console.log(JSON.stringify({ ...r, tip, breathTip, errors }));
  assert.deepEqual(r.cast, []); assert.equal(r.hit[0].wall, true); assert.ok(Math.abs(r.bonus - .2) < 1e-9); assert.match(tip, /^壁壘/); assert.doesNotMatch(tip, /挑釁/);
  assert.ok(r.alive && r.own); assert.ok(Math.abs(r.breath - .35) < 1e-9);
  assert.ok(r.saved.includes("endure") && r.saved.includes("swordsman.2.last_breath"), "Endure and Last Breath stay separate");
  assert.doesNotMatch(breathTip, /霸體/); assert.deepEqual(errors, []);
  console.log("Talent buff icons: OK");
} finally { clearTimeout(kill); await browser?.close(); server.kill(); }
