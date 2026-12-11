// Home wallpaper. The picture is loaded as an <img> (no fetch, so no CORS limits in the head unit WebView),
// checked, then set as the body background. The last good address is kept, and a new one is loaded once a day
// or when the empty area of the home screen is tapped.
const WALLPAPER_URL_KEY = "generic_launcher_wallpaper_url_v2";
const WALLPAPER_DAY_KEY = "generic_launcher_wallpaper_day";

function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

// Where the picture comes from: "online" (servers below), "local" (files listed in LOCAL_WALLPAPERS), "newyear" or "dark" (packs in wallpapers/).
const WALLPAPER_SOURCE_KEY = "generic_launcher_wallpaper_source_v1";
const WALLPAPER_SERVERS_KEY = "generic_launcher_wallpaper_servers_v1";
const WALLPAPER_CUSTOM_KEY = "generic_launcher_wallpaper_custom_v1";
// Pictures bundled with the launcher: copy the files to assets/wallpapers and list them here, for example "assets/wallpapers/lake.jpg".
const LOCAL_WALLPAPERS = [
  "images/wallpapers/Ave-calvar-cave.jpg",
  "images/wallpapers/Blue-wave-abstract.jpg",
  "images/wallpapers/Lotr-inspired-landscape-tyron603.jpg",
  "images/wallpapers/Tide-iswanto-arif.jpg",
  "images/wallpapers/Woods.jpg",
  "images/wallpapers/abstract-lighthouse-at-sea.jpg",
  "images/wallpapers/autumn-leaves-red-orange.jpg",
  "images/wallpapers/fw-tower.jpg",
  "images/wallpapers/gandalf-balrog-fire.jpg",
  "images/wallpapers/golden-gate-bridge-fog.jpg",
  "images/wallpapers/gradient-sunset-sky.jpg",
  "images/wallpapers/gruvbox-wave-crash-imagegonord.jpg",
  "images/wallpapers/guillaume-auceps-unsplash.jpg",
  "images/wallpapers/hanyijie.jpg",
  "images/wallpapers/jonny-gios-unsplash.jpg",
  "images/wallpapers/kace-rodriguez-unsplash.jpg",
  "images/wallpapers/kriegs-2024-february.jpg",
  "images/wallpapers/majestic-mountain-silhouette.jpg",
  "images/wallpapers/max-suleimanov-winter-ruins.jpg",
  "images/wallpapers/mountain-sunset-silhouette.jpg",
  "images/wallpapers/nord-mountain-sunset.jpg",
  "images/wallpapers/winding-mountain-road-sunset.jpg"
];
// Curated Unsplash photos (direct CDN links, the same list as in the Tomsk dashboard). They load on the head unit and are tried first.
const UNSPLASH_WALLPAPERS = [
  "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1506905925346-21bda4d32df4?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1454496522488-7a8e488e8606?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1486870591958-9b9d0d1dda99?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1469474968028-56623f02e42e?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1418065460487-3e41a6c84dc5?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1472214103451-9374bd1c798e?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1448375240586-882707db888b?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1441974231531-c6227db76b6e?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1473773508845-188df298d2d1?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1518495973542-4542c06a5843?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1505142468610-359e7d316be0?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1493246507139-91e8fad9978e?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1419242902214-272b3f66ee7a?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1502139214982-d0ad755818d8?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1495616811223-4d98c6e9c869?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1419833173245-f59e1b93f9ee?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1432251407527-504a6b4174a2?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1414609245224-afa02bfb3fda?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1426604966848-d7adac402bff?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1557682250-33bd709cbe85?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1557682224-5b8590cd9ec5?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1579546929518-9e396f3cc809?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1557682260-96773eb01377?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1518621736915-f3b1c41bfd00?auto=format&fit=crop&w=1920&q=85",
  "https://images.unsplash.com/photo-1480714378408-67cf0d13bc1b?auto=format&fit=crop&w=1920&q=85"
];

