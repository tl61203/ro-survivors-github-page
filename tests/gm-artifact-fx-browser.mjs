// Check the real GM artifacts in a disposable local battle.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";

const root = new URL("../", import.meta.url);
const server = spawn(process.platform === "win32" ? "python" : "python3",
  ["serve_local.py", "--no-browser", "--port", "0"], {cwd:root});
let browser;
try {
  const url = await new Promise((resolve,reject) => {
    const timeout = setTimeout(() => reject(Error("Server timeout")),15000);
    server.stdout.on("data",chunk => {
      const match = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timeout); resolve(match[0]); }
    });
    server.once("error",reject);
  });
  const html = await readFile(new URL("ro-survivors-frontend-2026-12-02/index.html",root),"utf8");
  const entry = html.match(/build\/main-[\w-]+\.js/)[0];
  const main = await readFile(new URL("ro-survivors-frontend-2026-12-02/"+entry, root),"utf8");
  browser = await chromium.launch({executablePath:process.env.CHROME_PATH, args:["--enable-unsafe-swiftshader"]});
  const page = await browser.newPage({serviceWorkers:"block"});
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => { if (msg.text().includes("[frame]")) errors.push(msg.text()); });
  await page.route("**/*", route => {
    const target = route.request().url();
    return target.startsWith(url) && !target.includes("/bgm/") ? route.continue() : route.abort();
  });
  await page.route("**/cloud-save-config.json", route => route.fulfill({json:{}}));
  await page.route("**/"+entry, route => route.fulfill({
    contentType:"text/javascript",
    body:main+`
      window.artTest = {
        make() {
          io({...OI("hunter"),id:"feather",name:"Falcon",slot:0,job:"hunter",promotion:"hunter",
            advancedJob:"sniper",level:80,jobLevel:50,record:II(),
            look:{gender:"f",hair:1,hairColor:0,cloth:0},createdAt:Date.now(),talents:{"hunter.0.blitz":1}});
          window.dispatchEvent(new Event("ro-local-save-imported"));
        },
        quality:q=>Be.fxQuality=q,
        scene:()=>W??ce,
        mesh:name=>(W??ce)?.world3d?.scene.getObjectByName(name),
        async fight(){
          Gt.hide(); Ws();
          await Zi(st("feather"),undefined,{...An},"prontera");
          await W.world3d.whenReady();
          W.god=true;
        },
        compare(){
          const take=stats=>Object.fromEntries(["str","int","dex","vit","agi","luk","damageMult",
            "maxHp","damageReduction","speedMult"].map(k=>[k,stats[k]]));
          const run=W, gm=run.trainerGuildStats, live=take(run.stats), start=take(run.startStats());
          if (!gm || run.guildArtifact || Yf(st("feather")).artifact) throw Error("unexpected loan or missing GM");
          run.trainerGuildStats=undefined;
          const normal=take(run.startStats());
          run.trainerGuildStats=gm;
          for(const item of [undefined,1530,2629,2410,2630,5022,undefined]){
            run.guildArtifact=item;
            run.recomputeStats();
            if (JSON.stringify(live)!==JSON.stringify(take(run.stats)) ||
                JSON.stringify(start)!==JSON.stringify(take(run.startStats()))) throw Error("bonus doubled "+item);
          }
          return {normal,start,live};
        },
      };`,
  }));
  const title = async enabled => {
    await page.goto(url+"?trainer="+Number(enabled),{waitUntil:"domcontentloaded"});
    await page.waitForFunction(()=>window.artTest && !document.querySelector("#sp-play").disabled);
    await page.locator("#sp-play").click();
    await page.locator("#charselect:not(.hidden)").waitFor();
    await page.evaluate(()=>artTest.make());
    await page.locator("#btn-play").click();
    await page.waitForFunction(()=>artTest.scene()?.player && document.querySelector("#loading").classList.contains("hidden"));
    if (await page.locator("#npc-dialog").isVisible()) await page.keyboard.press("Escape");
    await page.evaluate(()=>artTest.quality("high"));
  };
  const shot = async name => {
    if(process.env.CHECK_DIR) await page.screenshot({path:process.env.CHECK_DIR+"/"+name+".png"});
  };
  async function walk(name) {
    await page.waitForFunction(()=>artTest.mesh("guild-artifact-fx")?.visible);
    await page.keyboard.down("d");
    try {
      await page.waitForFunction(()=>artTest.mesh("guild-feather-steps")?.visible);
      await page.waitForFunction(()=>{
        const s=artTest.scene(), trail=s.guildTrails?.get(s.player);
        return trail?.steps.length>=3 && artTest.mesh("guild-feather-steps").geometry.drawRange.count>=18;
      });
      await shot(name);
    } finally { await page.keyboard.up("d"); }
    const view = await page.evaluate(()=>{
      const h=artTest.mesh("guild-artifact-fx"), f=artTest.mesh("guild-feather-steps");
      const actor=artTest.scene().player.sprite;
      return {width:f.material.uniforms.atlas.value.image.naturalWidth,
        count:h.geometry.drawRange.count, falcon:!!actor.sheets.falcon, rented:!!actor.guildOutfit};
    });
    assert.deepEqual(view,{width:256,count:6,falcon:true,rented:false});
    console.log(name,view);
  }
  await title(true);
  await walk("art-town");
  await page.evaluate(()=>artTest.quality("off"));
  await page.waitForFunction(()=>!artTest.mesh("guild-artifact-fx").visible && !artTest.mesh("guild-feather-steps").visible);
  await page.evaluate(()=>artTest.quality("low"));
  await page.waitForFunction(()=>artTest.mesh("guild-artifact-fx").visible);
  await page.evaluate(()=>artTest.fight());
  const stats=await page.evaluate(()=>artTest.compare());
  console.log(stats);
  const {normal,start}=stats;
  for(const k of ["str","int","dex"]) assert.ok(Math.abs(start[k]-normal[k]-23)<1e-6,k);
  for(const k of ["agi","luk","vit"]) assert.equal(start[k]-normal[k],8,k);
  assert.ok(start.damageMult>normal.damageMult && start.damageReduction>normal.damageReduction);
  assert.ok(start.speedMult>normal.speedMult && start.maxHp>normal.maxHp);
  await page.evaluate(()=>artTest.quality("high"));
  await walk("art-battle");
  await page.evaluate(()=>artTest.quality("off"));
  await page.waitForFunction(()=>!artTest.mesh("guild-artifact-fx").visible);
  assert.deepEqual(await page.evaluate(()=>artTest.compare().start),start);
  await title(false);
  await page.evaluate(()=>artTest.fight());
  assert.ok(await page.evaluate(()=>!artTest.scene().trainerGuildStats && !artTest.scene().guildArtifact &&
      !artTest.mesh("guild-artifact-fx")?.visible && !artTest.mesh("guild-feather-steps")?.visible));
  assert.deepEqual(errors,[]);
  console.log("GM artifacts passed in town and battle. No loan, no duplicates. Original mode unaffected.");
} finally {
  await browser?.close();
  server.kill();
}
