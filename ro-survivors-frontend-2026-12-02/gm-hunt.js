import { GmDodge } from "./gm-dodge.js";

// Local movement only. The normal movement integrator handles collision,
// speed, camera-independent world coordinates and recording for tower saves.
const SCAN = 0.2;
const MANUAL_HOLD = 1.5;

function alive(enemy, now) {
  return enemy && !enemy.dead && enemy.hp > 0 && !enemy.trap &&
    !(enemy.hiddenUntil > now) && Number.isFinite(enemy.x) && Number.isFinite(enemy.y);
}

function priority(enemy) {
  return enemy.def?.boss === "mvp" ? 2 : enemy.def?.boss ? 1 : 0;
}

function basicDistance(run) {
  const attack = run.weapons.find(w => w.id === run.basicAttack);
  const cfg = attack?.cfg;
  // Melee reach already includes the character's equipment and buffs.
  // Projectiles also need enough lifetime to reach their target.
  const reach = attack?.reach?.(run) ?? (typeof cfg?.range === "number" ? cfg.range : 600);
  const flight = cfg?.speed > 0 && cfg.life > 0 ? cfg.speed * cfg.life : Infinity;
  return Number.isFinite(reach) ? Math.max(12, Math.min(reach, flight) * .82) : 80;
}

export class GmHunt {
  dodge = new GmDodge();
  active = false;
  target = null;
  path = null;
  skipUntil = new WeakMap();
  nextScan = 0;
  resume = 0;
  checkAt = 0;

  reset() {
    this.target = this.path = this.route = null;
    this.nextScan = this.checkAt = 0;
  }

  // Use the story clock: battle time freezes during a cutscene. Only an
  // outstanding line is advanced, never a choice, cut, wait or reward panel.
  dialogue(story) {
    if (story.typing || !story.sayDone || story.disposed) return;
    if (this.line !== story.sayDone) {
      this.line = story.sayDone;
      this.readUntil = story.clock + .85;
    } else if (story.clock >= this.readUntil) {
      this.line = null;
      story.advance();
    }
  }

  // Follow the same guide legs as the floor arrows. Each leg ends at a
  // portal or the objective. The game itself handles warps and quest triggers.
  follow(run, story) {
    const {player, walk, time} = run;
    const goal = story.phase === "descend" && run.gate?.open
      ? run.warpFx[run.gate.down] : story.target;
    const marker = story.target;
    const key = marker.x + "," + marker.y + "|" + (walk?.warpsKey ?? "");
    let route = this.route;
    if (!route || route.key !== key || route.phase !== story.phase || Math.hypot(player.x-route.x,player.y-route.y)>96) {
      this.reset();
      route = this.route = {key, phase:story.phase, points:null, retry:0};
    }
    route.x = player.x;
    route.y = player.y;
    const distance = p => Math.hypot(p.x-player.x,p.y-player.y);
    // Stay inside charge rings and wait for escorted NPCs to enter.
    if (distance(goal) < 6) return null;
    if (time < route.retry) return null;
    const stuck = route.points && time >= route.check && distance(route.origin)<3;
    if (!route.points || stuck) {
      const end = route.points?.at(-1) ?? goal;
      let points;
      if (!walk) points = [goal];
      else {
        // Share the route with the arrow renderer, including the special
        // path for the princess escort. Replan from the new side after warping.
        if (!stuck && story.planRoute?.(key)) {
          const legs = story.route.legs;
          points = legs[0].pts;
          // The marker is beside the stairs. Only enter the portal on the last leg.
          if (goal !== marker && legs.length === 1) points = [...points,goal];
        }
        // Rounded arrows may clip a corner. Retry that same leg using the
        // map's collision-aware click path, without skipping a portal.
        if (!points?.length) {
          const [x,y] = walk.nearestWalkable(end.x,end.y);
          points = walk.pathTo(player.x,player.y,x,y);
        }
      }
      route.points = points;
      route.index = 0;
      route.check = 0;
    }
    if (time >= route.check) {
      route.origin = {x:player.x,y:player.y};
      route.check = time + .65;
    }
    let point = route.points?.[route.index];
    while (point && distance(point)<6) point = route.points[++route.index];
    if (!point) {
      route.points = null;
      route.retry = time + .45;
      return null;
    }
    const length = distance(point);
    this.x = (point.x-player.x)/length;
    this.y = (point.y-player.y)/length;
    return this;
  }

