// Run the hunt through the real input, collision, weapon and replay gates.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const root=new URL("../",import.meta.url);
const game=new URL("ro-survivors-frontend-2026-12-02/",root);
const entry=(await readFile(new URL("index.html",game),"utf8")).match(/build\/main-[\w-]+\.js/)[0];
const source=await readFile(new URL(entry,game),"utf8");
const server=spawn(process.platform==="win32"?"python":"python3",["serve_local.py","--no-browser","--port","0"],{cwd:root});
let browser;
try {
  const url=await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error("Server startup timeout")),15000);
    server.stdout.on("data",chunk=>{
      const match=chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+\//);
      if(match){clearTimeout(timeout);resolve(match[0])}
    });
    server.once("error",reject);
  });
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:["--enable-unsafe-swiftshader"]});
  const page=await browser.newPage({serviceWorkers:"block",locale:"zh-TW"});
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/"+entry,route=>route.fulfill({contentType:"text/javascript",body:source+`
    window.huntTest=async(mod)=>{
      Gt.hide(); Es.ticker.stop();
      const id="hunt-test",job="swordsman";
      io({...OI(job),id,name:"Hunt",job,slot:0,look:{gender:"m",hair:1,hairColor:0,cloth:0},
        record:II(),createdAt:Date.now(),level:50,jobLevel:50});
      const hero=st(id);
      hero.inventory.push({...Lh(1105),uid:"main"});
      hero.equipped={weapon:"main"};io(hero);
      await Zi(st(id),undefined,{...An},"prontera");
      const run=W;
      await run.world3d.whenReady();
      Es.ticker.stop();run.state="playing";run.time=3;
      const check=(ok,msg)=>{if(!ok)throw Error(msg)};
      check(trainerCanHunt(run)===mod,"Mode activation "+[mod,run.state,!!run.camFocus,run.serverDrops,run.loadout.missingWeapon]);
      run.openingDue=false;run.spawnHold=true;run.enemies=[];
      const p=run.player;
      const origin={x:p.x,y:p.y};
      const step=(n=1)=>{for(let i=0;i<n;i++)run.tick(1/60)};
      const badge=document.getElementById("gm-ai-auto");
      const expectBadge=(on,context)=>{
        yt.update();
        check(!badge.hidden===on && !!badge.getClientRects().length===on,"AI Auto "+context);
      };
      check(badge.getAttribute("aria-label")==="AI Auto","Hunt indicator missing");
      if(mod) check(getComputedStyle(badge).pointerEvents==="none","Hunt indicator blocks movement");
      expectBadge(false,"before first tick");
      const distance=enemy=>Math.hypot(p.x-enemy.x,p.y-enemy.y);
      const spawn=(x,y)=>{
        const enemy=run.spawnEnemy("poring",1,false,{x,y});
        enemy.hp=enemy.maxHp=1e10;
        enemy.busyUntil=1e6;
        return enemy;
      };
      const originalWalk=run.walk;
      run.walk=null;
      const small=spawn(p.x-270,p.y),boss=spawn(p.x+650,p.y);
      boss.def={...boss.def,boss:"mvp"};
      run.rebuildGrid();
      step(12);expectBadge(mod,"pursuit");
      if(!mod){
        check(distance(origin)===0&&!run.gmHunt,"Moved without MOD");
        return "ordinary run unchanged";
      }
      check(p.x>origin.x&&run.gmHunt.target===boss,"Did not prioritize MVP");
      const excluded=[{coop:{}},{standaloneParty:{}},{script:{worldRun:true}},{wbRun:{}},
        {guildWar:{}},{script:{guildWar:true}},{modScene:{}},{script:{modScene:true}},{pvp:true},{serverDrops:true},{isStory:true},
        {glastStory:{}},{replayMoves:[0,0],trainerTowerRestore:true},{isSkillTest:true},
        {raid:{remote:true}},{raid:{replica:true}},{state:"paused"}];
      for(const flags of excluded)check(!trainerCanHunt({...run,...flags}),"Excluded "+JSON.stringify(flags));
      const ranges={};
      for(const id of Object.keys(we).filter(key=>bn(key)&&we[key].create)){
        const hunt=new GmHunt();
        const basic=we[id].create();
        hunt.step(Object.assign(Object.create(run),{walk:null,basicAttack:id,weapons:[basic]}),false);
        ranges[id]=Math.round(hunt.stop);
        check(hunt.stop>0&&hunt.stop<650,"Invalid range for "+id);
      }
      check(ranges.atk_bow>ranges.atk_sword&&ranges.atk_lance>ranges.atk_dagger,"Weapon range");
      const keyStart=p.x;
      run.keys.add("a");step(8);run.keys.clear();expectBadge(false,"WASD");
      check(p.x<keyStart&&!run.gmHunt.target,"WASD takeover failed");
      const left=p.x;step(60);expectBadge(false,"manual delay");
      check(p.x===left,"Moved too soon after key release");
      step(40);expectBadge(true,"after keyboard release"); check(p.x>left,"Hunt did not resume");
      run.touchMove.x=-1;step(2);run.touchMove.x=0;expectBadge(false,"touch");
      check(!run.gmHunt.target,"Touch takeover failed");
      const clicked={x:p.x-110,y:p.y};
      run.moveTo(clicked.x,clicked.y);
      step(45);expectBadge(false,"manual path");
      check(distance(clicked)<7&&!run.gmHunt.target,"Manual path interrupted");
      const before=p.x;
      step(100);expectBadge(true,"after click");
      check(p.x>before,"Did not resume after click");
      for(let i=0;i<400&&boss.hp===boss.maxHp;i++)step();
      check(boss.hp<boss.maxHp,"Did not reach and hit boss");
      step(25);const stop={x:p.x,y:p.y};step(20);
      check(distance(stop)<1&&distance(boss)>25,"Ran through attack radius "+JSON.stringify([distance(stop),distance(boss),run.gmHunt.stop,boss.x,p.x,boss.hp]));
      expectBadge(true,"in attack range");
      run.state="paused";expectBadge(false,"paused");
      run.state="playing";expectBadge(true,"resumed");
      boss.hiddenUntil=run.time+2;step(2);
      check(run.gmHunt.target===small,"Hidden MVP still targeted");
      boss.hiddenUntil=0;step(16);
      check(run.gmHunt.target===boss,"Did not reacquire boss");
      boss.setState("dead");step(2);
      check(run.gmHunt.target===small,"No retarget after kill");
      const party={coop:{started:true},standaloneParty:{room:{mode:"expedition"}}};
      for(const replica of [false,true]){
        const coopRun={...run,...party,coop:{...party.coop,replica}};
        check(trainerCanHunt(coopRun)&&!trainerSolo(coopRun)&&!trainerLocalWeapons(coopRun),"Party eligibility "+replica);
        for(const flags of [{coop:{started:true,over:true}},{coop:{started:false}},{guildWar:{}},{pvp:true},
            {standaloneParty:{room:{mode:"pvp"}}},{script:{guildWar:true}},{replayMoves:[1,0]}])
          check(!trainerCanHunt({...coopRun,...flags}),"Excluded party "+JSON.stringify(flags));
      }
      // Check the hit callback itself, even when solo defence would mask lost HP.
      run.enemies=[];run.rebuildGrid();run.gmHunt.reset();
      const attacker={def:{},tierFury:0,damage:42};
      const pos=()=>({x:p.x,y:p.y});
      let hits=0,done=0;
      const cast=shape=>ke(run,attacker,{...shape,fixedWarning:true},900,()=>hits++,()=>done++);
      for(const kind of ["circle","cone","cross","ring"]){
        const center=pos();
        if(kind==="circle")cast({kind,...center,r:55});
        if(kind==="cone")cast({kind,x:p.x-75,y:p.y,r:238,ang:0,half:.55});
        if(kind==="cross"){
          cast({kind:"line",x:p.x-165,y:p.y,len:330,w:54,ang:0});
          cast({kind:"line",x:p.x,y:p.y-165,len:330,w:54,ang:Math.PI/2});
        }
        if(kind==="ring")cast({kind,...center,r:220,r0:70});
        step(58);
        check(hits===0&&(kind==="ring"?distance(center)<1:distance(center)>35),
          "Failed warning "+kind+" "+[hits,distance(center)]);
      }
      check(done===5,"Missing warning callbacks "+done);
      const ground=pos();
      run.groundWarning(p.x,p.y,49,.7,attacker,()=>{if(distance(ground)<49)hits++;done++});
      step(48);
      check(done===6&&!hits&&distance(ground)>49,"Ground warning");
      const arrow=pos(),hurt=run.hurtPlayer;
      run.hurtPlayer=()=>hits++;
      run.enemyArrow({...attacker,x:p.x-135,y:p.y},p.x,p.y,340,390);
      check(run.gmHunt.dodge.pending.some(z=>z.fx),"Missing projectile");
      step(75);
      run.hurtPlayer=hurt;
      check(!hits&&Math.abs(arrow.y-p.y)>25,"Arrow "+[hits,p.x-arrow.x,p.y-arrow.y]);
      const after=pos(),friendly=run.zoneDecal("circle");
      friendly.x=p.x;friendly.y=p.y;friendly.w=friendly.h=180;
      cast({kind:"circle",...after,r:56});attacker.tierFury++;
      step(60);friendly.dispose();
      check(distance(after)<1&&done===6,"Dodged a neutral marker or cancelled cast");
      ke(run,attacker,{kind:"circle",...after,r:70,fixedWarning:true},2700,()=>hits++,()=>done++);
      run.keys.add("a");step(4);run.keys.clear();expectBadge(false,"manual in hazard");
      const held=pos();step(82);
      check(held.x<after.x&&distance(held)<1,"Dodge overrode manual input");
      step(85);
      check(done===7&&!hits&&distance(after)>80,"Did not resume dodge");
      // The nearest live monster wins when no boss remains. A blocked
      // target is skipped, and a returning boss can interrupt the pursuit.
      const hunt=new GmHunt(),near={x:p.x+250,y:p.y,hp:1},far={x:p.x-600,y:p.y,hp:1};
      const mini={...far,def:{boss:"mini"}},major={...far,x:p.x+800,def:{boss:"mvp"}};
      const sim=Object.assign(Object.create(run),{walk:null,enemies:[{...near,trap:true,x:p.x},far,near]});
      hunt.step(sim,false);
      check(hunt.target===near,"Did not choose nearest");
      sim.enemies.push(mini);sim.time+=.25;hunt.step(sim,false);
      check(hunt.target===mini,"Did not switch to mini-boss");
      sim.enemies.push(major);sim.time+=.25;hunt.step(sim,false);
      check(hunt.target===major,"Did not switch to MVP");
      sim.time+=.8;hunt.step(sim,false);hunt.step(sim,false);
      check(hunt.target===mini,"Stuck on unreachable target");
      // Use the real dungeon pathfinder on a grid split by a wall with one gap.
      const width=48,height=36,mask=new Uint8Array(width*height).fill(1);
      for(let j=0;j<26;j++)mask[j*width+24]=0;
      const walk=run.walk=new IT(width,height,mask);
      p.x=12.5*ta;p.y=12.5*ta;
      run.bounds={x0:0,y0:0,x1:(width-1)*ta,y1:(height-1)*ta};
      run.enemies=[];run.gmHunt.reset();
      step();expectBadge(true,"waiting for a target");
      const across=spawn(36.5*ta,12.5*ta);
      run.rebuildGrid();
      check(!walk.lineClear(p.x,p.y,across.x,across.y),"Missing wall");
      let crossed=false;
      for(let i=0;i<750&&across.hp===across.maxHp;i++){
        step();
        if(p.y>=26*ta)crossed=true;
        check(walk.walkable(p.x,p.y),"Walked through terrain");
      }
      check(crossed&&across.hp<across.maxHp,"Failed detour "+JSON.stringify([ta,p.x,p.y,across.x,across.y,run.gmHunt.index]));
      return {warnings:done,arrow:true,badge:true,manual:true,boss:true,walk:true,basics:Object.keys(ranges).length,excluded:excluded.length,stop:Math.round(run.gmHunt.stop),hadMap:!!originalWalk};
    };
  `}));
  for(const mod of [true,false]){
    await page.goto(url+(mod?"?trainer=1":""),{waitUntil:"domcontentloaded"});
    await page.locator("#sp-play:enabled").waitFor({state:"attached",timeout:90000});
    console.log("Dungeon hunt",await page.evaluate(value=>huntTest(value),mod));
    if(mod){
      const badge=page.locator("#gm-ai-auto");
      await page.emulateMedia({reducedMotion:"no-preference"});
      assert.equal(await badge.evaluate(el=>getComputedStyle(el).animationName),"gm-ai-breathe");
      await page.emulateMedia({reducedMotion:"reduce"});
      assert.equal(await badge.evaluate(el=>el.getAnimations({subtree:true}).length),0);
    }
  }
  assert.deepEqual(errors,[]);
}finally{await browser?.close();server.kill()}
