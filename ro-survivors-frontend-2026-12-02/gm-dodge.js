// AI Auto only supplies local movement input. Distances are world units;
// threats use the simulation clock, even with rendering paused in background.
const PLAN = .05, LOOK = .42, MARGIN = 16;
const choices = Array.from({length:16}, (_,i) => ({
  x:Math.cos(i*Math.PI/8), y:Math.sin(i*Math.PI/8),
}));
const hold = {x:0, y:0};
const clamp = (x,a,b) => Math.max(a,Math.min(b,x));

// Positive outside, negative inside. Keep the safe hole of a ring, and
// measure from the sides of cones and lanes as well as their far edges.
function clearance(zone,x,y) {
  const dx = x-zone.x, dy = y-zone.y;
  if (zone.kind === "line") {
    const along = dx*zone.cos + dy*zone.sin;
    const across = dy*zone.cos - dx*zone.sin;
    return Math.max(-along,along-zone.len,Math.abs(across)-zone.w/2);
  }
  const d = Math.sqrt(dx*dx+dy*dy);
  if (zone.kind === "cone") {
    const forward = dx*zone.cos + dy*zone.sin;
    const side = Math.abs(dy*zone.cos - dx*zone.sin);
    const edge = forward*zone.cosHalf + side*zone.sinHalf < 0
      ? d : side*zone.cosHalf-forward*zone.sinHalf;
    return Math.max(d-zone.r, Math.min(d-12,edge));
  }
  if (zone.kind === "ring") {
    let gap = Math.max(d-zone.r, zone.r0-d);
    if (zone.safeHalf) {
      const forward = dx*zone.cos + dy*zone.sin;
      if (forward>0) gap = Math.max(gap, forward*zone.sinHalf-Math.abs(dy*zone.cos-dx*zone.sin)*zone.cosHalf);
    }
    return gap;
  }
  return d-zone.r;
}

// Continuous closest approach, so a fast arrow can't skip over a sample.
function miss(shot,player,vx,vy) {
  const dx=shot.fx.anchor.x-player.x, dy=shot.fx.anchor.y-player.y;
  const rx=shot.vx-vx, ry=shot.vy-vy;
  const t=clamp(-(dx*rx+dy*ry)/(rx*rx+ry*ry || 1),0,shot.window);
  return Math.hypot(dx+rx*t,dy+ry*t);
}

export class GmDodge {
  pending = [];
  nearby = [];
  next = 0;

  // The caller marks hostile effects explicitly. Quest, ally and portal
  // decals can look identical to a warning but should never repel the hero.
  warn(shape,until,owner,visual) {
    const zone = {...shape,until,owner,visual,phase:owner?.tierFury};
    if (shape.ang !== undefined) {
      zone.cos = Math.cos(shape.ang);
      zone.sin = Math.sin(shape.ang);
      zone.cosHalf = Math.cos(shape.half ?? shape.safeHalf ?? 0);
      zone.sinHalf = Math.sin(shape.half ?? shape.safeHalf ?? 0);
    }
    this.pending.push(zone);
    this.next = 0;
  }

  circle(x,y,r,until,owner) {
    this.warn({kind:"circle",x,y,r},until,owner);
  }

  arrow(fx,vx,vy,until) {
    this.pending.push({fx,vx,vy,until});
    this.next = 0;
  }

  // These warnings rotate or travel during the cast. Read the live bounds
  // until the game's own effect is disposed instead of freezing its start.
  lane(visual,owner) {
    this.warn({kind:"line"},Infinity,owner,visual);
  }

  expired(z,now) {
    return z.until < now || z.owner?.dead || z.owner?.removed ||
      z.phase !== z.owner?.tierFury || z.fx?.view.destroyed || z.visual?.disposed;
  }

  release(now) {
    if (this.pending.length && now >= (this.trim ?? 0)) {
      this.pending = this.pending.filter(z => !this.expired(z,now));
      this.trim = now+.5;
    }
    this.next = 0;
    this.direction = null;
  }

