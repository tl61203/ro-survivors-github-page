import assert from "node:assert/strict";
import {test} from "node:test";
import {COLS, ROWS, DefenseBattle, MERCENARIES, operatorFrom, SKILLS, STEP, LIVES, suggestSquad} from "../ro-survivors-frontend-2026-12-02/standalone-tower-defense-rules.js";
import {readRecord,writeRecord} from "../ro-survivors-frontend-2026-12-02/standalone-tower-defense.js";

const hero = operatorFrom({id:"hero", name:"Knight", job:"knight", stats:{maxHp:1500, powerMelee:15}});
const squad = [hero, ...MERCENARIES.map(({id,job}) => operatorFrom({id,name:id,job}))];
const battle = gm => new DefenseBattle(squad, {seed:123,gm});
function foe(b,kind="leader") {
  const e = b.spawn({kind,route:"north"});
  Object.assign(e,{x:6,y:3,leg:8});
  return e;
}

test("GM can fill the entire field, with one distinct fighter per tile", () => {
  const roster = Array.from({length:COLS*ROWS+1}, (_,i) => ({...hero,own:true,id:"hero:"+i}));
  const b = new DefenseBattle(roster, {gm:true});
  for (let i=0; i<COLS*ROWS; i++) {
    const id = roster[i].id;
    assert.equal(b.blocked(id),null);
    assert.ok(b.deploy(id,i%COLS,Math.floor(i/COLS)));
    assert.equal(b.blocked(id),"deployed");
  }
  assert.equal(b.deployed,COLS*ROWS);
  assert.equal(b.deploy(roster.at(-1).id,0,0),null);
  assert.ok(b.retreat(roster[0].id));
  assert.ok(b.deploy(roster.at(-1).id,0,0));
  assert.equal(b.deployed,COLS*ROWS);
  const plain = battle(false);
  for (const c of plain.cards.slice(0,7)) c.unit = {};
  assert.equal(plain.blocked(plain.cards[7].op.id),"limit");
});

