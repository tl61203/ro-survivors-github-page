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
          if(uid==="guard"){
            item.cards[0]=4322;
            item.refine=99;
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
      allWeapons(){
        const types=new Set(), jobs=new Set();
        let count=0;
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
                 Qs(hero,{}).offhand!==item.id) throw Error([job,item.id,first].join("/"));
            }
            types.add(item.wtype); jobs.add(job); count++;
          }
        }
        const hero=handsHero();
        if(X5(hero,"bow","shield"))throw Error("Class restriction was lost");
        return {types:types.size,jobs:jobs.size,count};
      },
      async sampleLooks(){
        const tested=[];
        for(const [job,weapon,offhand] of [["assassin",1207,1207],["archer",1701,1701],["mage",1601,1601],["gunslinger",13101,13150]]){
          const parts=await Ta(job,{gender:"m",hair:1,hairColor:0,cloth:0},{weapon,offhand,dualWield:true});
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
      async battle(){
        Gt.hide();
        await Zi(handsHero(),undefined,{...An},"prontera",null,1,null,null,null);
        await W.world3d.whenReady();
        Es.ticker.stop();
        const player=W.player;
        player.castLock=0;player.update(.05,0,0);
        return [player.idleAction,!!player.sprite.sheets.secondWeapon,W.loadout.shield,W.loadout.weapon.itemId,W.stats.atk];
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
  await load();
  await page.evaluate(()=>hands.init());
  const all=await page.evaluate(()=>hands.allWeapons());
  assert.ok(all.types>=19 && all.jobs>=20 && all.count>100,JSON.stringify(all));
  console.log("Main and off hand, both equip orders",all);
  const looks=await page.evaluate(()=>hands.sampleLooks());
  console.log("Off-hand layers by facing",looks);
  assert.deepEqual(looks[0],["assassin",true,false,0],"native dual sprite must not get a third weapon");
  for(const [job,main,left,dirs] of looks.slice(1))assert.ok(main&&left&&dirs===8,job);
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
  assert.equal(mixed.left.refine,99);
  assert.equal(mixed.left.jewels[0],"g.str.4");
  assert.deepEqual(mixed.guard,[4322]);
  assert.ok(mixed.atk>visible.atk);
  assert.equal(mixed.idle,"ready");
  assert.equal(mixed.second,8);
  await click('#charpanel [data-tab="equip"]');
  await click('#cp-slots-right [data-slot="weapon"]');
  await click('#cp-eq-list [data-uid="other"] .cand-eq');
  const pair=await state();
  assert.deepEqual(pair.equipped,{weapon:"other",shield:"left"});
  assert.equal(pair.shield,0);
  assert.equal(pair.second,8);
  assert.equal(pair.weapon,8);
  const pairPreset=await page.evaluate(()=>hands.preset());
  await page.evaluate(()=>hands.flush());
  await load();
  assert.deepEqual(await state(),pair);
  await page.evaluate(p=>hands.restore(p),pairPreset);
  assert.deepEqual(await state(),pair);
  const battle=await page.evaluate(()=>hands.battle());
  console.log("Live expedition",battle);
  assert.deepEqual(battle.slice(0,4),["ready",true,false,1117]);
  assert.ok(battle[4]>=pair.atk);
  assert.deepEqual(errors,[]);
  console.log("Two-handed weapon pair, off-hand effects, upgrades, cards, preset and reload passed");
}finally{await browser?.close();server.kill()}
