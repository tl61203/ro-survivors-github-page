// The service adds up gear by its own tables. Whatever the real game can make has to
// pass there untouched and come to the same power, for every class: otherwise honest
// players would be refused, weakened or sent to another level.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { pkKit } from "../server/pk-arena-kit.mjs";
import { CARDS, JEWELS, JOBS, RULES } from "../server/pk-arena-data.mjs";
import { WAR_CARDS } from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";

const repo = new URL("../", import.meta.url), COUNT = Number(process.env.PK_KITS ?? 1150);
const main = await readFile(new URL("ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", repo), "utf8");
const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const jewels = [...["g", "o", "b"].flatMap(color => JEWELS.colors[color].map(what => `${color}.${what}`)),
  ...Object.entries(JEWELS.recipes).flatMap(([what, row]) => [...row.dmg ? [`r.${what}`] : [], ...row.utils.map(util => `y.${what}.${util}`)])];
const setup = { jobs: JOBS, jewels, cards: Object.keys(CARDS).map(id => [Number(id), CARDS[id].slot ?? WAR_CARDS[id].slot]), body: RULES.bodySlots };
const hook = `
import { selectSaveSlot as selectArenaTestSlot } from "../save-slots.js";
window.pkKits = ({ jobs, jewels, cards, body }, count, seed) => {
  const next = () => { seed = Math.imul(seed ^ seed >>> 15, 2246822519) + 0x9e3779b9 | 0; return ((seed ^ seed >>> 13) >>> 0) / 2 ** 32; };
  const roll = n => Math.floor(next() * n), any = list => list[roll(list.length)], out = [], pets = { pets: {} }, spent = {}, items = Object.values(Ae);
  const timed = (name, run) => { const from = performance.now(), value = run(); spent[name] = (spent[name] ?? 0) + performance.now() - from; return value; };
  // Use an isolated non-GM save slot for parity with the multiplayer item rules.
  selectArenaTestSlot("arena-test", "player");
  Ln = () => pets;
  for (let i = 0; i < count; i++) {
    const job = jobs[i % jobs.length], second = (_e(job).rank ?? 1) >= 2, gender = any(["m", "f"]), perfect = next() < .2;
    const hero = { ...OI(job), id: "pk-kit", name: "Kit", job, ...second ? { promotion: job } : {}, look: { gender, hair: 1, hairColor: 0, cloth: 0 }, record: II(), inventory: [], equipped: {}, talents: {}, level: perfect ? kh : 1 + roll(kh) };
    if (second) { hero.spec = roll(3); const route = glastAdvancement(hero); if (route && next() < .6) { hero.advancedJob = route.id; if (specializationLimit(hero) === 2 && next() < .7) hero.secondarySpec = (hero.spec + 1 + roll(2)) % 3; } }
    // Oa: the job levels of a class, its second class and the advancement.
    hero.jobLevel = Math.max(1, Math.round((hero.advancedJob ? awakenJobCap$(hero, Oa[3]) : second ? Oa[2] : Oa[1]) * (perfect ? 1 : next())));
    const tree = Object.values(It).filter(talent => ao(job).includes(talent.job)); let stuck = 0, left = hero.jobLevel; const chosen = Mv(hero);
    timed("talents", () => { while (stuck < 25 && left > 0) { const talent = any(tree); if (ob(talent, job, hero.jobLevel, hero.talents, chosen)) { hero.talents[talent.id] = (hero.talents[talent.id] ?? 0) + 1; stuck = 0; if (talent.job === job) left--; } else stuck++; } });
    const stats = da.map(({ id }) => id); for (const id of stats) hero.stats[id] = 1;
    for (let left = $o(hero.level), n = 0; n < 400; n++) { const id = any(stats), price = Math.floor((hero.stats[id] - 1) / 10) + 2; if (hero.stats[id] >= ul) continue; if ((left -= price) < 0) break; hero.stats[id]++; }
    timed("gear", () => { for (const { id: slot } of ua) {
      if (slot !== "weapon" && next() < .12 || slot === "shield" && Vo(Ae[hero.inventory.find(item => item.uid === "weapon")?.itemId] ?? {})) continue;
      const fits = items.filter(def => uI(def, job).includes(slot) && Ao(hero, def)); if (!fits.length) continue;
      const def = any(fits), quality = perfect ? 5 : roll(6), tier = perfect ? 4 : 1 + roll(4), refine = R5(def) ? perfect ? zs : roll(zs + 1) : 0;
      const inst = { ...Lh(def.id, ig(def.id, quality)), uid: slot, quality, tier, refine, affixes: Sh(quality, tier, def.id, job) };
      const usable = cards.filter(([, kind]) => kind === body[def.slot]); inst.cards = inst.cards.map(() => usable.length && next() < .8 ? any(usable)[0] : null);
      const cut = jewels.map(key => key + "." + (perfect ? 4 : roll(5))).filter(key => na(key) && tx(na(key).color, def.slot));
      inst.jewels = Array.from({ length: ub(tier, refine) }, () => next() < .8 ? any(cut) : null);
      hero.inventory.push(inst); hero.equipped[slot] = slot;
    } });
    if (next() < .7) { hero.pet = any(Object.keys($n)); pets.pets[hero.pet] = { intimacy: roll(1001), acc: !!$n[hero.pet].acc && next() < .5, at: 1 }; }
    out.push({ look: Yf(hero), kit: characterKit(hero), power: timed("power", () => Math.round(hl(hero))), pieces: hero.inventory.map(inst => Xo(inst, job, hero)), bond: aI(hero, job), speed: _e(hero.promotion ?? job).speed * pm * K5(hero).speedMult, advancedJob: hero.advancedJob, jobLevel: hero.jobLevel });
  }
  console.log("spent", JSON.stringify(spent)); return JSON.stringify(out);
};`;

