// Render between two completed simulation ticks. Never change objects used by
// collision checks, saves, or replay hashes. A run owns its samples, and a
// removed object can be collected even while the run is still active.
export class GmMotion {
  samples = new WeakMap();
  frame = 0;
  back = 0;

  remember(key, source = key) {
    let p = this.samples.get(key);
    if (!p) {
      p = {};
      this.samples.set(key, p);
    }
    p.frame = this.frame;
    p.prevX = source.x;
    p.prevY = source.y;
    p.prevTravel = source.travel;
  }

  capture(run) {
    ++this.frame;
    this.remember(run.player);
    for (const view of run.entityLayer.children) this.remember(view);
    for (const enemy of run.enemies) {
      const p = this.samples.get(enemy.view);
      if (p) p.enemy = true;
    }
    for (const shot of run.projectiles) this.remember(shot);
    for (const fx of run.fx) if (fx.anchor) this.remember(fx, fx.anchor);
    for (const hit of run.numbers) this.remember(hit);
  }

  point(key, source = key) {
    const p = this.samples.get(key);
    if (!p || p.frame !== this.frame) return source;
    const dx = p.prevX - source.x, dy = p.prevY - source.y;
    // Never drag a teleported or recycled sprite across the screen.
    if (!(dx * dx + dy * dy < 80 * 80)) return source;
    p.x = source.x + dx * this.back;
    p.y = source.y + dy * this.back;
    if (p.prevTravel !== undefined)
      p.travel = source.travel + (p.prevTravel - source.travel) * this.back;
    return p;
  }
}
