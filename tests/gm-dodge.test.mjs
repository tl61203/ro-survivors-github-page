import assert from "node:assert/strict";
import test from "node:test";
import { GmDodge } from "../ro-survivors-frontend-2026-12-02/gm-dodge.js";

const right={x:1,y:0};
function setup(){
  const dodge=new GmDodge(),player={x:0,y:0},run={player,time:1};
  function move(frames,goal=null){
    for(let i=0;i<frames;i++){
      const dir=dodge.steer(run,goal,180);
      if(dir){player.x+=3*dir.x;player.y+=3*dir.y;}
      run.time+=1/60;
    }
  }
  return {dodge,player,run,move};
}

test("dodge respects walls and both active lanes, then resumes pursuit",()=>{
  const {dodge,player,run,move}=setup();
  run.walk={walkable:(x,y)=>x<=0&&y>=0,lineClear:()=>true};
  dodge.warn({kind:"line",x:-180,y:0,ang:0,len:360,w:60},2);
  dodge.warn({kind:"line",x:0,y:-180,ang:Math.PI/2,len:360,w:60},2);
  move(57,right);
  assert.ok(player.x<-40&&player.y>40,JSON.stringify(player));
  run.walk=null;
  move(54,right);
  assert.ok(player.x>0);
  assert.equal(dodge.pending.length,0);
});

test("a rotating lane follows its decal and a cancelled lane stops steering",()=>{
  const {dodge,player,move}=setup();
  const visual={x:100,y:0,rotation:Math.PI/2,w:300,h:48,alpha:1};
  dodge.lane(visual,{});
  move(8);
  assert.equal(player.y,0);
  visual.rotation=0;
  move(25);
  assert.ok(Math.abs(player.y)>34);
  visual.disposed=true;
  move(6);
  assert.equal(dodge.pending.length,0);
});

test("safe sector and a shield prompt never force a retreat",()=>{
  const {run,dodge,player,move}=setup();
  run.raid={state:{shield:50,cast:"heavy"}};
  dodge.warn({kind:"ring",r:240,r0:30,x:-120,y:0,ang:0,safeHalf:.5},3);
  move(35);
  assert.deepEqual(player,{x:0,y:0});
});

test("avoid the Abbey pool on the replica, then release the route when it disappears",()=>{
  const {run,dodge,player,move}=setup();
  run.raid={replica:true,pools:[{x:40,y:0}]};
  run.script={raidPools:{radius:90}};
  move(40,right);
  assert.ok(Math.hypot(player.x-40,player.y)>90);
  run.raid.pools=[];
  move(10,right);
  assert.equal(dodge.direction,null);
});

test("only evade an imminent melee strike targeting this player",()=>{
  const {run,dodge,player,move}=setup();
  run.coop={replica:true};
  const enemy={x:42,y:0,def:{radius:26,damage:20,bossMelee:{reach:30}},attackCd:0};
  run.enemiesInRadius=()=>[enemy];
  move(12);
  enemy.netMine=true;
  enemy.basicStrike={target:{},at:run.time+.4};
  move(8);
  assert.deepEqual(player,{x:0,y:0});
  enemy.basicStrike={target:player,at:run.time+.4};
  move(20);
  assert.ok(Math.hypot(player.x-42,player.y)>56);
  enemy.stopped=()=>true;
  move(6);
  assert.equal(dodge.direction,null);
});
