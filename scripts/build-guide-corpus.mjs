// Turns the game's own Wiki into the passages the AI librarian may quote.
//
//   npm run guide:corpus            write server/guide-corpus.json
//   npm run guide:corpus -- --check fail when the Wiki has changed since
//
// Every passage keeps the chapter, key and title of its Wiki entry, so an
// answer can open the guide at the exact spot it was taken from.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const target = new URL("server/guide-corpus.json", root);
const bundle = "build/main-B5fPZH1M.js";

// Runs in the page, with the same library the Wiki window renders.
async function readWiki(selector) {
  const { sections } = await window.guideWiki();
  const tidy = text => text.replace(/\s+/g, " ").replace(/ ([、，。：；）])/g, "$1").trim();
  const skipped = "svg,option,script,style,input,output,.tabs,.wk-picker,.wk-count,[data-wk-skip]";
  const prefixes = { "wk-drops": "掉落：", "wk-location": "出沒地點：", "wk-requires": "需求：" };

  function entryText(node, title) {
    const copy = node.cloneNode(true);
    if (node.matches("tr")) {
      const heads = [...node.closest("table").querySelectorAll("thead th")].map(cell => tidy(cell.textContent));
      return [...copy.children].slice(1).map((cell, i) => `${heads[i + 1]}：${tidy(cell.textContent) || "—"}`).join("；");
    }
    copy.querySelectorAll(selector).forEach(child => child.remove());
    copy.querySelectorAll(skipped).forEach(child => child.remove());
    // Rows repeat their column names: a number alone means nothing once quoted.
    for (const table of copy.querySelectorAll("table")) {
      const heads = [...table.querySelectorAll("thead th")].map(cell => tidy(cell.textContent));
      const rows = [...table.querySelectorAll("tbody tr")].map(row => [...row.children]
        .map((cell, i) => (heads[i] ? heads[i] + "：" : "") + tidy(cell.textContent)).join("；"));
      table.replaceWith("\n" + rows.join("\n") + "\n");
    }
    copy.querySelectorAll(".wk-spawn small").forEach(child => child.replaceWith(`（${child.textContent}）`));
    copy.querySelectorAll(".wk-spawn").forEach(child => child.prepend("頭目 "));
    for (const list of copy.querySelectorAll(".wk-links"))
      [...list.children].slice(1).forEach(child => child.before("、"));
    for (const [name, prefix] of Object.entries(prefixes))
      copy.querySelectorAll("." + name).forEach(child => child.prepend(prefix));
    copy.querySelectorAll("br").forEach(child => child.replaceWith("\n"));
    copy.querySelectorAll("p,li,h1,h2,h3,h4,summary,small,.box-title,div:not(.wk-location)").forEach(child => { child.prepend("\n"); child.append("\n"); });
    copy.querySelectorAll("b,strong,span,time,em,button").forEach(child => { child.prepend(" "); child.append(" "); });
    const lines = copy.textContent.split("\n").map(tidy).filter(Boolean);
    if (lines[0]?.startsWith(title)) lines[0] = tidy(lines[0].slice(title.length));
    if (!lines[0]) lines.shift();
    return lines.join("\n");
  }

  const entries = [];
  function collect(page, holder, rank = 0) {
    const tabs = new Map([...holder.querySelectorAll("[data-pane-tab]")].map(tab => {
      const label = tab.cloneNode(true);
      if (label.children.length && label.firstChild.nodeType === 3) label.querySelectorAll("small").forEach(count => count.remove());
      return [tab.dataset.paneTab, tidy(label.textContent)];
    }));
    for (const node of holder.querySelectorAll(selector)) {
      // A calculator shows made-up inputs, not facts about the game.
      if (node.querySelectorAll("input,select").length > 1) continue;
      const entry = (node.dataset.wkEntry || node.querySelector(".box-title,b")?.textContent || page.name()).trim();
      const heading = node.querySelector(":scope > .box-title")?.cloneNode(true);
      heading?.querySelectorAll(".wk-count").forEach(count => count.remove());
      const title = tidy(heading?.textContent || entry);
      const text = entryText(node, title);
      if (!text) continue;
      const pane = tabs.get(node.closest("[data-pane]")?.dataset.pane);
      const box = node.parentElement?.closest(".wk-box")?.querySelector(".box-title")?.cloneNode(true);
      box?.querySelectorAll(".wk-count").forEach(count => count.remove());
      const path = [...new Set([page.name(), pane, box && tidy(box.textContent)].filter(name => name && name !== title))];
      entries.push({ section: page.id, key: node.closest("[data-wk-key]")?.dataset.wkKey.split(" ")[0] ?? "", entry, title, path, rank, text });
    }
  }

  for (const page of sections) {
    if (page.id === "home") continue;
    const holder = document.createElement("div");
    const render = () => { holder.innerHTML = page.render(); page.bind?.(holder); };
    render();
    const slider = holder.querySelector("#wk-deity-rank");
    if (page.prepare) {
      // This chapter builds one job at a time.
      for (const [index, key] of [...holder.querySelectorAll("[data-pane-tab]")].map(tab => tab.dataset.paneTab).entries()) {
        page.prepare(key);
        render();
        if (index) holder.querySelectorAll(":scope > .wk-p").forEach(node => node.remove());
        collect(page, holder);
      }
    } else if (slider) {
      for (let rank = Number(slider.min); rank <= Number(slider.max); rank++) {
        slider.value = rank;
        slider.dispatchEvent(new Event("input"));
        collect(page, holder, rank);
      }
    } else collect(page, holder);
  }
  return entries;
}

