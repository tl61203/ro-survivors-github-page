import { BOSS_MODES } from "./standalone-world-boss-protocol.js";
import { uiText } from "./standalone-ui-text.js";

// The signed random device code is shared by guest and account tabs of one
// origin. It is deliberately outside saves, transfers and per-account storage.
const deviceKey = "ro-survivors.battle-device.v1";
// The shared-map seat of this tab. After a reload the page no longer holds it,
// so give it back before asking for a new one.
const seatModes = ["guild","world"];
const seatKey = "ro-survivors.battle-seat.v1";
function heldSeat(entry) {
  try {
    if (entry === undefined) return sessionStorage.getItem(seatKey);
    if (entry) sessionStorage.setItem(seatKey,entry);
    else sessionStorage.removeItem(seatKey);
  } catch { /* Without storage the server timeout still frees the seat. */ }
  return null;
}
const messages = {
  battle_device:"此瀏覽器已有角色參戰。請先離場，斷線時最多保留 60 秒。",
  battle_account:"此帳號已有角色參戰。請先離場，斷線時最多保留 60 秒。",
  battle_limit:"同一網路的參戰名額已滿，請稍後再試。",
  battle_login:"無法確認遊玩權限，請重新登入。",
  battle_expired:"參戰資格已過期，請重新準備或進場。",
  battle_closed:"本場已結束，請重新確認開放時間。",
  battle_failed:"無法完成入場驗證，請稍後再試。",
  battle_quiz:"沒有完成出戰確認，請重新進場再答一次。",
  battle_quiz_wait:"答錯太多次，請 {0} 分鐘後再進場。",
  battle_storage:"請允許此網站儲存裝置碼，再重新進場。",
};
let quizWait = 5; // Minutes the service asked for with the last battle_quiz_wait.
export const battleMessage = code => uiText(messages[code] ?? messages.battle_failed, quizWait);
const endpoint = base => new URL("battle-entry", base);
async function request(base, body, keepalive = false) {
  const response = await fetch(endpoint(base), {method:"POST",credentials:"omit",keepalive,
    headers:{"content-type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  const data = await response.json();
  if (!response.ok && !data?.error) throw Error("battle_failed");
  return data;
}
async function device(base, invalid) {
  async function load() {
    let value;
    try { value = localStorage.getItem(deviceKey); } catch { throw Error("battle_storage"); }
    if (value && value !== invalid) return value;
    const {device} = await request(base,{action:"device"});
    if (!device) throw Error("battle_failed");
    try {
      // A second tab may already have installed the first code during fetch.
      const current = localStorage.getItem(deviceKey);
      if (current && current !== invalid) return current;
      localStorage.setItem(deviceKey,device);
    } catch { throw Error("battle_storage"); }
    return device;
  }
  return navigator.locks ? navigator.locks.request(deviceKey,load) : load();
}

// A coarse similarity hint, never a unique hardware identifier. No canvas,
// installed fonts, raw screen characteristics or GPU names are transmitted.
async function similarity() {
  const dimensions = [screen.width,screen.height].sort((a,b)=>a-b).map(n=>Math.round(n/50));
  const traits = [navigator.platform,navigator.hardwareConcurrency,navigator.maxTouchPoints,
    ...dimensions,screen.colorDepth,Intl.DateTimeFormat().resolvedOptions().timeZone];
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(traits)));
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("");
}

async function verify(sitekey) {
  const { challenge } = await import("./cloud-challenge.js");
  const dialog=document.createElement("dialog"), status=document.createElement("p"), cancel=document.createElement("button");
  const controller=new AbortController();
  dialog.className="ro-window";
  status.textContent=uiText("此網路已有其他玩家參戰，請完成人機驗證。");
  cancel.textContent=uiText("取消");
  cancel.type="button";
  cancel.className="ro-btn";
  cancel.onclick=()=>controller.abort();
  dialog.oncancel=()=>controller.abort();
  dialog.append(status,cancel);
  document.body.append(dialog);
  try {
    dialog.showModal();
    return await challenge(sitekey,"battle_entry",status,controller.signal);
  } finally { dialog.remove(); }
}

const quizNames = {poring:"粉紅波利",bat:"蝙蝠",skeleton:"骷髏",wolf:"狼",mushroom:"蘑菇",tree:"樹",squirrel:"松鼠",crab:"螃蟹",
  ghost:"幽靈",snake:"蛇",frog:"青蛙",fly:"蒼蠅",cat:"貓",fish:"魚",egg:"蛋"};
// Nine pictures, two to pick. The service drew them and knows the answer.
function answerQuiz({id, want, image, wrong}) {
  return new Promise((resolve, reject) => {
    const dialog=document.createElement("dialog"), title=document.createElement("h3"), ask=document.createElement("p"),
      note=document.createElement("p"), board=document.createElement("div"), row=document.createElement("div"),
      cancel=document.createElement("button"), swap=document.createElement("button"),
      send=document.createElement("button"), picks=new Set();
    dialog.className="ro-window battle-quiz";
    title.id="battle-quiz-title";
    dialog.setAttribute("aria-labelledby",title.id);
    title.textContent=uiText("出戰確認");
    ask.className="battle-quiz-ask";
    ask.textContent=uiText("請點選：{0}、{1}",...want.map(kind=>uiText(quizNames[kind]??kind)));
    note.className="battle-quiz-note";
    note.setAttribute("role","status");
    note.textContent=uiText(wrong?"剛才選錯了，再試一次。":"連續討伐一段時間後，要先確認有人在場。");
    note.classList.toggle("wrong",!!wrong);
    board.className="battle-quiz-board";
    board.style.backgroundImage=`url("${image}")`;
    for (let i=0; i<9; i++) {
      const cell=document.createElement("button");
      cell.type="button";
      cell.setAttribute("aria-pressed","false");
      cell.setAttribute("aria-label",uiText("第 {0} 格",i+1));
      cell.onclick=()=>{
        if (!picks.delete(i)) { if (picks.size===want.length) return; picks.add(i); }
        cell.setAttribute("aria-pressed",String(picks.has(i)));
        send.disabled=picks.size!==want.length;
      };
      board.append(cell);
    }
    cancel.type=swap.type=send.type="button";
    cancel.className=swap.className="ro-btn";
    send.className="ro-btn primary";
    cancel.textContent=uiText("取消");
    swap.textContent=uiText("換一題");
    send.textContent=uiText("確定");
    send.disabled=true;
    const finish=(settle,value)=>{clearTimeout(timer);dialog.remove();settle(value);};
    const give=()=>finish(reject,Error("battle_quiz"));
    // The service forgets the question after two minutes.
    const timer=setTimeout(give,110000);
    cancel.onclick=give;
    dialog.oncancel=event=>{event.preventDefault();give();};
    swap.onclick=()=>finish(resolve,{id,skip:true});
    send.onclick=()=>finish(resolve,{id,picks:[...picks]});
    row.className="battle-quiz-actions";
    row.append(cancel,swap,send);
    dialog.append(title,ask,board,note,row);
    document.body.append(dialog);
    dialog.showModal();
  });
}

export async function enterBattle(base, mode, config, eventId) {
  if (!config) return null; // Local/legacy battle nodes do not advertise entry checks.
  try {
    let code = await device(base), proof, answer;
    const fingerprint = await similarity();
    const held = seatModes.includes(mode) && heldSeat();
    if (held) await leaveBattle(base,held);
    // Leaves room for swapped questions.
    for (let i=0; i<30; i++) {
      const pass = mode!=="guild" && config.accounts ? await (await import("./cloud-save.js")).requestEntryPass() : null;
      // quiz: this page can show the question. The service lets older pages pass.
      const result = await request(base,{action:"enter",quiz:true,mode,boss:BOSS_MODES[mode]?.boss,device:code,fingerprint,pass,eventId,proof,answer});
      answer = undefined;
      if (result.entry) {
        if (seatModes.includes(mode)) heldSeat(result.entry);
        return result;
      }
      if (result.error==="battle_invalid_device" && !i) code=await device(base,code);
      else if (result.error==="battle_verify" && !proof && result.sitekey) proof=await verify(result.sitekey);
      else if (result.error==="battle_quiz" && result.quiz) {
        proof=undefined; // The service keeps an accepted proof with the question.
        answer=await answerQuiz(result.quiz);
      }
      else {
        if (result.minutes) quizWait=result.minutes;
        throw Error(result.error);
      }
    }
  } catch (error) {
    if (Object.hasOwn(messages,error.message)) throw error;
  }
  throw Error("battle_failed");
}

export async function leaveBattle(base, entry) {
  if (!entry) return;
  // The map keeps a disconnected seat for a minute. If leaving after death
  // fails, this tab can return it on the next departure. A late acknowledgement
  // for the old fight must never clear the new ticket.
  const reply = await request(base,{action:"leave",entry},true).catch(()=>null);
  if (reply?.ok && heldSeat()===entry) heldSeat(null);
}
