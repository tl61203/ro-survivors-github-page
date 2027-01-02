import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {PNG} from "pngjs";
import {walkingAnkles} from "../ro-survivors-frontend-2026-12-02/standalone-guild-ankles.js";
import {createGuildRental, applyGuildAttributes, applyGuildBoots, guildTownEquip, refreshGuildArtifact,
  setGuildArtifact} from "../ro-survivors-frontend-2026-12-02/standalone-guild-artifacts.js";
import {canHoldGuildHammer, syncGuildOutfit} from "../ro-survivors-frontend-2026-12-02/standalone-guild-wearables.js";
import {drawGuildNecklace, renderGuildArtifacts} from "../ro-survivors-frontend-2026-12-02/standalone-guild-artifact-fx.js";
import {createSharedPartyLoot} from "../ro-survivors-frontend-2026-12-02/standalone-party-combat.js";
import {bootMask} from "../ro-survivors-frontend-2026-12-02/standalone-boot-mask.js";

test("Sleipnir uses original palette slots to protect mounts and clothing across dye colors",()=>{
  const data=new Uint8ClampedArray([0,1,199,200,255,64,63,71,72,88].flatMap(index=>[index,0,0,255]));
  data[7]=0; // transparent rider pixel
  const mask=name=>Array.from(bootMask("parts/body_"+name+".json",{data}));
  assert.deepEqual(mask("knight_peco_f"),[228,3]);
  assert.deepEqual(mask("lord_knight_peco_m"),[228,3]);
  assert.deepEqual(mask("crusader_f"),[64,0]);
  assert.deepEqual(mask("wizard_m"),[160,0]);
  assert.deepEqual(mask("wizard_f"),[160,0]);
  assert.equal(bootMask("parts/body_thief_m.json",{data}),undefined);
  assert.equal(bootMask("parts/equip/sh_knight_peco_f.json",{data}),undefined);
});

test("Sleipnir walk clasps stay on the indexed body through each eight-step loop",()=>{
  const assets=new URL("../ro-survivors-frontend-2026-12-02/assets/",import.meta.url);
  const {characters}=JSON.parse(readFileSync(new URL("manifest.json",assets)));
  // The rider sheets use separate anchors. A concealed ankle skips the whole
  // direction, including the opposite view for mirrored poses.
  const hidden={
    mage_m:[0,1,2,3,4], wizard_m:[4], wizard_f:[2,3,4], high_wizard_m:[2,3,4],
    crusader_m:[3,4], crusader_f:[3,4], paladin_m:[3,4], paladin_f:[3,4],
    sage_m:[4], sage_f:[4], priest_f:[4], assassin_m:[4], high_priest_m:[4],
    professor_f:[4], high_priest_f:[4], stalker_f:[4],
  };
  for (const [job,variants] of Object.entries(characters.bodies)) {
    if (job.endsWith("_peco")) continue;
    for (const [gender,{json}] of Object.entries(variants)) {
      const key=job+"_"+gender;
      const {frames,actions}=JSON.parse(readFileSync(new URL(json,assets)));
      const sheet=PNG.sync.read(readFileSync(new URL(json.replace(/\.json$/,".png"),assets)));
      const mask=bootMask(json,sheet);
      assert.equal(actions.walk.dirs.length,8);
      for (const [dir,steps] of actions.walk.dirs.entries()) {
        assert.equal(steps.length,8);
        const facing=Math.min(dir,8-dir);
        const sides=hidden[key]?.includes(facing)?[]:
          facing===0 || facing===4 ? [-1,1] : [dir>4?-1:1];
        const cycle=steps.map((_,i)=>walkingAnkles(job,gender,dir,i) ?? []);
        for (const [i,[id]] of steps.entries()) {
          const at=key+" direction "+dir+" step "+(i+1);
          const [u,v,w,h,ox,oy]=frames[id];
          assert.deepEqual(cycle[i].map(p=>p[2]),sides,at);
          for (const [j,[x,y,side]] of cycle[i].entries()) {
            assert.ok(x+ox>=0 && x+ox<w && y+oy>=0 && y+oy<h,at);
            const pixel=(v+y+oy)*sheet.width+u+x+ox;
            assert.equal(sheet.data[4*pixel+3],255,at+" on body");
            if (mask) assert.ok(mask[pixel>>3] & (1<<(pixel&7)),at+" on boot");
            const [nx,ny]=cycle[(i+1)%8][j];
            assert.ok(Math.abs(nx-x)<=9 && Math.abs(ny-y)<=9,at+" continuity");
            if (dir>4) assert.deepEqual(walkingAnkles(job,gender,facing,i),[[-1-x,y,-side]],at);
          }
        }
      }
    }
  }
});

