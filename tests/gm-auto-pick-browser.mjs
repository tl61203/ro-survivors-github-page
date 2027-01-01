// Automatic skill acquisition with a disposable local GM profile.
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
    window.pickAudit=async()=>{
      Es.ticker.stop();Gt.hide();
      const check=(ok,label)=>{ if(!ok)throw Error(label); };
      const make=(job,advanced=false,gender="m")=>{
        const hero={...OI(job),id:"auto-test",name:"Cards",job,slot:0,
          look:{gender,hair:1,hairColor:0,cloth:0},createdAt:Date.now(),record:II(),level:80,jobLevel:70};
        if(_e(job).base)hero.promotion=job;
        if(advanced){hero.glastRescued=true;hero.advancedJob=glastAdvancement(hero).id;}
        hero.talents=trainerMaxTalents(hero);
        return hero;
      };
      const wizard=make("wizard",true);
      wizard.inventory.push({...Lh(1601),uid:"wand"});
      wizard.equipped={weapon:"wand"};
      io(wizard);
      await Zi(st(wizard.id),undefined,{...An},"prontera");
      const run=W;
      await run.world3d.whenReady();
      Es.ticker.stop();
      const actions=[];
      for(const key of ["focusCard","rerollDeck","banishCard"]){
        const apply=run[key];
        run[key]=function(...args){actions.push([this.slots.length,key,args[0]?.id]);return apply.apply(this,args)};
      }
      const attacks=["advanced_ganbantein","advanced_gravity","advanced_napalm_vulcan","advanced_magic_crasher","advanced_soul_drain"];
      const fresh=id=>({id,isNew:true,rank:1,rarity:0,power:1});
      const low=fresh("firebolt"),buff=fresh("advanced_magic_power");
      // A previously focused buff or lower job must not crowd out a new top-tier attack.
      const restricted=Object.assign(Object.create(run),{banished:new Set(attacks.slice(1)),focused:new Set([buff.id])});
      check(dE(restricted,[buff,low]).id===attacks[0]&&!actions.some(([,k])=>k==="focusCard"),"banished attack was selectable");
      actions.length=0;
      const ready=fresh(attacks[0]);
      check(dE(run,[buff,low,ready])===ready&&!actions.length,"redrew an attack already in hand");
      run.focused.add(buff.id);
      run.focused.add(low.id);
      for(let i=0;i<attacks.length;i++){
        const hand=[low,buff,fresh("storm_gust")];
        run.pendingLevelUps=1;run.state="levelup";
        run.events.onLevelUp(hand);
        await Promise.resolve();
        check(run.state==="playing"&&run.slots.length===i+1,"level-up stalled "+i);
        check(attacks.includes(run.slots[i])&&!actions.some(([,k])=>k==="focusCard"),"early focus or non-attack "+JSON.stringify([run.slots,actions]));
      }
      check(new Set(run.slots).size===5,"repeated an attack");
      const deity=run.runItems.skillDeity()?.item;
      check(deity&&deity===run.slots.find(trainerDeityAttack)&&run.runItems.deityLevel(deity)===Math.ceil(run.level/10),"auto deity draft");
      run.focused.clear();
      run.pendingLevelUps=1;run.openLevelUp();await Promise.resolve();
      check(actions[0]?.[1]==="rerollDeck"&&actions[0][0]===0,"did not search for the first attack");
      check(run.slots[5]===buff.id&&actions.find(([,k])=>k==="focusCard")?.[0]===5,"wrong focus timing");
      check(run.focused.size===1&&attacks.some(id=>run.focused.has(id)),"buff stole first focus "+JSON.stringify(actions));
      const upgrades=run.upgradeChoices().filter(c=>attacks.includes(c.id));
      const selected=dE(run,[low,...upgrades]);
      check(upgrades.includes(selected),"lower job beat a top upgrade");
      const before=run.skillLevel(selected.id);
      run.pendingLevelUps=1;run.choose(selected);
      check(run.skillLevel(selected.id)>before,"upgrade not applied");
      check(run.runItems.skillDeity()?.item===deity,"level or focus stole the deity without casting");
      const top=upgrades[0],support={...buff,isNew:false};
      const tower=Object.assign(Object.create(run),{endless:{},focused:new Set([low.id,buff.id])});
      const count=actions.length;
      check(dE(tower,[low,support,top])===top&&actions.length===count,"tower hand changed or wrong tier");
      check(dE(tower,[low,support])===support,"low damage trumped higher class in tower");
      for(const flags of [{coop:{}},{standaloneParty:{}},{pvp:true},{replayMoves:[]},{serverDrops:true},{guildWar:{}}]){
        const other={...run,...flags,focused:new Set([low.id])};
        check(dE(other,[low,top])===low,"local preference leaked");
      }
      for(const id of ["heal","decrease_agi","aqua_benedicta","demoralizing_shout","summon_flora","advanced_basilica","counter_kick"]){
        check(trainerCardDamage(id)>0,"damage missed "+id);
      }
      for(const id of ["frost_diver","provoke","advanced_slim_pitcher","advanced_assumptio","sandman","potion_pitcher"]){
        check(!trainerCardDamage(id),"support classified as damage "+id);
      }
      const full=Object.assign(Object.create(run),{slots:Array(8).fill("occupied"),focused:new Set([top.id])});
      check(!full.freshChoices().length&&dE(full,[top])===top,"ignored the slot cap");
      // Force both redraws and both banishes to miss the only eligible top-tier card.
      const calls=[];
      const missed={classDef:_e("wizard"),loadout:run.loadout,focused:new Set(),slots:[],banished:new Set(),
        freshChoices:()=>[buff],upgradeChoices:()=>[],focusCard(){calls.push("focus")},
        rerollDeck(h){calls.push("reroll");return h},banishCard(){calls.push("banish");return null}};
      const lows=[low,fresh("coldbolt"),fresh("fire_wall")];
      const early={...missed,freshChoices:()=>[buff,ready],
        banishCard(c){calls.push("banish");check(c.id===low.id,"banished a top card");return ready}};
      check(dE(early,[buff,...lows])===ready&&calls.join()==="reroll,reroll,banish","did not banish before focus "+calls);
      calls.length=0;
      check(dE(missed,lows)===buff,"reroll fell back to lower skill");
      check(calls.join()==="reroll,reroll,banish,banish,focus","perk bounds "+calls);
      const potion=fresh("potion");
      check(dE({...missed,freshChoices:()=>[]},[potion])===potion&&calls.length===5,"empty skill pool");
      // The newly learned support may be selected while focus goes to an
      // already known attack. Exhaust the whole tier without ever falling back.
      const order=[];
      const paladin=trainerFlexibleSkillLoadout(yg(make("crusader",true)));
      const upgrade=id=>({...fresh(id),isNew:false});
      const defense=fresh("advanced_defender");
      const counter=upgrade("advanced_reflect_shield");
      const hit=upgrade("advanced_pressure"),chain=upgrade("advanced_shield_chain");
      const lower=upgrade("bash");
      const sample={classDef:_e("crusader"),loadout:paladin,focused:new Set(),banished:new Set(),
        freshChoices:()=>[defense],upgradeChoices:()=>[lower,counter,hit,chain],
        focusCard(c){order.push(c.id);this.focused.add(c.id)}};
      for(let i=0;i<5;i++){
        check(dE(sample,[lower,defense,counter])===defense,"focus changed acquisition");
      }
      check(order.join()===[hit.id,chain.id,counter.id,defense.id].join(),"focus order "+order);
      const single=(job,loadout,card)=>dE({...sample,classDef:_e(job),loadout,focused:new Set(),
        freshChoices:()=>[],upgradeChoices:()=>[card]},[card]);
      single("wizard",run.loadout,upgrade("storm_gust"));
      single("wizard",{},upgrade("firebolt"));
      check(order.length===4,"focused lower job with no eligible higher cards "+order);
      single("mage",{},upgrade("firebolt"));
      check(order.length===5&&order[4]==="firebolt","first job could not focus its own attack");
      const catalog=[];
      for(const job of [...Wt,...za]){
        for(const gender of (job.id==="bard"?["m","f"]:["m"])){
          for(const advanced of (job.base?[false,true]:[false])){
            const h=make(job.id,advanced,gender);
            const loadout=trainerFlexibleSkillLoadout(yg(h));
            const sim={classDef:job,loadout,focused:new Set(),banished:new Set(),slots:[],maxSkills:8,
              skillLevel(id){return Number(this.slots.includes(id))},freshChoices:Co.prototype.freshChoices,
              upgradeChoices:()=>[],focusCard(){throw Error("premature focus "+job.id)},
              rerollDeck(hand){return hand},banishCard(){return null}};
            const ranks=trainerSkillRanks(sim);
            const all=sim.freshChoices();
            const highest=Math.max(0,...all.map(c=>ranks.get(c.id)??0));
            const targets=all.filter(c=>ranks.get(c.id)===highest&&trainerCardDamage(c.id));
            for(let i=0;i<Math.min(targets.length,sim.maxSkills);i++){
              const available=sim.freshChoices();
              const offer=available.filter(c=>!targets.some(t=>t.id===c.id)).slice(0,3);
              const chosen=dE(sim,offer.length?offer:available.slice(-2));
              check(targets.some(t=>t.id===chosen.id)&&!sim.slots.includes(chosen.id),"wrong job skill "+job.id+" "+chosen.id);
              sim.slots.push(chosen.id);
            }
            // Present upgrades in reverse priority to exercise every job's
            // focus order. A missing top tier must never unlock a lower one.
            const tier=loadout.advancedCatalog?.length?100:(job.rank??1);
            const cards=all.map(c=>upgrade(c.id)).sort((a,b)=>trainerCardDamage(a.id)-trainerCardDamage(b.id));
            const expected=cards.filter(c=>ranks.get(c.id)===tier);
            const trace=[];
            const learned={...sim,freshChoices:()=>[],upgradeChoices:()=>cards,
              focusCard(c){trace.push(c.id);this.focused.add(c.id)}};
            if(cards.length)for(let i=0;i<=expected.length;i++)dE(learned,cards);
            check(trace.length===expected.length&&new Set(trace).size===trace.length&&
              trace.every((id,i)=>ranks.get(id)===tier&&(!i||trainerCardDamage(trace[i-1])>=trainerCardDamage(id))),
              "focus priority "+JSON.stringify([job.id,advanced,tier,trace]));
            catalog.push([job.id,advanced,highest,sim.slots.length,trace.length]);
          }
        }
      }
      // A Kafra switch must keep all GM branches, but never draft a sealed attack.
      cl();
      for (let i=0;i<3;i++) check(PI("skill_seal",i),"seal slot "+i);
      const account=wa();
      check(kb(account)===Infinity && Yu(account,"skill_seal")===3 && !PI("skill_seal",3),"seal limits");
      const hero=st(wizard.id);
      hero.sealedSkills=[attacks[0],attacks[1],"firebolt"];
      for (const stat of da) hero.stats[stat.id]=ul;
      const preset=v9(hero), keys=Object.keys(preset.t);
      check(keys.length>0 && preset.sealedSkills.length===3,"empty preset");
      hero.sealedSkills=[]; hero.talents={};
      for (const stat of da) hero.stats[stat.id]=el;
      const notes=w9(hero,preset);
      const restored=st(hero.id);
      check(da.every(stat=>restored.stats[stat.id]===ul),"capped preset stats");
      check(chosenSpecializations(restored).length===3 && keys.every(id=>restored.talents[id]===preset.t[id]),
        "lost GM talents "+JSON.stringify(notes));
      check(restored.sealedSkills.join()===preset.sealedSkills.join(),"lost preset seals");
      await Zi(restored,undefined,{...An},"prontera");
      await W.world3d.whenReady(); Es.ticker.stop();
      const blocked=id=>preset.sealedSkills.includes(id);
      const available=W.freshChoices().map(c=>c.id);
      check(!W.slots.length && !available.some(blocked) && attacks.slice(2).every(id=>available.includes(id)),
        "sealed skill in GM pool");
      for (let i=0;i<3;i++) {
        const pick=dE(W,[low,buff].filter(c=>!blocked(c.id)));
        check(attacks.slice(2).includes(pick.id),"GM auto selected wrong skill "+pick.id);
        W.addWeapon(pick.id);
      }
      check(![...W.focused,...W.slots].some(blocked),"GM focused or learned a sealed skill");
      const snap=JSON.parse(JSON.stringify(W.snapshot()));
      check(snap.perks.sealedSkills.join()===preset.sealedSkills.join(),"seal checkpoint");
      W.sealedSkills=[]; W.restore(snap);
      check(!W.freshChoices().some(c=>blocked(c.id)) && W.sealedSkills.length===3,"unsealed after resume");
      return {learned:run.slots,focusOrder:order.slice(0,4),actions,misses:calls,builds:catalog.length,firstPicks:catalog.reduce((sum,row)=>sum+row[3],0),focuses:catalog.reduce((sum,row)=>sum+row[4],0)};
    };
  `}));
  await page.goto(url+"?trainer=1",{waitUntil:"domcontentloaded"});
  await page.locator("#sp-play:enabled").waitFor({state:"attached",timeout:90000});
  const result=await page.evaluate(()=>window.pickAudit());
  assert.ok(result.builds>=37);
  assert.deepEqual(errors,[]);
  console.log("Auto skill picks passed",JSON.stringify(result));
}finally{await browser?.close();server.kill()}
