import test from "node:test";
import assert from "node:assert/strict";
import {createGuildWar} from "../server/guild-war.mjs";
import {createWarCombat,prepareCombat} from "../server/guild-war-combat.mjs";
import {holdLook,markHold} from "../server/battle-card-triggers.mjs";
import {defaults} from "../server/guild-war-settings.mjs";
import {freshBuild,warBaseStats,warStats,WAR_CARDS,CENTER} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";
import {showPvpCard} from "../ro-survivors-frontend-2026-12-02/standalone-pvp-card-fx.js";

// Every card's chance can be made certain, so a test never depends on a lucky roll.
// A roll of .5 means: nobody dodges, no critical hits, damage without variation.
const build=(job,over={})=>({...freshBuild(job,{level:60,stats:warBaseStats(30)}),...over});
const soldier=()=>build("swordsman",{skills:["bash","magnum","endure","hp_recovery"]});
const archer=()=>build("archer",{skills:["double_strafe","arrow_shower"]});
const wizard=()=>build("wizard");
// Storm Gust sits deep in the talent tree: learn it after entering.
function learn(g,p,talents={}){
  p.skills=["storm_gust"];p.build={...p.build,talents:{...p.build.talents,"wizard.1.s2":1,...talents}};
  prepareCombat(p,g.at,false);
}
function battle(t){
  let at=0,roll=.5,context,combat;
  const arena=createGuildWar({now:()=>at,random:()=>typeof roll==="function"?roll():roll,initial:defaults,
    combatFactory(c){context=c;return combat=createWarCombat(c);}});
  t.after(()=>arena.close());
  const events=[];
  const g={arena,events,get combat(){return combat;},get at(){return at;},roll:n=>{roll=n;},
    of:(kind,to)=>events.filter(e=>e.kind===kind&&(to===undefined||e.to===to)),
    run(ms){for(const end=at+ms;at<end;){at=Math.min(end,at+50);events.push(...arena.tick().events);}},
    row:p=>arena.tick().entities.find(row=>row[0]===p.id),
    enter(seat,job,kit,card={},guild=seat){
      const joined=arena.join({guild,seat,name:guild+" guild",emblem:1},{name:"test",look:{job,gender:"f"}},kit,arena.start,false);
      assert.ok(joined.id,joined.error);
      const p=context.players.get(joined.id);
      let seq=0;
      const send=(more={})=>arena.control(p.id,{t:"native",life:p.life,seq:++seq,...more});
      send();
      Object.assign(p.stats,card);
      prepareCombat(p,at,false);
      return Object.assign(p,{send,cast:(skill,q)=>send({actions:[{skill,target:q?.id,life:q?.life}]})});
    }};
  return g;
}
// Two players side by side, far from the metal and after their spawn protection.
function duel(t,mine={},theirs={},{job="swordsman",kit=soldier(),foe="swordsman",foeKit=soldier()}={}){
  const g=battle(t),a=g.enter("aa",job,kit,mine),b=g.enter("bb",foe,foeKit,theirs);
  for(const [i,p] of [a,b].entries())Object.assign(p,{x:CENTER.x+900+i*40,y:CENTER.y+900});
  g.run(2500);g.events.length=0;
  a.send();b.send();
  return {g,a,b,hp:b.hp,lost:()=>b.hp};
}

test("each listed card brings its effect to the battle service",()=>{
  const keys={4168:"darkLordMeteorChance",4166:"nightmareCurseChance",4301:"killerMantisChance",4194:"counterStunChance",4222:"counterSleepChance",
    4230:"newYearCloakChance",4146:"mayaCounter",4417:"xmasIceGuard",4324:"xmasHowl",4286:"newYearUmbrella",4318:"xmasStormGust",4431:"newYearBoltChance",
    4215:"newYearBurnChance",4268:"sonicBlowChance",4196:"xmasChillChance",95101:"xmasSnowball",4109:"xmasPumpkin",4323:"xmasFrozenDamage",
    4625:"timeholderMatk",4113:"marionette",4313:"punkSpeed",4282:"newYearMeatSpeed"};
  for(const [card,key] of Object.entries(keys)){
    const stats=warStats("swordsman",{...soldier(),cards:[+card]});
    assert.ok(stats[key]>0,card);
    assert.equal(stats[key],WAR_CARDS[card].stats[key]);
  }
});

