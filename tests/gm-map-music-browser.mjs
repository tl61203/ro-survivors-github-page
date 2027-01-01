// Start each affected stage with the real player, also emulating an MP3-only browser.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { checkMapMusic } from "./helpers/map-music.mjs";

const root = new URL("../", import.meta.url);
const game = new URL("ro-survivors-frontend-2026-12-02/", root);
const entry = (await readFile(new URL("index.html", game), "utf8")).match(/build\/main-[\w-]+\.js/)[0];
const source = await readFile(new URL(entry, game), "utf8");
const stages = [
  ["newyear", "new_year", 123.88],
  ["pyramid", "pyramid", 126.82],
  ["in_sphinx5", "in_sphinx5", 145.8],
  ["gl_knt01", "gl_knt01", 130.88],
  ["gl_prison1", "glast_heim", 150.62],
  ["glast_heim", "glast_heim", 150.62],
  ["prt_castle", "prt_throne", 79.7],
];
const server = spawn(process.platform === "win32" ? "python" : "python3",
  ["serve_local.py", "--no-browser", "--port", "0"], {cwd: root});
let browser;
try {
  const base = await new Promise((resolve, reject) => {
    const wait = setTimeout(() => reject(Error("Local game server startup timed out")), 15000);
    server.once("error", reject);
    server.stdout.on("data", chunk => {
      const match = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(wait); resolve(match[0]); }
    });
  });
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ["--enable-unsafe-swiftshader"] });
  for (const fallback of [false, true]) {
    const page = await browser.newPage({ serviceWorkers: "block", locale: "zh-TW" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    if (fallback) await page.addInitScript(() => {
      const supported = HTMLMediaElement.prototype.canPlayType;
      HTMLMediaElement.prototype.canPlayType = function (mime) {
        return /audio\/webm/i.test(mime) ? "" : supported.call(this, mime);
      };
    });
    await page.route("**/" + entry, route => route.fulfill({ contentType: "text/javascript", body: source + `
      window.musicTest = {
        audio: () => H.bgmEl,
        async enter(stage) {
          if (W) cl();
          Gt.hide();
          const castle = stage === "prt_castle";
          const job = castle ? "swordsman" : "knight", id = "map-audio";
          const hero = { ...OI(job), id, job, name:"Music", slot:0, level:75, jobLevel:50,
            look:{gender:"m",hair:1,hairColor:0,cloth:0}, record:II(), createdAt:Date.now() };
          if (!castle) Object.assign(hero,{promotion:"knight",advancedJob:"lord_knight",glastRescued:true});
          io(hero);
          await Zi(st(id), undefined, {...An}, stage);
          await W.world3d.whenReady();
          W.god = true;
          return [W.stageId, W.script.bgm];
        },
      };
    ` }));
    await page.goto(base + "?trainer=1", {waitUntil:"domcontentloaded"});
    await page.waitForFunction(() => window.musicTest && !document.querySelector("#sp-play").disabled, null, {timeout:90000});
    await page.mouse.click(5, 5);
    for (const [stage, track, seconds] of stages) {
      assert.deepEqual(await page.evaluate(id => window.musicTest.enter(id), stage), [stage, track]);
      // The original track 40 MP3 reports a slightly different container duration.
      await checkMapMusic(page, "musicTest", track, fallback && track === "glast_heim" ? 150.54 : seconds);
      const file = await page.evaluate(() => new URL(window.musicTest.audio().currentSrc).pathname.split("/").pop());
      assert.equal(file, track + (fallback ? ".mp3" : ".webm"), stage);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser?.close();
  server.kill();
}
