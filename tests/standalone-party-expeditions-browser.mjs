// Two real players pick and clear Glast Heim, then use their Dark Lord credit
// to enter Geffen Dungeon. Give both characters Biolab credit to test Chivalry,
// whose MVP credit opens the Underprison, and then Abyss Lake.
// Control progress, combat timing and loot rolls in the isolated test pages.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";
import {createPartyServer} from "../server/party-server.mjs";
import {townRealtimeFixture} from "./fixtures/town-realtime.mjs";

// --gm-mod runs real co-op combat and local settlement with isolated saves.
const testMod=process.argv.includes("--gm-mod");
const testHunt=testMod || process.argv.includes("--gm-hunt");
const root=new URL("../",import.meta.url), game=new URL("ro-survivors-frontend-2026-12-02/",root);
const main=(await readFile(new URL("build/main-B5fPZH1M.js",game),"utf8"))
  .replace("ge() < h.fixedEggChance","(window.eggRoll??ge()) < h.fixedEggChance")
  .replace("guaranteed||ge()<u","guaranteed||(window.cardRoll??ge())<u")
  .replace("ge() < ry(id, rate, false)","(window.gearRoll??ge()) < ry(id, rate, false)")
  .replace("ge() < bossChance","(window.gearRoll??ge()) < bossChance");