const server = Date.UTC(2026,0,1);
const at = ms=>new Date(server+ms).toISOString();
const snapshot = borrower=>({member_id:"me",artifact_chest:{artifacts:{
  1530:{total:1,loans:[{borrower:"other",expires_at:at(60000)}]},
  2630:{total:2,loans:[{borrower:"other2",expires_at:at(60000)},
    ...(borrower?[{borrower,expires_at:at(7200000)}]:[])]},
}}});

test("only my active loan applies, and the server deadline overrides a recent confirmation", t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const changes=[];
  const rental=createGuildRental(item=>changes.push(item),()=>{});
  rental.sync(snapshot("other"),at(0));
  assert.equal(rental.current(),undefined);
  rental.sync(snapshot("me"),at(0));
  t.mock.timers.tick(15000);
  rental.sync(snapshot("me"),at(7199000));
  t.mock.timers.tick(999);
  assert.equal(rental.current(),2630);
  t.mock.timers.tick(1);
  assert.deepEqual(changes,[2630,undefined]);
});

test("an offline borrower loses an unconfirmed bonus until the server verifies it",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const changes=[];
  let reads=0;
  const rental=createGuildRental(item=>changes.push(item),()=>reads++);
  rental.sync(snapshot("me"),at(0),100);
  t.mock.timers.tick(59899);
  assert.equal(rental.current(),2630);
  t.mock.timers.tick(1);
  assert.equal(rental.current(),undefined);
  assert.ok(reads>0);
  rental.sync(snapshot("me"),at(75000));
  assert.equal(rental.current(),2630);
  rental.sync(snapshot(null),at(76000));
  t.mock.timers.tick(7200000);
  assert.deepEqual(changes,[2630,undefined,2630,undefined]);
});

test("a cosmetic ID, missing member, expired or conflicting loans grant nothing",()=>{
  const rental=createGuildRental(()=>assert.fail("unexpected bonus"),()=>{});
  rental.sync({member_id:"me",artifact:1530},at(0));
  rental.sync({...snapshot("me"),member_id:undefined},at(0));
  rental.sync(snapshot("me"),at(7200000));
  rental.sync(snapshot("me"),"invalid");
  const conflict=snapshot("me");
  conflict.artifact_chest.artifacts[1530].loans[0].borrower="me";
  rental.sync(conflict,at(0));
  assert.equal(rental.current(),undefined);
});

test("recall, a lease change and a new rental cancel old timers",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const rental=createGuildRental(()=>{},()=>{});
  rental.sync(snapshot("me"),at(7199999));
  rental.sync(snapshot(null),at(7199999));
  assert.equal(rental.current(),undefined);
  rental.sync(snapshot("me"),at(0));
  t.mock.timers.tick(1);
  assert.equal(rental.current(),2630);
  rental.sync();
  assert.equal(rental.current(),undefined);
});

