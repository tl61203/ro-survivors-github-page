// Regression checks for the local GM save, run only in a disposable browser context.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";
import {NEW_YEAR_BALL_CARDS} from "../ro-survivors-frontend-2026-12-02/extensions/new-year/cards.js";
import {XMAS_BALL_CARDS} from "../ro-survivors-frontend-2026-12-02/standalone-xmas-cards.js";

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
      window.gmTest = {
        panel(stage){
          Gt.hide();
          if(stage==="newyear")openFestivalNpc(festivalOfStage(stage),()=>{});
          else x9(xmasFestivalControls,()=>{},"gacha",XMAS_PANEL);
        },
        cappedBuild(seed=false){
          const id="cap-gm";
          if(seed){
            const hero={...OI("swordsman"),id,name:"GM cap",job:"swordsman",slot:19,
              look:{gender:"m",hair:1,hairColor:0,cloth:0},record:II(),level:120,exp:500,jobLevel:50,
              createdAt:Date.now(),trainerUnlimitedBuild:true,trainerFreeTalentPaths:true,
              stats:{str:99,agi:99,vit:99,int:99,dex:99,luk:99}};
            hero.talents=trainerMaxTalents(hero);
            sd([...js(),hero]);
          }
          const hero=st(id);
          const expected=Object.entries(trainerMaxTalents(hero));
          if(hero.level!==99||hero.exp!==0||hero.slot!==19||Object.values(hero.stats).some(n=>n!==99)||
              !expected.length||expected.some(([key,value])=>hero.talents[key]!==value))
            throw Error("GM point allocation lost during level correction");
          return expected.length;
        },
        stageLoot(stageId){
          const stage=We.find(s=>s.id===stageId);
          const mobs=[...stage.monsters,...stage.minis.map(m=>m.id),stage.mvp.id];
          const gear=[...new Set(mobs.flatMap(mob=>qi[mob].map(drop=>drop.id)))];
          const slots=gear.map(itemId=>guestGearCardSlots({itemId,tier:stage.tier,quality:5}));
          for(const itemId of gear)for(let quality=0;quality<5;quality++){
            if(guestGearCardSlots({itemId,tier:stage.tier,quality})!==ig(itemId,quality))throw Error("Non-Relic socket expansion");
          }
          const bosses=[...stage.minis.map(m=>m.id),stage.mvp.id];
          const catalog=trainerBossCardIds();
          const cards=bosses.map(id=>({id,card:dg[id],onSale:catalog.includes(dg[id])}));
          return {gear:gear.length,slots,cards};
        },
        pets(){
          const key=xa(bw);
          ds.removeItem(key);
          const fresh=Ln().pets;
          const complete=pets=>Fo.every(({id})=>pets[id]?.intimacy===fb&&Number.isFinite(pets[id].at));
          if(!complete(fresh)||Object.keys(fresh).length!==Fo.length||
             !["maya","garm","dark_snake_lord","alice","aliza","zealotus","angeling",
               "miyabi_ningyo","shinobi","event_ricecake","incantation_samurai"].every(id=>fresh[id]))
            throw Error("Incomplete GM pet registry");
          // Simulate a later release without saving a synthetic pet.
          const copy={pets:structuredClone(fresh)};
          Fo.push({id:"future_pet",secret:true,from:"alice"});
          try{
            if(!prepareGmPets(copy)||!complete(copy.pets)||prepareGmPets(copy))
              throw Error("New registry entry missing or rewritten");
          }finally{Fo.pop();}
          // Seed an old save directly so the read-side migration has real work.
          ds.setItem(key,JSON.stringify({pets:{maya:{intimacy:801,at:10},poring:{intimacy:501,at:20,acc:true},
            garm:{intimacy:875,at:123}}}));
          const updated=Ln().pets;
          if(updated.maya.intimacy!==fb||O5(updated.maya)!==1||O5(updated.poring)!==1.5||
             N5(updated.garm.intimacy).name!=="Leal")throw Error("Loyalty or accessory multiplier mismatch");
          const saved=()=>JSON.parse(ds.getItem(key)).pets;
          if(!complete(saved())||prepareGmPets({pets:updated}))throw Error("Pet upgrade was not saved");
          const before=saved();
          z_(null,0,[XMAS_GARM_EGG,$n.lunatic.egg]);
          if(saved().lunatic.intimacy!==1000||saved().garm.at!==123)
            throw Error("Hatching failed or reset an existing pet");
          if(G_("mastering",{mastering:Si})||JSON.stringify(saved())!==JSON.stringify(before))
            throw Error("Duplicate evolution or hatch changed GM pets");
          const {maya,poring,garm}=saved();
          return {maya,poring,garm};
        },
        petIds(){return Fo.map(p=>p.id).sort()},
        openPets(){Gt.hide();LG("gm",{onBack:()=>{}})},
        equippedPet(){return Zn(st("gm"))},
        openSmith(){
          Gt.hide();
          const stash=Pt();
          stash.inventory.push({...Lh(1105,1),uid:"gm-smith",quality:4,tier:3,ilvl:40,refine:0,affixes:[]});
          delete stash.materials[Ut.phracon];
          Yo(stash);
          WU("gm",()=>{});
        },
        smith(){
          const stash=Pt(),piece=stash.inventory.find(item=>item.uid==="gm-smith");
          return {level:piece.refine,cap:refineLimit(),ore:stash.materials[Ut.phracon]??0};
        },
        async storage(){
          const id="gm";
          io({...OI("swordsman"),id,name:"GM test",job:"swordsman",slot:0,
            look:{gender:"m",hair:1,hairColor:0,cloth:0},record:II(),level:60,jobLevel:30,createdAt:Date.now()});
          const previous = ds.getItem(xa(Cw));
          const guest = trainerUnlimitedPoints() && trainerUnlimitedGacha() && Lp({earned:0,spent:0})===Infinity && kb({})===Infinity;
          changeSlotForTest("test","alt");
          try {
            if(ub(4,5)!==2||guestGearCardSlots({itemId:1105,tier:4,quality:5})!==ig(1105,5))throw Error("Relic slots leaked to a non-GM slot");
            if(refineLimit()!==10||ic(11)!==0||ed(99)!==ed(10))throw Error("Refine cap leaked to a non-GM slot");
            if(Object.keys(Ln().pets).length||isGuestSlot()||ds.getItem(xa(Cw))||trainerUnlimitedPoints()||trainerUnlimitedGacha()||trainerBossCardShop())
              throw Error("Account isolation failed");
            ww({pets:{poring:{intimacy:300,at:33}}});
            z_(null,0,[$n.lunatic.egg]);
            const ordinary=Ln().pets;
            if(ordinary.poring.intimacy!==300||ordinary.lunatic.intimacy!==250||Object.keys(ordinary).length!==2)
              throw Error("GM intimacy leaked to another save");
            ordinary.poring.intimacy=fb;
            ww({pets:ordinary});
            if(G_("mastering",{mastering:0})||!G_("mastering",{mastering:Si})||Ln().pets.mastering.intimacy!==D5)
              throw Error("Ordinary pet evolution requirements changed");
          } finally { changeSlotForTest("test",null); }
          if(!guest||previous!==ds.getItem(xa(Cw))) throw Error("Local GM save mismatch");
          const before=Pt().materials;
          const counts=Fc.map((item,i)=>{
            const controls=festivalPanels.get(festivalOfBall(i)?.stage)??(i<3?localFestivalControls:xmasFestivalControls);
            if(!controls.unlimited?.()) throw Error("Festival panel must allow free rolls "+i);
            const rewards=controls.roll(i,9).got;
            if (rewards.some(r=>!r.id) || (Pt().materials[item]??0)!==(before[item]??0)) throw Error("Invalid gift "+i);
            return rewards.length;
          });
          const raw=Lw(xa(Ir));
          if(raw.kafra>=trainerKafraBalance) throw Error("Virtual currency written to save");
          return {counts,catalog:trainerBossCardIds()};
        },
        async town(){
          await os("gm");
          await ce.world3d.whenReady();
          const stage=document.getElementById("stage");
          window.dispatchEvent(new KeyboardEvent("keydown",{key:"Insert",code:"Insert"}));
          if(!ce.player.sitting) throw Error("Sit key failed");
          const down=(button,shiftKey=false)=>stage.dispatchEvent(new PointerEvent("pointerdown",{
            button,shiftKey,bubbles:true,clientX:innerWidth*.55,clientY:innerHeight*.52,pointerType:"mouse"
          }));
          const face=()=>[ce.player.facingX,ce.player.facingY].join();
          const before=face();
          down(2,true);
          const after=face();
          if(!ce.player.sitting||before===after)throw Error("Seated turn failed");
          ut.targetYaw=1;
          ut.targetZoom=.8;
          down(1);down(1);
          if(ut.targetYaw!==0||ut.targetZoom!==.3)throw Error("Camera reset failed");
          await tc("gm");
          if(!ce.player.sitting||face()!==after) throw Error("Avatar refresh stood up");
          await os("gm");
          await ce.world3d.whenReady();
          if(!ce.player.sitting||face()!==after) throw Error("Town refresh stood up");
          Ws();
        },
        async combat(){
          const gm=globalThis.roBattleTrainer;
          if(trainerSolo({script:ANT_NEST_WORLD_LAYOUT}) || trainerSolo({wbRun:{mode:"world"}}) ||
             !trainerSolo({script:soloAntNestScript(pt[ANT_NEST_STAGE],pt.prontera)}))
            throw Error("GM solo mode and South Gate hunts must remain separate");
          Gt.hide();
          await Zi(st("gm"),undefined,{...An},"xmas");
          const g=W;
          await g.world3d.whenReady();
          Es.ticker.stop();
          if(g.stageId!=="xmas"||g.maxSkills!==8||!trainerBonusLoot(g)) throw Error("Snow Festival not in solo GM mode");
          if(!["focus","reroll","banish"].every(k=>g.perksLeft[k]===Infinity)) throw Error("Card actions unavailable");
          const low={id:"low",isNew:true},high={id:"advanced",isNew:true},log=[];
          const ranks=c=>c===high?100:1;
          const fake={focused:new Set(),banished:new Set(),freshChoices:()=>[high],upgradeChoices:()=>[],
            focusCard(c){this.focused.add(c.id);log.push("focus")},
            rerollDeck(cards){log.push("reroll");return cards},
            banishCard(){log.push("banish");return high}};
          const offers=trainerPrepareSkillOffers(fake,[low,{...low,id:"low2"}],ranks,100);
          if(trainerAutoSkillChoices(offers,ranks)[0]!==high||!log.includes("banish")||!log.includes("reroll")||!fake.focused.has(high.id))
            throw Error("Advanced skill priority failed");
          const blind=xmasSnowBlind(),caster={setState(){}};
          blind(g,caster);
          if(g.xmasBlindUntil>g.time) throw Error("GM snow blindness");
          gm.absoluteEvade=false;
          blind(g,caster);
          if(!(g.xmasBlindUntil>g.time)) throw Error("Missing normal blindness");
          gm.absoluteEvade=true;
          g.xmasSlide={x:1,y:0};
          g.step(.02);
          if(g.xmasSlide||g.xmasBlindUntil>g.time||g.atmosphere.blind) throw Error("Ice or snow immunity failed");
          if(trainerAbsoluteEvade({...g,standaloneParty:true})) throw Error("Party evade");
          for(const id of [mz,oA,"poring"]){
            const unit={def:{id},x:99999,y:99999};
            const pulled=trainerPullShaman(g,unit);
            if(pulled!==(id!=="poring")||pulled&&Math.hypot(unit.x-g.player.x,unit.y-g.player.y)>49)
              throw Error("Pull target mismatch "+id);
          }
          const z=g.zeny, xp=g.exp;
          g.collect({kind:"zeny",value:7});
          g.gainExp(.01);
          if(g.zeny-z!==140||Math.abs(g.exp-xp-.02*g.stats.expMult)>1e-7)throw Error("Zeny or run EXP mismatch");
          g.dropPickup("zeny",g.player.x+8000,g.player.y,1,0,1);
          const coin=g.pickups.at(-1);
          g.updatePickups(.02);
          if(!coin.magnet||coin.view.alpha!==.5)throw Error("Full-map pickup");
          const kill=id=>{
            const start=g.pickups.length;
            g.forceKill(g.spawnEnemy(id,1,false,{x:g.player.x+80,y:g.player.y}));
            return g.pickups.slice(start);
          };
          const regular=kill("cookie_xmas");
          const normal=regular.find(p=>p.kind==="card");
          if(!normal||normal.ref!==4235||normal.value===20)throw Error("Normal card quantity");
          g.collect(normal);
          if(g.state==="reveal"||g.runCards.filter(id=>id===4235).length!==1) throw Error("Auto collect");
          const boss=kill("garm");
          if(!g.noEgg.has("garm")||boss.some(p=>p.kind==="egg"||p.kind==="card"))
            throw Error("Festival boss granted an already-owned egg or a direct card");
          const gear=regular.find(p=>p.kind==="loot");
          if(!gear)throw Error("No T4 monster gear");
          if(!boss.some(p=>p.jewel))throw Error("No eligible boss jewel");
          const lootCount=g.runLoot.length;
          g.collect(gear);
          if(g.runLoot.length!==lootCount+1||g.state==="reveal")throw Error("Auto gear collection failed");
          // Simulate a run that still has an eligible egg drop, without editing the collection.
          g.noEgg.delete("garm");
          if(!kill("garm").some(p=>p.kind==="egg"&&p.ref===XMAS_GARM_EGG))throw Error("Eligible egg missing");
          if(kill("garm").some(p=>p.kind==="egg"))throw Error("Duplicate egg");
          cl();
          await Zi(st("gm"),undefined,{...An,count:5},ICE_ID);
          await W.world3d.whenReady();
          Es.ticker.stop();
          if(W.stageId!==ICE_ID || W.difficulty.count!==5 || !trainerAbsoluteEvade(W) || !trainerBonusLoot(W)) throw Error("Ice Dungeon solo GM");
          W.pickShieldUntil=0;
          W.clearBuff("immune");
          W.addBuff("slow",.85,3);
          if(iceBlock(W,3)||W.timeStopUntil>W.time||W.buffValue("slow"))throw Error("GM ice immunity");
          const beforeIce=W.pickups.length;
          W.forceKill(W.spawnEnemy("ktullanux",1,false,{x:W.player.x+80,y:W.player.y}));
          const iceCard=W.pickups.slice(beforeIce).find(p=>p.kind==="card");
          if(iceCard?.ref!==4419 || iceCard.value!==20)throw Error("Ktullanux card drop");
          W.collect(iceCard);
          if(W.runCards.filter(id=>id===4419).length!==20)throw Error("Ktullanux card pickup");
          cl();
          await Zi(st("gm"),undefined,{...An},"prontera");
          await W.world3d.whenReady();
          Es.ticker.stop();
          const first=W.pickups.length;
          W.forceKill(W.spawnEnemy("osiris",1,false,{x:W.player.x+80,y:W.player.y}));
          const card=W.pickups.slice(first).find(p=>p.kind==="card");
          if(!card||card.value!==20) throw Error("Expected 20 matching boss cards");
          W.collect(card);
          if(W.runCards.filter(id=>id===card.ref).length!==20) throw Error("Boss stack missing");
          const settled=Rw(st("gm"),{trainerExpedition:true,stage:"prontera",skipped:true,
            time:1,kills:2,level:1,win:false,cards:W.runCards,eggs:[],mvps:[],loot:[],baseExp:7,jobExp:3});
          if(settled.exp!==7000||settled.jobExp!==60||Pt().cards[card.ref]!==20)throw Error("Settlement mismatch");
          const extra=n=>Rw(st("gm"),{trainerExpedition:true,stage:"prontera",skipped:true,
            time:1,kills:1,level:1,win:false,cards:Array(n).fill(card.ref),eggs:[],mvps:[],loot:[],baseExp:0,jobExp:0}).sale;
          gm.autoSellCards=false;
          if(extra(5).cards!==0||Pt().cards[card.ref]!==25)throw Error("Disabled card auto-sale");
          gm.autoSellCards=true;
          const balance=Lw(xa(Ir)).kafra,sale=extra(12);
          if(sale.cards!==17||Pt().cards[card.ref]!==20||Lw(xa(Ir)).kafra-balance!==17*Vd(card.ref))
            throw Error("Card auto-sale or credit mismatch");
          const run=W,world=run.world3d;
          Be.fpsCap=true;
          Be.fpsLimit=30;
          if(gmFrameLimit(run,null)!==0||gmFrameLimit(null,{})!==0||
             gmFrameLimit({standaloneParty:{}},null)!==30||gmFrameLimit({replayMoves:[]},null)!==30)
            throw Error("GM frame limit leaked into a party or replay");
          run.keys.add("d");
          run.state="playing";
          run.openingDue=false;
          run.spawnHold=true;
          run.stepAcc=0;
          const enemy=run.spawnEnemy("poring",1,false,{x:run.player.x+180,y:run.player.y});
          enemy.hp=enemy.maxHp=1e9;
          const start=run.ticks;
          for(let frame=0;frame<8;frame++) run.advance(1/240);
          if(run.ticks-start!==2||!run.gmMotion) throw Error("High refresh changed fixed tick speed");
          const camera=[];
          for(let frame=0;frame<4;frame++){
            if(frame) run.advance(1/240);
            const hash=run.stateHash(),x=run.player.view.x,y=run.player.view.y;
            run.renderScene();
            camera.push(world.perspective.position.x);
            if(run.stateHash()!==hash||run.player.view.x!==x||run.player.view.y!==y)
              throw Error("Rendering modified game coordinates");
            const overlay=world.overlayProjection();
            for(const [dx,dy,lift] of [[0,0,0],[170,-100,85],[-500,220,40]]) {
              const px=x+dx,py=y+dy,scale=overlay.place(px,py,lift),before=run.screenPos(px,py,lift);
              if(Math.abs(scale-world.scaleAt(px,py))>1e-7||Math.abs(before.x-overlay.x)>1e-7||
                 Math.abs(before.y-overlay.y)>1e-7||Math.abs(overlay.squash(px,py)-world.groundSquashAt(px,py))>1e-7)
                throw Error("New overlay transform changed placement");
            }
          }
          if(new Set(camera).size!==4||run.ticks!==start+2) throw Error("Camera did not interpolate");
          const quality=Be.fxQuality;
          for(const level of ["off","high"]){
            Be.fxQuality=level;
            run.renderScene();
            if(!run.gmMotion || run.fxLayer.visible!==(level!=="off") ||
                (level==="off"&&run.numbers.some(n=>n.view.visible)))throw Error("High refresh FX switch "+level);
          }
          Be.fxQuality=quality;
          run.renderScene();
          const sample=run.gmMotion.point(enemy.view);
          if(!sample.pose?.count) throw Error("Missing enemy draw list");
          const batchData=()=>JSON.stringify(world.allBatches.flatMap(group=>[...group.values()].map(batch=>
            [batch.count,batch.buffer.stride,batch.buffer.array.slice(0,batch.count*batch.buffer.stride)])));
          const cached=batchData();
          sample.pose.frame=0;
          run.renderScene();
          if(cached!==batchData()) throw Error("Repeated draw changed the sprite data");
          run.keys.clear();
          // The same rates apply in a normal 60 Hz window and at 3x speed.
          const beforeSlow=run.ticks;
          for(let i=0;i<10;i++) run.advance(1/60);
          if(run.ticks-beforeSlow!==10||run.gmMotion) throw Error("Low refresh should use native positions");
          for(let i=0;i<8;i++) run.advance(1/240,3);
          if(run.ticks-beforeSlow!==16||!run.gmMotion) throw Error("3x simulation drifted");
          Object.defineProperty(document,"hidden",{configurable:true,value:true});
          try {
            run.advance(1/60);
            if(run.gmMotion||gmFrameLimit(run,null)!==30) throw Error("Background kept the foreground override");
          } finally { delete document.hidden; }
          for(let i=0;i<4;i++) run.advance(1/240);
          if(!run.gmMotion) throw Error("Did not resume high refresh");
          run.state="paused";
          run.renderScene();
          if(run.gmMotion) throw Error("Pause kept stale movement");
        }
      };
    `
  }));
  const ready=()=>page.waitForFunction(()=>window.gmTest && !document.querySelector("#sp-play").disabled);
  // Browse normally, then launch an existing installation whose saved URL has no query.
  const launch = await browser.newPage({serviceWorkers:"block"});
  launch.on("pageerror", err => errors.push(err.message));
  const openLaunch = async (path, enabled) => {
    await launch.goto(new URL(path, url).href);
    await launch.waitForFunction(() => document.querySelector("#sp-play")?.disabled === false);
    assert.equal(await launch.locator("#trainer-launcher").count(), Number(enabled), path);
    assert.equal(await launch.evaluate(() => Boolean(window.roBattleTrainer?.autoLoot)), enabled, path);
  };
  await openLaunch("./", false);
  const manifestURL = await launch.locator('link[rel="manifest"]').evaluate(link => link.href);
  const manifest = await (await launch.request.get(manifestURL)).json();
  assert.equal(new URL(manifest.id, manifestURL).href, url);
  assert.equal(new URL(manifest.scope, manifestURL).href, url);
  await launch.addInitScript(() => {
    const media = window.matchMedia.bind(window);
    window.matchMedia = query => media(query === "(display-mode: standalone)" ? "all" : query);
  });
  await openLaunch("./", true);
  await openLaunch("./?trainer=0", false);
  await launch.close();

  // Run the full solo checks from the URL saved by a new installation.
  const start = new URL(manifest.start_url, manifestURL);
  assert.equal(start.href, url+"?trainer=1");
  await page.goto(start.href);
  await ready();
  await page.keyboard.press("F8");
  const panel=page.locator("#trainer-settings");
  const flags=["autoHunt","absoluteEvade","fullHpRegen","pullShamans","autoTower","autoLoot","autoSellGear",
    "autoSellCards","autoSellJewels","background","refine","freeRefine","unlimitedGacha"];
  const alwaysOn=async pickup=>{
    assert.equal(await panel.locator('input[type="checkbox"]').count(),0);
    const values=await page.evaluate(()=>roBattleTrainer);
    for(const name of flags)assert.equal(values[name],true,name);
    assert.equal(values.pickup,pickup);
  };
  await alwaysOn(1);
  const scopeLabels=await panel.locator(".fixed-rates b").evaluateAll(items=>items.map(item=>[
    item.textContent,item.parentElement.querySelector(".scope-tag")?.textContent
  ]));
  const views={party:["個人","主機共享","隊長選關","自行勾選"],solo:["僅單人","塔內","塔防"],town:["城鎮"]};
  const tags=Object.values(views).flat();
  assert.ok(scopeLabels.length>0&&scopeLabels.every(([,label])=>tags.includes(label)));
  assert.equal(new Set(scopeLabels.map(([name])=>name)).size,scopeLabels.length);
  for(const [text,scope] of [["雷神之錘","個人"],["史雷普尼爾之靴","個人"],["雷神腰帶","個人"],["女神頸鍊","個人"],["太陽神頭盔","個人"],["神器羽毛足跡","個人"],["雷神之錘漂浮特效","個人"],["拾取範圍","個人"],["副本自動尋怪","個人"],["自動破盾","主機共享"],
    ["主副手屬性","個人"],["雙持武器普攻","個人"],["雙持攻擊技能","個人"],["副手解鎖技能","個人"],
    ["副手解鎖天賦","個人"],["拾取金幣","主機共享"],["副本內 EXP","主機共享"],["結算基本經驗 ×1000","個人"],["結算職業經驗 ×20","個人"],
    ["組隊遠征難度","隊長選關"],["組隊大型遠征難度","隊長選關"],["組隊速度","隊長選關"],["組隊立即升級","隊長選關"],
    ["記住遠征地圖","個人"],["組隊坦克姿態","自行勾選"],["記住單人坦克姿態","僅單人"],
    ["未鑲嵌寶石","個人"],["劇情自動移動","僅單人"],["全身裝備","城鎮"],["請勿觀看","城鎮"],["塔強化","塔內"],["免費部署","塔防"]]){
    assert.equal(scopeLabels.find(([name])=>name.includes(text))?.[1],scope,text);
  }
  const normalSize=page.viewportSize();
  for(const size of [{width:340,height:590},normalSize]){
    await page.setViewportSize(size);
    for (const [view,included] of Object.entries({...views,all:tags})) {
      await panel.locator('[data-view="'+view+'"]').click();
      assert.deepEqual(await panel.locator("[data-scope]:visible b").allTextContents(),
        scopeLabels.filter(([,tag])=>included.includes(tag)).map(([name])=>name));
      assert.ok(await panel.evaluate(el=>{
        const body=el.querySelector(".ro-body");
        return body.clientHeight>0&&body.scrollWidth<=body.clientWidth+1&&body.scrollTop===0&&
          el.getBoundingClientRect().bottom<=innerHeight+1&&
          [...body.querySelectorAll("[data-scope]")].every(row=>row.querySelector("small")?.textContent);
      }),view+" menu overflow");
    }
  }
  await panel.locator('[data-view="party"]').click();
  const search=panel.getByRole("searchbox");
  await search.fill("雙持");
  const filtered=await panel.locator("[data-scope]:visible b").allTextContents();
  assert.ok(filtered.includes("雙持武器普攻")&&filtered.includes("雙持攻擊技能")&&!filtered.includes("絕對迴避"));
  await search.fill("xyz-no-match");
  assert.equal(await panel.locator("[data-scope]:visible").count(),0);
  await search.press("Escape");
  assert.equal(await search.inputValue(),"");
  await panel.locator('[data-view="all"]').click();
  await alwaysOn(1);
  await page.evaluate(flags=>localStorage.setItem("ro-survivors.battle-trainer.settings.v1",
    JSON.stringify({...Object.fromEntries(flags.map(key=>[key,false])),autoHydroShield:false,pickup:10})),flags);
  await page.reload();
  await ready();
  await alwaysOn(0);
  await page.keyboard.press("F8");
  await panel.locator("[name=pickup]").selectOption("1");
  await alwaysOn(1);
  // Sweep across a link under the panel in one pointer move at 4K.
  const previousViewport=page.viewportSize();
  await page.setViewportSize({width:3840,height:2160});
  const title=await panel.locator("header").boundingBox();
  await page.mouse.move(title.x+title.width/2,title.y+title.height/2);
  await page.mouse.down();
  await page.mouse.move(250,80,{steps:6});
  await page.mouse.up();
  assert.ok((await panel.boundingBox()).x<100);
  await page.setViewportSize(previousViewport);
  await panel.locator("[name=pickup]").selectOption("0");
  await page.keyboard.press("F8");
  assert.equal(await page.evaluate(()=>document.activeElement.id),"stage");
  await page.reload();
  await ready();
  assert.ok((await page.locator("#trainer-launcher").boundingBox()).x<300);
  assert.ok(await page.evaluate(()=>roBattleTrainer.autoLoot&&roBattleTrainer.refine&&roBattleTrainer.freeRefine&&roBattleTrainer.pickup===0));
  assert.deepEqual(await page.evaluate(()=>gmTest.pets()),{
    maya:{intimacy:1000,at:10},poring:{intimacy:1000,at:20,acc:true},garm:{intimacy:1000,at:123}
  });
  const maxed=await page.evaluate(()=>gmTest.cappedBuild(true));
  const sphinx=await page.evaluate(()=>gmTest.stageLoot("in_sphinx5"));
  assert.ok(sphinx.gear>0 && sphinx.slots.every(n=>n===6),JSON.stringify(sphinx));
  assert.deepEqual(sphinx.cards.filter(c=>c.onSale).map(c=>c.card).sort(),[4126,4138,4148]);
  console.log("GM Sphinx relics",sphinx.gear,"shop cards",sphinx.cards.map(c=>c.card));
  const prison=await page.evaluate(()=>gmTest.stageLoot("gl_prison1"));
  assert.ok(prison.gear>=22 && prison.slots.every(n=>n===6), JSON.stringify(prison));
  assert.ok(prison.cards.length>=3 && prison.cards.every(c=>c.card && c.onSale), JSON.stringify(prison.cards));
  console.log("GM prison Relics with six slots:",prison.gear,"shop cards:",prison.cards.map(c=>c.card));
  const ice=await page.evaluate(()=>gmTest.stageLoot("ice_dun03"));
  assert.ok(ice.gear>0 && ice.slots.every(n=>n===6));
  assert.deepEqual(ice.cards.filter(c=>c.onSale).map(c=>c.card).sort(),[4417,4418,4419]);
  console.log("GM Ice Dungeon relics",ice.gear,"shop cards",ice.cards.map(c=>c.card));
  const {counts,catalog}=await page.evaluate(()=>gmTest.storage());
  await page.evaluate(()=>gmTest.openPets());
  await page.locator('#charpanel [data-tab="pets"]').click();
  const petIds=await page.evaluate(()=>gmTest.petIds());
  assert.deepEqual(await page.locator("#cp-pets [data-pet]:not(.locked)").evaluateAll(nodes=>nodes.map(n=>n.dataset.pet).sort()),petIds);
  console.log("Unlocked GM pets",petIds.length);
  await page.locator('#cp-pets [data-pet="aliza"]:not(.locked)').click();
  assert.equal(await page.locator("#cp-pet-detail .chr-bar em").textContent(),"1000 / 1000");
  await page.locator('#cp-pets [data-pet="garm"]:not(.locked)').click();
  assert.equal(await page.locator("#cp-pet-detail .chr-bar em").textContent(),"1000 / 1000");
  await page.locator('#cp-pet-detail [data-pet-use]').click();
  assert.equal(await page.evaluate(()=>gmTest.equippedPet()),"garm");
  await page.locator("#cp-back").click();
  await page.evaluate(async()=>{await (await import("./save-storage.js")).progressStorage.flush();});
  await page.reload();
  await ready();
  assert.equal(await page.evaluate(()=>gmTest.equippedPet()),"garm");
  assert.deepEqual(counts,[9,9,9,9,9,9,9,9,9]);
  for(const id of Object.values({...XMAS_BALL_CARDS,...NEW_YEAR_BALL_CARDS}).flat())assert.ok(catalog.includes(id),"Missing shop card "+id);
  assert.equal(await page.evaluate(()=>gmTest.cappedBuild()),maxed);
  await page.evaluate(()=>gmTest.openSmith());
  await page.locator('#smith-list [data-uid="gm-smith"]').click();
  await page.locator("#smith-go").click({timeout:5000});
  const piece=await page.evaluate(()=>gmTest.smith());
  assert.equal(piece.level,1);
  assert.equal(piece.cap,10);
  assert.equal(piece.ore,0);
  assert.ok(await page.locator("#smith-max").isEnabled());
  await page.locator("#smith-max").click({timeout:5000});
  assert.deepEqual(await page.evaluate(()=>gmTest.smith()),{...piece,level:piece.cap});
  await page.locator("#smith-close").click();
  for(const stage of ["xmas","newyear"]){
    await page.evaluate(stage=>gmTest.panel(stage),stage);
    await page.locator("#fe-gacha button[data-open]:enabled").first().waitFor();
    assert.deepEqual(await page.locator("#fe-bar .fe-cur b").allTextContents(),["∞","∞","∞"],stage);
    assert.equal(await page.locator("#fe-gacha button[data-open]:enabled").count(),6,stage);
    await alwaysOn(0);
    await page.locator("#festival-close").click();
  }
  await page.evaluate(()=>gmTest.town());
  await page.evaluate(()=>gmTest.combat());
  assert.deepEqual(errors,[]);
  console.log("GM save isolation, pets, settings, gifts, boss shop, snow immunity, skills, pickup, EXP, settlement and high-refresh rendering passed.");
} finally { await browser?.close(); server.kill(); }