assert.equal(main.split("window.cardRoll??ge()").length,2,"Missing party card probability hook");
const town=JSON.parse(await readFile(new URL("standalone-town-config.json",game),"utf8"));
town.chatRelay={enabled:false};
const bus=await townRealtimeFixture(), battle=createPartyServer();
const server=spawn("python3",["serve_local.py","--no-browser","--port","0","--party-server",await battle.listen()],{cwd:fileURLToPath(root)});
const url=await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error("Game did not start")),10000);
  server.stdout.on("data",data=>{
    const match=String(data).match(/http:\/\/127\.0\.0\.1:\d+\//);
    if(match){clearTimeout(timer);resolve(match[0]);}
  });
  server.once("error",reject);
});
const hook=`
const testingHunt=${testHunt};
const testingMod=${testMod};
Be.fpsCap=true;Be.fpsLimit=20;
// A slow second client can finish loading after the opening wave is already
// active. Hold ambient spawns from the first tick, then have the host invoke
// the real spawn method for Alice and check exactly seven credited kills.
const spawnHall=Is.prototype.spawn;
Is.prototype.spawn=function(dt){
  if((testingHunt||this.stageId==="gl_knt01")&&this.coop)return;
  return spawnHall.call(this,dt);
};
const score=hl;
hl=c=>c.id===window.fixtureId?window.fixtureGS:score(c);
window.expedition={
  inspectProfile:()=>WA(st(pc)),
  spawnHall,
  modChecks(){
    const w=W, hero=this.saved();
    const check=(ok,msg)=>{if(!ok)throw Error(msg)};
    check(trainerParty(w)&&!trainerSolo(w)&&trainerBackground(w),"GM party");
    const artifacts=w.trainerGuildStats, buffed=w.startStats();
    w.trainerGuildStats=undefined;
    const ordinary=w.startStats();
    w.trainerGuildStats=artifacts;
    check(artifacts && buffed.maxHp>ordinary.maxHp && buffed.damageMult>ordinary.damageMult &&
      buffed.speedMult>ordinary.speedMult,"Local party artifact bonuses");
    check(hero.lastExpeditionStage===w.stageId,"party stage bookmark");
    check(w.difficulty.pace===1&&!w.banking,"party pace and level-up");
    check(trainerShared(w)===w.coop.isHost,"authority");
    check(trainerBonusLoot(w)===w.coop.isHost,"drop authority");
    for(const flag of ["pvp","guildWar","modScene","wbRun","serverDrops","serverLoot","replayMoves","isSkillTest"]){
      const copy=Object.create(w);
      Object.defineProperty(copy,flag,{value:true});
      check(!trainerPlayer(copy)&&!trainerDualWield(copy)&&!trainerShared(copy)&&!trainerAbsoluteEvade(copy),flag);
    }
    for(const room of [{mode:"pvp"},{mode:"coop",trip:{stage:"endless"}},{mode:"coop",trip:{stage:"prontera",diff:{world:1}}}])
      check(!trainerPartyRoom({room},w.script),"Invalid trip");
    check(w.maxSkills===8&&trainerUnlimitedCardPerks.every(k=>w.perksLeft[k]===Infinity),"skill slots / card perks");
    check(w.weapons.find(z=>z.id===w.basicAttack).finalCooldown(w)===1,"basic attack timer");
    for(const [id,time] of [["magnum",.5],["charge_attack",10],["call_homunculus",10],["summon_flora",10]])
      check(we[id].create().finalCooldown(w)===time,id);
    check(trainerAbsoluteEvade(w)&&!w.god,"evasion");
    w.pickShieldUntil=0;
    const max=w.hp=w.stats.maxHp;
    for(const magic of [true,false]) w.hurtPlayer(2*max,null,true,magic);
    w.applyDarkLordSilence(5);w.addBuff("slow",.8,10,"enemy");w.trapAt=w.time;
    w.step(1/60);
    check(w.hp===max&&!w.player.dead&&w.trapAt<0&&!w.buffValue("slow")&&!w.buffValue("silence"),"defense");
    w.hp=1;
    for(let i=0;i<60;i++)w.step(1/60);
    check(w.hp===max,"regen");
    w.addBuff("blessing",1,.02,"blessing");w.step(.05);
    check(w.buffValue("blessing")>0,"permanent buff");
    w.clearBuff("blessing");
    for(const [id,opacity] of [["meteor_storm",.2],["storm_gust",.2],["desperado",.2],["spread_attack",.2],["shield_bash",.2],
      ["signum_crucis",.2],["benedictio",.2],["magnus_exorcismus",.05],["firebolt",0]])
      w.renderSkillEffects({id},()=>check((w.trainerAttackFx??0)===opacity,id));
    const left=hero.inventory.find(item=>item.uid===hero.equipped.shield);
    check(!!left===trainerDualWield(w),"dual state");
    const current=w.loadout.trainerOffhand;
    try {
      w.loadout.trainerOffhand=null;
      check(!trainerDualWield(w),"empty off hand");
    } finally { w.loadout.trainerOffhand=current; }
    for(const id of [mz,oA]){
      const enemy={def:{id},x:0,y:0};
      check(trainerPullShaman(w,enemy)===w.coop.isHost,"pull authority");
      if(w.coop.isHost)check(Math.hypot(enemy.x-w.player.x,enemy.y-w.player.y)<=49,"pull destination");
    }
    return {atk:w.stats.atk,left:left?kn(left).atk:0,dual:!!left,status:roBattleTrainerStatus()};
  },
  prepareSettlement(){
    const save=Rw;
    Rw=(hero,award)=>{
      const result=save(hero,award);
      this.settlement={gm:award.trainerExpedition,base:award.baseExp,job:award.jobExp,result};
      return result;
    };
    return dg.dark_lord;
  },
  checkAuto:()=>[trainerCanHunt(W),trainerSolo(W),trainerLocalWeapons(W),!!W.gmHunt?.active],
  castHere(){
    const {x,y}=W.player;
    this.origin={x,y};
    ke(W,{def:{},tierFury:0},{kind:"circle",x,y,r:45,fixedWarning:true},1150,
      ()=>this.hits.push("circle"),()=>this.finished=true);
  },
  // Run one long frame after the party countdown, including the real tick budget.
  slowFrame(){
    const ticker=Es.ticker, before=W.time, limit=ticker.maxFPS;
    try {
      ticker.maxFPS=0;
      ticker.update(ticker.lastTime+1000/12);
      return W.time-before;
    } finally { ticker.maxFPS=limit; }
  },
  world:()=>W, rate:bossAttackRate, index:id=>We.findIndex(s=>s.id===id),
  saved:()=>st(window.fixtureId),
  lastExpedition:()=>We.filter(stage=>stage.map&&!stage.season).at(-1).id,
  allowed:stage=>!canStartStandaloneParty(window.fixtureId,{stage,diff:{...An}}),
  make(name){
    window.fixtureId=crypto.randomUUID();
    window.fixtureGS=999;
    io({...OI("knight"),id:window.fixtureId,name,slot:0,job:"knight",promotion:"knight",
      look:{gender:"m",hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),
      level:56,jobLevel:50,mvpsDefeated:["baphomet"]});
    if(testingHunt){
      const hero=this.saved();
      hero.inventory.push({...Lh(1105),uid:"hunt-sword",refine:testingMod?10:0,quality:0,tier:1,ilvl:1,affixes:[]});
      hero.equipped={weapon:"hunt-sword"};
      if(testingMod && name==="遠征隊員"){
        hero.inventory.push({...Lh(1117),uid:"hunt-left",refine:10,quality:0,tier:1,ilvl:1,affixes:[]});
        hero.equipped.shield="hunt-left";
      }
      io(hero);
    }
    window.dispatchEvent(new Event("ro-local-save-imported"));
  },
  rescue(){io({...this.saved(),glastRescued:true,advancedJob:"lord_knight"});},
  hallGates(){
    const allowed=()=>this.allowed("gl_knt01"),c=this.saved(),before=allowed();
    io({...c,level:68,jobLevel:68,mvpsDefeated:[...c.mvpsDefeated,"lab_hunter"]});
    window.fixtureGS=579;const low=allowed();
    window.fixtureGS=580;const at=allowed();
    window.fixtureGS=999;
    return [before,low,at];
  },
  pets:()=>Ln().pets,
  quick(){chooseStandaloneQuickTrip(window.fixtureId,()=>{},()=>{});},
  boss:()=>W.bosses.find(e=>e.def.boss==="mvp"&&!e.dead),
  cast(name){
    const mid=[...W.coop.mates.keys()][0], i=this.brain.skills.findIndex(s=>s.name===name);
    if(i<0)throw Error("Missing skill "+name);
    this.brain.cast(W,i,{mid,pos:W.coop.posOf(mid)});
  },
  strike(){W.damageEnemy(this.boss(),1e9,{final:true,part:"party test",bossTaken:true});}
};`;
const errors=[];
let browser;
async function player(name) {
  const page=await browser.newPage({locale:"zh-TW",viewport:{width:1280,height:900},serviceWorkers:"block"});
  // Two independent maps share the runner's software renderer.
  await page.addInitScript(()=>localStorage.setItem("ro-survivors:settings",
    JSON.stringify({lang:"zh-TW",muted:true,resolution:"low"})));
  await page.context().grantPermissions(["local-network-access"]);
  page.on("pageerror",error=>{errors.push(error.message);console.error(name,error);});
  await page.route("**/build/main-B5fPZH1M.js",r=>r.fulfill({contentType:"text/javascript",body:main+hook}));
  await page.route("**/standalone-town-config.json",r=>r.fulfill({json:town}));
  await page.route("**/vendor/supabase-client.js",r=>r.fulfill({contentType:"text/javascript",body:bus.vendorSource}));
  const entry=url+(testHunt?"?trainer=1":"");
  await page.route(entry,async route=>{
    const response=await route.fetch(), headers={...response.headers()};
    headers["content-security-policy"]=headers["content-security-policy"].replace("connect-src 'self'",`connect-src 'self' ${bus.address}`);
    await route.fulfill({response,headers});
  });
  await page.goto(entry,{waitUntil:"domcontentloaded"});
  await page.locator("#sp-play").click({timeout:120000});
  await page.locator("#charselect:not(.hidden)").waitFor();
  await page.evaluate(name=>window.expedition.make(name),name);
  const gates=await page.evaluate(()=>{
    const t=window.expedition, allowed=()=>t.allowed("glast_heim");
    const before=allowed();
    t.rescue();
    window.fixtureGS=459;const low=allowed();
    window.fixtureGS=460;const at=allowed();
    window.fixtureGS=999;
    t.quick();
    return [before,low,at,t.allowed("geffen_dungeon")];
  });
  assert.deepEqual(gates,[false,false,true,false]);
  for(const [id,locked] of [["glast_heim",false],["geffen_dungeon",true],["gl_knt01",true],["gl_prison1",true],["in_sphinx5",true],["tur_dun01",true],["ice_dun03",true]]){
    await (await card(page,id)).click();
    assert.equal(await page.locator("#stg-go").isDisabled(),locked,id);
    assert.equal(await page.locator("#stg-story").isVisible(),false);
  }
  await page.locator("#stg-close").click();
  await page.locator("#btn-town").click();
  await townReady(page);
  return page;
}
async function card(page,id){
  const index=await page.evaluate(id=>window.expedition.index(id),id);
  await page.locator("#stg-pages button").nth(1).click();
  return page.locator(`#stg-list .stg-card[data-i="${index}"]`);
}
async function townReady(page){
  await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:60000});
  await page.locator("#loading").waitFor({state:"hidden",timeout:90000});
  await page.locator("#town-party").waitFor();
}
const action=(page,id)=>page.locator(`[data-party-action="${id}"]`);
async function open(page){
  if(!await page.locator(".standalone-party").isVisible())await page.locator("#town-party").click();
  await page.locator(".standalone-party").waitFor();
}
async function checkHallWaves(host,mate){
  for(const p of [host,mate]){
    await p.evaluate(()=>{
      const t=window.expedition,w=t.world(),kill=w.charExp.kill.bind(w.charExp);
      t.expLevels=[];
      w.charExp.kill=(level,...rest)=>{t.expLevels.push(level);return kill(level,...rest);};
      t.enemyStats=mob=>[mob.def.id,mob.def.level,mob.maxHp,mob.damage,mob.gemMult];
    });
  }
  await host.waitForFunction(()=>[...window.expedition.world().coop.mates.values()].some(m=>m.needEggs?.includes(9027)));
  const expected=await host.evaluate(()=>{
    const t=window.expedition,w=t.world();
    w.time=270;
    w.nextBoss=1;
    w.nextHordeAt=w.lullUntil=9999;
    w.script={...w.script,rareMob:{...w.script.rareMob,chance:1}};
    t.spawn(0);
    t.spawn(0);
    const rare=w.enemies.filter(e=>e.def.id==="alice");
    if(rare.length!==1)throw Error("Expected one Alice for the party");
    const position={x:w.player.x+80,y:w.player.y};
    const mobs=[...new Set(w.script.waves.flatMap(wave=>wave.pool))].map(id=>w.spawnEnemy(id,1,false,position));
    const minis=w.script.bosses.slice(0,2).map(({id})=>w.spawnBoss(id,position.x,position.y));
    w.nextBoss=2;
    t.encounters=[...mobs,...rare,...minis];
    for(const mob of t.encounters){w.bossBrains.delete(mob);mob.speedMult=0;}
    return t.encounters.map(t.enemyStats);
  });
  assert.deepEqual(Object.fromEntries(expected.map(([id,level])=>[id,level])),{
    hall_rideword:68,raydric:69,raydric_archer:69,alice:70,hall_khalitzburg:71,whisper_boss:70,mighty_raydric:71,
  });
  await host.waitForFunction(()=>window.expedition.encounters.every(m=>m.nid));
  const ids=await host.evaluate(()=>window.expedition.encounters.map(m=>m.nid));
  await mate.waitForFunction(ids=>{
    const w=window.expedition.world();
    return w.rareMobRolled&&ids.every(id=>w.enemies.some(m=>m.nid===id));
  },ids);
  assert.deepEqual(await mate.evaluate(ids=>{
    const t=window.expedition,w=t.world();
    return ids.map(id=>t.enemyStats(w.enemies.find(m=>m.nid===id)));
  },ids),expected);
  await host.evaluate(()=>{
    const t=window.expedition,w=t.world();
    window.eggRoll=.00999;
    for(const mob of t.encounters){
      window.gearRoll=window.cardRoll=mob.def.id==="raydric_archer"?0:1;
      w.forceKill(mob);
    }
    window.gearRoll=0; // Win both MVP equipment rolls.
    w.vacuum();
  });
  for(const p of [host,mate]){
    await p.waitForFunction(()=>{
      const w=window.expedition.world();
      return w.runEggs.includes(9027)&&w.runCards.includes(4187)&&w.runLoot.length>=2;
    });
    assert.deepEqual(await p.evaluate(()=>window.expedition.expLevels.slice().sort()),[68,69,69,70,70,71,71]);
  }
  console.log("Chivalry mob levels, scaled stats, kill EXP, shared loot and rare egg passed");
}
async function checkAutoHunt(host,mate,mvp){
  const players=[host,mate];
  for(const page of players){
    await page.waitForFunction(()=>window.expedition.world().gmHunt?.active,null,{timeout:7000});
    assert.deepEqual(await page.evaluate(()=>expedition.checkAuto()),[true,false,false,true]);
    await page.locator("#gm-ai-auto").waitFor({state:"visible",timeout:5000});
  }
  // First isolate each player's input. The other client should see the move
  // without making its own hero respond to the private warning.
  for(const [page,peer] of [[host,mate],[mate,host]]){
    const read=()=>{const {x,y}=expedition.world().player;return {x,y}};
    const before=await peer.evaluate(read);
    await page.evaluate(()=>expedition.castHere());
    await page.waitForFunction(()=>expedition.finished);
    const end=await page.evaluate(read);
    const shift=await page.evaluate(()=>{const {origin:o,world}=expedition,p=world().player;return Math.hypot(p.x-o.x,p.y-o.y)});
    assert.ok(shift>55,"Player did not dodge "+shift);
    assert.deepEqual(await page.evaluate(()=>expedition.hits),[]);
    await peer.waitForFunction(({x,y})=>{
      const p=[...expedition.world().coop.mates.values()][0].avatar;
      return Math.hypot(p.x-x,p.y-y)<10;
    },end,{timeout:10000});
    assert.deepEqual(await peer.evaluate(read),before);
    console.log("Independent dodge and synchronized movement",shift);
  }
  await host.evaluate(id=>{
    const t=window.expedition,w=t.world(),p=w.player;
    const b=w.spawnBoss(id,p.x+360,p.y);
    t.brain=w.bossBrains.get(b);w.bossBrains.delete(b);b.speedMult=0;
    w.nextBoss=w.script.bosses.length;
  },mvp);
  for(const page of players)await page.waitForFunction(id=>{
    const {gmHunt:h,player:p}=expedition.world(),b=h?.target;
    return b?.def.id===id&&Math.hypot(p.x-b.x,p.y-b.y)<=h.stop+6;
  },mvp,{timeout:12000});
  console.log("Both pursued Dark Lord");
  // The host broadcasts just the cast. Each client constructs and reacts
  // to its own set of six warnings, including the one aimed at the mate.
  for(const page of players)await page.evaluate(()=>{
    const t=expedition,w=t.world(),dodge=w.gmHunt.dodge,register=dodge.warn;
    t.warnings=0;
    dodge.warn=function(...args){
      if(args[0].purple&&args[1]>w.time)t.warnings++;
      return register.apply(this,args);
    };
  });
  await host.evaluate(()=>expedition.cast("Juicio oscuro"));
  await Promise.all(players.map(page=>page.waitForFunction(()=>{
    const t=expedition;
    return t.warnings===6&&!t.world().gmHunt.dodge.pending.some(z=>z.purple);
  },null,{timeout:15000})));
  for(const page of players){
    assert.deepEqual(await page.evaluate(()=>expedition.checkAuto()),[true,false,false,true]);
    console.log("Dark Lord cast",await page.evaluate(()=>({warnings:expedition.warnings,hits:expedition.hits.length})));
  }
  await mate.evaluate(()=>expedition.world().keys.add("a"));
  await mate.waitForFunction(()=>!expedition.world().gmHunt.active);
  assert.equal(await host.evaluate(()=>expedition.world().gmHunt.active),true);
  await mate.evaluate(()=>expedition.world().keys.clear());
  await mate.waitForFunction(()=>expedition.world().gmHunt.active);
  console.log("Party manual takeover and resume passed");
}

