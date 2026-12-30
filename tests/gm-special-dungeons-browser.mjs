// Verify each solo character and stage in an isolated browser, including real saves.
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
  const page = await browser.newPage({locale:"zh-TW",serviceWorkers:"block"});
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  await page.route("**/"+entry,route => route.fulfill({
    contentType:"text/javascript",
    body:main+`
      window.dungeonTest = {
        open(id){
          Gt.hide();
          if(!st(id))io({...OI("knight"), id, name:"Hero "+id, slot:id==="one"?0:1, job:"knight",
            promotion:"knight",advancedJob:"lord_knight",glastRescued:true,
            look:{gender:"m",hair:1,hairColor:0,cloth:0},record:II(),level:76,jobLevel:76,createdAt:Date.now()});
          openSpecialDungeons(id,(hero,stage)=>{
            this.last=stage;
            if(isRaidStage(stage))K1(st(hero),stage,(c,save,diff)=>this.diff=diff);
          });
        },
        bookmark:(id,stage)=>rememberPickerChoice(st(id),"lastSpecialDungeon",stage),
        legacy(id,stage){localStorage.setItem(raidOptionKey(id,stage),JSON.stringify({raid:0,raidTank:true}));},
        corrupt(id,stage){localStorage.setItem(raidOptionKey(id,stage),"{bad");},
        async resume() {
          cl(); Es.ticker.stop();
          const hero=st("one");
          await Zi(hero,undefined,{...An,pace:1,bank:0},"prontera");
          await W.world3d.whenReady();
          const saved=JSON.parse(JSON.stringify(W.snapshot()));
          Object.assign(saved.difficulty,{pace:3,bank:1});
          Object.assign(saved,{banked:[0,7],pendingLevelUps:1,zeny:50,autoPick:0,autoChest:0});
          delete saved.hand;
          const events=[];
          W.events.onChest=(cards,cost)=>{events.push(["chest",cost]);};
          W.events.onLevelUp=()=>{events.push(["level"]);};
          W.restore(saved);
          W.chooseChest(null);
          W.chooseChest(null);
          W.choose({id:"potion"});
          return {events,zeny:W.zeny,pace:W.difficulty.pace,banking:W.banking,
            open:W.bankOpen,count:W.bankCount,state:W.state};
        }
      };
    `
  }));
  const ready=()=>page.waitForFunction(()=>window.dungeonTest&&!document.querySelector("#sp-play").disabled);
  const open=id=>page.evaluate(id=>window.dungeonTest.open(id),id);
  const select=stage=>page.locator(`#sd-list [data-stage="${stage}"]`).click();
  const tank=page.locator("#sd-detail [data-raid-tank]");
  const launch=async()=>{
    await page.locator("#sd-go").click();
    return page.evaluate(()=>window.dungeonTest.diff);
  };
  const close=()=>page.locator("#sd-close").click();
  const expect=async(stage,level,checked)=>{
    assert.equal(await page.locator("#sd-list .sel").getAttribute("data-stage"),stage);
    if (level!=null) {
      assert.deepEqual(await page.locator("#sd-detail [data-raid-raid]").allTextContents(),["噩夢"]);
      assert.equal(await page.locator("#sd-detail [data-raid-raid]").getAttribute("data-raid-raid"),String(level));
      assert.equal(await page.locator("#sd-detail button[data-raid-raid]").count(),0);
      assert.deepEqual(await page.locator("#sd-detail [data-raid-pace]").allTextContents(),["x1"]);
      assert.deepEqual(await page.locator("#sd-detail [data-bank]").allTextContents(),["立即"]);
    }
    assert.equal(await tank.isChecked(),checked);
  };
  const reload=async()=>{
    await page.evaluate(async()=>{await (await import("./save-storage.js")).progressStorage.flush()});
    await page.reload();
    await ready();
  };
  await page.goto(url+"?trainer=1");
  await ready();
  await open("one");
  await select("abyss_03");
  await expect("abyss_03",3,false);
  await tank.check();
  const trip=await launch();
  assert.deepEqual([trip.raid,trip.raidTank,trip.pace,!!trip.bank],[3,true,1,false]);
  await reload();
  await open("one");await expect("abyss_03",3,true);
  await select("abbey_03");await expect("abbey_03",3,false);
  await tank.check();await tank.uncheck();
  await close();
  await open("one");await expect("abyss_03",3,true);
  await select("abbey_03");await expect("abbey_03",3,false);
  await launch();
  await open("two");await select("abyss_03");await expect("abyss_03",3,false);
  await select("abbey_03");await tank.check();await launch();
  await reload();
  await open("two");await expect("abbey_03",3,true);await close();
  await open("one");await expect("abbey_03",3,false);
  await select("abyss_03");await expect("abyss_03",3,true);
  await tank.uncheck();await launch();
  await reload();
  await open("one");await expect("abyss_03",3,false);await close();
  await page.evaluate(()=>window.dungeonTest.legacy("two","abyss_03"));
  await open("two");await select("abyss_03");await expect("abyss_03",3,true);await close();
  await page.evaluate(()=>window.dungeonTest.bookmark("two","removed-raid"));
  await open("two");
  assert.equal(await page.locator("#sd-list .sel").count(),1);
  assert.equal(await page.locator("#sd-list .stg-card").first().evaluate(el=>el.classList.contains("sel")),true);
  await close();
  await page.evaluate(()=>window.dungeonTest.corrupt("two","abyss_03"));
  await open("two");await select("abyss_03");await expect("abyss_03",3,false);await close();
  assert.deepEqual(await page.evaluate(()=>window.dungeonTest.resume()),{
    events:[["chest",0],["chest",7],["level"]],zeny:57,pace:1,banking:false,open:false,count:0,state:"playing"});
  assert.deepEqual(errors,[]);
  console.log("Special dungeon memory, raid controls and legacy paid rewards passed");
} finally {
  server.kill();
  await browser?.close();
}