test("rental changes preserve HP ratio, never stack and restore baseline in solo and party runs",()=>{
  const base={str:2,agi:3,vit:4,int:5,dex:6,luk:7,maxHp:100,speedMult:1,damageMult:2,damageReduction:.2};
  for (const standaloneParty of [undefined,{}]) {
    const game={guildExpedition:true,standaloneParty,stats:{...base},hp:50,recomputeStats(){
      this.stats={...base};
      applyGuildAttributes(this.stats,this.guildArtifact);
      applyGuildBoots(this.stats,this.guildArtifact);
      this.stats.maxHp=Math.round(this.stats.maxHp);
    }};
    for (const hp of [50,0]) {
      game.hp=hp;
      for (const [id,expected] of [
        [2410,{maxHp:112,speedMult:1.12}],
        [2630,{str:10,agi:11,vit:12,int:13,dex:14,luk:15}],
        [2629,{str:17,int:20,dex:21}],
        [5022,{damageReduction:.2+.1}],
        [1530,{damageMult:2.2}],
        [undefined,{}],
      ]) {
        refreshGuildArtifact(game,id);
        refreshGuildArtifact(game,id);
        assert.deepEqual(game.stats,{...base,...expected});
        assert.equal(game.hp/game.stats.maxHp,hp/base.maxHp);
      }
    }
    game.guildExpedition=false;
    for (const item of [1530,2629,2410,2630,5022]) assert.equal(setGuildArtifact(game,item),false);
  }
});

test("the helm overlays town headgear and never changes saved gear",()=>{
  const gear=Object.freeze({headTop:1,headMid:2,headLow:3});
  assert.deepEqual(guildTownEquip(gear,5022),{headTop:5022,headMid:undefined,headLow:3});
  assert.equal(guildTownEquip(gear,1530),gear);
  assert.equal(guildTownEquip(gear),gear);
});

test("the necklace follows body frames, stays under hair and shows a clasp from behind",()=>{
  const {frames,actions}=JSON.parse(readFileSync(new URL(
    "../ro-survivors-frontend-2026-12-02/assets/parts/body_mage_f.json",import.meta.url),"utf8"));
  const textures=frames.map(()=>({}));
  const body={visible:true}, shield={visible:false,alpha:1};
  const sprite={visible:true,sprites:new Map([["body",body]]),children:[shield,body],
    sheets:{body:{textures,action:name=>actions[name]}}};
  function pose(actionName,dir,frame=0) {
    Object.assign(sprite,{actionName,dir});
    body.texture=textures[actions[actionName].dirs[dir][frame][0]];
    let result;
    drawGuildNecklace(sprite,(tile,x,y,width,height,color,alpha,depth)=>{
      result={tile,x,y,width,alpha,depth};
    },.8);
    return result;
  }
  const front=pose("idle",0);
  assert.equal(front.alpha,.8);
  assert.ok(front.depth>28 && front.depth<28.6);
  assert.deepEqual(pose("idle",0,2),front);
  assert.equal(pose("walk",0,2).y,front.y-3);
  assert.equal(pose("sit",0).y,28);
  assert.equal(pose("ready",0).width,pose("ready",1).width);
  assert.equal(pose("idle",2).width,-pose("idle",6).width);
  shield.visible=true;
  const back=pose("idle",4);
  assert.notEqual(back.tile,front.tile);
  assert.ok(back.depth>28.6 && back.depth<29.2);
  assert.equal(pose("dead",0),undefined);
  body.visible=false;
  assert.equal(pose("idle",0),undefined);
});

test("a mounted Crusader keeps rental footsteps without changing the rider or following a teleport",()=>{
  const sprite={sheets:{bodyJob:"crusader_peco",gender:"m"},visible:true,alpha:1};
  const player={x:0,y:0,view:{visible:true,alpha:1},sprite,equip:{shoes:2410}};
  const centers=[],tiles=[];
  const scene={player,guildExpedition:true,guildFeathers:{
    center(x,y){centers.push([x,y]);},draw(tile){tiles.push(tile);},flush(){},
  }};
  function frame(time,x,item,quality) {
    scene.time=time;
    player.x=x;
    centers.length=tiles.length=0;
    renderGuildArtifacts(scene,()=>({}),item,undefined,quality);
    assert.equal(sprite.guildOutfit,undefined);
    return centers.length;
  }
  assert.equal(frame(0,0),0);
  assert.equal(frame(.2,40),0); // A shoe in the loadout is not a rental.
  assert.equal(frame(.3,40,2410),0);
  assert.equal(frame(.4,40,2410),0);
  assert.equal(frame(.6,76,2410),1);
  assert.equal(frame(.8,83,2410),1);
  assert.deepEqual(centers,[[40,4]]);
  assert.ok(tiles.includes(3));
  assert.equal(frame(1,83,2410,"low"),1);
  assert.deepEqual(tiles,[0]);
  for (const time of [1.4,1.8,2.1]) assert.equal(frame(time,83,2410),1);
  assert.equal(frame(2.2,83,2410),0);
  assert.equal(frame(2.4,120,2410),1);
  assert.equal(frame(2.6,800,2410),0);
  assert.equal(frame(2.8,840,2410),1);
  assert.equal(frame(3,840,2410,"off"),0);
  assert.equal(frame(3.1,840,2410),0);
  assert.equal(frame(3.3,880,2410),1);
  assert.equal(frame(3.4,880),0);
  assert.equal(frame(3.5,880,2410),0);
});