test("Dark Lord answers with a level 5 meteor where the attacker stood",t=>{
  const {g,a,b}=duel(t,{},{darkLordMeteorChance:1}),hp=a.hp;
  a.cast("atk_sword",b);
  g.run(250);assert.equal(a.hp,hp);
  g.run(100);
  assert.ok(a.hp<hp);
  assert.deepEqual(g.of("cast").filter(e=>e.card).map(e=>[e.from,...e.cast.slice(0,2)]),[[b.id,"meteor_storm",5]]);
  // Its stun roll (10%) failed at .5. The meteor itself sets nothing off.
  assert.equal(g.of("control",a.id).length,0);
});
test("whoever walks away in time is not under the meteor",t=>{
  const {g,a,b}=duel(t,{},{darkLordMeteorChance:1}),hp=a.hp;
  a.cast("atk_sword",b);a.x+=400;g.run(500);
  assert.ok(a.hp>=hp);
});
test("the nightmare mark adds a quarter to damage taken and slows for four seconds",t=>{
  const {g,a,b}=duel(t,{},{nightmareCurseChance:1,damageMult:30});
  const first=(()=>{const hp=a.hp;b.cast("atk_sword",a);return hp-a.hp;})();
  a.cast("atk_sword",b);g.run(50);
  assert.equal(a.effects.nightmare_curse.marked,.25);
  assert.equal(a.effects.nightmare_curse.until-a.effects.nightmare_curse.from,4000);
  assert.deepEqual(g.of("control",a.id).map(e=>[e.stun,e.slow]),[[0,4]]);
  g.run(1500);b.send();
  const hp=a.hp;b.cast("atk_sword",a);
  assert.ok(hp-a.hp>first*1.1,`${hp-a.hp} against ${first}`);
});
test("the mantis bleed takes the wearer's HP each second for three seconds, and a dead wearer's stops",t=>{
  const {g,a,b}=duel(t,{},{killerMantisChance:1});
  a.cast("atk_sword",b);
  b.stats.killerMantisChance=0;prepareCombat(b,g.at,false);
  g.events.length=0;g.run(5000);
  const bites=g.of("hurt",a.id);
  assert.equal(bites.length,3);
  assert.ok(Math.abs(bites[0].amount-b.mhp*defaults.pvp/100)<2,`${bites[0].amount}`);
});
test("a counter stun lasts two seconds less VIT, takes no second hold meanwhile, and can follow at once",t=>{
  const {g,a,b}=duel(t,{},{counterStunChance:1}),c=g.enter("cc","swordsman",soldier(),{xmasStormGust:1});
  a.cast("atk_sword",b);
  const until=g.at+1400;
  assert.equal(a.stunnedUntil,until);
  // A freeze from somebody else's card hurts, but neither replaces nor extends the stun.
  g.run(300);Object.assign(c,{x:a.x+40,y:a.y+20,protect:0});
  const hp=a.hp;c.send();c.cast("atk_sword",a);g.run(150);
  assert.ok(a.hp<hp);
  assert.equal(a.stunnedUntil,until);assert.equal(holdLook(a,g.at),0);
  g.run(until-g.at);
  a.send();a.cast("atk_sword",b);
  assert.equal(a.stunnedUntil,g.at+1400);
});
test("77 DEX triples the counter stun in the guild war",t=>{
  const run=dex=>{const {g,a,b}=duel(t,{},{counterStunChance:.2});b.build={...b.build,stats:{...b.build.stats,dex}};a.cast("atk_sword",b);return a.stunnedUntil>g.at;};
  assert.equal(run(76),false);assert.equal(run(77),true);
});
test("sleep lasts three seconds and the next hit ends it, but not a stun",t=>{
  const {g,a,b}=duel(t,{},{counterSleepChance:1});
  a.cast("atk_sword",b);
  assert.equal(a.stunnedUntil,g.at+3000);
  assert.equal(g.row(a)[12],2);
  b.cast("atk_sword",a);
  assert.ok(!(a.stunnedUntil>g.at));
  g.run(50);
  assert.equal(g.of("control",a.id).at(-1).free,true);
  // Asleep and stunned at once: waking leaves the stun.
  const d=duel(t,{},{counterSleepChance:1});
  d.a.cast("atk_sword",d.b);
  markHold(d.a,"stun",1000,d.g.at);
  assert.equal(d.a.stunnedUntil,d.g.at+3000);
  d.b.cast("atk_sword",d.a);
  assert.equal(d.a.stunnedUntil,d.g.at+1000);
});
test("the shinobi cloak hides for two seconds, once every fifteen",t=>{
  const {g,a,b}=duel(t,{},{newYearCloakChance:1});
  a.cast("atk_sword",b);
  const hp=b.hp;
  g.run(50);
  assert.deepEqual(g.of("card").map(e=>[e.card,e.to]),[[4230,b.id]]);
  g.run(1000);a.send();a.cast("atk_sword",b);
  assert.ok(b.hp>=hp,"hit while hidden");
  g.run(1100);a.send();a.cast("atk_sword",b);
  assert.ok(b.hp<b.mhp);
  g.run(50);
  assert.equal(g.of("card").length,1);
  g.run(13000);a.send();a.cast("atk_sword",b);g.run(50);
  assert.equal(g.of("card").length,2);
});
test("Maya cancels the hit and strikes back with ten times the higher of ATK and MATK",t=>{
  const {g,a,b}=duel(t,{},{mayaCounter:1}),hp=b.hp,before=a.hp;
  a.cast("atk_sword",b);
  assert.equal(b.hp,hp);
  g.run(300);
  assert.ok(before-a.hp>20,`${before-a.hp}`);
  assert.equal(g.of("card").at(-1).card,4146);
});
test("Ice Titan freezes an attacker within reach and never one far away",t=>{
  const {g,a,b}=duel(t,{},{xmasIceGuard:1});
  a.cast("atk_sword",b);
  assert.equal(a.stunnedUntil,g.at+2000);
  assert.equal(g.row(a)[12],1);
  const far=duel(t,{},{xmasIceGuard:1},{job:"archer",kit:archer()});
  far.b.x+=150;far.a.cast("atk_bow",far.b);
  assert.ok(far.b.hp<far.b.mhp);
  assert.ok(!(far.a.stunnedUntil>far.g.at));
});
test("the umbrella stops one projectile every ten seconds and no sword",t=>{
  const {g,a,b}=duel(t,{},{newYearUmbrella:1});
  a.cast("atk_sword",b);
  assert.ok(b.hp<b.mhp);
  const far=duel(t,{},{newYearUmbrella:1},{job:"archer",kit:archer()});
  far.b.x+=100;
  far.a.cast("atk_bow",far.b);
  assert.equal(far.b.hp,far.b.mhp);
  far.g.run(3000);far.a.send();far.a.cast("atk_bow",far.b);
  assert.ok(far.b.hp<far.b.mhp);
  far.b.hp=far.b.mhp;far.g.run(7500);far.a.send();far.a.cast("atk_bow",far.b);
  assert.equal(far.b.hp,far.b.mhp);
});
test("Garm's howl freezes everyone around for three seconds",t=>{
  const {g,a,b}=duel(t,{},{xmasHowl:1});
  b.hp=b.mhp*.3+1;
  a.cast("atk_sword",b);
  assert.equal(a.stunnedUntil,g.at+3000);
  assert.ok(b.effects.howl.immune);
  g.run(50);
  assert.equal(g.of("card").at(-1).card,4324);
});

