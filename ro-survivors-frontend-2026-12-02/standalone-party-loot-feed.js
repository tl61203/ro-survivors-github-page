// Shared party rewards and compact solo drops use the same non-blocking feed.
const LIMIT = 4;
const LIFETIME_MS = 4200;
const SPECIAL_LIFETIME_MS = 8000;

const PRIORITY = { mvp: 3, egg: 2, card: 1 };
const clocks = new WeakMap();

function startNotice(item) {
  const remaining = clocks.get(item)?.remaining ?? (item.dataset.special ? SPECIAL_LIFETIME_MS : LIFETIME_MS);
  item.hidden = false;
  item.style.setProperty("--loot-life", `${remaining}ms`);
  const timer = setTimeout(() => {
    const feed = item.parentElement;
    item.remove();
    const next = feed?.children[LIMIT - 1];
    if (next?.hidden) startNotice(next);
  }, remaining);
  clocks.set(item, { timer, expires: performance.now() + remaining });
}

function displaceNotice(item) {
  const { timer, expires } = clocks.get(item);
  clearTimeout(timer);
  const remaining = expires - performance.now();
  if (!item.dataset.special || remaining <= 0) {
    item.remove();
    return;
  }
  item.hidden = true;
  clocks.set(item, { remaining });
}

export function showPartyLootDrop({ name, label, image, card = false, color, qualityClass = "", special = "" }, doc = document) {
  const hud = doc.getElementById("hud");
  if (!hud) return null;
  let feed = doc.getElementById("party-loot-feed");
  if (!feed) {
    feed = doc.createElement("div");
    feed.id = "party-loot-feed";
    feed.setAttribute("role", "status");
    feed.setAttribute("aria-live", "polite");
    hud.append(feed);
  }
  const item = doc.createElement("div");
  item.className = ["party-loot", qualityClass].filter(Boolean).join(" ");
  if (special) item.dataset.special = special;
  if (color) item.style.setProperty("--q", color);
  const art = doc.createElement("span");
  art.className = card ? "party-loot-art card" : "party-loot-art";
  const img = doc.createElement("img");
  img.src = image;
  img.alt = "";
  art.append(img);
  const text = doc.createElement("span");
  text.className = "party-loot-text";
  const title = doc.createElement("b");
  title.textContent = name;
  const sub = doc.createElement("small");
  if (special === "mvp") {
    sub.innerHTML = `<svg viewBox="0 0 24 20" fill="currentColor" aria-hidden="true">
      <path d="M2 4l6 4 4-7 4 7 6-4-2 10H4zm2 12h16v2H4z"/></svg>MVP `;
  } else if (special === "card") {
    sub.innerHTML = `<svg viewBox="0 0 24 20" fill="currentColor" aria-hidden="true">
      <path d="M6 3 2 5l5 14 2-1L5 6l1-3Z"/>
      <rect x="8" y="2" width="13" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/>
      <path d="m14.5 5 1.4 3.6 3.6 1.4-3.6 1.4-1.4 3.6-1.4-3.6L9.5 10l3.6-1.4Z"/></svg>`;
  } else if (special === "egg") {
    sub.innerHTML = `<svg viewBox="0 0 24 20" fill="currentColor" aria-hidden="true">
      <ellipse cx="8" cy="4" rx="2.5" ry="3.5"/><ellipse cx="16" cy="4" rx="2.5" ry="3.5"/>
      <ellipse cx="3" cy="10" rx="2.4" ry="3"/><ellipse cx="21" cy="10" rx="2.4" ry="3"/>
      <path d="M5 16q0-2 4-6a4 4 0 0 1 6 0q4 4 4 6c0 5-5 2-7 2s-7 3-7-2"/></svg>`;
    art.insertAdjacentHTML("beforeend", `<svg viewBox="0 0 44 44" fill="#fffbd0" aria-hidden="true">
      <path d="M36 0q0 8 8 8-8 0-8 8 0-8-8-8 8 0 8-8M7 29q0 7 7 7-7 0-7 7 0-7-7-7 7 0 7-7"/></svg>`);
  }
  sub.append(label);
  text.append(title, sub);
  item.append(art, text);
  // Visible and waiting notices share one priority order. Keep ties FIFO
  // for cards and eggs, and retain the existing newest-first gear feed.
  const priority = PRIORITY[special] ?? 0;
  let index = 0;
  while (index < feed.children.length) {
    const other = PRIORITY[feed.children[index].dataset.special] ?? 0;
    if (!other || other < priority) break;
    index++;
  }
  if (index >= LIMIT && !special) return item;
  feed.insertBefore(item, feed.children[index] ?? null);
  if (index >= LIMIT) {
    item.hidden = true;
  } else {
    const displaced = feed.children[LIMIT];
    if (displaced) displaceNotice(displaced);
    startNotice(item);
  }
  return item;
}

export function clearPartyLootDrops(doc = document) {
  const feed = doc.getElementById("party-loot-feed");
  if (!feed) return;
  for (const item of feed.children) clearTimeout(clocks.get(item)?.timer);
  feed.replaceChildren();
}