test("the necklace leaves ordinary and boss drop rates and the ordinary monster cap intact",()=>{
  const main=readFileSync(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js",import.meta.url),"utf8");
  const begin=main.indexOf("dropEnemyGear(enemy,");
  const end=main.indexOf("\nrollGearQuality(",begin);
  assert.ok(begin>=0 && end>begin);
  let roll=.21;
  const drop=vm.runInNewContext("({"+main.slice(begin,end)+"}).dropEnemyGear",{
    qi:{enemy:[{id:123,rate:.1}]},ge:()=>roll,Fl:()=>1,ry:(_,rate)=>rate,
  });
  const game={guildExpedition:true,mobLoot:0,drops:0,rollGearQuality:()=>1,dropPickup(){this.drops++;}};
  const mob={def:{id:"enemy"}};
  drop.call(game,mob,0,1,1);
  assert.equal(game.drops,0);
  setGuildArtifact(game,2630);
  const boss={def:{id:"enemy",boss:"mvp",gearRollChance:.2}};
  drop.call(game,mob,0,1,1);
  drop.call(game,boss,0,1,1);
  assert.equal(game.drops,0);
  roll=.19;
  drop.call(game,mob,0,1,1);
  drop.call(game,mob,0,1,1);
  assert.equal(game.drops,1);
  drop.call(game,boss,0,1,1);
  assert.equal(game.drops,2);
  setGuildArtifact(game);
  drop.call(game,boss,0,1,1);
  assert.equal(game.drops,3);
});

test("the necklace grants no extra shared loot, even on a reconnect",t=>{
  t.mock.method(Math,"random",()=>.099);
  for(const item of [undefined,2630]){
    const got=[];
    const game={guildExpedition:true,standaloneParty:{},netGot:kind=>got.push(kind)};
    setGuildArtifact(game,item);
    const loot=createSharedPartyLoot(game);
    for (const kind of ["egg","loot","card"]) {
      assert.equal(loot.receive({kind,id:kind}),true);
      assert.equal(loot.receive({kind,id:kind}),false);
    }
    assert.deepEqual(got,["egg","loot","card"]);
  }
});

test("hammer costumes cover exactly the three job families with native sheets, including mounts",()=>{
  const manifest=JSON.parse(readFileSync(new URL(
    "../ro-survivors-frontend-2026-12-02/assets/manifest.json",import.meta.url),"utf8"));
  for (const [job,genders] of Object.entries(manifest.characters.bodies)) {
    for (const gender of Object.keys(genders)) {
      const sheet=manifest.equipment.weapons[job]?.[gender]?.[1530];
      assert.equal(canHoldGuildHammer(job),!!sheet,job+" "+gender);
    }
  }
  for (const job of ["swordsman","acolyte","merchant","knight_peco","high_priest","creator"]) {
    assert.equal(canHoldGuildHammer(job),true);
  }
  for (const job of ["mage","wizard","archer","thief","novice",undefined]) {
    const weapon={},sprite={sheets:{bodyJob:job,weapon}};
    syncGuildOutfit(sprite,1530,()=>assert.fail("unexpected hammer request"));
    assert.equal(sprite.guildOutfit,undefined);
    assert.equal(sprite.sheets.weapon,weapon);
    const stats={damageMult:1};
    applyGuildAttributes(stats,1530);
    assert.equal(stats.damageMult,1.1);
  }
});

test("rented hammers float beside non-wielders without taking over the weapon layer",()=>{
  const makePlayer=x=>({
    x,y:26,view:{visible:true,alpha:.8,groundLift:2},
    sprite:{sheets:{bodyJob:"archer",weapon:{}},visible:true,alpha:.5,dir:1,actionName:"ready"},
  });
  const player=makePlayer(31), other=makePlayer(54);
  const weapon=player.sprite.sheets.weapon;
  const peers=new Map([["guest",{player:other,look:{}}]]);
  let loaded=false;
  const draws=[];
  const scene={player,guildExpedition:true,time:0,guildFx:{
    hammerReady:()=>loaded, center(x,y,lift){this.position=[x,y,lift];},
    draw(tile,x,y,w,h,color,alpha){draws.push({position:this.position,x,y,w,h,alpha});},flush(){},
  }};
  function frame(item) {
    draws.length=0;
    renderGuildArtifacts(scene,()=>({}),item,peers);
    assert.equal(player.sprite.sheets.weapon,weapon);
    assert.equal(player.sprite.guildOutfit,undefined);
    return draws.length;
  }
  assert.equal(frame(1530),0); // no placeholder while loading
  loaded=true;
  assert.equal(frame(),0); // recalled before the texture arrived
  assert.equal(frame(1530),1);
  const start=draws[0];
  assert.deepEqual(start.position,[31,26,2]);
  assert.equal(start.alpha,.4);
  assert.deepEqual([start.x,start.y,start.w,start.h],[44,84,-50,50]);
  // A wizard and a bow user share the same height and grip orientation.
  player.sprite.sheets.weaponType="활";
  assert.equal(frame(1530),1);
  assert.deepEqual(draws[0],start);
  other.sprite.sheets.bodyJob="wizard";
  peers.get("guest").look.artifact=1530;
  assert.equal(frame(1530),2);
  assert.deepEqual(draws[0],{...start,position:[54,26,2]});
  delete peers.get("guest").look.artifact;
  player.x+=20;
  player.sprite.dir=7;
  player.sprite.actionName="attack2";
  scene.time=.5;
  assert.equal(frame(1530),1);
  assert.deepEqual(draws[0].position,[51,26,2]);
  assert.equal(draws[0].x,start.x);
  assert.ok(draws[0].y>start.y);
  player.sprite.actionName="sit";
  assert.equal(frame(1530),1);
  assert.ok(draws[0].y<start.y);
  peers.get("guest").look.artifact=1530;
  assert.equal(frame(1530),2);
  assert.equal(frame(),1);
  assert.deepEqual(draws[0].position,[54,26,2]);
  other.view.visible=false;
  assert.equal(frame(),0);
  other.view.visible=true;
  other.dead=true;
  assert.equal(frame(),0);
  other.dead=false;
  peers.set("guest",{avatar:{player:other},look:{artifact:1530}});
  assert.equal(frame(),0);
  peers.get("guest").artifact=1530;
  assert.equal(frame(),1);
  other.sprite.actionName="dead";
  assert.equal(frame(),0);
});

test("recall or change of job prevents a late hammer load from replacing the equipped weapon",async()=>{
  const sheets={bodyJob:"acolyte",gender:"f",weapon:{}};
  let resolve, refreshed=0;
  const sprite={sheets,refresh(){refreshed++}};
  const request=(job,gender)=>{
    assert.equal(job,"acolyte");
    assert.equal(gender,"f");
    return new Promise(r=>{resolve=r});
  };
  for (const changeJob of [false,true]) {
    syncGuildOutfit(sprite,1530,request);
    const {loading,pose}=sprite.guildOutfit;
    assert.equal(pose.call(sprite.guildOutfit,sprite),undefined);
    if (changeJob) sprite.sheets={bodyJob:"mage",weapon:{}};
    syncGuildOutfit(sprite,changeJob?1530:undefined,request);
    resolve({});
    await loading;
    assert.equal(sprite.guildOutfit,undefined);
  }
  assert.equal(refreshed,2);
});