async function checkPartyMods(host,mate,mvp){
  const pages=[host,mate];
  const states=await Promise.all(pages.map(page=>page.evaluate(()=>expedition.modChecks())));
  console.log("GM party combat",states);
  const dual=states.find(s=>s.dual),single=states.find(s=>!s.dual);
  assert.ok(dual&&single&&dual.left>0&&Math.abs(dual.atk-single.atk-dual.left)<.001);
  for(const [i,page] of pages.entries()){
    await page.keyboard.press("F8");
    const panel=page.locator("#trainer-settings");
    await panel.locator('[data-view="party"]').click();
    const label=await panel.locator(".scope-readout").innerText();
    assert.equal(label,states[i].status);
    assert.ok(label.includes(i?"隊員":"主機"));
    assert.equal(label.includes("追加攻擊生效"),states[i].dual);
    await panel.locator("[name=pickup]").selectOption("0");
    await page.keyboard.press("F8");
  }
  await host.evaluate(id=>{
    const t=expedition,w=t.world(),p=w.player;
    const b=w.spawnBoss(id,p.x+45,p.y);
    t.brain=w.bossBrains.get(b);w.bossBrains.delete(b);b.speedMult=0;
    w.nextBoss=w.script.bosses.length;
  },mvp);
  for(const page of pages)await page.waitForFunction(id=>{
    const b=expedition.boss(),w=expedition.world(),p=w.player;
    return b?.def.id===id&&Math.hypot(p.x-b.x,p.y-b.y)<=w.gmHunt.stop+6;
  },mvp,{timeout:15000});
  for(const [i,page] of pages.entries()){
    for(const spell of [false,true]){
      const hp=await host.evaluate(()=>expedition.boss().hp);
      await page.evaluate(spell=>{
        const w=expedition.world(),t=expedition;
        if(spell)w.addWeapon("magnum");
        t.record=[];
        const log=w.logDamage;
        w.logDamage=function(id,part,d,...rest){t.record.push([id,part,d]);return log.call(this,id,part,d,...rest)};
        const a=w.weapons.find(z=>z.id===(spell?"magnum":w.basicAttack));
        w.rebuildGrid();a.timer=0;w.updateRunWeapons(.016);a.timer=99999;
        t.restoreLog=()=>{w.logDamage=log};
      },spell);
      await page.waitForFunction(count=>expedition.record.length>=count,states[i].dual?2:1,{timeout:6000});
      const rows=await page.evaluate(()=>{expedition.restoreLog();return expedition.record});
      assert.equal(rows.length,states[i].dual?2:1);
      assert.equal(rows.some(r=>r[1]==="副手"),states[i].dual&&spell);
      if(spell&&states[i].dual)assert.equal(rows[0][2],rows[1][2]);
      const damage=rows.reduce((a,b)=>a+b[2],0);
      await host.waitForFunction(after=>expedition.boss().hp<=after,hp-damage,{timeout:5000});
      assert.equal(await host.evaluate(()=>expedition.boss().hp),hp-damage);
      console.log(i?"member":"host",rows);
    }
  }
  const card=await host.evaluate(()=>expedition.prepareSettlement());
  assert.ok(card);
  assert.equal(await mate.evaluate(()=>expedition.prepareSettlement()),card);
  // Room currency and level EXP are authoritative on the battle host.
  const econ=await host.evaluate(()=>{
    const w=expedition.world(),gold=w.zeny,exp=w.exp;
    const multiplier=w.coop.expMult(w.stats.expMult);
    w.collect({kind:"zeny",value:3});w.gainExp(1);
    return [gold,exp,multiplier,w.zeny,w.exp];
  });
  assert.equal(econ[3],econ[0]+60);
  assert.ok(Math.abs(econ[4]-econ[1]-2*econ[2])<.001);
  await mate.waitForFunction(([gold,exp])=>{
    const w=expedition.world();return w.zeny===gold&&Math.abs(w.exp-exp)<.06;
  },econ.slice(3));
  // Only a real loot receipt may add the party card. Verify no extra copy
  // on the host and no stalled reveal on either side.
  await host.evaluate(card=>{
    const w=expedition.world();
    w.dropPickup("card",w.player.x+560,w.player.y,0,card,4);
    w.dropPickup("loot",w.player.x+560,w.player.y,0,1105,0);
  },card);
  for(const page of pages) {
    await page.waitForFunction(card=>{
      const w=expedition.world();return w.runCards.includes(card)&&w.runLoot.length>0;
    },card,{timeout:12000});
    assert.deepEqual(await page.evaluate(card=>{
      const w=expedition.world();return [w.state,w.runCards.filter(v=>v===card).length];
    },card),["playing",20]);
    await page.evaluate(async()=>{
      const w=expedition.world();
      const start=w.time;
      Object.defineProperty(document,"hidden",{configurable:true,value:true});
      try{
        document.dispatchEvent(new Event("visibilitychange"));
        for(let i=0;i<90&&w.time<start+.3;i++)await new Promise(resolve=>setTimeout(resolve,40));
        if(w.time<start+.3||!w.coop.started||w.coop.over)throw Error("party background timer");
      }finally{
        delete document.hidden;document.dispatchEvent(new Event("visibilitychange"));
      }
    });
  }
  await host.evaluate(()=>{
    const w=expedition.world();
    w.gainExp(Math.ceil(w.expNext/w.coop.expMult(w.stats.expMult)));
  });
  for(const page of pages)await page.waitForFunction(()=>{
    const w=expedition.world();return w.level>1&&w.state==="playing"&&!w.pendingLevelUps&&w.slots.length>=2;
  },null,{timeout:14000});
  if(testMod)for(const page of pages)await page.evaluate(()=>{
    const w=expedition.world(),skill=w.runItems.skillDeity()?.item;
    if(!skill||!w.slots.includes(skill)||skill===w.basicAttack||w.runItems.deityLevel(skill)!==Math.ceil(w.level/10))
      throw Error("local co-op deity "+JSON.stringify([skill,w.slots,w.level]));
  });
  console.log("Shared EXP, money, loot, background and auto-pick passed");
  await host.evaluate(()=>expedition.strike());
  for(const page of pages){
    await page.locator("#gameover:not(.hidden)").waitFor({timeout:90000});
    const result=await page.evaluate(card=>({sale:expedition.settlement,held:expedition.saved().cards[card]}),card);
    console.log("Party settlement",result);
    assert.equal(result.held,20);
    assert.ok(result.sale.gm&&result.sale.base>0&&result.sale.job>0&&result.sale.result.sale.cards>=20);
    assert.equal(result.sale.result.exp,Math.round(result.sale.base*1000));
    assert.equal(result.sale.result.jobExp,Math.round(result.sale.job*20));
  }
}

