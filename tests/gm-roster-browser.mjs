// Use a disposable profile and the real roster, Play, character switching and local save paths.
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
  page.on("pageerror", err => errors.push(err.message));
  await page.route("**/"+entry,route => route.fulfill({
    contentType:"text/javascript",
    body:main+`
      import {selectSaveSlot as changeSlotForTest} from "../save-slots.js";
      window.rosterTest = {
        active:()=>pc,
        clocks:()=>[Es.ticker.started,ik.system.started],
        fullSpeed:()=>!!ce && Es.ticker.maxFPS === 0,
        async seed() {
          for(const slot of [19,2,8]) {
            io({...OI("swordsman"), id:"test-"+slot, name:"Hero "+slot, slot, job:"swordsman",
              look:{gender:"m",hair:1,hairColor:0,cloth:0},record:II(),level:60,jobLevel:30,createdAt:Date.now()});
          }
          await (await import("../save-storage.js")).progressStorage.flush();
          window.dispatchEvent(new Event("ro-local-save-imported"));
        },
        async switchSave(owner) {
          Yc();
          changeSlotForTest("test",owner);
          if (!Tn().length) await this.seed();
          jA(()=>{});
        },
        rename() {
          const hero=st("test-19");
          hero.name="Renamed";
          io(hero);
          window.dispatchEvent(new Event("ro-local-save-imported"));
        }
      };
    `
  }));
  const slot=n=>page.locator('#slots [data-i="'+n+'"]');
  const selected=async (n,name)=>{
    await page.locator("#charselect:not(.hidden)").waitFor();
    const current=page.locator("#slots .slot.selected");
    assert.equal(await current.getAttribute("data-i"),String(n));
    if (name) {
      assert.equal(await current.locator(".slot-name").textContent(),name);
      assert.equal(await page.locator("#slot-info .n").textContent(),name);
      assert.ok(await page.locator("#btn-play").isEnabled());
    }
  };
  const open=async()=>{
    await page.waitForFunction(()=>window.rosterTest&&!document.querySelector("#sp-play").disabled);
    await page.locator("#sp-play").click();
  };
  // Cover both paths into character selection. A high refresh display must
  // not repaint the same sprite between the 110 ms animation frames.
  const menuIdle=()=>page.waitForFunction(()=>rosterTest.clocks().every(active=>!active));
  async function previewAtRest(){
    await menuIdle();
    const canvas=page.locator('#slots .selected canvas:is([data-pose="walk"],[data-pose="ready"])');
    const sample=await canvas.evaluate(async el=>{
      const ctx=el.getContext("2d"), clear=ctx.clearRect;
      let paints=0;
      ctx.clearRect=function(...args){paints++;return clear.apply(this,args)};
      const start=performance.now();
      try {
        await new Promise(resolve=>setTimeout(resolve,900));
        return {paints,elapsed:performance.now()-start,connected:el.isConnected};
      } finally { delete ctx.clearRect; }
    });
    assert.ok(sample.connected && sample.paints>0 && sample.paints<=Math.ceil(sample.elapsed/110)+1,JSON.stringify(sample));
    return sample.paints;
  }
  const reload=async()=>{
    await page.evaluate(async()=>{await (await import("./save-storage.js")).progressStorage.flush()});
    await page.reload();
    await open();
  };
  await page.goto(url+"?trainer=1");
  await page.waitForFunction(()=>window.rosterTest&&!document.querySelector("#sp-play").disabled);
  await menuIdle();
  await open();
  await selected(0);
  assert.ok(await page.locator("#btn-play").isDisabled());
  await page.evaluate(()=>rosterTest.seed());
  await selected(2,"Hero 2");
  const paints=[await previewAtRest()];
  await slot(19).click();
  for (let visit=0;visit<3;visit++){
    await page.locator("#btn-play").click();
    await page.locator("#lobby-ui:not(.hidden)").waitFor({timeout:60000});
    await page.waitForFunction(()=>rosterTest.clocks().every(Boolean)&&rosterTest.fullSpeed());
    assert.equal(await page.evaluate(()=>rosterTest.active()),"test-19");
    await page.locator("#lobby-switch").click();
    await selected(19,"Hero 19");
    paints.push(await previewAtRest());
  }
  console.log("Roster paints in ~900 ms on first entry and three returns:",paints);
  await slot(8).click(); // Viewing another character is not a new login.
  await selected(8,"Hero 8");
  await reload();
  await selected(19,"Hero 19");
  await page.locator("#btn-move").click();
  await slot(13).click();
  await page.evaluate(()=>rosterTest.rename());
  await selected(13,"Renamed");
  await reload();
  await selected(13,"Renamed");
  // Another account can have the same IDs at different positions.
  await page.evaluate(()=>rosterTest.switchSave("other"));
  await selected(2,"Hero 2");
  await slot(8).click();
  await page.locator("#btn-play").click();
  await page.evaluate(()=>rosterTest.switchSave(null));
  await selected(13,"Renamed");
  await page.evaluate(()=>rosterTest.switchSave("other"));
  await selected(8,"Hero 8");
  await page.evaluate(()=>rosterTest.switchSave(null));
  await selected(13,"Renamed");
  await page.locator("#btn-delete").click();
  await page.locator("#npc-options button").last().click();
  await selected(2,"Hero 2");
  await reload();
  await selected(2,"Hero 2");
  assert.deepEqual(errors,[]);
  console.log("Roster passed: first entry, real plaza, switch, preview, reload, move, rename, import, account isolation, deletion.");
} finally { await browser?.close(); server.kill(); }
