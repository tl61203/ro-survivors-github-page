// Card effects that fire by chance, for the guild war and the PK arena.
// Chances, seconds and ranges come from the same constants the cards use on an
// expedition. Damage goes through each mode's own PvP ratio and burst limit.
// A hit dealt by a card never sets off another card.
import {profiles} from "./guild-war-data.mjs";
import {stunMs} from "./pvp-stun.mjs";
import {tags as skillTags} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rewards.js";
import {targetNid} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";
import {BLEED_ON_HIT,METEOR_ON_HIT,NIGHTMARE_CURSE,SONIC_BLOW_ON_HIT} from "../ro-survivors-frontend-2026-12-02/standalone-card-triggers.js";
import {PRISON_SLEEP,PRISON_STUN} from "../ro-survivors-frontend-2026-12-02/standalone-glast-heim.js";
import {GARM_HOWL,GOBLIN_SNOWBALL,ICE_TITAN_GUARD,MARIN_CHILL,PUMPKIN,STORM_GUST} from "../ro-survivors-frontend-2026-12-02/standalone-xmas-cards.js";
import {PUNK,TIMEHOLDER} from "../ro-survivors-frontend-2026-12-02/standalone-clock-tower-cards.js";
import {MARIONETTE_MIRROR} from "../ro-survivors-frontend-2026-12-02/standalone-mirror-image.js";
import {BLAZER_BURN,KASA_BOLT,SHINOBI_CLOAK,UMBRELLA} from "../ro-survivors-frontend-2026-12-02/extensions/new-year/cards.js";
import {controlTime} from "../ro-survivors-frontend-2026-12-02/standalone-nameless-abbey.js";

// What a skill cast by a card gains over level 1, from its own level formula.
const LEVELS={
  [METEOR_ON_HIT.skill]:{level:METEOR_ON_HIT.level,damage:1.6,count:6,area:1.24},
  [KASA_BOLT.skill]:{level:KASA_BOLT.level,damage:1.5,count:3,area:1},
  [SONIC_BLOW_ON_HIT.skill]:{level:SONIC_BLOW_ON_HIT.level,damage:1,area:1},
};
const METEOR_DELAY=.3,BOLT_DELAY=.05;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);

// Short-lived state, never saved with a battle. Cooldowns outlive a defeat, the rest does not.
const states=new WeakMap();
function state(q){
  let st=states.get(q);
  if(!st)states.set(q,st={ready:{}});
  if(st.life!==q.life||!st.jobs)Object.assign(st,{life:q.life,jobs:[],dots:[],on:{},ice:0,cold:0,sleep:0,awake:0});
  return st;
}
export const isCold=(q,at)=>states.has(q)&&state(q).cold>at;
// How a held player looks: 1 frozen, 2 asleep, 0 stunned.
export function holdLook(q,at){
  if(!states.has(q))return 0;
  const st=state(q);
  return st.ice>at?1:st.sleep>at?2:0;
}
// Every hold goes through here, so that waking up never ends another one.
export function markHold(q,kind,ms,at){
  const st=state(q),until=at+ms;
  if(kind==="sleep"){
    if(!(st.sleep>at))st.awake=q.stunnedUntil??0;
    st.sleep=Math.max(st.sleep,until);
  }else if(st.sleep>at)st.awake=Math.max(st.awake,until);
  if(kind==="freeze"){st.ice=Math.max(st.ice,until);st.cold=Math.max(st.cold,until);}
  q.stunnedUntil=Math.max(q.stunnedUntil??0,until);
}
export function markChill(q,ms,at){const st=state(q);st.cold=Math.max(st.cold,at+ms);}