// Online servers. Each one can be switched off in the settings sheet, Wallpapers tab.
const WALLPAPER_SERVER_IDS = [
  { id: "unsplash", name: "Unsplash (Томск)", url: () => UNSPLASH_WALLPAPERS[Math.floor(Math.random() * UNSPLASH_WALLPAPERS.length)] },
  { id: "loremflickr", name: "LoremFlickr", url: (w, h, r) => `https://loremflickr.com/${w}/${h}/landscape/all?lock=${r}` },
  { id: "loremflickrcn", name: "LoremFlickr CN (Россия)", url: (w, h, r) => `https://loremflickrcn.com/${w}/${h}/landscape?random&lock=${r}` },
  { id: "picsum_proxy", name: "Picsum через jcartools.ru (Россия)", url: (w, h, r) => `https://jcartools.ru/run/picsum_proxy.php?${w}/${h}&r=${r}` },
  { id: "picsum", name: "Picsum", url: (w, h, r) => `https://picsum.photos/${w}/${h}?r=${r}` },
  { id: "placekitten", name: "PlaceKitten", url: (w, h) => `https://placekitten.com/${w}/${h}?image=${Math.floor(Math.random() * 100)}` }
];

// Серверы из wallpapers/servers.json на GitHub. Пока файл не открылся, работает список из кода выше.
const SERVER_LIST_KEY = "generic_launcher_wallpaper_server_list_v1";
let remoteServers = null;

function serverList() {
  return remoteServers || WALLPAPER_SERVER_IDS;
}

function validRemoteServers(data) {
  const ok = template => typeof template === "string" && /^https?:\/\//i.test(template);
  return Array.isArray(data)
    ? data.filter(entry => entry && typeof entry.id === "string" && typeof entry.name === "string"
      && (ok(entry.template) || (Array.isArray(entry.templates) && entry.templates.length > 0 && entry.templates.every(ok))))
    : [];
}

// Адрес сервера из записи файла: {w} и {h} — размер экрана, {r} — метка времени, {n} — случайное число от 0 до 99.
function serverFromRemote(entry) {
  return {
    id: entry.id,
    name: entry.name,
    url: (width, height, stamp) => {
      const templates = Array.isArray(entry.templates) ? entry.templates : [entry.template];
      const template = templates[Math.floor(Math.random() * templates.length)];
      return template
        .replace(/\{w\}/g, String(width)).replace(/\{h\}/g, String(height))
        .replace(/\{r\}/g, String(stamp)).replace(/\{n\}/g, String(Math.floor(Math.random() * 100)));
    }
  };
}

try {
  const cached = validRemoteServers(JSON.parse(localStorage.getItem(SERVER_LIST_KEY) || "null"));
  if (cached.length) remoteServers = cached.map(serverFromRemote);
} catch (error) { remoteServers = null; }

// Загружает список серверов с GitHub. Возвращает true, если список обновился.
async function loadServerList() {
  try {
    const list = validRemoteServers(await fetchJson(`${WALLPAPER_SERVER}/servers.json?r=${Date.now()}`));
    if (!list.length) return false;
    try { localStorage.setItem(SERVER_LIST_KEY, JSON.stringify(list)); } catch (error) { /* keep going */ }
    remoteServers = list.map(serverFromRemote);
    return true;
  } catch (error) {
    console.warn("Список серверов не загрузился", error);
    return false;
  }
}

const WALLPAPER_SOURCES = ["online", "local", "newyear", "dark"];
// Старое сохранённое «Чёрный» и любое другое значение открывают «Из сети».
function wallpaperSource() {
  try {
    const value = localStorage.getItem(WALLPAPER_SOURCE_KEY);
    return WALLPAPER_SOURCES.includes(value) ? value : "online";
  } catch (error) { return "online"; }
}

