// What this player's poison, bleed and burn still have to do to one enemy. Read
// only: the battle uses the same fields for its half-second ticks.
const TICK = .5;

// dealt: what really lands of an amount, such as less for a tank in a raid.
export function damageEffects(enemy, time, { poisonsAddUp = false, dealt = amount => amount } = {}) {
  const effects = {};
  if (enemy.burnUntil > time && enemy.burnDps > 0) {
    // Counting ticks keeps the amount still between them, like the numbers on screen.
    const ticks = Math.floor((enemy.burnTick + enemy.burnUntil - time) / TICK + 1e-4);
    const left = Math.round(dealt(ticks * TICK * enemy.burnDps + enemy.burnAcc));
    if (left > 0) effects.burn = { left };
  }
  const bleeding = enemy.bleedUntil > time && enemy.bleedDps > 0;
  if (bleeding || enemy.wound > 0) {
    const perSecond = Math.round(dealt((bleeding ? enemy.bleedDps : 0) + Math.max(0, enemy.wound)));
    // A wound never closes, so it has no time left to show.
    effects.bleed = enemy.wound > 0 ? { perSecond } : { perSecond, seconds: Math.ceil(enemy.bleedUntil - time) };
  }
  let poisons = [];
  for (const poison of enemy.poisons.values()) {
    const charges = poison.charges.filter(charge => charge.until > time);
    if (charges.length) poisons.push({ charges, dps: charges.reduce((sum, charge) => sum + charge.dps, 0) });
  }
  // Without the talent only the strongest poison hurts.
  if (!poisonsAddUp && poisons.length > 1) poisons = [poisons.reduce((best, poison) => poison.dps > best.dps ? poison : best)];
  const charges = poisons.flatMap(poison => poison.charges);
  if (charges.length) {
    effects.poison = { layers: charges.length, seconds: Math.ceil(Math.max(...charges.map(charge => charge.until)) - time) };
  }
  return effects;
}
