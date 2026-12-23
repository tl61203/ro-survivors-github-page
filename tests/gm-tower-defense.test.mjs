import assert from "node:assert/strict";
import {test} from "node:test";
import {DefenseBattle, MERCENARIES, operatorFrom, STEP, LIVES} from "../ro-survivors-frontend-2026-12-02/standalone-tower-defense-rules.js";

const hero = operatorFrom({id:"hero", name:"Knight", job:"knight", stats:{maxHp:1500, powerMelee:15}});
const squad = [hero, ...MERCENARIES.map(({id,job}) => operatorFrom({id,name:id,job}))];
const battle = gm => new DefenseBattle(squad, {seed:123,gm});
function foe(b,kind="leader") {
  const e = b.spawn({kind,route:"north"});
  Object.assign(e,{x:6,y:3,leg:8});
  return e;
}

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

test("GM multiplies final damage once on heroes, melee skills, magic splash and skill pulses", () => {
  function samples(gm) {
    const b = battle(gm);
    if (!gm) b.points=99;
    const knight = b.deploy("hero",7,3,2), mage = b.deploy("merc_wizard",6,4,3);
    const a = foe(b), c = foe(b);
    a.hp = c.hp = 1e7;
    b.strike(knight,a,1);
    mage.wait=0;
    b.updateUnit(mage,STEP);
    for (const task of b.pending.splice(0)) task.run();
    mage.sp = mage.spMax;
    assert.ok(b.useSkill(mage.op.id));
    b.updateUnit(mage,STEP);
    const hits = b.drain().filter(e => e.type==="hit");
    assert.equal(hits.filter(h => h.quiet).length,2);
    assert.equal(hits.length,5);
    b.retreat("hero");
    const assassin = b.deploy("merc_assassin",7,3,2);
    assassin.sp=assassin.spMax;
    assert.ok(b.useSkill(assassin.op.id));
    return [...hits, ...b.drain().filter(e => e.type==="hit")].map(e => e.damage);
  }
  const base=samples(false);
  assert.equal(base.length,6);
  assert.deepEqual(samples(true),base.map(n => 20*n));
});

test("GM doubles attacks without accelerating skill recharge or enemy movement", () => {
  function sample(gm) {
    const b = battle(gm), u = b.deploy("merc_archer",6,2,1), e = foe(b);
    e.hp=1e8;
    e.pause=6; // same stationary target for the entire five-second sample
    const moving=b.spawn({kind:"bruiser",route:"south"}); // stays outside the archer's range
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

test("GM road units can hold a crowd including bosses and release every enemy on retreat", () => {
  for (const id of ["hero","merc_swordsman","merc_assassin","merc_crusader"]) {
    const b=battle(true), unit=b.deploy(id,7,3,2);
    unit.wait=10; // let the full pack reach the tile without killing it
    const pack=Array.from({length:100},(_,i)=>foe(b,i%10 ? "goblin" : "leader"));
    const bird=b.spawn({kind:"condor",route:"northAir"});
    Object.assign(bird,{x:7,y:3});
    b.advance(2);
    assert.equal(unit.blocking.length,pack.length);
    assert.ok(pack.every(e=>e.blocker===unit));
    assert.equal(bird.blocker,null);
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

test("GM camp still loses lives and can lose the battle", () => {
  const b=battle(true);
  b.advance(45);
  assert.ok(b.lives<LIVES && b.leaked>0);
  b.advance(240);
  assert.equal(b.state,"lost");
  assert.equal(b.lives,0);
});