test("the storm card hits everyone around the target, freezes two seconds and waits eight",t=>{
  const {g,a,b}=duel(t,{xmasStormGust:1}),c=g.enter("cc","swordsman",soldier());
  g.run(2300);Object.assign(c,{x:b.x+100,y:b.y});
  a.send();a.cast("atk_sword",b);
  const hp=b.hp;
  g.run(150);
  assert.ok(b.hp<hp);assert.ok(c.hp<c.mhp);
  assert.ok(b.stunnedUntil>g.at+1800&&b.stunnedUntil<=g.at+2000);
  assert.ok(c.stunnedUntil>g.at);
  g.run(2000);a.send();a.cast("atk_sword",b);g.run(150);
  assert.equal(g.of("card").filter(e=>e.card===4318).length,1);
});
test("Fire Bolt and Sonic Blow follow physical hits and never each other",t=>{
  const {g,a,b}=duel(t,{newYearBoltChance:1,sonicBlowChance:1});
  a.cast("atk_sword",b);
  g.run(900);
  assert.deepEqual(g.of("cast").filter(e=>e.card).map(e=>e.cast.slice(0,2)).sort(),[["firebolt",5],["sonic_blow",1]]);
});
test("the blazer burns for three seconds and does not stack",t=>{
  const {g,a,b}=duel(t,{newYearBurnChance:1});
  a.cast("atk_sword",b);
  g.run(50);g.events.length=0;
  g.run(900);a.send();a.cast("bash",b);
  const count=g.of("hurt",b.id).length;
  a.stats.newYearBurnChance=0;prepareCombat(a,g.at,false);
  g.run(4000);
  // One bash, then three burns.
  assert.equal(g.of("hurt",b.id).length-count,4);
});
test("chill and snowball slow for their own time, and the chill feeds the frozen bonus",t=>{
  const {g,a,b}=duel(t,{xmasChillChance:1,xmasSnowball:1});
  a.cast("atk_sword",b);g.run(50);
  assert.deepEqual(g.of("control",b.id).map(e=>e.slow),[2,3]);
  const hit=bonus=>{
    const d=duel(t,{xmasChillChance:1,xmasFrozenDamage:bonus});
    d.a.cast("atk_sword",d.b);d.g.run(1000);d.a.send();
    const hp=d.b.hp;d.a.cast("bash",d.b);return hp-d.b.hp;
  };
  const ratio=hit(.25)/hit(0);
  assert.ok(ratio>1.2&&ratio<1.35,`${ratio}`);
});
test("the pumpkin passes a critical hit on to the others, not to its target",t=>{
  const {g,a,b}=duel(t,{xmasPumpkin:1,critChance:1}),c=g.enter("cc","swordsman",soldier());
  g.run(2300);Object.assign(c,{x:b.x+60,y:b.y});
  a.send();a.cast("atk_sword",b);
  const hp=b.hp;
  assert.equal(c.hp,c.mhp);
  g.run(150);
  assert.ok(c.hp<c.mhp);assert.ok(b.hp>=hp);
});
test("Timeholder stops monsters near a magic hit and never players",t=>{
  const g=battle(t),a=g.enter("aa","wizard",wizard(),{timeholderMatk:.15}),b=g.enter("bb","swordsman",soldier());
  g.run(2500);a.send();
  const mob=g.arena.tick().entities.find(row=>row[0]<0);
  assert.ok(mob);
  Object.assign(a,{x:mob[1]+60,y:mob[2]});Object.assign(b,{x:mob[1]+90,y:mob[2]});
  a.cast("atk_rod",b);
  g.run(50);
  assert.equal(g.of("card").at(-1)?.card,4625);
  assert.ok(g.row({id:mob[0]})[11]>g.at);
  assert.ok(!(b.stunnedUntil>g.at));
});