const maximum = 1100;
function split(text) {
  const parts = [];
  let part = "";
  for (const line of text.split("\n").flatMap(line => line.length > maximum ? line.match(new RegExp(`.{1,${maximum}}`, "gu")) : [line])) {
    if (part && part.length + line.length > maximum) { parts.push(part); part = ""; }
    part += (part ? "\n" : "") + line;
  }
  return [...parts, part];
}

// The deity slider shows one rank at a time. Keep every rank of a skill together.
function mergeRanks(entries) {
  const merged = new Map();
  for (const entry of entries) {
    const id = JSON.stringify([entry.section, entry.key, entry.path, entry.entry]);
    const same = merged.get(id);
    if (!entry.rank) merged.set(same ? Symbol() : id, entry);
    else if (!same) merged.set(id, { ...entry, ranks: [entry.text] });
    else same.ranks.push(entry.text);
  }
  return [...merged.values()].map(({ rank, ranks, ...entry }) => {
    if (!ranks) return entry;
    if (new Set(ranks).size === 1) return { ...entry, text: ranks[0] };
    // Later ranks list only what grows, so a whole skill fits in one passage.
    const [first, ...rest] = ranks.map(text => text.split(/\n| · /));
    return { ...entry, text: [`神祇等級 1：${first.join("；")}`, ...rest.map((lines, i) =>
      `神祇等級 ${i + 2}：${lines.filter(line => !first.includes(line)).join("；") || "同等級 1"}`)].join("\n") };
  });
}

export function buildCorpus(chinese, english) {
  const zh = mergeRanks(chinese), en = mergeRanks(english), docs = [], used = new Map();
  if (zh.length !== en.length) throw Error("The Wiki's languages have different entries");
  zh.forEach((entry, index) => {
    // The English name is only a search term: players mix both languages.
    const alias = en[index].title;
    split(entry.text).forEach(text => {
      const base = `${entry.section}:${entry.key || entry.title}`, count = used.get(base) ?? 0;
      used.set(base, count + 1);
      docs.push({ id: count ? `${base}#${count}` : base, section: entry.section, title: entry.title, path: entry.path,
        ...(entry.key ? { key: entry.key } : {}), entry: entry.entry, ...(alias !== entry.title ? { alias } : {}), text });
    });
  });
  const chapters = Object.fromEntries(docs.map(doc => [doc.section, doc.path[0] ?? doc.title]));
  const fingerprint = createHash("sha256").update(JSON.stringify(docs)).digest("hex");
  return { version: 2, source: "wiki", fingerprint, chapters, docs };
}

async function read() {
  const { chromium } = await import("playwright");
  const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: fileURLToPath(root), stdio: ["ignore", "pipe", "inherit"] });
  let browser;
  try {
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("Game server startup timed out")), 10000);
      let output = "";
      server.stdout.on("data", chunk => {
        const match = (output += chunk).match(/http:\/\/127\.0\.0\.1:\d+\//);
        if (match) { clearTimeout(timer); resolve(match[0]); }
      });
      server.once("error", reject);
    });
    const game = new URL("ro-survivors-frontend-2026-12-02/", root);
    const main = await readFile(new URL(bundle, game), "utf8");
    const selector = (await readFile(new URL("standalone-wiki.js", game), "utf8")).match(/^const entrySelector = "(.+)";$/m)[1];
    const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}), args: ["--enable-unsafe-swiftshader"] });
    const languages = [];
    for (const locale of ["zh-TW", "en"]) {
      const page = await browser.newPage({ locale, serviceWorkers: "block" });
      await page.addInitScript(lang => localStorage.setItem("ro-survivors:settings", JSON.stringify({ lang, muted: true })), locale);
      await page.route("https://**", route => route.abort());
      await page.route("**/" + bundle, route => route.fulfill({ contentType: "text/javascript", body: main +
        '\nwindow.guideWiki=async()=>wikiLibrary((await import("../standalone-wiki-library.js")).createWikiLibrary);' }));
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.guideWiki && !document.querySelector("#sp-play").disabled, null, { timeout: 120000 });
      languages.push(await page.evaluate(readWiki, selector));
      await page.close();
    }
    return buildCorpus(...languages);
  } finally {
    await browser?.close();
    server.kill("SIGTERM");
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const corpus = await read();
  const summary = `${Object.keys(corpus.chapters).length} chapters, ${corpus.docs.length} passages`;
  if (process.argv.includes("--check")) {
    const saved = existsSync(target) ? JSON.parse(await readFile(target, "utf8")) : null;
    if (saved?.fingerprint !== corpus.fingerprint) {
      console.error("The Wiki has changed. Run npm run guide:corpus and release the guide server again.");
      process.exitCode = 1;
    } else console.log(`Guide corpus is up to date: ${summary}`);
  } else {
    // One passage a line keeps the diff readable.
    const { docs, ...head } = corpus;
    await writeFile(target, JSON.stringify(head).slice(0, -1) + ',"docs":[\n' + docs.map(doc => JSON.stringify(doc)).join(",\n") + "\n]}\n");
    console.log(`Guide corpus: ${summary}`);
  }
}