async function expedition(players,stage,map,mvp){
  const [leader]=players;
  const hall=stage==="gl_knt01",prison=stage==="gl_prison1",sphinx=stage==="in_sphinx5",turtle=stage==="tur_dun01",ice=stage==="ice_dun03";
  if(hall)for(const p of players)
    assert.deepEqual(await p.evaluate(()=>window.expedition.hallGates()),[false,false,true]);
  await open(leader);
  await action(leader,"trip").click();
  await (await card(leader,stage)).click();
  assert.equal(await leader.locator("#stg-story").isVisible(),false);
  await leader.locator("#stg-go").click();
  assert.equal(await leader.locator('#npc-dialog [data-t3="bossUp"][data-active="1"]').count(),1);
  assert.equal(await leader.locator("#npc-dialog .diff input").count(),0);
  const pace=1;
  assert.deepEqual(await leader.locator("#npc-dialog [data-speed]").allTextContents(),["x1"]);
  // Inspect the same task as the click, before the socket can confirm the new trip.
  const pending=await leader.locator("#npc-options button.primary").evaluate(button=>{
    button.click();
    return {
      summary:document.querySelector(".party-trip-text").textContent,
      footer:document.querySelector(".pw-trip").textContent,
      blocked:["trip","start"].every(key=>document.querySelector(`[data-party-action="${key}"]`).disabled),
    };
  });
  assert.ok(pending.summary.includes("x"+pace),pending.summary);
  assert.ok(pending.footer.includes("確認中")&&pending.footer.includes(pace+"×"),pending.footer);
  assert.equal(pending.blocked,true);
  for(const p of players){
    await open(p);
    await p.locator(".party-trip-text").filter({hasText:ice?"冰之洞窟":turtle?"烏龜島":sphinx?"人面獅身像 地下 5 樓":prison?"古城監獄 2 樓":hall?"古城騎士團 1 樓":stage==="glast_heim"?"古城":"吉芬地下密穴"}).waitFor();
    await p.locator(".pw-trip").filter({hasText:`目的地：${pace}×`}).waitFor();
    assert.ok((await p.locator(".party-trip-text").textContent()).includes("x"+pace));
    if(p!==leader)await action(p,"ready").click();
  }
  await action(leader,"start").click();
  for(const p of players){
    await p.waitForFunction(id=>{const w=window.expedition.world();return w?.coop?.started&&w.stageId===id;},stage,{timeout:90000});
    const result=await p.evaluate(async testModFlag=>{
      const t=window.expedition,w=t.world();
      await w.world3d.whenReady();
      if(!testModFlag)w.autoPick=w.autoChest=true;
      t.spawn=(w.stageId==="gl_knt01"?t.spawnHall:w.spawn).bind(w);w.spawn=()=>{};
      for(const weapon of w.weapons)weapon.timer=99999;
      t.hits=[];
      if(!testModFlag)w.hurtPlayer=(amount,enemy,share,magic)=>{if(enemy?.def.boss)t.hits.push({amount,share,magic});};
      return [w.map.name,!!w.glastStory,!!w.isStory,w.charExp.jobCap,w.t3Boss,w.difficulty.pace];
    },testMod);
    assert.deepEqual(result,[map,false,false,100,true,pace]);
    assert.equal(await p.locator("#speed-btn").isVisible(),false);
    assert.equal(await p.locator("#speed-label").textContent(),"x"+pace);
    assert.equal(await p.locator('[data-battle-control="speed"]').count(),0);
    if(testMod){
      assert.equal(await p.locator("#battle-controls").isVisible(),false);
      assert.equal(await p.locator("#battle-controls > *, .battle-menu").count(),0);
      assert.equal(await p.locator("#hud.gm-battle-hud:not(.has-battle-controls)").count(),1);
    }
    const elapsed=await p.evaluate(()=>window.expedition.slowFrame());
    assert.ok(Math.abs(elapsed-pace/12)<1e-6,JSON.stringify({stage,pace,elapsed}));
  }
  const [host,mate]=await leader.evaluate(()=>window.expedition.world().coop.isHost)?players:[...players].reverse();
  console.log(stage,"both clients entered",map);
  if(testMod)return checkPartyMods(host,mate,mvp);
  if(testHunt)return checkAutoHunt(host,mate,mvp);
  if(hall)await checkHallWaves(host,mate);
  const stats=await host.evaluate(id=>{
    const t=window.expedition,w=t.world(),boss=w.spawnBoss(id,w.player.x,w.player.y);
    t.brain=w.bossBrains.get(boss);w.bossBrains.delete(boss);
    boss.speedMult=0;
    w.nextBoss=w.script.bosses.length;
    return [boss.maxHp,boss.damage,boss.def.level];
  },mvp);
  await mate.waitForFunction(id=>window.expedition.boss()?.def.id===id,mvp);
  assert.deepEqual(await mate.evaluate(()=>{const b=window.expedition.boss();return [b.maxHp,b.damage,b.def.level];}),stats);
  if(stage==="glast_heim"){
    await host.evaluate(()=>window.expedition.cast("Silencio de área"));
    await mate.waitForFunction(()=>window.expedition.world().buffValue("silence")>0);
    await host.evaluate(()=>window.expedition.cast("Juicio oscuro"));
  }else{
    if(ice){
      assert.equal(stats[2],95);
      // The first arm of the snowflake points at the target, so the closest hero is always hit by magic.
      await host.evaluate(()=>window.expedition.cast("Copo de nieve"));
      await mate.waitForFunction(()=>window.expedition.hits.some(h=>h.magic&&!h.share));
    }else if(turtle){
      assert.equal(stats[2],90);
      // The first charge runs at the target, and both clients see where the shell stops.
      await host.evaluate(()=>window.expedition.cast("Caparazón giratorio"));
      await mate.waitForFunction(()=>window.expedition.hits.some(h=>!h.magic&&!h.share));
    }else if(sphinx){
      assert.equal(stats[2],84);
      // The first ray points at the target, so the closest hero is always hit by magic.
      await host.evaluate(()=>window.expedition.cast("Rayos del sol"));
      await mate.waitForFunction(()=>window.expedition.hits.some(h=>h.magic&&!h.share));
    }else if(hall||prison){
      assert.equal(stats[2],prison?76:72);
      await host.evaluate(name=>window.expedition.cast(name),prison?"Latigazo":"Meteoros oscuros");
      await mate.waitForFunction(magic=>window.expedition.hits.some(h=>!!h.magic===magic&&!h.share),hall);
    }else{
      await host.evaluate(()=>window.expedition.cast("Furia"));
      await mate.waitForFunction(()=>window.expedition.boss().frenzyUntil>0);
    }
    await mate.evaluate(()=>window.expedition.strike());
    for(const p of players){
      await p.waitForFunction(()=>window.expedition.boss()?.tierFury);
      const phase=await p.evaluate(()=>{const t=window.expedition,b=t.boss();return [b.hp,b.damage,t.rate(b)];});
      assert.deepEqual(phase,[Math.floor(stats[0]/2),stats[1]*2,hall||prison||sphinx||turtle||ice?2:4]);
    }
    await host.waitForFunction(()=>window.expedition.boss().furyUntil<=window.expedition.world().time);
    if(prison){
      // The boss blinks away and both clients agree on where it reappears.
      const place=p=>p.evaluate(()=>{const b=window.expedition.boss();return [b.x,b.y];});
      const before=await place(host);
      await host.evaluate(()=>window.expedition.cast("Salto instantáneo"));
      await host.waitForFunction(([x,y])=>{const b=window.expedition.boss();return Math.hypot(b.x-x,b.y-y)>40;},before);
      const after=await place(host);
      await mate.waitForFunction(([x,y])=>{const b=window.expedition.boss();return Math.hypot(b.x-x,b.y-y)<12&&b.sprite.alpha===1;},after);
      // Chains meet at the boss, so standing on it is always a hit.
      const spot=await mate.evaluate(()=>{window.expedition.hits=[];const {x,y}=window.expedition.world().player;return [x,y];});
      await host.evaluate(([x,y])=>Object.assign(window.expedition.boss(),{x,y}),spot);
      await mate.waitForFunction(([x,y])=>{const b=window.expedition.boss();return Math.hypot(b.x-x,b.y-y)<12;},spot);
    }
    // One of the random safe circles may cover the target, so Absolute Zero gets a few tries.
    for(let i=0;ice&&i<5;i++){
      await host.evaluate(()=>window.expedition.cast("Cero absoluto"));
      if(await mate.waitForFunction(()=>window.expedition.hits.some(h=>!h.share&&!h.magic),null,{timeout:6000}).then(()=>true,()=>false))break;
    }
    if(!ice)await host.evaluate(name=>window.expedition.cast(name),turtle?"Romper arma":sphinx?"Eclipse del desierto":prison?"Danza de cadenas":hall?"Lanzas cruzadas":"Cruz espectral");
  }
  // Zealotus's chains, the Turtle General's Weapon Break and Ktullanux's Absolute Zero deal ordinary physical damage; the other challenge skills take a share of max HP.
  await mate.waitForFunction(mode=>window.expedition.hits.some(hit=>mode.own?!hit.share&&!!hit.magic===mode.magic:hit.share),{own:prison||turtle||ice,magic:false});
  if(stage==="geffen_dungeon")await host.evaluate(()=>{
    // The last pickup travels over the real room socket before the host sends
    // "over". Its echo cannot arrive until after this simulation tick returns.
    const w=window.expedition.world(),update=w.updatePickups;
    w.updatePickups=function(dt){
      if(this.closeAt>=0&&this.time>=this.closeAt){
        this.updatePickups=update;
        this.dropPickup("card",this.player.x,this.player.y-20,0,4204,4);
      }
      return update.call(this,dt);
    };
  });
  await host.evaluate(()=>window.expedition.strike());
  for(const p of players)await p.waitForFunction(id=>window.expedition.world().mvpsKilled.includes(id),mvp);
  for(const p of players)await p.waitForFunction(()=>window.expedition.world().lootUntil>=0);
  // These MVPs roll two jewels. Chivalry also defeated two minibosses.
  const jewels=await host.evaluate(()=>window.expedition.world().runJewels);
  assert.equal(jewels.length,hall?4:2);
  assert.deepEqual(await mate.evaluate(()=>window.expedition.world().runJewels),jewels);
  let sharedGear;
  for(const p of players){
    // The shared loot window advances in simulation time on both clients.
    await p.locator("#gameover:not(.hidden)").waitFor({timeout:90000});
    assert.equal(await p.locator("#picker").isVisible(),false,"a pending choice cannot cover the results");
    assert.ok(await p.evaluate(id=>window.expedition.saved().mvpsDefeated.includes(id),mvp));
    if(stage==="geffen_dungeon"){
      const role=p===host?"host":"mate";
      assert.equal(await p.locator('#go-stats [data-go-card][alt="狂暴小惡魔卡片"]').count(),1,role+" summary");
      assert.equal(await p.evaluate(()=>window.expedition.saved().cards[4204]),1,role+" inventory");
    }
    if(hall){
      const rewards=await p.evaluate(()=>{
        const t=window.expedition,c=t.saved();
        const items=c.inventory.filter(i=>["raydric_archer","dark_illusion"].includes(i.src));
        return {clear:c.stagesCleared.includes("gl_knt01"),alice:!!t.pets().alice,
          card:c.cards[4187],gear:items.map(i=>[i.src,i.itemId,i.tier,i.ilvl,i.quality])};
      });
      assert.ok(rewards.clear&&rewards.alice);
      assert.equal(rewards.card,1);
      assert.deepEqual(rewards.gear.filter(i=>i[0]==="raydric_archer").map(i=>i[1]).sort(),[2515,2678]);
      const bossLoot=rewards.gear.filter(i=>i[0]==="dark_illusion");
      assert.equal(bossLoot.length,2);
      assert.ok(bossLoot.every(i=>[1477,1189,2114,2615].includes(i[1])));
      assert.ok(rewards.gear.every(i=>i[2]===4&&i[3]===72));
      if(sharedGear)assert.deepEqual(rewards.gear,sharedGear,"both inventories receive the same equipment rolls");
      sharedGear=rewards.gear;
    }
    if(prison||sphinx||turtle||ice)
      assert.ok(await p.evaluate(id=>window.expedition.saved().stagesCleared.includes(id),stage));
    if(stage===await p.evaluate(()=>window.expedition.lastExpedition())){
      // Clearing the last expedition shows the "to be continued" notice.
      await p.locator("#npc-dialog").filter({hasText:"待續"}).waitFor();
      await p.locator("#npc-options button").first().click();
    }
    assert.equal(await p.locator("#npc-dialog").isVisible(),false,"results are ready to dismiss");
    await p.locator("#btn-restart").click();
    await townReady(p);
  }
  console.log(stage,"shared boss, challenge skill and saved MVP credit passed");
}

