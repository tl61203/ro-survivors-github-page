// The blacksmith's skill reroll. The window, its list and the selection belong
// to the native smith, which passes them in. Loaded when the smith opens, so the
// title screen never downloads it.
import { editGear } from "./bag-changes.js";
import { uiText } from "./standalone-ui-text.js";

const COST = 100_000;
const byId = id => document.getElementById(id);

export function createSmithReroll(smith) {
  const {text, money, escape, catalogue, dialog} = smith;
  const go = byId("smith-go");
  const title = uiText("技能洗鍊");
  const fee = COST.toLocaleString(text("es-ES"));
  const freeLabel = "免費洗鍊";
  const action = uiText("重抽");
  const skillIcon = affix => {
    const icon = catalogue.get(affix.skill)?.icon;
    return icon ? `<img src="${escape(icon)}" alt="">` : "";
  };

  const affixIndex = smith.affixIndex;
  const rollButton = byId("smith-roll-all");
  function pending(item) {
    const index = affixIndex(item);
    return index >= 0 && !smith.isClassAffix(item.affixes[index]);
  }

  // Resolve the outfit independently of the list filter and the selected row.
  // The one-click action never opens a confirmation or pays a per-piece fee.
  function rollAll() {
    if (rollButton.disabled || !smith.active() || !smith.freeClassRoll() || smith.busy() ||
        !dialog.visible("smith") || dialog.visible("npc-dialog")) return;
    if (smith.slotChanged()) return smith.close();
    const fail = message => {
      smith.say(escape(message),true);
      smith.reload();
    };
    if (!smith.writable()) return fail(uiText("請確認雲端同步狀態。"));
    const draft = smith.outfitDraft();
    if (!draft) return fail(uiText("裝備資料已變更，請重新選擇。"));
    const {stash,items} = draft;
    const targets = items.filter(pending);
    if (!targets.length) return smith.reload();
    rollButton.disabled = true;
    for (const item of targets) {
      const index = affixIndex(item);
      editGear(stash.inventory,item,"skill-reroll").affixes[index] = smith.classRoll(item).drawn;
    }
    if (!smith.write(smith.saveKey(),stash)) return fail(uiText("無法儲存洗鍊結果。"));
    smith.say(`全身洗鍊完成 · ${targets.length} 件 · 跳過 ${items.length-targets.length} 件`);
    smith.sound();
    smith.reload();
  }

  function render() {
    const detail = byId("smith-detail");
    const item = smith.selected();
    const balance = smith.balance();
    const free = smith.freeClassRoll();
    const count = free ? smith.worn().filter(pending).length : 0;
    rollButton.classList.toggle("hidden",!free);
    rollButton.disabled = !count || smith.busy();
    rollButton.textContent = "一鍵洗鍊全身" + (count ? " ×"+count : "");
    rollButton.title = count ? "免費套用本職全詞綴，跳過已洗好的裝備" : "身上沒有需要洗鍊的裝備";
    const bundle = free && item && smith.classRoll(item);
    const enough = !!bundle || (Number.isSafeInteger(balance) && balance >= COST);
    const {message, failed} = smith.result();
    const wallet = `<div class="smith-wallet"><span>${text("Puntos Kafra")}</span><b>${money(balance)}</b></div>`;
    const status = message ? `<div class="ref-result ${failed ? "fail" : "ok"}" role="status">${message}</div>` : "";
    go.textContent = free ? freeLabel : action + " · " + fee;
    go.disabled = byId("smith-auto").disabled = byId("smith-target").disabled = true;
    if (!item) {
      detail.innerHTML = `<div class="empty-note">${uiText("請選擇帶有技能或普通攻擊詞綴的傳說或聖物裝備。")}</div>${wallet}${status}`;
      return;
    }
    const tier = smith.tier(item), skills = bundle?.skills ?? smith.pool(item.itemId, tier);
    const rules = bundle ? "不消耗卡普拉點數。隨穿戴者的職業、裝備與階級重新計算，精煉加成另計。" :
      uiText("從所有可使用此裝備的職業中抽選。符合階級和裝備限制的技能與普通攻擊機率相同。");
    const all = [...skills, smith.basic];
    const pool = all.map(id => {
      const name = catalogue.get(id)?.name ?? smith.skillName(id);
      const value = bundle && (id === smith.basic ? bundle.basic : bundle.drawn.value);
      return `<span>${escape(name)}${bundle ? " +" + Math.round(value * 1000) / 10 + "%" : ""}</span>`;
    }).join("");
    const summary = bundle ? "可抽詞綴 · 本職全詞綴（100%）" : uiText("可抽詞綴") + " (" + all.length + ")";
    const warning = !bundle && !skills.length ? uiText("此階級與裝備只能抽到普通攻擊，無法洗鍊。") :
      !enough ? text("Necesitas {n} Puntos Kafra y tienes {have}.", {n:fee, have:money(balance)}) : "";
    detail.innerHTML = `<div class="eq-item"><img class="big" src="${smith.icon(item.itemId)}" alt=""><div class="eq-info">
      <div class="eq-name"><b style="color:${smith.color(item)}">${escape(smith.name(item))}</b>${smith.gems(item)}<span class="gs">GS <b>${smith.score(item)}</b></span></div>
      <span class="muted">${escape(smith.qualities[item.quality].name)} · Tier ${tier}</span></div></div>
      <div class="smith-affix"><span>${uiText("目前詞綴")}</span>
        <b>${skillIcon(item.affixes[affixIndex(item)])}${smith.bonus(item)}</b></div>
      ${status}
      <div class="smith-rule">${rules}</div>
      <details class="smith-pool"><summary>${summary}</summary>
        <div>${pool}</div></details>
      ${wallet}
      ${warning ? `<div class="ref-warn">${warning}</div>` : ""}`;
    go.disabled = !enough || (!bundle && !skills.length) || smith.busy();
  }

  function confirm() {
    const expected = smith.selected();
    if (!smith.active() || !expected || go.disabled || smith.busy() || dialog.visible("npc-dialog")) return;
    const key = smith.saveKey();
    const bundle = smith.freeClassRoll() ? smith.classRoll(expected) : null;
    const price = `${fee} ${text("Puntos Kafra")}`;
    const piece = `<div class="confirm-piece"><div class="item-cell q${expected.quality}"><img src="${smith.icon(expected.itemId)}" alt=""></div>
      <b style="color:${smith.color(expected)}">${escape(smith.name(expected))}</b></div>`;
    const prompt = piece + `<b>${smith.bonus(expected)}</b><br>` +
      (bundle ? "免費洗鍊為「本職全詞綴」？可保留原詞綴。" :
        uiText("花費 {0} 重抽？抽完可保留原詞綴或使用新詞綴，費用相同。", price));
    const stale = uiText("裝備資料已變更，請重新選擇。");
    const saveError = uiText("無法儲存洗鍊結果。");
    const syncError = uiText("請確認雲端同步狀態。");
    const fail = message => {
      smith.say(escape(message), true);
      smith.reload();
    };

    // Check both before charging and before applying. The two decisions may
    // span a cloud checkpoint, a gear change or a switch to another save slot.
    function readTarget() {
      if (!smith.active() || expected !== smith.selected() || smith.busy() || !dialog.visible("smith")) return;
      if (smith.slotChanged() || key !== smith.saveKey()) return smith.close();
      const stash = smith.read(key);
      const item = stash?.inventory?.find(piece => piece.uid === expected.uid);
      const index = affixIndex(item);
      if (index < 0 || !smith.owns(item) || smith.freeClassRoll() !== !!bundle || JSON.stringify(item) !== JSON.stringify(expected)) return fail(stale);
      return {stash, item, index};
    }

    dialog.confirm(title, prompt, bundle ? freeLabel : action, () => {
      // The old confirmation button must not close the next dialog on a second click.
      payButton.disabled = true;
      if (go.disabled) return;
      const target = readTarget();
      if (!target) return;
      if (!smith.writable()) return fail(syncError);
      const {stash, item, index} = target;
      if (!bundle && (!Number.isSafeInteger(stash.kafra) || stash.kafra < COST)) {
        return fail(text("No tienes Puntos Kafra suficientes."));
      }
      const tier = smith.tier(item), skills = bundle?.skills ?? smith.pool(item.itemId, tier);
      if (!bundle && !skills.length) return fail(stale);

      // Pay once before revealing the draw. Keeping, dismissing, or reloading
      // needs no further write. The draft is never part of the saved gear.
      const drawn = bundle?.drawn ?? smith.roll(skills, tier);
      if (!bundle) {
        stash.kafra -= COST;
        if (!smith.write(key, stash)) return fail(saveError);
      }
      const preview = {...item, affixes:[drawn]};
      const keep = uiText("保留原詞綴");
      const apply = uiText("使用新詞綴");
      const paid = bundle ? "本職全詞綴 · 100% · 不消耗卡普拉點數" : uiText("已扣除 {0}。", price);
      const choice = (label, gear, affix) =>
        `<div><small>${label}</small><b>${skillIcon(affix)}${smith.bonus(gear)}</b></div>`;
      const comparison = `<div class="smith-choice">
        ${choice(uiText("原詞綴"), item, item.affixes[index])}
        ${choice(uiText("新詞綴"), preview, drawn)}
      </div>`;
      smith.sound();
      smith.say("");
      render();
      dialog.show(title, piece + comparison + `<div class="smith-paid">${paid}</div>`, [
        {label:keep, run() {
          if (!smith.active() || expected !== smith.piece()) return;
          smith.say(`${keep} · ${smith.bonus(item)}`);
          render();
        }},
        {label:apply, primary:true}
      ]);
      const [keepButton, applyButton] = byId("npc-options").querySelectorAll("button");
      // The pay button and the new affix button can occupy the same spot.
      // Ignore the second tap of a double tap while the comparison opens.
      keepButton.disabled = applyButton.disabled = true;
      setTimeout(() => {
        if (!smith.active() || !dialog.visible("npc-dialog") || !keepButton.isConnected) return;
        keepButton.disabled = applyButton.disabled = false;
        keepButton.focus();
      }, 300);
      // A temporary sync or write failure must allow retrying this same paid draw.
      applyButton.onclick = () => {
        if (!dialog.visible("npc-dialog") || !applyButton.isConnected || applyButton.disabled) return;
        const latest = readTarget();
        if (!latest) return dialog.hide("npc-dialog");
        const error = message => {
          const note = byId("npc-text").querySelector(".smith-paid");
          note.textContent = paid + " " + message;
          note.setAttribute("role", "alert");
        };
        if (!smith.writable()) return error(syncError);
        editGear(latest.stash.inventory, latest.item, "skill-reroll").affixes[latest.index] = drawn;
        if (!smith.write(key, latest.stash)) return error(saveError);
        applyButton.disabled = true;
        dialog.hide("npc-dialog");
        smith.say(`${smith.bonus(expected)} → ${smith.bonus(latest.item)}`);
        smith.applied(latest.item);
      };
    });
    const payButton = byId("npc-options").querySelector("button.primary");
  }

  return {affixIndex, render, confirm, rollAll};
}