test("GM select-all and settlement keep all heroes and mercenaries separate from normal squads", () => {
  const roster = [...squad,...Array.from({length:20}, (_,i) => ({...hero,own:true,id:"hero:"+i}))];
  const all = suggestSquad(roster,true), normal = suggestSquad(roster);
  assert.equal(normal.length,8);
  assert.deepEqual([...all].sort(),roster.map(op=>op.id).sort());
  const data = new Map(), storage = {getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
  writeRecord(storage,"test",{squad:normal});
  writeRecord(storage,"test",{gmSquad:all});
  writeRecord(storage,"test",{stars:3,lives:LIVES});
  assert.deepEqual(readRecord(storage,"test"),{squad:normal,gmSquad:all,stars:3,lives:LIVES});
});

test("GM deployment and redeployment stay free after time, refunds, skills and kills", () => {
  const b = battle(true);
  assert.ok(b.cards.every(c => b.cost(c) === 0));
  const id = "merc_swordsman", u = b.deploy(id,7,3,2);
  assert.equal(u.spent,0);
  assert.equal(b.deploy("hero",7,3),null);
  u.sp = u.spMax;
  const e = foe(b,"goblin");
  assert.ok(b.useSkill(id));
  assert.ok(e.hp <= 0);
  assert.equal(b.points,Infinity);
  assert.ok(b.retreat(id));
  for (let i=0;i<5;i++) {
    assert.equal(b.blocked(id),null);
    assert.equal(b.cost(b.card(id)),0);
    assert.equal(b.deploy(id,7,3,2).spent,0);
    assert.ok(b.retreat(id));
  }
  b.advance(u.op.redeploy + 0.2);
  assert.equal(b.points,Infinity);
  const plain = battle(false);
  assert.equal(plain.points,12);
  assert.equal(plain.blocked("hero"),"points");
  assert.ok(plain.cost(plain.card(id)) > 0);
  assert.ok(plain.deploy(id,7,3,2));
  assert.ok(plain.retreat(id));
  assert.equal(plain.blocked(id),"cooldown");
});

test("GM multiplies final damage once on heroes, melee skills, magic and skill pulses", () => {
  function samples(gm) {
    const b = battle(gm);
    if (!gm) b.points=99;
    const knight = b.deploy("hero",7,3,2), mage = b.deploy("merc_wizard",6,4,3);
    const a = foe(b);
    a.hp = 1e7;
    b.strike(knight,a,1);
    mage.wait=0;
    b.updateUnit(mage,STEP);
    for (const task of b.pending.splice(0)) task.run();
    mage.sp = mage.spMax;
    assert.ok(b.useSkill(mage.op.id));
    b.updateUnit(mage,STEP);
    const hits = b.drain().filter(e => e.type==="hit");
    assert.equal(hits.filter(h => h.quiet).length,1);
    assert.equal(hits.length,3);
    b.retreat("hero");
    const assassin = b.deploy("merc_assassin",7,3,2);
    assassin.sp=assassin.spMax;
    assert.ok(b.useSkill(assassin.op.id));
    return [...hits, ...b.drain().filter(e => e.type==="hit")].map(e => e.damage);
  }
  const base=samples(false);
  assert.equal(base.length,4);
  assert.deepEqual(samples(true),base.map(n => 20*n));
});

test("GM doubles attacks without accelerating skill recharge or enemy movement", () => {
  function sample(gm) {
    const b = battle(gm), u = b.deploy("merc_archer",6,2,1), e = foe(b);
    e.hp=1e8;
    e.pause=6; // same stationary target for the entire five-second sample
    const moving=b.spawn({kind:"bruiser",route:"south"});
    moving.hp=1e8;
    for(let i=0;i<150;i++) b.step(STEP);
    return [b.drain().filter(e=>e.type==="attack").length,u.sp,moving.x,moving.y];
  }
  const [count,...rest]=sample(false);
  assert.equal(count,5);
  assert.deepEqual(sample(true),[count*2,...rest]);
});

test("GM shields heroes and mercenaries from melee, arrows and slam without disabling enemies", () => {
  for (const id of ["hero","merc_knight"]) {
    function incoming(gm) {
      const b=battle(gm);
      if (!gm) b.points=99;
      const u=b.deploy(id,7,3,2);
      u.wait=10;
      const attacker=foe(b,"goblin");
      attacker.blocker=u;
      u.blocking.push(attacker);
      foe(b,"archer");
      const boss=foe(b);
      boss.slam=.01;
      b.advance(1.6);
      const events=b.drain();
      for (const type of ["bite","shoot","slam"]) assert.ok(events.some(e=>e.type===type));
      const hits=events.filter(e=>e.type==="hurt").map(e=>e.enemy.kind).sort();
      assert.deepEqual(hits,gm ? [] : ["archer","goblin","leader"]);
      assert.ok(gm ? u.hp===u.maxHp : u.hp>0 && u.hp<u.maxHp);
      b.hurt(u,boss,1e6);
      assert.equal(u.card.unit,gm ? u : null);
      assert.equal(b.blocked(id),gm ? "deployed" : "cooldown");
    }
    incoming(true);
    incoming(false);
  }
});

test("All GM roles can hold a crowd including bosses and flyers and release them on retreat", () => {
  for (const {id} of squad) {
    const b=battle(true), unit=b.deploy(id,7,3,2);
    unit.wait=10; // let the full pack reach the tile without killing it
    const pack=Array.from({length:100},(_,i)=>foe(b,i%10 ? "goblin" : "leader"));
    const bird=b.spawn({kind:"condor",route:"northAir"});
    Object.assign(bird,{x:7,y:3});
    pack.push(bird);
    b.advance(2);
    assert.equal(unit.blocking.length,pack.length);
    assert.ok(pack.every(e=>e.blocker===unit));
    assert.equal(bird.blocker,unit);
    assert.ok(b.retreat(id));
    assert.equal(unit.blocking.length,0);
    assert.ok(pack.every(e=>e.blocker===null));
    const positions=pack.map(e=>e.x);
    b.advance(.2);
    assert.ok(pack.every((e,i)=>e.x>positions[i]));
    const replacement=b.deploy(id,7,3,2);
    replacement.wait=10;
    b.advance(.2);
    assert.ok(pack.every(e=>e.blocker===replacement));
  }
});

test("GM placement covers all 84 tiles, including grass, gates and camp, never outside or on another unit",()=>{
  const b=battle(true);
  for (const {id} of squad) {
    for (let y=0;y<7;y++) for(let x=0;x<12;x++) assert.ok(b.canPlace(id,x,y));
    for (const [x,y] of [[12,3],[7,-1],[-1,1],[5,7],[.5,2]]) assert.ok(!b.canPlace(id,x,y));
  }
  assert.ok(b.deploy("merc_wizard",0,0));
  assert.ok(!b.canPlace("hero",0,0));
  assert.equal(battle(false).canPlace("merc_wizard",0,0),false);
});

test("GM units intercept on the tile along both diagonal flight paths, not from adjacent tiles",()=>{
  for (const [route,y] of [["northAir",2],["southAir",4]]) {
    const b=battle(true), along=b.deploy("merc_hunter",3,y), off=b.deploy("hero",3,3);
    along.wait=off.wait=20;
    const e=b.spawn({kind:"condor",route});
    b.advance(2);
    assert.equal(e.blocker,null);
    b.advance(3);
    assert.equal(e.blocker,along);
    assert.equal(off.blocking.length,0);
    assert.ok(b.retreat("merc_hunter"));
    b.advance(1);
    assert.ok(e.x>3.5);
  }
});

test("GM attacks and damage skills hit every enemy once per shot or pulse, never allies",()=>{
  for (const {id} of squad) {
    const b=battle(true), u=b.deploy(id,11,6,0), ally=b.deploy(id==="hero"?"merc_priest":"hero",0,0);
    const targets=[foe(b),foe(b),b.spawn({kind:"condor",route:"northAir"}),b.spawn({kind:"goblin",route:"south"})];
    for(const e of targets)e.hp=1e8;
    assert.equal(b.inRange(u,ally),false,"support range remains local");
    assert.ok(targets.every(e=>b.inRange(u,e)));
    const check=()=>{
      const hits=b.drain().filter(e=>e.type==="hit");
      assert.deepEqual(hits.map(h=>h.enemy.id).sort(),targets.map(e=>e.id).sort(),id);
      assert.ok(hits.every(h=>h.damage>0));
    };
    u.wait=0;
    b.updateUnit(u,STEP);
    for(const task of b.pending.splice(0))task.run();
    check();
    u.sp=u.spMax;
    assert.ok(b.useSkill(id));
    if (u.op.skill==="storm_gust") b.updateUnit(u,STEP);
    if (["storm_gust","bash","sonic_blow"].includes(u.op.skill)) check();
    assert.equal(ally.hp,ally.maxHp);
  }
});

test("All GM skills auto-cast, wait for the appropriate target and recharge between uses",()=>{
  const exercised=new Set();
  for (const job of ["swordsman","merchant","knight","monk","crusader","assassin","hunter","wizard","priest"]) {
    const op=operatorFrom({id:job,name:job,job});
    exercised.add(op.skill);
    const b=new DefenseBattle([op],{gm:true,waves:[]});
    const u=b.deploy(job,11,6,0);
    u.sp=u.spMax-.01;
    b.updateUnit(u,STEP);
    const offensive=!["merchant","crusader","priest"].includes(job);
    if (offensive) {
      assert.equal(u.sp,u.spMax);
      assert.ok(!b.drain().some(e=>e.type==="skill"));
    }
    const target=b.spawn({kind:"condor",route:"northAir"});
    target.hp=1e9;
    target.pause=120;
    if (offensive) b.step(STEP);
    assert.equal(b.drain().filter(e=>e.type==="skill").length,1,job);
    assert.equal(u.sp,0);
    const duration=SKILLS[op.skill].duration??0;
    assert.equal(u.active,duration);
    b.advance(duration+u.spMax/u.op.spRate-.25);
    assert.ok(!b.drain().some(e=>e.type==="skill"),job);
    b.advance(.5);
    assert.equal(b.drain().filter(e=>e.type==="skill").length,1,job);
    assert.ok(b.retreat(job));
    b.advance(2);
    assert.ok(!b.drain().some(e=>e.type==="skill"));
  }
  assert.deepEqual(exercised,new Set(Object.keys(SKILLS)));
});

test("Normal defense waits for player input with full SP and a valid target",()=>{
  const b=battle(false), u=b.deploy("merc_swordsman",7,3,2);
  u.sp=u.spMax;
  foe(b);
  b.step(STEP);
  assert.equal(u.sp,u.spMax);
  assert.ok(!b.drain().some(e=>e.type==="skill"));
  assert.ok(b.useSkill(u.op.id));
});

test("GM camp still loses lives and can lose the battle", () => {
  const b=battle(true);
  b.advance(45);
  assert.ok(b.lives<LIVES && b.leaked>0);
  b.advance(240);
  assert.equal(b.state,"lost");
  assert.equal(b.lives,0);
});