const WALLPAPER_SEEN_KEY = "generic_launcher_wallpaper_seen_v1";
// Servers added after the first lists were saved. They are switched on once for everyone; the others keep the user's list.
const LATE_SERVER_IDS = ["unsplash"];
function enabledServerIds() {
  const all = serverList().map(server => server.id);
  let saved = null;
  let seen = null;
  try { saved = JSON.parse(localStorage.getItem(WALLPAPER_SERVERS_KEY)); } catch (error) { saved = null; }
  try { seen = JSON.parse(localStorage.getItem(WALLPAPER_SEEN_KEY)); } catch (error) { seen = null; }
  if (!Array.isArray(saved)) {
    try { localStorage.setItem(WALLPAPER_SEEN_KEY, JSON.stringify(all)); } catch (error) { /* keep going */ }
    return all;
  }
  // A server added in a later build is switched on once; after that the choice the user made is kept.
  const known = Array.isArray(seen) ? seen : [];
  const fresh = LATE_SERVER_IDS.filter(id => all.includes(id) && !known.includes(id) && !saved.includes(id));
  if (fresh.length) {
    saved = saved.concat(fresh);
    try { localStorage.setItem(WALLPAPER_SERVERS_KEY, JSON.stringify(saved)); } catch (error) { /* keep going */ }
  }
  try { localStorage.setItem(WALLPAPER_SEEN_KEY, JSON.stringify(all)); } catch (error) { /* keep going */ }
  return saved;
}

function customServerUrl() {
  try { return (localStorage.getItem(WALLPAPER_CUSTOM_KEY) || "").trim(); } catch (error) { return ""; }
}

// Сообщения о недоступных обоях идут от ассистента (как уведомления таймера), а не снизу экрана.
function wallpaperNotice(text) {
  if (typeof window.assistantNotifyNow === "function") window.assistantNotifyNow("Обои", text);
  else showToast(text, 5000);
}

function applyWallpaperUrl(url) {
  // The picture is shown only when the media player is expanded (see styles.css), not on the home screen.
  document.documentElement.style.setProperty("--wallpaper", url ? `url("${url}")` : "none");
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => reject(new Error("тайм-аут")), 8_000);
    image.onload = () => { clearTimeout(timer); resolve(url); };
    image.onerror = () => { clearTimeout(timer); reject(new Error("не загрузилось")); };
    image.src = url;
  });
}

// The custom server goes first. {w} and {h} in its address are replaced with the screen size.
function wallpaperCandidates() {
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  const stamp = Date.now();
  const enabled = enabledServerIds();
  const list = [];
  const custom = customServerUrl();
  if (/^https?:\/\//i.test(custom)) {
    let url = custom.replace(/\{w\}|%w%/g, String(width)).replace(/\{h\}|%h%/g, String(height));
    if (!/[?&](r|t|lock)=/i.test(url)) url += (url.includes("?") ? "&" : "?") + "r=" + stamp;
    list.push(url);
  }
  for (const server of serverList()) {
    if (enabled.includes(server.id)) list.push(server.url(width, height, stamp));
  }
  return list;
}

const LOCAL_PICK_KEY = "generic_launcher_wallpaper_local_pick_v1";

// Пакеты картинок на сервере: папка в репозитории GitHub (wallpapers/<папка>) и список list.json в ней.
const WALLPAPER_SERVER = "https://raw.githubusercontent.com/Gataliy/generallauncher/main/wallpapers";
const WALLPAPER_PACKS = {
  newyear: { folder: "newyear", label: "Новогодних", listKey: "generic_launcher_wallpaper_newyear_list_v1", pickKey: "generic_launcher_wallpaper_newyear_pick_v1" },
  dark: { folder: "black", label: "Тёмных", listKey: "generic_launcher_wallpaper_dark_list_v1", pickKey: "generic_launcher_wallpaper_dark_pick_v1" }
};

// Запрос с таймаутом: если GitHub не отвечает, лаунчер не ждёт бесконечно.
async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(url, { cache: "no-store", signal: controller.signal });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function packCached(name) {
  try {
    const value = JSON.parse(localStorage.getItem(WALLPAPER_PACKS[name].listKey) || "[]");
    return Array.isArray(value) ? value : [];
  } catch (error) { return []; }
}