  scan(run, reach) {
    const {player:p,time} = run, near = this.nearby;
    near.length = 0;
    let kept = 0;
    for (const z of this.pending) {
      if (this.expired(z,time)) continue;
      this.pending[kept++] = z;
      if (z.fx) {
        z.window = Math.min(LOOK,z.until-time);
        if (miss(z,p,0,0)<reach+34) near.push(z);
        continue;
      }
      if (z.visual) {
        if (z.visual.visible === false || z.visual.alpha <= 0) continue;
        z.x = z.visual.x;
        z.y = z.visual.y;
        if (z.kind === "line") {
          z.cos = Math.cos(z.visual.rotation); z.sin = Math.sin(z.visual.rotation);
          z.len = z.visual.w; z.w = z.visual.h;
          z.x -= z.cos*z.len/2; z.y -= z.sin*z.len/2;
        }
      }
      const gap = clearance(z,p.x,p.y);
      if (gap > reach+MARGIN) continue;
      z.gap = gap;
      near.push(z);
    }
    this.pending.length = kept;

    // The Abbey sends pool positions independently of boss cast effects.
    // The green marker on the carrier is harmless until the pool drops.
    if (run.script?.raidPools && run.raid?.pools) {
      const r = run.script.raidPools.radius;
      for (const {x,y} of run.raid.pools) {
        const gap = Math.hypot(p.x-x,p.y-y)-r;
        if (gap<=reach+MARGIN) near.push({x,y,r,gap,until:Infinity});
      }
    }

    // Use the existing spatial index. Do not retreat from a stunned monster,
    // another player's target on a replica, or a boss with no contact attack.
    if (run.hiddenUntil>time) return near;
    for (const enemy of run.enemiesInRadius?.(p.x,p.y,160) ?? []) {
      const melee = enemy.def.bossMelee, strike = enemy.basicStrike;
      if (enemy.trap || enemy.removed || enemy.dead || enemy.hiddenUntil>time || enemy.furyUntil>time ||
          enemy.busyUntil>time || enemy.stopped?.(time) || enemy.blindUntil>time ||
          run.coop?.replica && !enemy.netMine || strike && strike.target!==p ||
          !strike && (enemy.attackCd>.18 || !enemy.def.damage || enemy.def.boss && !melee)) continue;
      const r = enemy.def.radius + (melee?.reach ?? 16);
      const gap = Math.hypot(p.x-enemy.x,p.y-enemy.y)-r;
      if (gap>26 || (run.walk && !run.walk.lineClear(p.x,p.y,enemy.x,enemy.y))) continue;
      near.push({x:enemy.x,y:enemy.y,r,gap,melee:true,until:strike?.at ?? time+.16});
    }
    return near;
  }

  steer(run,wanted,speed) {
    const {player:p,walk,bounds,time} = run;
    if (!Number.isFinite(speed) || speed<=0) return wanted;
    if (time < this.next) return this.direction ?? wanted;
    this.next = time+PLAN;
    const prior = this.direction;
    this.direction = null;
    const reach = speed*LOOK;
    const near = this.scan(run,reach);
    if (!near.length) return wanted;
    const goal = wanted ?? hold;
    // Only depart from the hunt if standing or following it puts us at risk.
    const threatened = near.some(z=>{
      if (z.fx) return miss(z,p,speed*goal.x,speed*goal.y)<32;
      if (z.melee) return z.gap<13;
      if (z.gap<MARGIN) return true;
      if (!wanted) return false;
      const d = speed*Math.min(.23,z.until-time);
      return clearance(z,p.x+goal.x*d,p.y+goal.y*d)<MARGIN ||
        clearance(z,p.x+goal.x*d/2,p.y+goal.y*d/2)<MARGIN;
    });
    if (!threatened) return wanted;

    // Score exits together, including intersections of multiple telegraphs.
    // Prefer a short safe route, then a stable heading toward the original goal.
    const score = (dir,dist) => {
      const vx=dir.x*speed, vy=dir.y*speed;
      let cost = -5*(dir.x*goal.x+dir.y*goal.y);
      if (prior) cost -= 2*(dir.x*prior.x+dir.y*prior.y);
      for (const z of near) {
        if (z.fx) {
          const gap = miss(z,p,vx,vy);
          if (gap<34) cost += (34-gap)*12;
          continue;
        }
        const margin = z.melee ? 15 : MARGIN+4;
        const travel = Math.min(dist, Math.max(0,z.until-time)*speed);
        const mid=clearance(z,p.x+dir.x*travel*.5,p.y+dir.y*travel*.5);
        const end=clearance(z,p.x+dir.x*travel,p.y+dir.y*travel);
        const risk = Math.max(0,margin-end)+.4*Math.max(0,margin-mid);
        cost += risk * (z.melee ? .8 : z.until-time<.28 ? 5 : 2);
      }
      return cost;
    };
    let best = hold, bestCost=score(hold,0);
    for (const dir of choices) {
      let dist=reach;
      while (dist>=speed*PLAN) {
        const x=p.x+dir.x*dist, y=p.y+dir.y*dist;
        if ((!bounds || x>=bounds.x0&&x<=bounds.x1&&y>=bounds.y0&&y<=bounds.y1) &&
            (!walk || walk.walkable(x,y)&&walk.lineClear(p.x,p.y,x,y))) break;
        dist *= .5;
      }
      if (dist<speed*PLAN) continue;
      const cost = score(dir,dist);
      if (cost<bestCost-.01) { best=dir; bestCost=cost; }
    }
    this.direction = best;
    return best;
  }
}
