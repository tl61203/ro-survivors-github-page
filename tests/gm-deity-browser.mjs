// Exercise deity selection in real local battles with isolated profiles.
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
    window.deityAudit=async({mode,snap})=>{
      Es.ticker.stop();Gt.hide();
      const check=(ok,msg)=>{if(!ok)throw Error(mode+" "+msg)};
      const near=(x,y)=>Math.abs(x-y)<1e-8;
      const tower=mode.startsWith("tower"),plain=mode==="plain";
      const id="deity-test",job="knight";
      const hero={...OI(job),id,name:"Deity",slot:0,job,promotion:job,
        look:{gender:"m",hair:1,hairColor:0,cloth:0},record:II(),level:80,jobLevel:50,
        stagesCleared:Object.keys(pt),mvpsDefeated:[...Ps.map(p=>p.mvp.id),BIOLAB_PREREQUISITE],
        endless:{skills:mode==="towerBuff"?["provoke"]:["provoke","bash","magnum"]}};
      io(hero);
      const equipped=st(id);
      equipped.inventory.push({...Lh(1117),uid:"main"},{...Lh(1105),uid:"second"});
      equipped.equipped={weapon:"main",shield:"second"};io(equipped);
      await Zi(st(id),snap,{...An},tower?"endless":"prontera",null,1,null,null,null);
      const w=W;
      await w.world3d.whenReady();Es.ticker.stop();
      const deity=()=>w.runItems.skillDeity()?.item;
      const get=id=>w.weapons.find(a=>a.id===id);
      const match=(id,n=Math.ceil(w.level/10))=>{
        check(deity()===id&&w.runItems.deityLevel(id)===n,"binding "+JSON.stringify([deity(),id,n,w.runItems.skillDeity()]));
        check(w.weapons.filter(x=>w.runItems.deityMod(x)).length===1,"stacked deities");
      };
      const setLevel=n=>{w.level=n;w.recomputeStats()};
      const learn=id=>{
        w.state="levelup";w.pendingLevelUps=1;w.choose({id,isNew:true,rank:1,rarity:0,power:1});
        check(w.state==="playing"&&!w.pendingLevelUps,"draft stalled");
      };
      const mark=(id)=>{
        yt.update();
        const marks=[...document.querySelectorAll("#skillbar [data-gm-deity]")];
        check(marks.length===Number(!!id)&&marks[0]?.dataset.skill===id,"wrong deity badge: "+id);
        if(id)check(getComputedStyle(marks[0],"::before").backgroundImage.includes("svg"),"missing crest");
      };
      if(plain){
        check(!trainerLevelDeity(w),"GM leaked");
        if(!get("bash"))w.addWeapon("bash");
        setLevel(19);check(!w.needsSkillDeity()&&!deity(),"early unlock");
        setLevel(20);check(w.skillDeitySkills().includes(w.basicAttack)&&w.needsSkillDeity(),"original offer");
        w.chooseSkillDeity("bash");match("bash",1);mark();
        setLevel(29);match("bash",1);setLevel(30);match("bash",2);
        return {vanilla:true};
      }
      if(tower){
        check(w.trainerTowerDeity && !trainerLevelDeity(w),"wrong tower mode");
        const t=w.endless;
        check(t.offer?.kind==="deity","missing original offer");
        t.choose(0);
        if(mode==="towerBuff"){
          check(!deity()&&!w.towerDeityUp()&&t.offer?.kind!=="deity","tower chose support or stalled");
          return {supportOnly:true};
        }
        match("bash",1);w.towerDeityUp();match("bash",2);mark("bash");
      }else if(snap){
        match(mode==="legacy"?"bash":"magnum");
        mark(deity());
        check(!w.skillDeityPending&&w.state==="playing","stale deity prompt");
        if(mode==="resume"){
          check(w.trainerDeityUsage?.casts.length===snap.gmDeityCasts.length,"lost usage at restore");
          w.time+=1;trainerReviewDeity(w);match("magnum");
        }
        return {restored:deity(),level:w.level,rank:w.runItems.deityLevel(deity())};
      }else{
        check(w.level===1&&w.skillDeityOpen&&!w.needsSkillDeity()&&!deity(),"Lv1 waiting");
        w.chooseSkillDeity(w.basicAttack);check(!deity(),"took basic");
        learn("blessing");learn("provoke");
        check(!deity()&&!w.needsSkillDeity(),"took buff");mark();
        for(const flags of [{pvp:true},{serverDrops:true},{replayMoves:[]},{guildWar:{}},{isSkillTest:true},{serverLoot:true},{wbRun:{}}]){
          check(!trainerLevelDeity(Object.assign(Object.create(w),flags)),"leaked into "+Object.keys(flags));
        }
        const guide=Q9.render();
        check(guide.includes("最近 10 秒")&&guide.includes("每升 10 級")&&!guide.includes("Lv 20"),"stale wiki");
        // A late first attack catches up to the run, not the skill's own level.
        if(mode==="combat")setLevel(25);
        learn("bash");match("bash",mode==="combat"?3:1);
        for(const [level,rank] of [[1,1],[10,1],[11,2],[20,2],[21,3],[30,3],[31,4],[100,10],[101,11],[25,3]]){
          setLevel(level);match("bash",rank);
          check(runDeityRank(w)===rank&&near(w.runItems.deityMod(get("bash")).dmg,.2*rank),"wrong rank at "+level);
          check(df(w).includes('data-item="skill"')&&df(w).includes('class="lvl">+'+rank+'</span>')&&
            n4(w,"skill").includes("Lv "+rank+"<")&&o4(w,"bash").includes("Deity Lv "+rank+"<"),"wrong HUD at "+level);
        }
        learn("magnum");
        const upgrade=id=>{
          const u=get(id).rollUpgrade(w);check(u,"no upgrade");
          w.pendingLevelUps=1;w.state="levelup";w.choose({id,upgrade:u});
        };
        upgrade("bash");upgrade("bash");match("bash");
        check(w.skillLevel("bash")>w.skillLevel("magnum"),"need a higher-level rival");
      }
      check(trainerDualWield(w),"missing dual "+JSON.stringify([w.loadout.trainerOffhand,st(id).equipped]));
      const rank=tower?2:3;
      const bash=get("bash"),magnum=get("magnum");
      const items=w.runItems,slot=items.skillDeity(),values=slot.vals;
      mark("bash");
      if(mode==="badge"){
        magnum.up.area=aj("area");magnum.rank=34;
        w.state="playing";w.time=1;
        for(const x of w.weapons)x.timer=0;
        magnum.startCooldown(w);w.time=2.1;trainerReviewDeity(w);
        magnum.timer=magnum.cdTotal*.38;
        mark("magnum");
        const el=document.querySelector("#skillbar [data-gm-deity]");
        check(el.querySelector(".cap")?.textContent==="!"&&el.querySelector(".lvl").textContent==="34","cap + rank");
        const bar=document.querySelector("#skillbar").getBoundingClientRect();
        const items=document.querySelector("#runitems").getBoundingClientRect();
        check(items.bottom+6<=bar.top,"run items cover skill icons "+JSON.stringify([items,bar]));
        return {gap:bar.top-items.bottom};
      }
      const originalEl=document.querySelector('#skillbar [data-skill="bash"]');
      w.state="playing";w.walk=null;w.spawnHold=true;w.openingDue=false;
      w.stats.doubleChance=w.stats.critChance=w.stats.fireMirror=w.stats.burnCrit=0;
      w.stats.ext.towerTargets=w.stats.ext.towerProj=0;
      const enemy=w.spawnEnemy("poring",1,false,{x:w.player.x+30,y:w.player.y});
      enemy.hp=enemy.maxHp=1e12;w.rebuildGrid();
      const hits=[],log=w.logDamage;
      w.logDamage=function(id,part,d,...args){hits.push([id,part,d]);return log.call(this,id,part,d,...args)};
      if(mode==="flow" || mode==="control"){
        // Run normal cooldowns against two living targets. Alternate which
        // skill can find targets, without manipulating casts, timers or rank.
        const other=w.spawnEnemy("poring",1,false,{x:w.player.x+41,y:w.player.y+8});
        other.hp=other.maxHp=1e12;
        const gm=globalThis.roBattleTrainer;gm.autoHunt=false;
        if(mode==="control")w.trackDeityCast=()=>{};
        const casts=[],initial=[bash.casts,magnum.casts],trace=[],tallies=[];
        const trigger=w.onSkillCast;
        w.onSkillCast=function(a){
          if(a===bash||a===magnum)casts.push([w.time,a.id]);
          return trigger.call(this,a);
        };
        const step=1/60;
        for(let cycle=0;cycle<6;cycle++){
          const expected=cycle%2?"bash":"magnum";
          w.disabledSkills=new Set(["blessing","provoke",cycle%2?"magnum":"bash"]);
          for(let i=0;i<390;i++){
            enemy.x=w.player.x+30;enemy.y=w.player.y;
            other.x=w.player.x+36;other.y=w.player.y+8;
            w.tick(step);
          }
          check(w.state==="playing"&&!enemy.dead&&!other.dead,"battle stalled");
          if(mode==="flow"){
            match(expected);
            check(w.trainerDeityUsage.casts.length<=22&&w.trainerDeityUsage.casts.every(([,id])=>id==="bash"||id==="magnum"),"extra casts from an area, DoT or offhand");
          }
          trace.push(deity());tallies.push([bash.casts-initial[0],magnum.casts-initial[1]]);
        }
        const hands=hits.filter(row=>row[1]==="副手").length;
        check(hands>0&&bash.casts+magnum.casts===casts.length,"cast count "+JSON.stringify(tallies));
        const paused=w.time;
        w.state="paused";
        for(let i=0;i<120;i++)w.tick(step);
        check(paused===w.time&&deity()===trace.at(-1),"paused time drift");
        return {trace,tallies,casts:casts.map(([t,id])=>[Math.round(t*60),id]),hands};
      }
      const before=w.weapons.slice();
      const idle=()=>{for(const x of w.weapons)x.timer=100};
      idle();
      const cast=(skill,time)=>{
        const last=skill.casts,used=w.trainerDeityUsage?.casts.length??0;
        w.time=time;skill.timer=0;
        w.updateRunWeapons(1/60);
        check(skill.casts===last+1&&w.trainerDeityUsage?.casts.length===used+1,"cast "+skill.id+" "+JSON.stringify([time,skill.casts,last,w.trainerDeityUsage]));
      };
      const review=(time,winner)=>{
        const previous=w.weapons.map(a=>[a.timer,a.casts,a.cdTotal,a.echo,a.casting]);
        w.time=time;w.updateRunWeapons(1/60);match(winner,rank);
        mark(winner);
        check(document.querySelector('#skillbar [data-skill="bash"]')===originalEl,"rebuilt skillbar");
        check(items.skillDeity()===slot&&slot.vals===values&&before.every((a,i)=>a===w.weapons[i]),"recreated items or skills");
        for(const [i,x] of w.weapons.entries()){
          const [timer,n,cd,echo,casting]=previous[i];
          check(near(x.timer,timer-1/60)&&n===x.casts&&cd===x.cdTotal&&echo===x.echo&&casting===x.casting,"altered timer or cast "+x.id);
        }
        check(near(w.skillMod("bash").dmg,winner==="bash"?.2*rank:0)&&
              near(w.skillMod("magnum").dmg,winner==="magnum"?.15*rank:0),"old bonus carried over");
      };
      w.time=2;
      const start=w.trainerDeityUsage?.casts.length??0;
      for(const x of w.weapons)if(x!==bash&&x!==magnum)x.startCooldown(w);
      idle();check((w.trainerDeityUsage?.casts.length??0)===start,"non-attacks counted");
      cast(magnum,2.1);review(3.01,"magnum");
      if(tower){
        check(!items.slots.has("skill"),"duplicated tower slot");
        w.towerDeityUp();match("magnum",3);
        return {floorRank:w.towerDeityRank()};
      }
      const saved=JSON.parse(JSON.stringify(w.snapshot()));
      idle();cast(bash,3.2);review(4.01,"magnum"); // tied, even though Bash has higher skill level
      idle();cast(bash,4.2);review(5.01,"bash");
      idle();review(15.01,"bash");check(!w.trainerDeityUsage,"usage never expired");
      // Exercise both skills with alternating demand. Do not replace the
      // original damage routine or create another attack for the off hand.
      const previousDamage=w.damageEnemy,raw=[];
      w.damageEnemy=function(target,amount,options){
        if(target===enemy&&options.src==="bash"&&!options.final)raw.push(amount);
        return previousDamage.apply(this,arguments);
      };
      const counts=[],samples={};
      let changes=0,leader="bash";
      for(let i=0;i<120;i++){
        const now=16+i,skill=i%4<2?bash:magnum;
        idle();hits.length=0;raw.length=0;w.rebuildGrid();
        const hp=enemy.hp,dmg=bash.hitDamage(w);
        cast(skill,now+.2);
        if(skill===bash){
          const strike=hits.filter(h=>h[0]==="bash");
          check(strike.length===2&&strike[0][2]>0&&strike[0][2]===strike[1][2]&&strike[1][1]==="副手",
            "hit count "+JSON.stringify(strike));
          check(hp-enemy.hp===strike[0][2]*2,"wrong HP delta");
          check(near(raw[0],dmg),"wrong raw hit "+raw+" vs "+dmg);
          samples[leader]=raw[0];
        }
        counts.push(skill.id);if(counts.length>10)counts.shift();
        const n=counts.filter(id=>id==="bash").length;
        const next=2*n===counts.length?leader:2*n>counts.length?"bash":"magnum";
        if(next!==leader)changes++;
        review(now+1.01,next);leader=next;
        check(w.trainerDeityUsage.casts.length===counts.length,"window drift");
      }
      check(changes>=50&&samples.bash>samples.magnum,"missing damage shift "+JSON.stringify([changes,samples]));
      // A running burn keeps its own ticks and never votes for the source.
      w.ignite(enemy,150,"fire_wall",false,3);enemy.burnTick=.499;
      const used=w.trainerDeityUsage.casts.length;
      idle();hits.length=0;w.tick(1/60);
      const dot=hits.filter(([id])=>id==="fire_wall");
      check(dot.length===2&&dot[0][2]===dot[1][2]&&w.trainerDeityUsage.casts.length===used,"burn was a cast");
      // Large critical values must remain drawable in the digit-only atlas.
      w.numbers.length=0;
      const number=w.addNumber(3.27e21,enemy.x,enemy.y,100,16769126);
      check(number?.view.children.length>=22,"exponential number rendering");
      idle();w.time+=11;w.updateRunWeapons(.01);
      w.weapons=w.weapons.filter(x=>x!==magnum&&x!==bash);
      w.slots=w.slots.filter(id=>id!=="bash"&&id!=="magnum");w.recomputeStats();
      check(!deity()&&!w.needsSkillDeity(),"removed attack retained the deity");mark();
      return {saved,changes,samples,casts:counts.length};
    };
  `}));
  const audit=async(mode,snap)=>{
    await page.goto(url+(mode==="plain"?"":"?trainer=1"),{waitUntil:"domcontentloaded",timeout:60000});
    await page.locator("#sp-play:enabled").waitFor({state:"attached",timeout:90000});
    return page.evaluate(args=>window.deityAudit(args),{mode,snap});
  };
  const flow=await audit("flow"),control=await audit("control");
  assert.deepEqual(flow.casts,control.casts,"normal cast sequence or timing changed");
  console.log("Normal timers",flow.casts.length,flow.trace,flow.tallies.at(-1),flow.hands);
  const {saved,...report}=await audit("combat");
  console.log("Combat",report);
  for(const count of [3,25]){
    // Resume a normal snapshot and one made by the old one-rank-per-level build.
    const snapshot=structuredClone(saved);
    snapshot.runItems.find(([key])=>key==="skill")[1].vals=Array(count).fill(1);
    const result=await audit("resume",snapshot);
    assert.deepEqual(result,{restored:"magnum",level:25,rank:3});
    console.log("Resume from rank",count,result);
  }
  const legacy=structuredClone(saved);
  delete legacy.gmDeityCasts;
  legacy.skillDeityPending=1;
  Object.assign(legacy.runItems.find(([key])=>key==="skill")[1],{item:"blessing",vals:[1]});
  for(const mode of ["legacy","tower","towerBuff","plain"])
    console.log(mode,await audit(mode,mode==="legacy"?legacy:undefined));
  await page.setViewportSize({width:390,height:844});
  console.log("Badge at 390px",await audit("badge"));
  assert.deepEqual(errors,[]);
  console.log("GM deity tests passed");
}finally{await browser?.close();server.kill()}