export function createCardTriggers({siege,targets,stats,level,random,record,strike,outgoing,skillMods,hpScale,put,onDamage}){
  let own=null;
  const strongest=p=>{const {s,matk}=stats(p);return Math.max(s.attack,matk);};
  const standing=q=>q.id===0||q.hp>0;
  const near=(p,spot,radius,at)=>targets(p,at).filter(q=>dist(spot,q)<=radius);
  const show=(card,spot,to)=>record("card",{card,x:Math.round(spot.x),y:Math.round(spot.y),...to?{to:to.id}:{}});
  // Spends the cooldown only if it is over.
  function ready(p,key,at,seconds,chance=1){
    const {ready}=state(p);
    if(ready[key]>at||chance<1&&random()>=chance)return false;
    ready[key]=at+seconds*1000;
    return true;
  }
  const later=(p,at,seconds,run)=>state(p).jobs.push({due:at+seconds*1000,run});

  function wake(q,at){
    if(!states.has(q))return;
    const st=state(q);
    if(!(st.sleep>at))return;
    st.sleep=0;
    q.stunnedUntil=Math.max(st.awake,at);
    record("control",{to:q.id,stun:(q.stunnedUntil-at)/1000,slow:0,free:true});
  }
  function hold(q,kind,seconds,at){
    // As in the original, whoever is already stunned, frozen or asleep takes no second one.
    // The moment it ends, a card can hold them again.
    if(q.id===0||q.guardianGuild||!standing(q)||q.stunnedUntil>at)return;
    let ms=seconds*1000;
    if(q.id>0){
      const {s,vit}=stats(q);
      // VIT shortens a stun here like any other stun.
      ms=controlTime(s,kind==="stun"?stunMs(seconds,vit):ms);
    }
    if(!(ms>0))return;
    markHold(q,kind,ms,at);
    record("control",{to:q.id,stun:ms/1000,slow:0});
  }
  function slow(q,seconds,at,chill=false){
    if(q.id===0||!standing(q))return;
    if(q.guardianGuild)seconds/=2;
    const time=q.id>0?controlTime(stats(q).s,seconds):seconds;
    if(!(time>0))return;
    if(chill)markChill(q,time*1000,at);
    record("control",{to:q.id,stun:0,slow:time});
  }
  function deal(p,q,amount,at,{magic=false,fire=false,kind="card",credit="cards"}={}){
    if(!(p.hp>0)||!standing(q))return 0;
    const before=own;
    own=kind;
    let dealt=0;
    try{dealt=strike(p,q.id,amount,at,true,magic,fire)||0;}finally{own=before;}
    if(dealt>0){
      wake(q,at);
      onDamage?.(p,credit,dealt);
    }
    return dealt;
  }
  function cast(p,id,victims,at){
    if(!victims.length)return;
    const up=LEVELS[id],base=profiles[id];
    const a={...base,damage:base.damage*up.damage,count:up.count??base.count};
    const m=skillMods(p,id,level());
    record("cast",{from:p.id,cast:[id,up.level,{e:victims.slice(0,12).map(q=>targetNid(q.id))}],delay:0,card:true});
    for(const q of victims){
      const {amount}=outgoing(p,id,a,m,q,level(),at,random,1);
      if(!deal(p,q,amount,at,{magic:a.school==="magic",fire:a.element==="fire",credit:id}))continue;
      const stun=(a.stun??0)+(m.stun??0);
      if(stun&&random()<(a.stunChance??1)+(m.stunChance??0))hold(q,"stun",stun,at);
    }
  }
  // One burn and one bleed per target. A weaker bleed neither replaces nor extends a stronger one.
  function dot(p,q,name,perSecond,seconds,at,fire=false){
    const on=state(q).on,old=on[name];
    if(old?.until>at&&(name==="burn"||old.amount>perSecond))return;
    const entry={q,life:q.life,name,amount:perSecond,fire,next:at+1000,until:at+seconds*1000};
    on[name]=entry;
    state(p).dots.push(entry);
  }

  // After a player's own hit got through. Skills of several blows count as one hit here.
  function hit(p,q,at,{effect,amount,crit}){
    const {s}=stats(p),tags=skillTags[effect]??[];
    const physical=tags.includes("physical");
    if(crit&&s.xmasPumpkin){
      const others=near(p,q,PUMPKIN.radius,at).filter(o=>o!==q);
      if(others.length&&ready(p,"pumpkin",at,PUMPKIN.cooldown)){
        show(4109,q);
        const lives=others.map(o=>o.life);
        later(p,at,PUMPKIN.delay,now=>others.forEach((o,i)=>{if(o.life===lives[i])deal(p,o,amount*s.xmasPumpkin,now);}));
      }
    }
    if(s.timeholderMatk&&tags.includes("magic")&&!tags.includes("persistent")){
      const mobs=near(p,q,TIMEHOLDER.radius,at).filter(o=>o.id<0&&!o.guardianGuild&&o.hp>0&&!(o.stunnedUntil>at));
      if(mobs.length&&ready(p,"timeholder",at,TIMEHOLDER.cooldown)){
        show(4625,q);
        for(const mob of mobs)hold(mob,"stun",TIMEHOLDER.duration,at);
      }
    }
    if(!standing(q))return;
    const {life}=q,same=()=>q.life===life&&standing(q);
    if(s.xmasStormGust&&ready(p,"storm",at,STORM_GUST.cooldown,s.xmasStormGust)){
      const spot={x:q.x,y:q.y};
      show(4318,spot);
      later(p,at,STORM_GUST.delay,now=>{
        for(const o of near(p,spot,STORM_GUST.radius,now))
          if(deal(p,o,STORM_GUST.power*strongest(p),now,{magic:true}))hold(o,"freeze",STORM_GUST.freeze,now);
      });
    }
    if(physical&&s.newYearBoltChance&&random()<s.newYearBoltChance)
      later(p,at,BOLT_DELAY,now=>{if(same())cast(p,KASA_BOLT.skill,[q],now);});
    if(physical&&s.sonicBlowChance&&ready(p,"sonic",at,SONIC_BLOW_ON_HIT.cooldown,s.sonicBlowChance))
      later(p,at,0,now=>{if(same())cast(p,SONIC_BLOW_ON_HIT.skill,[q],now);});
    if(s.newYearBurnChance&&random()<s.newYearBurnChance)
      dot(p,q,"burn",strongest(p)*BLAZER_BURN.power,BLAZER_BURN.seconds,at,true);
    if(s.xmasChillChance&&random()<s.xmasChillChance)slow(q,MARIN_CHILL.seconds,at,true);
    if(s.xmasSnowball&&random()<s.xmasSnowball)slow(q,GOBLIN_SNOWBALL.seconds,at);
  }
  // After a blow got through to the wearer, who is still standing.
  function struck(p,from,at,{magic,melee}){
    if(own||!standing(from))return;
    const {s}=stats(p);
    if(s.darkLordMeteorChance&&random()<s.darkLordMeteorChance){
      const spot={x:from.x,y:from.y},radius=profiles[METEOR_ON_HIT.skill].radius*LEVELS[METEOR_ON_HIT.skill].area;
      later(p,at,METEOR_DELAY,now=>cast(p,METEOR_ON_HIT.skill,near(p,spot,radius,now),now));
    }
    if(s.nightmareCurseChance&&random()<s.nightmareCurseChance){
      put(from,"nightmare_curse",at,NIGHTMARE_CURSE.markTime,{marked:NIGHTMARE_CURSE.mark});
      slow(from,NIGHTMARE_CURSE.slow,at);
    }
    if(melee&&s.xmasIceGuard&&random()<s.xmasIceGuard)hold(from,"freeze",ICE_TITAN_GUARD.seconds,at);
    if(magic)return;
    if(s.killerMantisChance&&random()<s.killerMantisChance)
      dot(p,from,"bleed",p.mhp*hpScale(p)*BLEED_ON_HIT.maxHpPerSecond,BLEED_ON_HIT.seconds,at);
    // The PK kit has already applied the card's DEX bonus.
    const stunChance=(s.counterStunChance??0)*(siege&&p.build.stats.dex>=PRISON_STUN.dex?PRISON_STUN.dexFactor:1);
    if(stunChance&&random()<stunChance)hold(from,"stun",PRISON_STUN.seconds,at);
    if(s.counterSleepChance&&random()<s.counterSleepChance)hold(from,"sleep",PRISON_SLEEP.seconds,at);
    if(s.newYearCloakChance&&ready(p,"cloak",at,SHINOBI_CLOAK.cooldown,s.newYearCloakChance)){
      put(p,"shinobi_cloak",at,SHINOBI_CLOAK.seconds,{hidden:1});
      show(4230,p,p);
    }
  }
  function dodged(p,at){
    if(own)return;
    const {s}=stats(p);
    if(s.marionette&&ready(p,"marionette",at,MARIONETTE_MIRROR.cooldown)){
      put(p,"marionette",at,MARIONETTE_MIRROR.secs,{charges:1});
      show(4113,p,p);
    }
    if(s.punkSpeed&&ready(p,"punk",at,PUNK.cooldown))show(4313,p,p);
  }
  function umbrella(p,at,projectile){
    if(own||!projectile||!stats(p).s.newYearUmbrella||!ready(p,"umbrella",at,UMBRELLA.every))return false;
    show(4286,p,p);
    return true;
  }
  // Maya has just cancelled a hit. Her answer flies back to the attacker.
  function counter(p,from,at){
    if(!from||!standing(from))return;
    const {life}=from;
    later(p,at,Math.max(.18,Math.min(.5,dist(p,from)/1300)),now=>{
      if(from.life!==life||!standing(from))return;
      show(4146,from);
      deal(p,from,10*strongest(p),now,{magic:true});
    });
  }
  function howl(p,at){
    show(4324,p,p);
    for(const q of near(p,p,GARM_HOWL.radius,at))hold(q,"freeze",GARM_HOWL.freeze,at);
  }
  function ate(p){
    if(stats(p).s.newYearMeatSpeed)show(4282,p,p);
  }
  function step(p,at){
    if(!states.has(p))return;
    const st=state(p),{jobs,dots}=st;
    if(jobs.length){
      st.jobs=jobs.filter(job=>job.due>at);
      for(const job of jobs)if(job.due<=at&&p.life===st.life&&p.hp>0)job.run(at);
    }
    if(!dots.length)return;
    // A wearer who was away does not come back to a pile of late ticks.
    const over=e=>at>e.until+1500||e.q.life!==e.life||!standing(e.q)||state(e.q).on[e.name]!==e||e.next>e.until;
    for(const e of dots)while(!over(e)&&e.next<=at&&p.hp>0){
      e.next+=1000;
      deal(p,e.q,e.amount,at,{kind:"dot",fire:e.fire});
    }
    if(st.dots===dots)st.dots=dots.filter(e=>!over(e));
  }
  return {hit,struck,dodged,umbrella,counter,howl,ate,wake,step,get own(){return own;}};
}