// Список с сервера. Если сервер не отвечает, берётся последний сохранённый.
async function loadPackList(name) {
  const pack = WALLPAPER_PACKS[name];
  try {
    const data = await fetchJson(`${WALLPAPER_SERVER}/${pack.folder}/list.json?r=${Date.now()}`);
    const items = Array.isArray(data) ? data.filter(item => item && typeof item.file === "string") : [];
    try { localStorage.setItem(pack.listKey, JSON.stringify(items)); } catch (error) { /* keep going */ }
    return items;
  } catch (error) {
    console.warn("Список обоев не загрузился: " + pack.folder, error);
    return packCached(name);
  }
}

function packUrl(name, item) {
  return `${WALLPAPER_SERVER}/${WALLPAPER_PACKS[name].folder}/${encodeURIComponent(item.file)}`;
}

// Картинка, которую выбрали в настройках; -1, если выбора нет.
function packPickIndex(name, count) {
  try {
    const raw = localStorage.getItem(WALLPAPER_PACKS[name].pickKey);
    if (raw === null) return -1;
    const value = Number(raw);
    return Number.isInteger(value) && value >= 0 && value < count ? value : -1;
  } catch (error) { return -1; }
}

function localPickIndex() {
  try {
    const value = Number(localStorage.getItem(LOCAL_PICK_KEY));
    return Number.isInteger(value) && value >= 0 && value < LOCAL_WALLPAPERS.length ? value : -1;
  } catch (error) { return -1; }
}

function localWallpaperFor(force) {
  if (!LOCAL_WALLPAPERS.length) return "";
  // A picture chosen in Settings wins; otherwise it changes once a day, or on every "new picture" request.
  const picked = localPickIndex();
  if (!force && picked >= 0) return LOCAL_WALLPAPERS[picked];
  const index = force ? Math.floor(Math.random() * LOCAL_WALLPAPERS.length) : new Date().getDate() % LOCAL_WALLPAPERS.length;
  return LOCAL_WALLPAPERS[index];
}

async function setHeroWallpaper(force = false) {
  const source = wallpaperSource();
  if (source === "online") loadServerList();
  if (WALLPAPER_PACKS[source]) {
    const pack = WALLPAPER_PACKS[source];
    const items = await loadPackList(source);
    if (!items.length) {
      wallpaperNotice(`${pack.label} обоев пока нет. Список на сервере пуст или не открылся`);
      return;
    }
    const picked = packPickIndex(source, items.length);
    const index = !force && picked >= 0 ? picked : force ? Math.floor(Math.random() * items.length) : new Date().getDate() % items.length;
    const url = packUrl(source, items[index]);
    try { await loadImage(url); } catch (error) {
      wallpaperNotice("Картинка с сервера не загрузилась, оставлен прежний фон");
      return;
    }
    applyWallpaperUrl(url);
    try { localStorage.setItem(WALLPAPER_URL_KEY, url); } catch (error) { /* keep going */ }
    if (force) showToast("Фон обновлён", 2000);
    return;
  }
  if (source === "local") {
    const path = localWallpaperFor(force);
    if (!path) {
      applyWallpaperUrl("");
      wallpaperNotice("Своих обоев пока нет. Добавьте файлы в список LOCAL_WALLPAPERS в wallpaper.js");
      return;
    }
    applyWallpaperUrl(path);
    try { localStorage.setItem(WALLPAPER_URL_KEY, path); } catch (error) { /* keep going */ }
    if (force) showToast("Фон обновлён", 2000);
    return;
  }

  let saved = null;
  let savedDay = null;
  try {
    saved = localStorage.getItem(WALLPAPER_URL_KEY);
    savedDay = localStorage.getItem(WALLPAPER_DAY_KEY);
  } catch (error) { console.warn("Фон не прочитан", error); }

  // Show the saved picture straight away.
  if (saved) applyWallpaperUrl(saved);
  // Already set today: no new request unless the user asks for a new picture.
  if (!force && saved && savedDay === todayKey()) return;

  const candidates = wallpaperCandidates();
  if (!candidates.length) {
    wallpaperNotice("Не выбран ни один сервер обоев. Включите его в настройках");
    return;
  }
  // Nothing saved yet: the built-in picture shows at once, and an online one replaces it when it loads.
  if (!saved && LOCAL_WALLPAPERS.length) applyWallpaperUrl(localWallpaperFor(false));
  const errors = [];
  for (const url of candidates) {
    try {
      await loadImage(url);
      applyWallpaperUrl(url);
      try {
        localStorage.setItem(WALLPAPER_URL_KEY, url);
        localStorage.setItem(WALLPAPER_DAY_KEY, todayKey());
      } catch (error) { console.warn("Фон не сохранён", error); }
      if (force) showToast("Фон обновлён", 3000);
      return;
    } catch (error) {
      errors.push(error.message);
      console.warn("Фон не загрузился", url, error);
    }
  }
  // No online picture: the built-in gallery is used, so the expanded player still has a wallpaper.
  if (LOCAL_WALLPAPERS.length) {
    applyWallpaperUrl(localWallpaperFor(false));
    wallpaperNotice("Онлайн-обои не загрузились, показан фон из сборки");
    return;
  }
  if (saved) wallpaperNotice("Не удалось загрузить новый фон, оставлен прежний");
  else wallpaperNotice("Фон не загрузился: " + errors.join(", "));
}