try{
  const chrome=process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),args:["--enable-unsafe-swiftshader","--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets","--disable-background-timer-throttling","--disable-renderer-backgrounding","--disable-backgrounding-occluded-windows"]});
  const leader=await player("遠征隊長"),mate=await player("遠征隊員");
  if(testMod){
    for(const page of [leader,mate]){
      assert.equal(await page.evaluate(()=>expedition.inspectProfile()),null);
      await page.locator(".town-player-name[data-peer-id]").first().click();
      const inspect=page.locator('[data-town-party="inspect"]');
      assert.equal(await inspect.textContent(),"請勿觀看");
      await inspect.click();
      await page.getByText(/請勿觀看，對方已關閉角色資料查看/).first().waitFor();
      assert.equal(await page.locator("#inspect").isVisible(),false);
    }
    console.log("Both GM profiles private at the South Gate");
  }
  await open(leader);await action(leader,"create").click();
  await action(leader,"confirm").click();
  const code=await leader.locator("#party-current-code").inputValue();
  await open(mate);await mate.locator(".party-more summary").click();
  await mate.locator("#party-room-code").fill(code);await action(mate,"join").click();
  await mate.locator(".party-members").waitFor();
  await expedition([leader,mate],"glast_heim","gl_chyard","dark_lord");
  if(!testHunt){
    await expedition([leader,mate],"geffen_dungeon","gef_dun01","doppelganger");
    await expedition([leader,mate],"gl_knt01","gl_knt01","dark_illusion");
    await expedition([leader,mate],"gl_prison1","gl_prison1","zealotus");
    await expedition([leader,mate],"in_sphinx5","in_sphinx5","pharaoh");
    await expedition([leader,mate],"tur_dun01","tur_dun01","turtle_general");
    await expedition([leader,mate],"ice_dun03","ice_dun03","ktullanux");
  }
  assert.deepEqual(errors,[]);
}finally{
  server.kill();
  await Promise.allSettled([browser?.close(),battle.close(),bus.close()]);
}