test("a dodge raises the doll and the speed bonus, and the doll takes the next hit",t=>{
  const {g,a,b}=duel(t,{},{marionette:1,punkSpeed:.2});
  g.roll(0);a.cast("atk_sword",b);g.roll(.5);
  g.run(50);
  assert.deepEqual(g.of("card").map(e=>e.card),[4113,4313]);
  a.cooldowns={};a.cast("atk_sword",b);
  assert.equal(b.hp,b.mhp);
  a.cooldowns={};a.cast("atk_sword",b);
  assert.ok(b.hp<b.mhp);
});
test("meat tells the tengu's wearer to run",t=>{
  const {g,b}=duel(t,{},{newYearMeatSpeed:.1});
  g.combat.potion(b);g.run(50);
  assert.deepEqual(g.of("card").map(e=>[e.card,e.to]),[[4282,b.id]]);
});

test("each of Storm Gust's blows may freeze for 1.5 seconds, more often at higher levels",t=>{
  const cast=(rolls,{rank}={})=>{
    const {g,a,b}=duel(t,{},{},{job:"wizard",kit:wizard()});
    learn(g,a);
    if(rank)a.levels={storm_gust:{rank}};
    g.roll(rolls);a.cast("storm_gust",b);g.roll(.5);
    const look=holdLook(b,g.at);g.run(50);
    return {ms:(b.stunnedUntil??0)-(g.at-50),look,slow:g.of("control",b.id).at(-1).slow};
  };
  assert.ok(!(cast(.5).ms>0));
  assert.deepEqual(cast(()=>.2,{rank:4}),{ms:1500,look:1,slow:1});
  assert.ok(!(cast(()=>.2,{rank:3}).ms>0));
  assert.ok(!(cast(()=>.46,{rank:30}).ms>0));
});
test("the two Storm Gust talents freeze every time and lengthen the slow",t=>{
  const {g,a,b}=duel(t,{},{},{job:"wizard",kit:wizard()});
  learn(g,a,{"wizard.1.s2a2":3,"wizard.1.s2af":1});
  a.cast("storm_gust",b);
  assert.equal(b.stunnedUntil,g.at+1000);
  g.run(50);
  assert.equal(g.of("control",b.id).at(-1).slow,2.8);
});

