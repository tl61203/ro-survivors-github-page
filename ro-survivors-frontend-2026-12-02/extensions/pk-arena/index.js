// PK arena: drop-in battles between up to 16 players with their own characters.
// The rooms live in the battle service (server/pk-arena.mjs). See docs/extensions.md.
export const pkArena = {
  id: "pk-arena", apiVersion: 1,
  // The minimap shows the map's name.
  translations: { "zh-TW": { pvp_2vs2: "PK 場" }, en: { pvp_2vs2: "PK Arena" }, es: { pvp_2vs2: "Arena PK" }, "pt-BR": { pvp_2vs2: "Arena PK" }, ja: { pvp_2vs2: "PK場" } },
  // The south gate party's destination. Everybody gets a ticket for the same room.
  partyTrips: [{
    stage: "pk_arena", name: "PK 場",
    summary: ({ code }) => `${code ? `房號 ${code}，不分戰力` : "公開場，依隊伍最高戰力分級"} · 整隊進同一場，自動成為隊友 · 裝備、卡片、天賦和寵物照常生效`,
    enter: async context => (await import("./panel.js")).enterWithParty(context),
  }],
  townNpcs: [{
    id: "pk-arena", sheet: "npc_royalguard", name: "PK 場管理員", action: "與 PK 場管理員交談",
    southGate: { x: -10, y: 1.5, dir: 5 },
    async open(context) {
      try { (await import("./panel.js")).openPanel(context); }
      catch (error) {
        console.warn("[pk-arena]", error);
        context.showDialog("PK 場管理員", "<p>PK 場暫時無法載入，請檢查網路後再試。</p>", [{ label: "關閉", primary: true }]);
      }
    },
  }],
};