// Favourite wallpapers. A long press on an empty part of the home screen saves the current picture.
// A tap cycles through the favourites and, after the last one, asks for a new random picture.
const WALLPAPER_FAVORITES_KEY = "generic_launcher_wallpaper_favorites_v1";
const WALLPAPER_FAVORITES_MAX = 12;
let wallpaperFavIndex = -1;

function loadWallpaperFavorites() {
  try {
    const list = JSON.parse(localStorage.getItem(WALLPAPER_FAVORITES_KEY));
    return Array.isArray(list) ? list.filter(item => typeof item === "string" && item) : [];
  } catch (error) { return []; }
}

function saveWallpaperFavorites(list) {
  try { localStorage.setItem(WALLPAPER_FAVORITES_KEY, JSON.stringify(list)); }
  catch (error) { console.warn("Избранное не сохранено", error); }
}

function currentWallpaperUrl() {
  try { return localStorage.getItem(WALLPAPER_URL_KEY) || ""; } catch (error) { return ""; }
}

function wallpaperTap() {
  const favorites = loadWallpaperFavorites();
  if (!favorites.length) { setHeroWallpaper(true); return; }
  wallpaperFavIndex += 1;
  if (wallpaperFavIndex >= favorites.length) {
    wallpaperFavIndex = -1;
    setHeroWallpaper(true);
    return;
  }
  const url = favorites[wallpaperFavIndex];
  applyWallpaperUrl(url);
  try { localStorage.setItem(WALLPAPER_URL_KEY, url); } catch (error) { /* keep going */ }
  showToast(`Избранные обои ${wallpaperFavIndex + 1} из ${favorites.length}`, 2000);
}

(function bindWallpaperFavorites() {
  const dashboard = document.querySelector(".dashboard");
  if (!dashboard) return;
  const SKIP = "button, article, nav, .action-slots, .page-tabs, .page-controls, .hero-clock, .weather-widget, .player-widget, .actions-header, .actions-title-row, .toast, .sheet-backdrop, .hero-widgets, .hw-card, .hw-edit-bar, #picker, #editor-root";
  let timer = null;
  let saved = false;
  dashboard.addEventListener("pointerdown", event => {
    saved = false;
    if (event.target.closest(SKIP) || document.body.classList.contains("hw-edit")) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const url = currentWallpaperUrl();
      if (!url) { wallpaperNotice("Обои ещё не загружены"); return; }
      const list = loadWallpaperFavorites().filter(item => item !== url);
      list.unshift(url);
      saveWallpaperFavorites(list.slice(0, WALLPAPER_FAVORITES_MAX));
      saved = true;
      showToast("Обои сохранены в избранное");
    }, 800);
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach(type => dashboard.addEventListener(type, () => clearTimeout(timer)));
  // The tap that ends a long press must not also change the wallpaper.
  dashboard.addEventListener("click", event => {
    if (saved) { saved = false; event.stopPropagation(); event.preventDefault(); }
  }, true);
})();
