import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {mkdir,readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";

const repo = new URL("../",import.meta.url);
const gm = process.argv.includes("--gm");
const results = fileURLToPath(new URL(gm ? "test-results/gm-tower-defense/" : "test-results/tower-defense/",repo));
await mkdir(results,{recursive:true});
const main = await readFile(new URL("ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js",repo),"utf8");
const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const server = spawn(process.platform==="win32"?"python":"python3",["serve_local.py","--no-browser","--port","0"],{cwd:repo});
let browser;
try {
  const url = await new Promise((resolve,reject) => {
    const timeout = setTimeout(() => reject(Error("Server startup timeout")),10000);
    let output = "";
    server.stdout.on("data", data => {
      output += data;
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timeout); resolve(match[0]); }
    });
    server.once("error",reject);
  });
  browser = await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:["--enable-unsafe-swiftshader"]});

  async function open(options) {
    const context = await browser.newContext({serviceWorkers:"block",locale:"zh-TW",...options});
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(20000);
    page.on("pageerror",error => errors.push(error.stack));
    page.on("console",message => { if (message.type()==="error" && !/ERR_FAILED|Failed to load resource|Content Security Policy/.test(message.text())) errors.push(message.text()); });
    await page.route("**/*",route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    await page.route("**/cloud-save-config.json",r => r.fulfill({json:{}}));
    // This harness is appended only to the intercepted module, never the site.
    await page.route("**/build/main-B5fPZH1M.js",r => r.fulfill({contentType:"text/javascript",body:main+`
      window.defenseTest = {
        make(id, job, promotion, level, stats, slot) {
          io({...OI(job), id, name:id==="weak"?"新手劍士":"老練騎士", slot, job, ...(promotion?{promotion}:{}), look:{gender:"m",hair:1,hairColor:0,cloth:0},
            record:II(), createdAt:Date.now(), level, jobLevel:1, ...(stats?{stats}:{})});
          window.dispatchEvent(new Event("ro-local-save-imported"));
        },
        plaza:()=>ce, world:()=>W, scene:()=>towerDefense, roster:towerDefenseRoster, camera:ut,
        capFrames(){ Be.fpsCap=true; Be.fpsLimit=60; },
        maxFPS:()=>Es.ticker.maxFPS,
        enter:(id=pc)=>openSpecialDungeons(id),
        gate:()=>enterStandaloneSouthGate("strong",()=>void os("strong")), inGate:()=>document.body.classList.contains("in-south-gate-town"),
        talk:()=>ce.npcs.find(npc=>/specialDungeon|event/.test(npc.id)).onTalk(),
        failNext() { const load=re.loadBattle; re.loadBattle=async()=>{ re.loadBattle=load; throw Error("Fixture battle asset unavailable"); }; }, stop:()=>Es.ticker.stop(), start:()=>Es.ticker.start(),
      };
    `}));
    await page.goto(gm ? url+"?trainer=1" : url,{waitUntil:"domcontentloaded"});
    await page.waitForFunction(()=>window.defenseTest&&!document.querySelector("#sp-play").disabled,null,{timeout:90000});
    await page.locator("#sp-play").click();
    await page.locator("#charselect:not(.hidden)").waitFor();
    await page.evaluate(() => {
      window.defenseTest.make("weak","swordsman",null,1,null,0);
      window.defenseTest.make("strong","swordsman","knight",99,{str:90,agi:40,vit:60,int:1,dex:40,luk:1},1);
    });
    await page.locator("#btn-play").click();
    await page.waitForFunction(()=>window.defenseTest.plaza()&&document.querySelector("#loading").classList.contains("hidden"));
    if (await page.locator("#npc-dialog").isVisible()) await page.keyboard.press("Escape");
    return {page,errors,context};
  }
  const saves = page => page.evaluate(async () => {
    const {progressStorage} = await import("./save-storage.js");
    return Object.fromEntries([...progressStorage.keys()].sort().map(key => [key,progressStorage.getItem(key)]));
  });
  const depart = async page => {
    await page.evaluate(()=>window.defenseTest.enter());
    await page.locator('#sd-list [data-stage="goblin_defense"]').click();
    await page.locator("#sd-go").click();
    await page.locator("#td-squad").waitFor();
  };
  const begin = async page => {
    const costs = page.locator("#td-squad .td-pick-stats:last-child span:first-child");
    await costs.first().waitFor();
    assert.ok((await costs.allTextContents()).every(s => gm ? s === "費用 0" : /^費用 [1-9]/.test(s)));
    for (const id of ["hero:strong", "merc_crusader", "merc_wizard"]) {
      const card = page.locator(`#td-squad [data-id="${id}"]`);
      const unlimited = gm;
      assert.equal((await card.textContent()).includes("阻擋 ∞"),unlimited);
      assert.equal((await card.getAttribute("title")).includes("任意數量"),unlimited);
    }
    await page.locator("#td-squad .ro-btn.primary").click();
    await page.waitForFunction(()=>window.defenseTest.scene()&&document.querySelector("#loading").classList.contains("hidden"),null,{timeout:90000});
    await page.waitForFunction(()=>window.defenseTest.scene().battle.time>0 && document.querySelector(".td-points b")?.textContent);
    assert.equal(await page.locator(".td-points b").textContent()==="∞", gm);
    const deck = await page.locator(".td-card .td-cost").allTextContents();
    assert.ok(deck.length && deck.every(s=>gm ? s==="0" : Number(s)>0));
    if (gm) {
      const missed = await page.evaluate(()=>{
        const s=window.defenseTest.scene(), bad=[];
        for (let y=0;y<7;y++) for (let x=0;x<12;x++) {
          const p=s.tilePoint([x,y]);
          if (s.pickTile(p.x,p.y)?.join()!==[x,y].join()) bad.push([x,y]);
        }
        return bad;
      });
      assert.deepEqual(missed,[],"all tile centers can be picked");
      const controls = await page.locator(".td-controls").boundingBox();
      const mod = await page.locator("#trainer-launcher").boundingBox();
      assert.ok(mod.y >= controls.y + controls.height, "MOD must leave speed and pause accessible");
    }
  };
  const spot = (page,x,y) => page.evaluate(([x,y])=>window.defenseTest.scene().tilePoint([x,y]),[x,y]);

  // Desktop: mouse, both kinds of tile, skill, retreat, settlement.
  async function desktop() {
    const {page,errors,context} = await open({viewport:{width:1280,height:800}});
    assert.equal(await page.evaluate(()=>!!globalThis.roBattleTrainer),gm);
    const launcher = page.locator("#trainer-launcher");
    const initialPosition = gm && await launcher.boundingBox();
    await page.evaluate(()=>window.defenseTest.capFrames());
    const shot = name => page.screenshot({path:results+name+".png",animations:"disabled"});
    const before = await saves(page);
    await depart(page);
    const roster = await page.evaluate(()=>window.defenseTest.roster().map(({id,job,stats})=>({id,job,hp:stats.maxHp,atk:stats.powerMelee})));
    assert.equal(roster.length,2);
    assert.ok(roster.find(op=>op.id==="hero:strong").atk > roster.find(op=>op.id==="hero:weak").atk);
    assert.equal(await page.locator("#td-squad .td-pick").count(),10,"two own characters and eight mercenaries");
    const picked = page.locator('#td-squad .td-pick[aria-pressed="true"]');
    assert.equal(await picked.count(),gm ? 10 : 8);
    if (gm) {
      const last = page.locator('#td-squad [data-id="merc_archer"]');
      await last.click();
      await page.locator('#td-squad [data-id="merc_assassin"]').click();
      assert.equal(await picked.count(),8);
      assert.equal(await page.locator("#td-squad .full").count(),0);
      await last.click();
      assert.equal(await picked.count(),9);
      await page.getByRole("button",{name:"全員編隊"}).click();
      assert.equal(await picked.count(),10);
      assert.equal(await page.locator(".td-squad-count").textContent(),"已選 10 人");
    }
    await page.waitForTimeout(1200);
    await shot("squad");
    // The strong knight and the novice get their own numbers on their cards.
    const stats = await page.locator('#td-squad [data-id^="hero:"] .td-pick-stats').allTextContents();
    assert.notEqual(stats[0],stats[2]);
    await begin(page);
    await page.waitForFunction(()=>window.defenseTest.scene().battle.time>0);
    assert.equal(await page.evaluate(()=>window.defenseTest.maxFPS()),gm?0:60,"defense uses the active scene frame policy");
    await shot("start");
    const drag = async (id,x,y,direction) => {
      await page.locator(`.td-card[data-id="${id}"]`).scrollIntoViewIfNeeded();
      const card = await page.locator(`.td-card[data-id="${id}"]`).boundingBox(), to = await spot(page,x,y);
      await page.mouse.move(card.x+card.width/2,card.y+card.height/2);
      await page.mouse.down();
      await page.mouse.move(to.x,to.y,{steps:6});
      await page.mouse.up();
      assert.ok(await page.locator(".td-cancel").isVisible(),`choose a direction for ${id}`);
      if (id==="hero:strong") { await page.locator(".td-arrow").nth(direction).hover(); await shot("facing"); }
      await page.locator(".td-arrow").nth(direction).click();
    };
    if (!gm) await page.evaluate(()=>{ window.defenseTest.scene().battle.points = 99; });
    await drag("hero:strong",7,3,2);
    assert.deepEqual(await page.evaluate(()=>window.defenseTest.scene().battle.units.map(u=>[u.op.id,u.x,u.y,u.facing])),[["hero:strong",7,3,2]]);
    await drag("merc_hunter",8,4,2);
    // The regular game rejects a caster on the road. GM also allows grass and high ground for melee.
    const road = await spot(page,6,3), card = await page.locator('.td-card[data-id="merc_wizard"]').boundingBox();
    await page.mouse.move(card.x+20,card.y+40); await page.mouse.down(); await page.mouse.move(road.x,road.y,{steps:4}); await page.mouse.up();
    if (gm) {
      await page.locator(".td-arrow").nth(2).click();
      assert.deepEqual(await page.evaluate(()=>{const u=window.defenseTest.scene().battle.card("merc_wizard").unit;return [u.x,u.y];}),[6,3]);
      await page.locator('.td-card[data-id="merc_wizard"]').click();
      await page.locator(".td-unit-actions .ro-btn").nth(1).click();
      for (const [x,y] of [[4,2],[6,2]]) {
        await drag("hero:weak",x,y,2);
        assert.deepEqual(await page.evaluate(()=>{const u=window.defenseTest.scene().battle.card("hero:weak").unit;return [u.x,u.y];}),[x,y]);
        await page.locator('.td-card[data-id="hero:weak"]').click();
        await page.locator(".td-unit-actions .ro-btn").nth(1).click();
      }
    }
    assert.equal(await page.evaluate(()=>window.defenseTest.scene().battle.deployed),2);
    await drag("merc_priest",9,2,2);
    await drag("merc_wizard",6,4,1);
    await page.evaluate(()=>{ const s=window.defenseTest.scene(); s.tick(0); for(let i=0;i<300;i++) s.tick(.1); });
    await page.waitForTimeout(400);
    await shot("fight");
    // Observe the actual rendered skill event without clicking in GM mode.
    if (gm) {
      const cast=await page.evaluate(()=>{
        const s=window.defenseTest.scene(), u=s.battle.card("hero:strong").unit;
        const show=s.showSkill;
        let seen=false;
        s.showSkill=function(unit,...args){if(unit===u)seen=true;return show.call(this,unit,...args);};
        try {
          for(let i=0;i<600 && !seen;i++) s.tick(.1);
          return seen && u.sp===0 && u.active>0;
        } finally {s.showSkill=show;}
      });
      assert.equal(cast,true);
    } else await page.evaluate(()=>{ const s=window.defenseTest.scene(); for(const u of s.battle.units) u.sp=u.spMax;
      for(let i=0;i<1200 && !s.battle.targets(s.battle.card("hero:strong").unit).length;i++) s.tick(.05); });
    const knight = await spot(page,7,3);
    await page.mouse.click(knight.x,knight.y-20);
    await page.locator(".td-unit").waitFor();
    await shot("ally");
    if (gm) assert.match(await page.locator(".td-skill").textContent(),/自動/);
    else await page.locator(".td-skill").click();
    assert.ok(await page.evaluate(()=>window.defenseTest.scene().battle.card("hero:strong").unit.active>0));
    await page.locator('.td-card[data-id="merc_priest"]').click();
    await page.locator(".td-unit-actions .ro-btn").nth(1).click();
    assert.equal(await page.evaluate(()=>window.defenseTest.scene().battle.card("merc_priest").unit),null);
    assert.equal(await page.evaluate(()=>window.defenseTest.scene().battle.blocked("merc_priest")),gm ? null : "cooldown");
    if (gm) {
      assert.equal(await page.locator(".td-points b").textContent(),"∞");
      await drag("merc_priest",9,2,2);
      assert.equal(await page.evaluate(()=>window.defenseTest.scene().battle.card("merc_priest").unit.spent),0);
      assert.equal(await page.locator(".td-page:visible").count(),0);
      const reserves = await page.evaluate(()=>window.defenseTest.scene().battle.cards.filter(c=>!c.unit).map(c=>c.op.id));
      assert.equal(reserves.length,6);
      for (const [i,id] of reserves.entries()) await drag(id,i+2,1,2);
      assert.equal(await page.evaluate(()=>window.defenseTest.scene().battle.deployed),10);
      const count = page.locator(".td-points small:last-child");
      await count.filter({hasText:"已部署 10"}).waitFor();
      await shot("full-squad");
      await page.locator(`.td-card[data-id="${reserves.at(-1)}"]`).click();
      await page.locator(".td-unit-actions .ro-btn").nth(1).click();
      await count.filter({hasText:"已部署 9"}).waitFor();
      await drag(reserves.at(-1),7,1,2);
      assert.equal(await page.evaluate(()=>window.defenseTest.scene().battle.deployed),10);
    }
    // Pause stops the clock.
    await page.keyboard.press("Escape");
    assert.ok(await page.locator(".td-dialog").isVisible());
    const paused = await page.evaluate(()=>window.defenseTest.scene().battle.time);
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(()=>window.defenseTest.scene().battle.time),paused);
    await shot("pause");
    await page.keyboard.press("Escape");
    // The boss, its warning circle, and the settlement of a clean win.
    await page.evaluate(()=>{ const s=window.defenseTest.scene(); s.battle.lives=10; s.battle.leaked=0; s.battle.enemies=[]; for(const [id,f] of s.foes){f.view.destroy({children:true});s.foes.delete(id);}
      s.battle.queue=[]; const e=s.battle.spawn({kind:"leader",route:"north"}); e.leg=9; e.x=6; e.y=3; e.slam=.1;
      if (s.battle.gm) e.hp=e.maxHp=1e8; // survive boosted hits long enough to show the warning
      s.tick(.05); });
    await page.waitForFunction(()=>window.defenseTest.scene().zones.size===1);
    await page.waitForTimeout(500);
    await shot("boss");
    await page.evaluate(()=>{ const s=window.defenseTest.scene(); for(const e of s.battle.enemies) e.hp=1; });
    await page.locator(".td-result").waitFor();
    await page.waitForTimeout(200);
    await shot("result");
    assert.equal(await page.locator(".td-stars .on").count(),3);
    await page.locator(".td-result .ro-btn").first().click();
    await page.waitForFunction(()=>window.defenseTest.plaza()&&!window.defenseTest.scene()&&document.querySelector("#loading").classList.contains("hidden"));
    assert.equal(await page.locator("#tower-defense").count(),0);
    if (gm) assert.deepEqual(await launcher.boundingBox(),initialPosition,"restore MOD position on return to town");
    assert.equal(await page.evaluate(()=>window.defenseTest.camera.rig),null);
    // The picker's own bookmark is the only trace a visit leaves on the character.
    const after = await saves(page), bookmark = /,"lastSpecialDungeon":"goblin_defense"/g;
    assert.equal(JSON.stringify(Object.values(after)).replaceAll('\\"','"').match(bookmark)?.length,1);
    for (const key in after) after[key] = after[key].replace(bookmark,"");
    assert.deepEqual(after,before,"no character or account data may change");
    await page.waitForTimeout(400);
    await shot("plaza");
    assert.deepEqual(errors,[]);
    await context.close();
  }

  // An upright phone: touch, tap to place, drag to aim.
  async function phone() {
    const {page,errors,context} = await open({viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:2});
    const shot = name => page.screenshot({path:results+name+".png",animations:"disabled"});
    // Like the expeditions: full-size cards in a row that scrolls, so new dungeons never squeeze it.
    const picker = () => page.evaluate(()=>{
      const list = document.querySelector("#sd-list"), box = list.getBoundingClientRect(), sel = list.querySelector(".sel").getBoundingClientRect();
      return {stage:list.querySelector(".sel").dataset.stage, title:document.querySelector("#sd-detail .stg-banner-text b").textContent,
        shown:sel.left>=box.left-1&&sel.right<=box.right+1, scrolls:list.scrollWidth>list.clientWidth,
        squeezed:[...list.children].filter(card=>card.offsetWidth<200||card.offsetHeight>100).map(card=>card.dataset.stage)};
    });
    await page.evaluate(()=>window.defenseTest.enter());
    const first = await picker();
    assert.notEqual(first.stage,"goblin_defense","nothing remembered yet");
    assert.deepEqual([first.shown,first.scrolls,first.squeezed],[true,true,[]]);
    await page.locator("#sd-close").click();
    await depart(page);
    await page.waitForTimeout(800);
    await shot("phone-squad");
    await begin(page);
    if (gm) {
      const next = page.getByRole("button",{name:"下一組隊員"});
      const prev = page.getByRole("button",{name:"上一組隊員"});
      const last = page.locator(".td-card").last();
      assert.ok(await prev.isDisabled());
      for(let i=0;i<10 && await next.isEnabled();i++) await next.tap();
      assert.ok(await next.isDisabled());
      const box = await last.boundingBox(), edge = await next.boundingBox();
      assert.ok(box.x+box.width<=edge.x && edge.x+edge.width<=390);
      assert.match(await page.locator(".td-deck-range").textContent(),/–10 \/ 10$/);
      await last.tap();
      await page.locator(".td-card.chosen").waitFor();
      await shot("phone-last");
      await last.tap();
      for(let i=0;i<10 && await prev.isEnabled();i++) await prev.tap();
      assert.ok(await prev.isDisabled());
    }
    if (!gm) await page.evaluate(()=>{ window.defenseTest.scene().battle.points = 99; });
    const fighter = page.locator('.td-card[data-id="hero:strong"]');
    const placing = () => page.evaluate(() => window.defenseTest.scene().placing?.id);
    await fighter.press("Enter");
    assert.equal(await placing(), "hero:strong", "keyboard activation selects the card");
    await fighter.press("Enter");
    assert.equal(await placing(), undefined, "a second activation cancels placement");
    await fighter.tap();
    assert.equal(await placing(), "hero:strong", "one touch must keep the card selected");
    // Wait for the selected card and a projected road tile that can receive touch.
    await page.locator('.td-card[data-id="hero:strong"].chosen').waitFor();
    await page.waitForFunction(()=>{
      const s=window.defenseTest.scene(), {x,y}=s.tilePoint([7,3]);
      return document.elementFromPoint(x,y)===s.field && s.pickTile(x,y)?.join()==="7,3";
    });
    const tile = await spot(page,7,3);
    await page.touchscreen.tap(tile.x,tile.y);
    await page.locator(".td-facing:not([hidden]) .td-arrow").first().waitFor();
    await shot("phone-facing");
    await page.locator(".td-arrow").nth(2).tap();
    assert.deepEqual(await page.evaluate(()=>window.defenseTest.scene().battle.units.map(u=>[u.x,u.y,u.facing])),[[7,3,2]]);
    const bounds = await page.evaluate(()=>{ const s=window.defenseTest.scene(); return [[0,1],[11,3],[0,5],[7,0],[4,6]].map(([x,y])=>s.screen(x,y)); });
    for (const p of bounds) assert.ok(p.x>0&&p.x<390&&p.y>0&&p.y<844,`tile on screen ${JSON.stringify(p)}`);
    await page.evaluate(()=>{ const s=window.defenseTest.scene(); for(let i=0;i<220;i++) s.tick(.1); });
    await page.waitForTimeout(300);
    await shot("phone-fight");
    // The next visit opens on the last dungeon, scrolled into view. Other characters keep their own.
    await page.locator(".td-pause").click();
    await page.locator(".td-dialog .ro-btn").first().click();
    await page.waitForFunction(()=>window.defenseTest.plaza()&&!window.defenseTest.scene()&&document.querySelector("#loading").classList.contains("hidden"),null,{timeout:60000});
    await page.evaluate(()=>window.defenseTest.enter());
    const again = await picker();
    assert.deepEqual([again.stage,again.title,again.shown],["goblin_defense","哥布靈營地防衛戰",true]);
    await shot("phone-picker");
    await page.locator("#sd-close").click();
    await page.evaluate(()=>window.defenseTest.enter("strong"));
    assert.equal((await picker()).stage,first.stage);
    assert.deepEqual(errors,[]);
    await context.close();
  }
  // The south gate is a second entrance and gets its visitor back.
  async function gate() {
    const {page,errors,context} = await open({viewport:{width:1100,height:700}});
    const settled = () => page.waitForFunction(()=>window.defenseTest.plaza()&&!window.defenseTest.scene()&&document.querySelector("#loading").classList.contains("hidden"),null,{timeout:60000});
    // A failed download returns to town with a message, and the next try works.
    await page.evaluate(()=>window.defenseTest.failNext());
    await depart(page);
    await page.locator("#td-squad .ro-btn.primary").click();
    await page.locator("#npc-text",{hasText:"無法載入關卡"}).waitFor();
    await settled();
    assert.equal(await page.locator("#tower-defense").count(),0);
    await page.locator("#npc-options button").click();
    await page.evaluate(()=>window.defenseTest.gate());
    await page.waitForFunction(()=>window.defenseTest.inGate()&&document.querySelector("#loading").classList.contains("hidden"),null,{timeout:60000});
    await page.evaluate(()=>window.defenseTest.talk());
    await page.locator('#sd-list [data-stage="goblin_defense"]').click();
    await page.screenshot({path:results+"gate-panel.png",animations:"disabled"});
    await page.locator("#sd-go").click();
    await begin(page);
    assert.ok(!await page.evaluate(()=>window.defenseTest.inGate()));
    // Nobody defends: the camp falls, and a restart is a clean battle.
    await page.evaluate(()=>{ const s=window.defenseTest.scene(); while(s.battle.state==="playing") s.tick(.1); });
    await page.locator(".td-result").waitFor();
    assert.equal(await page.locator(".td-stars .on").count(),0);
    await page.locator(".td-result .ro-btn.primary").click();
    assert.deepEqual(await page.evaluate(()=>{ const s=window.defenseTest.scene(); return [s.battle.lives,s.battle.time<1,s.foes.size,!!s.result]; }),[10,true,0,false]);
    await page.locator(".td-pause").click();
    await page.locator(".td-dialog .ro-btn").first().click();
    await settled();
    assert.ok(await page.evaluate(()=>window.defenseTest.inGate()),"back at the south gate");
    assert.deepEqual(errors.filter(error=>!/Fixture battle asset/.test(error)),[]);
    await context.close();
  }

  // Stress the tray with 32 characters and all 8 mercenaries while resizing.
  async function crowded() {
    const {page,errors,context} = await open({viewport:{width:1280,height:800}});
    await page.evaluate(()=>{
      for (let i=2;i<32;i++) window.defenseTest.make("reserve"+i,"swordsman",null,1,null,i);
    });
    await depart(page);
    assert.equal(await page.locator("#td-squad .td-pick").count(),40);
    await begin(page);
    assert.equal(await page.locator(".td-card").count(),40);
    const next = page.locator(".td-page").last();
    const deck = page.locator(".td-deck");
    await deck.hover();
    await page.mouse.wheel(0,100);
    await page.waitForFunction(()=>document.querySelector(".td-deck").scrollLeft>0);
    await page.keyboard.press("1");
    await page.waitForFunction(()=>document.querySelector(".td-deck").scrollLeft===0);
    await page.keyboard.press("Escape");
    // Keep the match clock fixed while software-rendered CI measures the same
    // roster at six resolutions. Resize, input and DOM layout stay active.
    await page.evaluate(()=>window.defenseTest.stop());
    for(const [width,height] of [[1280,800],[3840,2160],[844,390],[320,640],[390,844],[960,600]]) {
      await page.setViewportSize({width,height});
      await page.waitForFunction(w => innerWidth===w,width);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      await next.click();
      const state = await page.evaluate(()=>{
        const deck = document.querySelector(".td-deck"), bounds = deck.getBoundingClientRect();
        const cards = Array.from(deck.children,x=>x.getBoundingClientRect()).filter(r=>r.right>bounds.left+1&&r.left<bounds.right-1);
        const [left,right] = [...document.querySelectorAll(".td-page")].map(x=>x.getBoundingClientRect());
        const scene=window.defenseTest.scene();
        let low=0;
        for(let y=0;y<7;y++)for(let x=0;x<12;x++)low=Math.max(low,scene.tilePoint([x,y]).y);
        return {
          whole:cards.every(r=>r.left>=bounds.left-1&&r.right<=bounds.right+1&&r.bottom<=innerHeight),
          arrows:left.x>=0&&right.right<=innerWidth&&left.right<bounds.left&&right.left>bounds.right,
          clearance:Math.floor(document.querySelector(".td-bottom").getBoundingClientRect().top-low),
          count:cards.length, range:document.querySelector(".td-deck-range").innerText
        };
      });
      assert.ok(state.whole && state.arrows && state.count>1 && state.clearance>0, width+"px "+JSON.stringify(state));
      const clip = await page.locator(".td-bottom").boundingBox();
      assert.ok(clip && clip.y>=0 && clip.y+clip.height<=height);
      await page.screenshot({clip,path:results+"tray"+width+".png",timeout:60000});
      await page.locator(".td-page").first().click();
    }
    await page.evaluate(()=>window.defenseTest.start());
    for(let i=0;i<10 && await next.isEnabled();i++)await next.click();
    assert.ok(await next.isDisabled());
    const last = page.locator(".td-card").last();
    const id=await last.getAttribute("data-id");
    await last.click();
    const tile=await spot(page,7,3);
    await page.mouse.click(tile.x,tile.y);
    await page.locator(".td-arrow").first().click();
    assert.equal(await page.evaluate(()=>window.defenseTest.scene().battle.units[0]?.op.id),id);
    await last.click();
    await page.locator(".td-unit-actions .ro-btn").nth(1).click();
    assert.equal(await page.evaluate(()=>window.defenseTest.scene().battle.deployed),0);
    assert.deepEqual(errors,[]);
    await context.close();
  }

  // Keep the active touch surface in the foreground on software-rendered runners.
  await desktop();
  await phone();
  await gate();
  if (gm) await crowded();
  console.log("Tower defense browser test passed.");
} finally {
  await browser?.close();
  server.kill();
}
