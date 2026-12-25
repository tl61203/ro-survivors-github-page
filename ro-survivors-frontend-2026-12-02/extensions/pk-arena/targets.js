// Skills go to the locked player first. The engine picks every target through these
// few functions, so changing them on this one battle covers all skills, including
// ones added later. Out of reach, a skill takes its normal target instead.
export function aimAtLocked(g, lockedTarget) {
  const near = (target, x, y, range) => (target.x - x) ** 2 + (target.y - y) ** 2 < range * range;
  const usable = () => { const target = lockedTarget(); return target && !target.dead && !target.removed ? target : null; };
  const inReach = range => { const target = usable(); return target && near(target, g.player.x, g.player.y, range) ? target : null; };
  const inView = () => { const target = usable(); return target && g.inView(target.x, target.y) ? target : null; };
  const first = (target, list, count) => target ? [target, ...list.filter(other => other !== target)].slice(0, count) : list;
  const change = (name, make) => { const native = g[name].bind(g); g[name] = make(native); };

  for (const name of ["nearestEnemies", "priorityEnemies"]) {
    change(name, native => (count, range) => first(inReach(range), native(count, range), count));
  }
  // These also take targets that are farther away but on screen.
  for (const name of ["priorityEnemiesOrVisible", "randomEnemiesOrVisible"]) {
    change(name, native => (count, range) => first(inReach(range) ?? inView(), native(count, range), count));
  }
  for (const name of ["randomVisibleEnemies", "clusterTargets", "strongestVisibleEnemies"]) {
    change(name, native => (count, ...rest) => first(inView(), native(count, ...rest), count));
  }
  // Area skills land on the locked player, not on the largest crowd.
  change("clusterSpot", native => (...args) => {
    const target = inView();
    return target ? { x: target.x, y: target.y, e: target } : native(...args);
  });
  // The next target of a projectile or a chain.
  change("nearestEnemyTo", native => (x, y, range, except, ...rest) => {
    const target = usable();
    return target && target !== except && near(target, x, y, range) ? target : native(x, y, range, except, ...rest);
  });
}

// Tapping a player: feet at (x, y) on screen, the body stands above them.
export function playerAt(people, x, y, touch = false) {
  const side = touch ? 48 : 34, up = touch ? 128 : 112, down = touch ? 34 : 20;
  let best = null, distance = Infinity;
  for (const { person, at } of people) {
    const dx = Math.abs(x - at.x), dy = y - at.y;
    if (dx > side || dy < -up || dy > down) continue;
    const far = Math.hypot(dx, dy + 45);
    if (far < distance) { distance = far; best = person; }
  }
  return best;
}