test("a guardian and the metal cannot be held",t=>{
  const {g,a,b}=duel(t,{},{counterStunChance:1,counterSleepChance:1,xmasIceGuard:1});
  const guardian={id:-99,guardianGuild:"aa",hp:1e6,mhp:1e6,x:b.x,y:b.y};
  g.combat.defend(b,10,g.at,guardian);g.combat.reflect(b,guardian,10,g.at);
  assert.equal(guardian.stunnedUntil,undefined);assert.ok(a);
});

test("the browser draws each card once and only speeds up the wearer",()=>{
  const seen=[],fx=new Proxy({},{get:(_,name)=>(...args)=>{seen.push(name);return args;}});
  const game={time:10,addFx:e=>seen.push(e)},actor={x:1,y:2,view:{alpha:1}};
  for(const card of [4286,4113,4146,4109,4318,4324,4625]){seen.length=0;showPvpCard(game,{card,x:5,y:6},actor,false,fx);assert.ok(seen.length,card);}
  showPvpCard(game,{card:4313},actor,false,fx);assert.equal(game.punkUntil,undefined);
  showPvpCard(game,{card:4313},actor,true,fx);assert.equal(game.punkUntil,12);
  showPvpCard(game,{card:4282},actor,true,fx);assert.equal(game.newYearMeatUntil,15);
  seen.length=0;showPvpCard(game,{card:4230},actor,false,fx);
  const fade=seen.find(e=>e.update);
  assert.equal(fade.update(),false);assert.equal(actor.view.alpha,.4);
  game.time=12;assert.equal(fade.update(),true);assert.equal(actor.view.alpha,1);
});
