// The picture question in front of the two hunts. It asks whether somebody is at
// the screen; it never decides that a player cheats. The service draws the picture
// and keeps the answer, so a page cannot skip the question or read the solution.
import { randomBytes, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { quizDefaults } from "./battle-quiz-settings.mjs";

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const OPEN = 2 * 60_000;            // time to answer one question
// Every third wrong answer pauses the questions, longer each time, so guessing
// does not pay. A right answer starts over.
const MISSES = 3, WAITS = [5 * 60_000, 30 * 60_000, 2 * HOUR];
const FORGET = 7 * 24 * HOUR, MOST = 50_000;
const GRID = 3, CELL = 88, SIDE = GRID * CELL;

const art = Object.fromEntries(Object.entries(JSON.parse(readFileSync(new URL("./battle-quiz-art.json", import.meta.url))))
  .map(([kind, poses]) => [kind, poses.map(([w, h, data]) => ({w, h, pixels:inflateSync(Buffer.from(data, "base64"))}))]));
export const QUIZ_KINDS = Object.keys(art);

function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = randomInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

function png(rgb) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(SIDE);
  head.writeUInt32BE(SIDE, 4);
  head.set([8, 2], 8);
  const rows = Buffer.alloc(SIDE * (SIDE * 3 + 1));
  for (let y = 0; y < SIDE; y++) rgb.copy(rows, y * (SIDE * 3 + 1) + 1, y * SIDE * 3, (y + 1) * SIDE * 3);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

// Size, place, direction, light and background differ every time, so the same
// monster is never the same bytes twice.
export function picture(cells) {
  const rgb = Buffer.alloc(SIDE * SIDE * 3);
  cells.forEach((kind, index) => {
    const {w, h, pixels} = art[kind][randomInt(art[kind].length)];
    const left = index % GRID * CELL, top = Math.floor(index / GRID) * CELL;
    const room = CELL - 8, scale = Math.min(room / w, room / h, 2) * (80 + randomInt(21)) / 100;
    const wide = Math.floor(w * scale), high = Math.floor(h * scale);
    const x0 = 4 + randomInt(room - wide + 1), y0 = 4 + randomInt(room - high + 1);
    const flip = randomInt(2), light = 88 + randomInt(25), noise = randomBytes(CELL * CELL);
    const ground = [0, 1, 2].map(() => 70 + randomInt(50));
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      const at = ((top + y) * SIDE + left + x) * 3, edge = !x || !y;
      const sx = Math.floor((x - x0) / scale), sy = Math.floor((y - y0) / scale);
      const inside = x >= x0 && y >= y0 && sx < w && sy < h;
      const from = inside ? (sy * w + (flip ? w - 1 - sx : sx)) * 4 : 0, alpha = inside ? pixels[from + 3] / 255 : 0;
      for (let c = 0; c < 3; c++) {
        const back = edge ? 30 : ground[c] + noise[y * CELL + x] % 14;
        rgb[at + c] = Math.min(255, back * (1 - alpha) + (alpha && pixels[from + c] * light / 100) * alpha);
      }
    }
  });
  return "data:image/png;base64," + png(rgb).toString("base64");
}

// rules: the numbers in force now (battle-quiz-settings.mjs). A change counts from the next entry on.
export function createBattleQuiz({now = Date.now, draw = picture, rules = () => quizDefaults} = {}) {
  // Per player key: the last hunt of each kind, hunts since the last answer.
  // Kept in memory only; after a restart everyone counts from the start.
  const players = new Map(), open = new Map();
  // For the admin site, since the service started. asked: players stopped by a
  // question, not the questions drawn. Nobody is named.
  const counts = {since:now(), asked:0, right:0, wrong:0};

  const rested = player => now() - Math.max(player.seenAt, player.answeredAt ?? 0) >= rules().breakMinutes * MINUTE;
  function needed(pid, account, mode, eventId) {
    const player = players.get(pid);
    // Nobody is asked twice to return to a hunt they already joined.
    if (!player?.seenAt || player.last[mode] === eventId) return false;
    // Once asked, only a right answer helps: waiting at the question is no break.
    if (player.due) return true;
    if (rested(player)) return false;
    if (!account && player.answeredAt !== null) return now() - player.answeredAt >= rules().guestMinutes * MINUTE;
    return player.hunts >= (account ? rules().accountHunts : rules().guestHunts);
  }
  function remember(pid) {
    const player = players.get(pid) ?? {hunts:0, last:{}, answeredAt:null, due:false, seenAt:0, misses:0, pauses:0, until:0, missedAt:0};
    // Reinserting keeps the map in order of use, so the oldest goes first.
    players.delete(pid);
    players.set(pid, player);
    if (players.size > MOST) players.delete(players.keys().next().value);
    return player;
  }
  // Returns the hunts since the last answer or break, 0 when this one already counted.
  function attended(pid, mode, eventId) {
    const player = remember(pid);
    if (player.last[mode] === eventId) return 0;
    if (rested(player)) Object.assign(player, {hunts:0, answeredAt:null});
    player.hunts++;
    player.last[mode] = eventId;
    player.seenAt = now();
    return player.hunts;
  }

  // bond: what the answer must come back with (device, network, traits).
  function ask(pid, bond, wrong = false) {
    const player = players.get(pid);
    if (player && !player.due) { player.due = true; counts.asked++; }
    if (player?.until > now()) return {error:"battle_quiz_wait", minutes:Math.ceil((player.until - now()) / 60_000)};
    // One open question per player; a new one replaces it.
    for (const [id, quiz] of open) if (quiz.pid === pid) open.delete(id);
    const id = randomBytes(18).toString("base64url");
    const cells = shuffled(QUIZ_KINDS).slice(0, GRID * GRID), want = shuffled(cells).slice(0, 2);
    open.set(id, {pid, bond, cells, want, until:now() + OPEN});
    return {error:"battle_quiz", quiz:{id, want, image:draw(cells), ...wrong ? {wrong:true} : {}}};
  }
  // A question can be answered once, or swapped for another one without a
  // penalty (skip) when its pictures are unclear. Returns what it was bound to, with the result.
  function answer(value, matches) {
    const quiz = typeof value?.id === "string" ? open.get(value.id) : null;
    if (!quiz || quiz.until <= now() || !matches(quiz.bond)) return null;
    open.delete(value.id);
    if (value.skip === true) return {pid:quiz.pid, bond:quiz.bond, right:false, skipped:true};
    const picks = Array.isArray(value.picks) ? value.picks : [];
    const right = picks.length === quiz.want.length && quiz.want.every(kind => picks.includes(quiz.cells.indexOf(kind)));
    const player = remember(quiz.pid);
    counts[right ? "right" : "wrong"]++;
    if (right) Object.assign(player, {answeredAt:now(), due:false, hunts:0, misses:0, pauses:0});
    else {
      player.missedAt = now();
      if (++player.misses >= MISSES) {
        player.misses = 0;
        player.until = now() + WAITS[Math.min(player.pauses++, WAITS.length - 1)];
      }
    }
    return {pid:quiz.pid, bond:quiz.bond, right};
  }
  function sweep() {
    for (const [id, quiz] of open) if (quiz.until <= now()) open.delete(id);
    for (const [pid, player] of players) {
      if (now() - Math.max(player.seenAt, player.missedAt, player.answeredAt ?? 0) < FORGET) break;
      players.delete(pid);
    }
  }
  return {needed, attended, ask, answer, sweep, counts};
}
