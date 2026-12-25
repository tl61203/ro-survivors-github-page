// Keep the standalone announcement in release.json; the native news parser
// renders it alongside the bundled original release history.
// release.json holds only the Traditional Chinese notes: the Discord bot downloads
// the whole file to announce a release, so it has to stay small.
// release-translations.json holds the same lines, in the same order, by version
// and then by any of the languages below. A missing line falls back to the original.
let notes = "";
const localizedNotes = new Map();
const LANGUAGES = {
  en: { heading: "What's new", separator: ", ", locale: "en-GB",
    unavailable: "The latest updates cannot be shown. Refresh the page later." },
  es: { heading: "Novedades", separator: ", ", locale: "es-ES",
    unavailable: "No se pueden mostrar las novedades. Actualiza la página más tarde." },
  "pt-BR": { heading: "Novidades", separator: ", ",
    unavailable: "Não foi possível exibir as novidades. Atualize a página mais tarde." },
  ja: { heading: "更新内容", separator: "、", locale: "ja-JP",
    unavailable: "更新情報を表示できません。しばらくしてからページを再読み込みしてください。" },
};
// Labels of the title screen's window, keyed by the text in index.html.
// Brazilian Portuguese has its own in standalone-pt-br.js.
export const newsLabels = {
  en: { "今日更新": "Today's updates", "今日更新內容": "Today's update details",
    "正在讀取更新…": "Loading updates…", "完整更新紀錄": "Full update history" },
  es: { "今日更新": "Novedades de hoy", "今日更新內容": "Detalles de las novedades de hoy",
    "正在讀取更新…": "Cargando novedades…", "完整更新紀錄": "Historial de novedades" },
  ja: { "今日更新": "本日の更新", "今日更新內容": "本日の更新内容",
    "正在讀取更新…": "更新情報を読み込み中…", "完整更新紀錄": "更新履歴" },
};
let latestRelease = null;
// The title screen's 今日更新 lists every release that shares the latest
// release's date, newest first, so a second release on the same day does not
// hide the first one there. The news window still shows one tab per release.
let todayReleases = [];

export function standaloneReleaseNotes(language) {
  return localizedNotes.get(language) ?? notes;
}

export function standaloneLatestRelease() {
  return latestRelease;
}

export function standaloneTodayReleases() {
  return todayReleases;
}

function localizedRelease(entry, language) {
  if (!Object.hasOwn(LANGUAGES, language ?? "")) return entry;
  const { locale } = LANGUAGES[language];
  const changes = entry.translations?.[language];
  const date = (entry.date ?? "").replace(/^(\d{4}) 年 (\d{1,2}) 月 (\d{1,2}) 日$/, (_, y, m, d) =>
    locale ? new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale, { dateStyle: "long", timeZone: "UTC" })
      : d.padStart(2, "0") + "/" + m.padStart(2, "0") + "/" + y);
  // A fork may publish only the original notes or a partial translation.
  return { ...entry, date, changes: entry.changes.map((change, i) =>
    Array.isArray(changes) && typeof changes[i] === "string" && changes[i].trim() ? changes[i] : change) };
}

export function renderSplashRelease(release, root = globalThis.document?.getElementById("sp-today"), language) {
  const labels = Object.hasOwn(LANGUAGES, language ?? "") ? LANGUAGES[language] : null;
  const releases = Array.isArray(release) ? release.filter(Boolean)
    : !release ? [] : release === latestRelease && todayReleases.length ? todayReleases : [release];
  if (!root) return;
  const status = root.querySelector("[data-sp-today-status]");
  const list = root.querySelector("[data-sp-today-list]");
  const metadata = root.querySelector("[data-sp-today-meta]");
  if (!status || !list || !metadata) return;
  root.setAttribute("aria-busy", "false");
  list.replaceChildren();
  status.hidden = !!releases.length;
  list.hidden = !releases.length;
  metadata.hidden = !releases.length;
  if (!releases.length) {
    status.textContent = labels?.unavailable ?? "今日更新暫時無法顯示，請稍後重新整理。";
    return;
  }
  const entries = releases.map(entry => localizedRelease(entry, language));
  const versions = entries.map(entry => entry.version).join(labels?.separator ?? "、");
  metadata.textContent = entries[0].date ? `${versions} — ${entries[0].date}` : versions;
  const document = root.ownerDocument;
  for (const change of entries.flatMap(entry => entry.changes)) {
    const item = document.createElement("li");
    const text = change.replace(/^\[[^\]]+\]\s*/, "")
      .replace(/`([^`]+)`/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1");
    const colon = text.search(/：|: /);
    if (colon > 0) {
      const topic = document.createElement("strong");
      topic.textContent = text.slice(0, colon + 1);
      item.append(topic, document.createTextNode(text.slice(colon + 1)));
    } else item.textContent = text;
    list.append(item);
  }
}

// Forks may still keep `translations` inside release.json; those lines win.
function releaseEntry(release, archive) {
  const version = release.version.trim();
  const translations = { ...(Object.hasOwn(archive, version) && archive[version]), ...release.translations };
  return {
    version,
    date: typeof release.date === "string" ? release.date.trim() : "",
    ...(Object.keys(translations).length && { translations }),
    changes: release.changes.filter(change => typeof change === "string" && change.trim()),
  };
}

function releaseBlock(release, heading = "更新內容") {
  if (!release || typeof release.version !== "string" || !release.version.trim()
      || !Array.isArray(release.changes)) return "";
  const changes = release.changes.filter(change => typeof change === "string" && change.trim());
  if (!changes.length) return "";
  const date = typeof release.date === "string" ? release.date.trim() : "";
  const title = date ? `${release.version} — ${date}` : release.version;
  return `## ${title}\n\n### ${heading}\n\n${changes.map(change => `- ${change}`).join("\n")}\n\n`;
}

// Without translations every language shows the original notes.
async function loadTranslations() {
  try {
    const response = await fetch(new URL("./release-translations.json", import.meta.url), { signal: AbortSignal.timeout(8000) });
    return (response.ok && await response.json()) || {};
  } catch {
    return {};
  }
}

export async function loadStandaloneReleaseNotes() {
  try {
    const translations = loadTranslations();
    const response = await fetch(new URL("./release.json", import.meta.url));
    if (!response.ok) return "";
    const release = await response.json();
    const current = releaseBlock(release);
    if (!current) return "";
    const archive = await translations;
    latestRelease = releaseEntry(release, archive);
    todayReleases = [latestRelease];
    const entries = [latestRelease];
    // Keep prior custom releases as separate native tabs. Older release.json
    // files without history remain supported; invalid/duplicate archives skip.
    const seen = new Set([release.version]);
    const history = Array.isArray(release.history) ? release.history : [];
    let sameDay = !!latestRelease.date;
    const previous = history.flatMap(entry => {
      const block = releaseBlock(entry);
      if (!block || seen.has(entry.version)) return [];
      seen.add(entry.version);
      const archived = releaseEntry(entry, archive);
      entries.push(archived);
      // History runs newest first: stop at the first release from another day.
      sameDay &&= archived.date === latestRelease.date;
      if (sameDay) todayReleases.push(archived);
      return [block];
    });
    notes = current + previous.join("");
    for (const [language, { heading }] of Object.entries(LANGUAGES)) {
      localizedNotes.set(language, entries.map(entry => releaseBlock(localizedRelease(entry, language), heading)).join(""));
    }
    return notes;
  } catch {
    // A missing or invalid announcement must not prevent opening the game
    // or reading the original news.
    return "";
  }
}
