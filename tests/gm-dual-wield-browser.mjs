// Exercise GM appearance, both equipment paths and save/reload in an isolated browser.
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

    import {progressStorage as handsStore} from "../save-storage.js";
    const handsID="hands-test", handsHero=()=>st(handsID);
    window.hands={
      init(){
        Gt.hide();
        io({...OI("swordsman"),id:handsID,job:"swordsman",name:"Hands",slot:0,level:65,jobLevel:45,
          record:II(),look:{gender:"m",hair:1,hairColor:0,cloth:0},createdAt:Date.now()});
        const hero=handsHero();
        hero.equipped={weapon:"right",shield:"guard"};
        for(const [uid,id] of [["right",1105],["guard",2103],["left",1117],["other",1117],["bow",1701]]){
          const item={...Lh(id,6),uid,quality:5,tier:4,ilvl:60,affixes:[],cards:Array(6).fill(null)};
          if(uid==="left"){
            item.cards[0]=4115;
            item.refine=7;
            item.jewels=["g.dex.4"];
          }
          if(uid==="guard"){
            item.cards[0]=4322;
            item.refine=10;
            item.jewels=["g.str.4"];
          }
          hero.inventory.push(item);
        }
        io(hero);
      },
      open(){Gt.hide();LG(handsID,{onBack(){}})},
      preset:()=>v9(handsHero()),
      restore:p=>w9(handsHero(),p),
      flush:()=>handsStore.flush(),
      totals(){
        const hero=handsHero();
        const item=slot=>hero.inventory.find(x=>x.uid===hero.equipped[slot]);
        const a=kn(item("weapon")),b=kn(item("shield"));
        return {a,b,merged:!!pairedHandStats(hero,zo(hero)),offhand:ea(item("shield"))};
      },
      verifyStats(){
        const base=handsHero();
        const read=(hero,equipped)=>{
          const profile={...hero,equipped},stats=Ia(Oc(profile));
          const build=yg(profile);
          build.applyStats(stats);
          return {stats,build};
        };
        const cases=[];
        for(const [main,off] of [[1105,1105],[1105,1117],[1117,1117],[1117,2103],[1117,1105],[1105,2103]]){
          const hero={...base,inventory:[{...Lh(main,0),uid:"m",tier:4,quality:5,refine:10},
            {...Lh(off,0),uid:"s",tier:4,quality:5,refine:7,jewels:["g.str.4"]}],equipped:{weapon:"m",shield:"s"}};
          const original=JSON.stringify(hero.inventory);
          const both=read(hero,hero.equipped),single=read(hero,{weapon:"m"}),left=read(hero,{shield:"s"}),empty=read(hero,{});
          const merged=!!pairedHandStats(hero,zo(hero));
          if(merged!==(main===1117)||both.build.weapon.itemId!==main||
             both.build.weapon.wtype!==Ae[main].wtype||both.build.shield!==(off===2103))throw Error("hand roles "+[main,off]);
          for(const key of ["atk","matk","def","str"]){
            const expected=single.stats[key]+left.stats[key]-empty.stats[key];
            if(!(Math.abs(both.stats[key]-expected)<1e-6))throw Error("unexpected "+key+" "+[main,off,expected,both.stats[key]]);
          }
          if(both.stats.str<=single.stats.str||original!==JSON.stringify(hero.inventory))throw Error("socket contribution or save mutation");
          if(pairedHandStats({...hero,pvpWeapon:Ae[main]},zo(hero)))throw Error("GM bonus in PvP");
          if(pairedHandStats(hero,zo({...hero,equipped:{weapon:"m"}})))throw Error("ghost bonus");
          cases.push([main,off,merged,both.stats.atk,both.stats.def]);
        }
        return cases;
      },
      transferSameSlot(){
        const hero=handsHero();
        const item=(h,uid)=>h.inventory.find(i=>i.uid===uid);
        const main=item(hero,"other");
        main.refine=9;
        main.jewels=["g.str.4"];
        main.cards[0]=4115;
        hero.equipped={weapon:"other",shield:"left"};
        const spare={...Lh(1117,6),uid:"new",quality:5,tier:4,ilvl:60,affixes:[]};
        hero.inventory.push(spare);
        io(hero);
        const saved=handsHero();
        if(!saveEquipmentChange(saved,"shield","new",true))throw Error("matching swap failed");
        const result=handsHero();
        const refs=h=>["other","left","new"].map(id=>{
          const v=item(h,id);
          return [v.refine??0,v.jewels?.filter(Boolean)??[],v.cards.filter(Boolean)];
        });
        const preset=v9(result);
        preset.e.weapon=["new",1117];
        preset.e.shield=["other",1117];
        preset.c.other.fill(null);preset.c.new.fill(null);
        const before=refs(result);
        w9(result,preset);
        return [before,refs(handsHero()),handsHero().equipped];
      },
      sales(){
        const piece=(uid,itemId,tier=4,refine=0)=>({...Lh(itemId,6),uid,itemId,tier,refine,ilvl:60,quality:5,affixes:[]});
        const hero={...handsHero(),cards:{},inventory:[piece("main",1117,4,10),piece("guard",2103),
          piece("alt",1117,4,7),piece("low",2103,2,10)]};
        const options=globalThis.roBattleTrainer, auto=options.autoSellGear;
        const check=(equipped,loot,kept)=>{
          const expected=loot.filter(x=>!kept.includes(x.uid)).reduce((n,x)=>n+Kd(x),0);
          const sold=trainerSellExpeditionLoot({...hero,equipped},loot);
          if(loot.map(x=>x.uid).join()!==kept.join()||sold.kafra!==expected)throw Error(JSON.stringify({equipped,kept,actual:loot.map(x=>x.uid),sold,expected}));
        };
        const sword=piece("sword",1117),shield=piece("shield",2103),bow=piece("bow",Object.values(Ae).find(d=>d.slot==="weapon"&&!d.starter&&!Ao(hero,d)).id,1);
        const one={weapon:"main"}, both={...one,shield:"guard"}, dual={...one,shield:"alt"};
        try{
          options.autoSellGear=true;
          check({},[sword,shield,bow],["sword","shield"]);
          check(one,[sword,shield,bow],["sword","shield"]);
          check({shield:"guard"},[sword,shield],["sword"]);
          const guard=hero.inventory.find(i=>i.uid==="guard");
          const boost=(gear,id)=>{
            gear.refine=10;
            gear.cards.fill(id);
            gear.jewels=Array(6).fill("g.str.4");
            return gear;
          };
          const raw=i=>Xo({...i,refine:0,cards:[],jewels:[]},hero.job);
          const displayed=i=>Xo(i,hero.job);
          guard.quality=3;
          boost(guard,4322);
          const alt=hero.inventory.find(i=>i.uid==="alt");
          alt.quality=3;
          boost(alt,4115);
          const original=JSON.stringify(hero.inventory);
          if(raw(sword)<=raw(guard)||raw(shield)<=raw(guard)||raw(sword)<=raw(alt)||
            displayed(shield)>=displayed(guard)||displayed(sword)>=displayed(alt))throw Error("Bad base GS fixtures");
          // A blade cannot inherit a shield's upgrades, even if it beats the bare shield.
          check(both,[sword,shield,{...shield,quality:3,uid:"tie"}],["shield"]);
          check(dual,[sword,shield,{...sword,quality:3,uid:"equal"}],["sword"]);
          check({weapon:"alt",shield:"main"},[sword],["sword"]);
          if(original!==JSON.stringify(hero.inventory))throw Error("Scoring modified inventory");
          const result={wornGS:displayed(alt),bareGS:raw(alt),newGS:raw(sword)};
          for(const {id,gear} of ua){
            if(gear==="weapon"||gear==="shield")continue;
            const def=Object.values(Ae).find(d=>d.slot===gear && !d.starter && Ao(hero,d));
            if(!def)throw Error("No usable item for "+id);
            const drop=piece("better-"+id,def.id);
            const worn=boost({...piece("old-"+id,def.id),quality:2},4115);
            hero.inventory.push(worn);
            const slots={[id]:worn.uid};
            if(gear==="acc"){
              const other={...worn,uid:"other-"+id};
              hero.inventory.push(other);
              slots[id==="acc1"?"acc2":"acc1"]=other.uid;
            }
            if(raw(worn)>=raw(drop)||displayed(worn)<=displayed(drop))throw Error("Bad fixture "+id);
            check(slots,[drop,{...drop,uid:"same-"+id,quality:2}],[drop.uid]);
          }
          const unusable={...bow,tier:4,refine:10};
          check(both,[unusable],[]);
          check({...one,shield:"low"},[unusable],[]);
          check(dual,[piece("same",1117,4,10),piece("shield",2103,4,10)],["same"]);
          alt.quality=5;
          check(dual,[sword,shield],[]);
          // At +10 the bare sword now also beats the low tier shield.
          check({...one,shield:"low"},[sword,shield],["sword","shield"]);
          check(dual,[{...sword,safe:true},{...shield,unid:true}],["sword","shield"]);
          options.autoSellGear=false;
          check(both,[sword,shield],["sword","shield"]);
          return result;
        }finally{options.autoSellGear=auto;}
      },
      kept:uid=>handsHero().inventory.some(i=>i.uid===uid && i.affixes?.[0]?.skill==="bash"),
      settle(){
        const hero=handsHero();
        for(const slot of ["weapon","shield"]){
          const item=hero.inventory.find(it=>it.uid===hero.equipped[slot]);
          Object.assign(item,{refine:10,cards:Array(6).fill(4115),jewels:Array(6).fill("g.str.4")});
        }
        const initial=new Set(hero.inventory.map(v=>v.uid));
        const stock=()=>handsHero().inventory.filter(it=>initial.has(it.uid));
        io(hero);
        const before=JSON.stringify(stock());
        const same={id:1117,quality:5,tier:4,ilvl:60,affixes:[]};
        const better={...same,affixes:[{stat:"skill",skill:"bash",value:.5}]};
        const result=Rw(handsHero(),{trainerExpedition:true,stage:"prontera",time:1,level:1,
          baseExp:0,jobExp:0,kills:0,skipped:true,win:false,loot:[same,better],cards:[],jewels:[],balls:[]});
        const kept=handsHero().inventory.filter(it=>!initial.has(it.uid));
        if(before!==JSON.stringify(stock())||result.sale.gear!==1||kept.length!==1||
           kept[0].affixes[0]?.skill!=="bash")throw Error("Wrong expedition sale "+JSON.stringify([kept,result.sale]));
        return kept[0].uid;
      },
      allWeapons(){
        const types=new Set(), jobs=new Set();
        let count=0,withShield=0;
        for(const item of Object.values(Ae)){
          if(item.slot!=="weapon") continue;
          const owners=TL(item)??["swordsman"];
          for(const job of owners){
            const hero={...OI(job),job,id:handsID,look:{gender:item.gender??"m"},equipped:{},
              inventory:[{uid:"a",itemId:item.id},{uid:"b",itemId:item.id}]};
            if(!Ao(hero,item)) continue;
            for(const first of ["weapon","shield"]){
              hero.equipped={};
              const next=first==="weapon"?"shield":"weapon";
              if(!X5(hero,"a",first)||X5(hero,"a",next)||!X5(hero,"b",next)||
                 hero.equipped[first]!=="a"||hero.equipped[next]!=="b"||Dc(hero)||
                 Qs(hero,{}).offhand!==(Vo(item)?undefined:item.id)) throw Error([job,item.id,first].join("/"));
              const look=Qs(hero,{});
              if(look.weapon!==item.id||!!look.dualWield===Vo(item)||!trainerSecondWeapon(hero))
                throw Error("rendering changed the second weapon "+[job,item.id,first]);
            }
            if(Vo(item)&&Ao(hero,Ae[2103])){
              hero.inventory.push({uid:"buckler",itemId:2103});
              for(const first of ["weapon","shield"]){
                hero.equipped={};
                const sword=()=>X5(hero,"a","weapon"),shield=()=>X5(hero,"buckler","shield");
                if(!(first==="weapon"?sword()&&shield():shield()&&sword())||
                  hero.equipped.weapon!=="a"||hero.equipped.shield!=="buckler"||!Dc(hero))throw Error("lost shield "+[job,item.id,first].join("/"));
                const look=Qs(hero,{});
                if(look.shield||look.offhand||look.weapon!==item.id)throw Error("visible off hand "+[job,item.id,first]);
              }
              withShield++;
            }
            types.add(item.wtype); jobs.add(job); count++;
          }
        }
        const hero=handsHero();
        if(X5(hero,"bow","shield"))throw Error("Class restriction was lost");
        return {types:types.size,jobs:jobs.size,count,withShield};
      },
      async costumeSwap(){
        const look={gender:"f",hair:1,hairColor:0,cloth:0};
        const equip={weapon:1105,offhand:1105,dualWield:true};
        const load=costume=>Ta("swordsman",{...look,costume},equip);
        const avatar=new fc(_e("swordsman"),await load());
        const sprite=avatar.sprite;
        const visible=()=>{
          sprite.play("ready",true,true);
          return [...sprite.sprites].filter(([,s])=>s.visible).map(([role])=>role);
        };
        try{
          const before=visible();
          sprite.setSheets(await load("mint"));
          const dressed=visible();
          sprite.setSheets(await load());
          return {before,dressed,restored:visible()};
        }finally{avatar.view.destroy({children:true})}
      },
      async sampleLooks(){
        const tested=[];
        for(const [job,weapon,offhand] of [["assassin",1207,1207],["archer",1701,1701],["mage",1601,1601],["gunslinger",13101,13150]]){
          const look={gender:"m",hair:1,hairColor:0,cloth:0};
          const gear=Qs({...handsHero(),job,look,equipped:{weapon:"a",shield:"b"},
            inventory:[{uid:"a",itemId:weapon},{uid:"b",itemId:offhand}]},{});
          const parts=await Ta(job,look,gear);
          if(Vo(Ae[weapon]) && (parts.secondWeapon||parts.shield||gear.dualWield))throw Error("two-handed preview "+job);
          const avatar=new fc(_e(job),parts);
          let mirrored=0;
          for(let d=0;d<8;d++){
            avatar.sprite.dir=d;
            avatar.sprite.play("ready",true,true);
            const secondary=avatar.sprite.sprites.get("offhandFront")?.visible||avatar.sprite.sprites.get("offhandBack")?.visible;
            if(secondary)mirrored++;
            avatar.attack();
            avatar.update(.05,0,0);
          }
          tested.push([job,!!parts.weapon,!!parts.secondWeapon,mirrored]);
          avatar.view.destroy({children:true});
        }
        return tested;
      },
      oldKatars(job,slot){
        const id="old-"+job,uid=n=>id+"-"+n,ids=[1250,1253,1261,1265];
        io({...OI(job,true),id,slot,job,promotion:job,name:id,level:99,jobLevel:50,
          record:II(),createdAt:Date.now(),look:{gender:"m",hair:1,hairColor:0,cloth:0}});
        const hero=st(id);
        for(const itemId of [...ids,1207,2104]){
          const item={...Lh(itemId,6),uid:uid(itemId),tier:4,quality:5,affixes:[]};
          if(ids.includes(itemId)){
            item.refine=10;
            item.cards=Array(6).fill(itemId===1253?4324:4115);
            item.jewels=Array(6).fill("g.str.4");
          }
          hero.inventory.push(item);
        }
        io(hero);
        const wear=(main,off)=>{
          const all=Tn();
          all.find(h=>h.id===id).equipped={weapon:uid(main),shield:uid(off)};
          sd(all);
          const saved=st(id),load=yg(saved);
          for(const k of ids){
            const items=saved.inventory.filter(i=>i.uid===uid(k));
            const [item]=items;
            if(items.length!==1 || item.refine!==10 || item.cards.filter(n=>n===(k===1253?4324:4115)).length!==6 ||
               item.jewels.filter(n=>n==="g.str.4").length!==6)throw Error("Katar contents changed: "+job+"/"+k);
          }
          return [Y5(saved,"weapon")?.id,Y5(saved,"shield")?.id,load.trainerOffhand?.itemId,load.shield,load.hasCard(4324)];
        };
        const pair=wear(1250,1253),preset=v9(st(id)),guard=wear(1261,2104),left=wear(1207,1265);
        const notes=w9(st(id),preset);
        const restored=st(id);
        return {pair,guard,left,preset:[Y5(restored,"weapon")?.id,Y5(restored,"shield")?.id,notes.length]};
      },
      async battle(){
        Gt.hide();
        await Zi(handsHero(),undefined,{...An},"prontera",null,1,null,null,null);
        await W.world3d.whenReady();
        Es.ticker.stop();
        const player=W.player;
        player.castLock=0;player.update(.05,0,0);
        return [player.idleAction,!!player.sprite.sheets.secondWeapon,W.loadout.shield,W.loadout.weapon.itemId,W.stats.atk];
      },
      dualCombat(){
        const run=W,base=handsHero(),obs=[];
        const check=(ok,message)=>{if(!ok)throw Error(message+" "+JSON.stringify(obs.slice(-10)))};
        const log=run.logDamage;
        run.logDamage=function(id,part,d,...rest){
          obs.push([id,part,d]);return log.call(this,id,part,d,...rest);
        };
        run.state="playing";run.time=3;run.walk=null;run.spawnHold=true;run.openingDue=false;
        run.stats.doubleChance=run.stats.critChance=run.stats.fireMirror=run.stats.burnCrit=0;
        run.stats.ext.towerTargets=run.stats.ext.towerProj=0;
        const enemy=run.spawnEnemy("poring",1,false,{x:run.player.x+35,y:run.player.y});
        enemy.hp=enemy.maxHp=1e10;
        const report=[];
        for(const [right,left] of [[1105,1105],[1117,1105],[1105,1117],[1117,1117],[1117,2103],[1117,0],[1250,1253],[1207,1261],[1265,2103]]){
          const hero={...base,inventory:[{...Lh(right,0),uid:"r"},{...Lh(left,0),uid:"s"}],equipped:{weapon:"r",...left?{shield:"s"}:{}}};
          if([1250,1253,1261,1265].some(k=>k===right||k===left)) hero.job="assassin";
          run.loadout=yg(hero);
          const dual=left!==0 && left!==2103;
          check(!!run.loadout.trainerOffhand===dual,"wrong secondary");
          run.weapons=[];run.slots=[];run.hitElem.clear();
          run.basicAttack=run.weaponBasic=bj(Ae[right].wtype);
          run.addWeapon(run.basicAttack,false);
          const basic=run.weapons[0];
          enemy.x=run.player.x+35;enemy.y=run.player.y;run.rebuildGrid();
          obs.length=0;basic.timer=0;run.updateRunWeapons(.016);
          const attacks=obs.filter(([id])=>id?.startsWith("atk_")).map(([id])=>id);
          const expected=[run.weaponBasic,...dual?[bj(Ae[left].wtype)]:[]];
          check(attacks.join()===expected.join(),"swings "+right+"/"+left+" expected "+expected);
          check(basic.casts===1 && basic.cdTotal===1 && !run.slots.length,"extra cast, slot or cooldown");
          run.updateRunWeapons(.016);
          check(obs.filter(([id])=>id?.startsWith("atk_")).length===expected.length,"early off-hand");
          obs.length=0;
          const hp=enemy.hp;
          let effects=0;
          run.damageEnemy(enemy,31,{src:"bash",final:true,afterHit:()=>effects++});
          check(effects===1&&hp-enemy.hp===(dual?62:31),"bash damage or proc");
          check(obs.length===(dual?2:1),"bash hit count");
          report.push([right,left,attacks.join("+"),hp-enemy.hp]);
        }
        run.loadout=yg(base);
        check(trainerDualWield(run),"missing dual");
        const second=run.spawnEnemy("poring",1,false,{x:run.player.x+42,y:run.player.y});
        second.hp=second.maxHp=1e10;
        enemy.x=run.player.x+35;enemy.y=run.player.y;run.rebuildGrid();
        run.weapons=[];run.slots=[];run.addWeapon("magnum");
        const burst=run.weapons[0];burst.timer=0;
        obs.length=0;
        const tick=()=>{run.state="playing";run.tick(1/60)};
        for(let i=0;i<5;i++)tick();
        const hits=obs.filter(([id])=>id==="magnum");
        check(burst.casts===1&&hits.length>=4&&hits.filter(([,p])=>p==="副手").length*2===hits.length,"area skill");
        run.weapons=[];run.slots=[];
        for(const effect of ["poison","bleed","burn"]){
          const id=effect==="poison"?"envenom":effect==="burn"?"fire_wall":"bash";
          if(effect==="poison")run.addPoison(enemy,id,"Poison",100,4);
          if(effect==="burn")run.ignite(enemy,150,id,false,3);
          if(effect==="bleed"){enemy.bleedDps=80;enemy.bleedSrc={src:id,part:"Bleed"};enemy.bleedUntil=run.time+2;}
          for(let i=0;i<2;i++){
            obs.length=0;enemy[effect+"Tick"]=.499;tick();
            const dot=obs.filter(([key])=>key===id);
            check(dot.length===2&&dot[0][2]>0&&dot[0][2]===dot[1][2]&&dot[1][1]==="副手",effect+" "+i);
          }
          enemy[effect+"Until"]=0;enemy[effect+"Dps"]=0;enemy.poisons.clear();
        }
        // Copied attacks still hit twice. Both hits belong to Preserve, including
        // only its share of a tick shared with the native poison skill.
        const copied=id=>run.dmgLog.get("advanced_preserve")?.get(id)??0;
        const beforeBash=copied("bash"),beforeHit=enemy.hp;
        run.damageEnemy(enemy,31,{src:"bash",final:true,preserved:true});
        check(beforeHit-enemy.hp===62&&copied("bash")-beforeBash===62,"copied bash attribution");
        const beforePoison=copied("envenom"),beforeTick=enemy.hp;
        run.addPoison(enemy,"envenom","Poison",100,4,0,false);
        run.addPoison(enemy,"envenom","Poison",100,4,0,true);
        enemy.poisonTick=.499;tick();
        const loss=beforeTick-enemy.hp;
        check(loss>0&&copied("envenom")-beforePoison===2*Math.round(loss/4),"mixed copied poison");
        enemy.poisonUntil=enemy.poisonDps=0;enemy.poisons.clear();
        const beforeProc=enemy.hp;
        run.procDamage(enemy,17,"bash","Bonus",0xffbf60,{fromHit:true});
        check(beforeProc-enemy.hp===34,"secondary damage from hit");
        for(const [id,seconds] of [["bash",.5],["charge_attack",10]]){
          const skill=we[id].create();
          run.aimer=skill;skill.capCooldown(run,0);skill.cdExtra=2;
          skill.startCooldown(run);run.aimer=null;
          skill.capCooldown(run,0);
          check(skill.timer===seconds&&skill.cdTotal===seconds,"kill reset overrode fixed timer "+id);
        }
        for(const src of ["heal","blessing","summon_flora","call_homunculus","atk_sword","pet"]){
          const hp=enemy.hp;
          run.damageEnemy(enemy,5,{src,final:true});
          check(hp-enemy.hp===5,"unexpected secondary "+src);
        }
        for(const key of ["coop","standaloneParty","guildWar","replayMoves","wbRun"]){
          check(!trainerDualWield({loadout:run.loadout,[key]:true}),key+" must be excluded");
        }
        const victim=run.spawnEnemy("poring",1,false,{x:run.player.x+30,y:run.player.y});
        victim.hp=victim.maxHp=19;
        const kills=run.kills;
        run.damageEnemy(victim,12,{src:"bash",final:true});
        check(victim.dead&&run.kills===kills+1,"second strike kill was not settled exactly once");
        run.logDamage=log;
        return report;
      },
      hiddenInTown(){
        const hero=handsHero(),gear=townGuildGear(hero),shared=Yf(hero,gear).equip;
        return gear.weapon===1117 && shared.weapon===1117 && !gear.offhand && !gear.dualWield &&
          !gear.shield && !shared.offhand && !shared.shield;
      },
      async state(){
        const hero=handsHero(), gear=Qs(hero), look=characterSpriteLook(hero);
        const parts=await Ta(Cn(hero),look,gear);
        const player=new fc(_e(hero.job),parts);
        player.update(.1,0,0);
        const idle=player.sprite.actionName;
        player.sitting=true;player.update(.1,0,0);
        const sit=player.sprite.actionName;
        player.sitting=false;player.attack();
        const attack=player.sprite.actionName;
        player.update(1,0,0);player.update(.1,0,0);
        const resumed=player.sprite.actionName;
        const ready=Array.from({length:8},(_,i)=>RE(parts,"ready",i,0,0).layers);
        const count=role=>ready.filter(l=>l.some(x=>x.role.startsWith(role))).length;
        const canvas=document.createElement("canvas");
        canvas.width=180;canvas.height=180;
        const ctx=canvas.getContext("2d");
        for(let dir=0;dir<8;dir++)Ui(ctx,parts,"ready",dir,0,90,125,1);
        const stat=K5(hero);
        const result={idle,sit,attack,resumed,shield:count("shield"),weapon:count("weapon"),second:count("offhand"),
          def:stat.def,atk:stat.atk,score:hl(hero),canShield:NA(hero)&&yg(hero).shield,
          shared:Yf(hero).equip.shield??null,look:og(handsID),equipped:hero.equipped,
          guardItem:hero.inventory.find(x=>x.uid==="guard"),
          guard:hero.inventory.find(x=>x.uid==="guard").cards.filter(Boolean),
          left:hero.inventory.find(x=>x.uid==="left")};
        player.view.destroy({children:true});
        return result;
      }
    };
  `}));
  page.setDefaultTimeout(10000);
  const load=async()=>{
    await page.goto(url+"?trainer=1");
    await page.locator("#sp-play:enabled").waitFor({timeout:90000});
  };
  const click=s=>page.locator(s).click();
  const open=async()=>{await page.evaluate(()=>hands.open());await click('#charpanel [data-tab="cos"]');await click('#cp-cos-filters [data-s="shield"]')};
  const state=()=>page.evaluate(()=>hands.state());
  const checkTotal=async merged=>{
    const {a,b,merged:actual}=await page.evaluate(()=>hands.totals());
    assert.equal(actual,merged);
    const sum=page.locator("#cp-eq-current [data-hand-total]");
    assert.equal(await page.locator("#cp-eq-current [data-dual-attack]").count(),(await state()).canShield?0:1);
    assert.equal(await sum.count(),merged?1:0);
    if(!merged)return;
    const line=await sum.innerText();
    if(a.atk+b.atk)assert.ok(line.includes("+"+(a.atk+b.atk)+" ATK"),line);
    if(a.matk+b.matk)assert.ok(line.includes("+"+(a.matk+b.matk)+" MATK"),line);
    if(a.def+b.def)assert.ok(line.includes("DEF "+(a.def+b.def)),line);
    const detail=page.locator("#cp-eq-current [data-hand-detail]");
    await detail.locator("summary").click();
    assert.ok(await detail.locator("b").first().isVisible());
    assert.ok(await detail.locator(".bon-card:not(.empty)").count()>0);
    console.log("Equipped main",line,await detail.locator("summary").innerText());
  };
  await load();
  await page.evaluate(()=>hands.init());
  const all=await page.evaluate(()=>hands.allWeapons());
  assert.ok(all.types>=19 && all.jobs>=20 && all.count>100,JSON.stringify(all));
  console.log("Main and off hand, both equip orders",all);
  assert.ok(all.withShield>0);
  console.log("Main, off hand, merged, ATK, DEF",await page.evaluate(()=>hands.verifyStats()));
  console.log("Post-transfer GS upgrade kept",await page.evaluate(()=>hands.sales()));
  console.log("Auto-sale with empty, mixed, dual and tier upgrades passed");
  const {before,dressed,restored}=await page.evaluate(()=>hands.costumeSwap());
  assert.ok(before.some(role=>role.startsWith("offhand")),before.join());
  assert.ok(dressed.some(role=>role.startsWith("custom")),dressed.join());
  assert.ok(dressed.every(role=>role==="body"||role.startsWith("custom")),dressed.join());
  assert.deepEqual(restored,before,"removing a costume must restore both weapon layers");
  console.log("Dual weapons, costume, restored",before,dressed,restored);
  const looks=await page.evaluate(()=>hands.sampleLooks());
  console.log("Off-hand layers by facing",looks);
  assert.deepEqual(looks[0],["assassin",true,false,0],"native dual sprite must not get a third weapon");
  assert.deepEqual(looks[1],["archer",true,false,0],"a bow hides the second bow");
  assert.deepEqual(looks[2],["mage",true,true,8],"a one-handed rod keeps the off hand visible");
  assert.deepEqual(looks[3],["gunslinger",true,false,0],"the game classifies pistols as two-handed");
  await open();
  const visible=await state();
  assert.equal(visible.shield,8);
  assert.equal(visible.idle,"ready");
  assert.equal(visible.canShield,true);
  const invisible='#cp-cos [data-cos="invisible"]';
  const apply="#cp-cos-detail [data-cos-use]";
  await click("#cp-cos-shield-eye");
  const hidden=await state();
  assert.equal(hidden.shield,0);
  assert.equal(hidden.idle,"ready");
  await click(invisible);
  assert.deepEqual(await state(),hidden,"preview does not change the save");
  assert.match(await page.locator("#cp-cos-detail").innerText(),/隱形盾/);
  await click(apply);
  const relaxed={...visible,shield:0,shared:null,idle:"idle",resumed:"idle",look:{shield:"invisible"}};
  assert.deepEqual(await state(),relaxed);
  assert.equal(visible.sit,"sit");
  const preset=await page.evaluate(()=>hands.preset());
  assert.equal(preset.w.shield,"invisible");
  await page.evaluate(()=>hands.flush());
  await load();
  await open();
  assert.deepEqual(await state(),relaxed);
  await click("#cp-cos-shield-eye");
  assert.deepEqual(await state(),visible);
  await page.evaluate(p=>hands.restore(p),preset);
  assert.deepEqual(await state(),relaxed);
  console.log("Invisible shield, stats, shield skill, idle, sit, attack, preset and reload passed");
  await click('#charpanel [data-tab="inv"]');
  await click('#cp-inv-filters [data-f="shield"]');
  await click('#cp-inventory [data-uid="left"]');
  assert.deepEqual(await page.locator("#cp-inv-detail [data-equip-slot]").evaluateAll(b=>b.map(x=>x.dataset.equipSlot)),["weapon","shield"]);
  await click('#cp-inv-detail [data-equip-slot="shield"]');
  const mixed=await state();
  assert.deepEqual(mixed.equipped,{weapon:"right",shield:"left"});
  assert.equal(mixed.canShield,false);
  assert.deepEqual(mixed.left,visible.left);
  assert.deepEqual(mixed.guardItem,visible.guardItem);
  assert.deepEqual(mixed.guard,[4322]);
  assert.ok(mixed.atk>visible.atk);
  assert.equal(mixed.idle,"ready");
  assert.equal(mixed.second,8);
  await click('#charpanel [data-tab="equip"]');
  await click('#cp-slots-right [data-slot="weapon"]');
  await checkTotal(false);
  await click('#cp-eq-list [data-uid="other"] .cand-eq');
  await checkTotal(true);
  const pair=await state();
  assert.deepEqual(pair.equipped,{weapon:"other",shield:"left"});
  assert.equal(pair.shield,0);
  assert.equal(pair.second,0);
  assert.equal(pair.idle,"ready");
  assert.equal(await page.evaluate(()=>hands.hiddenInTown()),true);
  assert.equal(pair.weapon,8);
  const pairPreset=await page.evaluate(()=>hands.preset());
  await page.evaluate(()=>hands.flush());
  await load();
  assert.deepEqual(await state(),pair);
  await page.evaluate(p=>hands.restore(p),pairPreset);
  assert.deepEqual(await state(),pair);
  await open();
  assert.match(await page.locator("#cp-cos-detail").innerText(),/副手外觀會自動隱藏/);
  await click("#cp-cos-shield-eye");
  await click('#charpanel [data-tab="equip"]');
  await click('#cp-slots-right [data-slot="shield"]');
  await click('#cp-eq-list [data-uid="guard"] .cand-eq');
  const blocked=await state();
  assert.deepEqual(blocked.equipped,{weapon:"other",shield:"guard"});
  assert.equal(blocked.shield,0);
  assert.equal(blocked.weapon,8);
  assert.equal(blocked.idle,"ready");
  assert.ok(await page.evaluate(()=>hands.hiddenInTown()));
  assert.equal(blocked.canShield,true);
  assert.deepEqual(blocked.guardItem,visible.guardItem);
  assert.deepEqual(blocked.left,visible.left);
  await click('#cp-slots-right [data-slot="weapon"]');
  await checkTotal(true);
  await click('#cp-eq-list [data-uid="right"] .cand-eq');
  await checkTotal(false);
  const revealed=await state();
  assert.equal(revealed.canShield,true);
  assert.equal(revealed.shield,8,"switching back to a single-handed weapon restores the shield");
  assert.deepEqual(revealed.look,blocked.look);
  await click('#cp-eq-list [data-uid="other"] .cand-eq');
  await checkTotal(true);
  const guardPreset=await page.evaluate(()=>hands.preset());
  await page.evaluate(()=>hands.flush());
  await load();
  assert.deepEqual(await state(),blocked);
  await page.evaluate(p=>{p.c.left.fill(null);hands.restore(p)},pairPreset);
  assert.deepEqual(await state(),pair);
  await page.evaluate(p=>{p.c.guard.fill(null);hands.restore(p)},guardPreset);
  assert.deepEqual(await state(),blocked);
  await page.evaluate(p=>hands.restore(p),pairPreset);
  assert.deepEqual(await state(),pair);
  console.log("Two-handed main and shield, equip-only swaps, presets and reload passed");
  const battle=await page.evaluate(()=>hands.battle());
  console.log("Live expedition",battle);
  assert.deepEqual(battle.slice(0,4),["ready",false,false,1117]);
  assert.ok(battle[4]>=pair.atk);
  console.log("Actual swings, skill hits, area, DOT, kill",await page.evaluate(()=>hands.dualCombat()));
  await load();
  await page.evaluate(p=>hands.restore(p),guardPreset);
  const shieldRun=await page.evaluate(()=>hands.battle());
  console.log("Live expedition with shield",shieldRun);
  assert.deepEqual(shieldRun.slice(0,4),["ready",false,true,1117]);
  await load();
  const [swapped,flipped,equipped]=await page.evaluate(()=>hands.transferSameSlot());
  assert.deepEqual(swapped,[[9,["g.str.4"],[4115]],[0,[],[]],[7,["g.dex.4"],[4115]]]);
  assert.deepEqual(flipped,swapped);
  assert.deepEqual(equipped,{weapon:"new",shield:"other"});
  const kept=await page.evaluate(()=>hands.settle());
  await page.evaluate(()=>hands.flush());
  await load();
  assert.equal(await page.evaluate(uid=>hands.kept(uid),kept),true);
  assert.deepEqual((await state()).equipped,equipped);
  console.log("Settlement saved only the same-tier affix upgrade and preserved equipped upgrades");
  const assassin=await page.evaluate(()=>hands.oldKatars("assassin",1));
  assert.deepEqual(assassin,{pair:[1250,1253,1253,false,true],guard:[1261,2104,undefined,true,false],
    left:[1207,1265,1265,false,false],preset:[1250,1253,0]});
  const rogue=await page.evaluate(()=>hands.oldKatars("rogue",2));
  assert.ok(rogue.pair[0] && ![1250,1253,1261,1265].includes(rogue.pair[0]));
  assert.deepEqual(rogue.pair.slice(1),[undefined,undefined,false,false]);
  assert.deepEqual(rogue.left,[1207,undefined,undefined,false,false]);
  console.log("Katar saves, equipped cards, presets and job requirements passed",assassin,rogue);
  assert.deepEqual(errors,[]);
  console.log("Two-handed weapon pair, off-hand effects, upgrades, cards, preset and reload passed");
}finally{await browser?.close();server.kill()}
