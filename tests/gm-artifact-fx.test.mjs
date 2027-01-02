import test from "node:test";
import assert from "node:assert/strict";
import {trainerGuildStats, setGuildArtifact, refreshGuildArtifact} from "../ro-survivors-frontend-2026-12-02/standalone-guild-artifacts.js";
import {renderGuildArtifacts} from "../ro-survivors-frontend-2026-12-02/standalone-guild-artifact-fx.js";

test("GM uses each real bonus once, independent of a loan, refresh or recall", () => {
  const run = { guildExpedition:true, hp:560, recomputeStats() {
    const stats = this.stats = {str:0,int:0,dex:0,agi:0,vit:0,luk:0,damageMult:1,
      damageReduction:0,speedMult:1,maxHp:1000};
    trainerGuildStats.applyGuildAttributes(stats,this.guildArtifact);
    trainerGuildStats.applyGuildBoots(stats,this.guildArtifact);
  }};
  setGuildArtifact(run);
  run.recomputeStats();
  for (const item of [1530,2410,2629,2630,5022,undefined]) {
    refreshGuildArtifact(run,item);
    assert.equal(run.guildArtifact,item);
    assert.equal(run.hp,560);
    assert.deepEqual(run.stats, {str:23,int:23,dex:23,agi:8,vit:8,luk:8,
      damageMult:1.1,damageReduction:.1,speedMult:1.12,maxHp:1120});
  }
});

test("both visual layers follow the local player only, independent of real weapons and peer loans", () => {
  const player = job => ({x:10,y:5,view:{visible:true,alpha:1},
    sprite:{sheets:{bodyJob:job,weapon:{},secondWeapon:{}},visible:true,alpha:1,actionName:"ready"}});
  const mine = player("blacksmith"), peer = player("wizard");
  const {weapon,secondWeapon} = mine.sprite.sheets;
  const peers = new Map([[7,{player:peer,look:{}}]]);
  const hammers = [], feathers = [];
  const batch = out => {
    let px;
    return {center(x){px=x;},draw(id,offset,height){out.push([px,id,offset,height]);},
      flush(){},hammerReady:()=>true};
  };
  const scene = {player:mine, guildExpedition:true, guildFx:batch(hammers), guildFeathers:batch(feathers)};
  function frame(time,x,item,quality="high",enabled=true) {
    hammers.length = feathers.length = 0;
    scene.time=time; mine.x=x; peer.x=x+90;
    renderGuildArtifacts(scene,()=>({}),item,peers,quality,enabled);
    assert.equal(mine.sprite.sheets.weapon,weapon);
    assert.equal(mine.sprite.sheets.secondWeapon,secondWeapon);
    assert.equal(mine.sprite.guildOutfit,undefined);
    return [hammers.length,feathers.filter(f=>f[1]!==3).length];
  }
  assert.deepEqual(frame(0,10,undefined,"high",false),[0,0]);
  assert.deepEqual(frame(.1,10),[1,0]);
  assert.deepEqual(frame(.3,50,1530),[1,1]);
  assert.equal(hammers[0][2],44);
  mine.sprite.sheets.bodyJob="crusader_peco";
  assert.deepEqual(frame(.6,50,2410,"low"),[1,1]);
  mine.sprite.sheets.bodyJob="sniper";
  assert.equal(feathers.length,1);
  mine.sprite.sheets.falcon={};
  assert.deepEqual(frame(.8,90),[1,2]);
  assert.equal(hammers[0][2],88);
  assert.ok(feathers.some(f=>f[1]===3));
  assert.deepEqual(frame(1,90,undefined,"off"),[0,0]);
  assert.deepEqual(frame(1.2,90),[1,0]);
  assert.deepEqual(frame(1.4,132),[1,1]);
  assert.deepEqual(frame(1.6,400),[1,0]);
  mine.dead=true;
  assert.deepEqual(frame(1.8,400),[0,0]);
  peers.get(7).look.artifact=1530;
  assert.deepEqual(frame(2,400),[1,0]);
  assert.equal(hammers[0][0],490);
  mine.dead=false;
  assert.deepEqual(frame(2.2,400),[2,0]);
  assert.deepEqual(frame(2.4,440,undefined,"high",false),[1,0]);
});