const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: fileURLToPath(repo) });
let browser;
try {
  const url = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error("Server startup timeout")), 10000); let output = "";
    server.stdout.on("data", data => { output += data; const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//); if (match) { clearTimeout(timeout); resolve(match[0]); } });
    server.once("error", reject);
  });
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}), headless: true, args: ["--enable-unsafe-swiftshader"] });
  const page = await (await browser.newContext({ serviceWorkers: "block", locale: "zh-TW" })).newPage();
  await page.route("**/*", route => route.request().url().startsWith(url) ? route.continue() : route.abort());
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({ contentType: "text/javascript", body: main + hook }));
  page.on("console", message => { if (/^spent/.test(message.text())) console.log(message.text()); });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.pkKits && !document.querySelector("#sp-play").disabled, null, { timeout: 120000 });
  const list = JSON.parse(await page.evaluate(([setup, count]) => window.pkKits(setup, count, 7), [setup, COUNT]));
  if (process.env.PK_DUMP) await writeFile(process.env.PK_DUMP, JSON.stringify(list));
  let off = 0; const wrong = {}, seen = new Set(), size = [], powers = [];
  const note = (what, entry, more) => { const row = wrong[what] ??= { count: 0, example: null }; row.count++; row.example ??= JSON.stringify({ job: entry.look.job, ...more, kit: entry.kit }).slice(0, 1500); };
  for (const entry of list) {
    const kit = pkKit(entry.look, entry.kit); seen.add(entry.look.job); size.push(JSON.stringify(entry.kit).length); powers.push(entry.power);
    if (kit.error) note("refused: " + kit.error, entry, { jobLevel: entry.jobLevel, advanced: entry.advancedJob });
    else { if (kit.dropped) note("dropped", entry, { dropped: kit.dropped }); off += kit.power !== entry.power; if (Math.abs(kit.power - entry.power) > 2) note("power", entry, { game: entry.power, service: kit.power }); if (Math.abs(kit.pace - entry.speed) > .01) note("speed", entry, { game: entry.speed, service: kit.pace }); if (!kit.select([]).pool.length) note("no skills", entry); }
  }
  powers.sort((a, b) => a - b);
  console.log({ kits: list.length, jobs: seen.size, power: [powers[0], powers[powers.length >> 1], powers.at(-1)], largest: Math.max(...size), roundedApart: off });
  if (Object.keys(wrong).length) console.log(wrong);
  assert.deepEqual(Object.fromEntries(Object.entries(wrong).map(([what, { count }]) => [what, count])), {});
  assert.ok(off <= list.length / 100, "only the rounding may differ, and rarely");
  assert.equal(seen.size, JOBS.length); assert.ok(Math.max(...size) < 12000, "fits into the first message");
  console.log("Every piece of gear the game makes passes the arena's service with the same power and walking speed");
} finally {
  server.kill();
  await Promise.race([Promise.resolve(browser?.close()), new Promise(resolve => setTimeout(resolve, 10000))]);
}
process.exit(process.exitCode ?? 0);
