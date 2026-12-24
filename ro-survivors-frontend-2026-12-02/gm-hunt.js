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
  active = false;
  target = null;
  path = null;
  skipUntil = new WeakMap();
  nextScan = 0;
  resume = 0;
  checkAt = 0;

  reset() {
    this.target = this.path = null;
    this.nextScan = this.checkAt = 0;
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

  step(run, manual) {
    const {player, walk, time} = run;
    this.active = !manual && time >= this.resume;
    if (manual) {
      this.reset();
      this.resume = time + MANUAL_HOLD;
      return null;
    }
    if (!this.active) return null;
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
    if (dist <= this.stop) {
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