  pick(run) {
    const {player, enemies, time} = run;
    let best = null, rank = -1, distance = Infinity;
    for (const enemy of enemies) {
      if (!alive(enemy,time) || this.skipUntil.get(enemy) > time) continue;
      const weight = priority(enemy);
      if (weight < rank) continue;
      const dx = enemy.x-player.x, dy = enemy.y-player.y;
      const d = dx*dx + dy*dy;
      if (weight === rank && d >= distance) continue;
      best = enemy;
      distance = d;
      rank = weight;
    }
    return best;
  }

  blocked(now) {
    // A sealed room or inaccessible spawn must not lock out other monsters.
    this.skipUntil.set(this.target, now+2);
    this.reset();
    return null;
  }

  step(run, manual, speed) {
    const {time} = run;
    this.active = !manual && time >= this.resume;
    if (manual) {
      this.dodge.release(time);
      this.reset();
      this.resume = time + MANUAL_HOLD;
      return null;
    }
    if (!this.active) return null;
    const goal = this.pursue(run);
    const move = this.dodge.steer(run,goal,speed);
    if (move !== goal) {
      // Delay the stuck check while evading. Rebuild a detour once on
      // handoff, not every frame of a long cast.
      this.checkAt = 0;
      if (this.route) this.route.check = time+.65;
      if (move.x || move.y) this.evading = true;
    } else if (this.evading) {
      this.evading = false;
      this.path = null;
      if (this.route) this.route.points = null;
    }
    return move;
  }

  pursue(run) {
    const {player, walk, time} = run;
    const story = run.story ?? run.glastStory;
    if (story?.target) return this.follow(run,story);
    // The Abbey clears all monsters while the 90-second exit timer runs.
    // Walk to the gate using click-to-walk collision data. Normal raid logic
    // decides when the player actually arrived and advances the floor.
    const raid = run.raid;
    if (raid?.state?.gateAt && !run.coop && !raid.replica && !raid.remote) {
      if (raid.state.moveAt) return null;
      const target = raid.gate;
      if (target) return this.follow(run, {phase:"raid-gate", target});
    }
    if (this.route) this.reset();
    if (time >= this.nextScan || (this.target && !alive(this.target,time))) {
      const enemy = this.pick(run);
      if (enemy !== this.target) this.reset();
      this.target = enemy;
      this.nextScan = time + SCAN;
      if (enemy) this.stop = basicDistance(run);
    }
    const target = this.target;
    if (!target) return null;

    const dx = target.x-player.x, dy = target.y-player.y;
    const dist = Math.hypot(dx,dy);
    // An enemy just behind a lab wall is still out of reach.
    if (dist <= this.stop && (!story || !walk || walk.lineClear(player.x,player.y,target.x,target.y))) {
      this.path = null;
      this.checkAt = 0;
      return null;
    }
    if (!this.checkAt || time >= this.checkAt) {
      if (this.checkAt && Math.hypot(player.x-this.lastX,player.y-this.lastY) < 3)
        return this.blocked(time);
      this.lastX = player.x;
      this.lastY = player.y;
      this.checkAt = time + .75;
    }
    // Reuse the map's click-to-walk path, but keep it separate from manual
    // input. Only re-plan when the destination moves or a waypoint is spent.
    if (!this.path || (time >= this.replan &&
        Math.hypot(target.x-this.goalX,target.y-this.goalY) > 32)) {
      this.goalX = target.x;
      this.goalY = target.y;
      this.replan = time + .4;
      if (walk && !walk.lineClear(player.x,player.y,target.x,target.y)) {
        const [x,y] = walk.nearestWalkable(target.x,target.y);
        this.path = walk.pathTo(player.x,player.y,x,y);
        if (!this.path?.length) return this.blocked(time);
      } else {
        this.path = [target];
      }
      this.index = 0;
    }
    let point = this.path[this.index];
    while (point && Math.hypot(point.x-player.x,point.y-player.y) < 6)
      point = this.path[++this.index];
    if (!point) {
      this.path = null;
      return null;
    }
    const length = Math.hypot(point.x-player.x,point.y-player.y);
    this.x = (point.x-player.x)/length;
    this.y = (point.y-player.y)/length;
    return this;
  }
}
