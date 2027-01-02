// Shows your burn, bleed and poison on each boss. They appear under its bar at the
// top of the screen, or over its head where that bar is hidden, as on phones.
// Turn it off with ?nomod=boss-effects.

const icons = { burn: "🔥", bleed: "🩸", poison: "☠️" };
const texts = {
  "zh-TW": { burn: n => `燃燒 剩餘 ${n}`, bleed: (n, s) => `流血 每秒 ${n}${s ? ` · ${s} 秒` : ""}`, poison: (n, s) => `中毒 ${n} 層 · ${s} 秒` },
  en: { burn: n => `Burn ${n} left`, bleed: (n, s) => `Bleed ${n}/s${s ? ` · ${s} s` : ""}`, poison: (n, s) => `Poison ×${n} · ${s} s` },
  es: { burn: n => `Quemadura: quedan ${n}`, bleed: (n, s) => `Sangrado ${n}/s${s ? ` · ${s} s` : ""}`, poison: (n, s) => `Veneno ×${n} · ${s} s` },
  "pt-BR": { burn: n => `Queimadura: restam ${n}`, bleed: (n, s) => `Sangramento ${n}/s${s ? ` · ${s} s` : ""}`, poison: (n, s) => `Veneno ×${n} · ${s} s` },
  ja: { burn: n => `火傷 残り${n}`, bleed: (n, s) => `出血 毎秒${n}${s ? ` · ${s}秒` : ""}`, poison: (n, s) => `毒 ×${n} · ${s}秒` },
};

// The long form names each effect. The short one has to fit over a boss's head.
export function describeEffects(effects, language) {
  const words = texts[language] ?? texts.en;
  const compact = new Intl.NumberFormat(language, { notation: "compact", maximumFractionDigits: 1 });
  const { burn, bleed, poison } = effects, rows = [];
  if (burn) rows.push({ kind: "burn", long: words.burn(compact.format(burn.left)), short: compact.format(burn.left) });
  if (bleed) {
    const amount = compact.format(bleed.perSecond);
    rows.push({ kind: "bleed", long: words.bleed(amount, bleed.seconds), short: `${amount}/s` });
  }
  if (poison) rows.push({ kind: "poison", long: words.poison(poison.layers, poison.seconds), short: `×${poison.layers}` });
  return rows.map(row => ({ ...row, long: `${icons[row.kind]} ${row.long}`, short: icons[row.kind] + row.short }));
}

function loadStyles() {
  if (document.getElementById("boss-effects-styles")) return;
  const styles = document.createElement("link");
  styles.id = "boss-effects-styles";
  styles.rel = "stylesheet";
  styles.href = new URL("./boss-effects.css", import.meta.url).href;
  document.head.append(styles);
}

function showUnderBar(row, list) {
  let box = row.querySelector(".boss-effects");
  if (!list.length) return box?.remove();
  if (!box) {
    box = document.createElement("div");
    box.className = "boss-effects";
    row.append(box);
  }
  while (box.children.length > list.length) box.lastChild.remove();
  list.forEach(({ kind, long }, i) => {
    const chip = box.children[i] ?? box.appendChild(document.createElement("span"));
    if (chip.dataset.effect !== kind) chip.dataset.effect = kind;
    if (chip.textContent !== long) chip.textContent = long;
  });
}

// Runs for one battle and returns its cleanup.
export function showBossEffects({ bosses, language }) {
  loadStyles();
  const bar = document.getElementById("boss-bar");
  const update = () => {
    const visible = bar.getClientRects().length > 0;
    bosses().forEach((boss, i) => {
      const list = describeEffects(boss.effects, language);
      // The bar has one row per boss, in this order. Past its limit, the last row only counts them.
      const row = visible && bar.children[i]?.matches(":not(.boss-more)") ? bar.children[i] : null;
      if (row) showUnderBar(row, list);
      boss.note(row ? "" : list.map(effect => effect.short).join("  "));
    });
  };
  const timer = setInterval(update, 250);
  return () => {
    clearInterval(timer);
    for (const box of bar.querySelectorAll(".boss-effects")) box.remove();
  };
}
