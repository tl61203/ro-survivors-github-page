// What a card that fires by chance looks like in the guild war and the PK arena.
// The battle service decides what happens (server/battle-card-triggers.mjs). This only draws it,
// and starts the wearer's own walking bonus.
import { GARM_HOWL, PUMPKIN, STORM_GUST } from "./standalone-xmas-cards.js";
import { PUNK } from "./standalone-clock-tower-cards.js";
import { SHINOBI_CLOAK, TENGU_FEAST } from "./extensions/new-year/cards.js";

// How a held player looks. The service sends the number.
export const HOLD_LOOKS = Object.freeze(["stun", "freeze", "sleep"]);

// event: {card, x, y}. actor: the wearer, if the card acts on them. mine: that is this player.
export function showPvpCard(game, { card, x, y }, actor, mine, fx) {
  const at = actor ?? { x, y };
  switch (card) {
    case 4286: fx.guard(at.x, at.y); break;
    case 4230: fx.smoke(at.x, at.y); fx.sound("ef_hiding", .4); if (actor) fade(game, actor, SHINOBI_CLOAK.seconds, fx.blank()); break;
    case 4113: fx.smoke(at.x, at.y); break;
    case 4313: if (mine) game.punkUntil = game.time + PUNK.duration; break;
    case 4282: if (mine) game.newYearMeatUntil = game.time + TENGU_FEAST.seconds; break;
    case 4146: fx.impact("holy", x, y, 45); break;
    case 4109: fx.impact("fire", x, y, PUMPKIN.radius); break;
    case 4318:
      fx.impact("water", x, y, STORM_GUST.radius);
      fx.ring(x, y, STORM_GUST.radius, 0x9fd8ff, 420);
      break;
    case 4324:
      fx.ring(at.x, at.y, GARM_HOWL.radius, 0xd8f4ff, 600);
      fx.impact("water", at.x, at.y, GARM_HOWL.radius * .5);
      fx.sound("xmas_garm_stand", .5);
      break;
    case 4625: fx.clock(x, y); break;
  }
}

// Half transparent while nothing can hit them.
function fade(game, actor, seconds, blank) {
  const until = game.time + seconds, { view } = actor;
  game.addFx({ view: blank, update() {
    if (view.destroyed) return true;
    const over = game.time >= until || !!actor.dead;
    view.alpha = over ? 1 : .4;
    return over;
  } });
}
