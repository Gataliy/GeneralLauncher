// Events from the Android side and small shared helpers.
// Events that arrive several times a second (map frames, GPS, speed, rpm, music progress) are not written to the
// diagnostics log, otherwise the log fills with lines. Background polls of car data (veh_, sun_, state_) are skipped too.
const DIAG_QUIET_EVENTS = ["minimapframe", "gps", "speed", "rpm", "musicinfo", "hud"];
const DIAG_QUIET_REQUESTS = /"requestId"\s*:\s*"(veh|sun|state|carst|fan)_/;
// Once the head unit sends a "theme" event, that event is the source. The values read by probeTheme() below
// then only feed the diagnostic toast, so a static property (for example a fixed "light") cannot overwrite the car's day/night.
let themeFromEvent = false;
window.onAndroidEvent = function onAndroidEvent(type, data) {
  const quiet = DIAG_QUIET_EVENTS.includes(String(type).toLowerCase())
    || (type === "carResponse" && DIAG_QUIET_REQUESTS.test(typeof data === "string" ? data : JSON.stringify(data) || ""));
  if (!quiet) logDiag(type, data);
  if (type === "carResponse") handleCarResponse(data);
  if (type === "launcherCatalog") applyLauncherCatalog(data);
  if (type === "musicInfo") applyMusicInfo(data);
  if (type === "weather") applyWeather(data);
  if (type === "theme") { themeFromEvent = true; applyTheme(data); }
  if (type === "speed") noteSpeed(data);
  if (type === "rpm") applyRpm(data);
  if (String(type).toLowerCase() === "minimapframe") applyNavFrame(data);
  if (String(type).toLowerCase() === "hud") applyNavHud(data);
  if (type === "gps") {
    const latitude = Number(data?.lat);
    const longitude = Number(data?.lon);
    if (Number.isFinite(latitude) && Number.isFinite(longitude) &&
        latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180) {
      state.weatherLocation = { lat: latitude, lon: longitude };
      if (typeof window.checkCameraAlerts === "function") window.checkCameraAlerts(latitude, longitude);
      if (!state.lastWeatherRequestAt) refreshWeather();
    }
  }
};

window.JctInsets = function (left, top, right, bottom) {
  const root = document.documentElement.style;
  root.setProperty("--safe-left", `${Math.max(0, Number(left) || 0)}px`);
  root.setProperty("--safe-top", `${Math.max(0, Number(top) || 0)}px`);
  root.setProperty("--safe-right", `${Math.max(0, Number(right) || 0)}px`);
  root.setProperty("--safe-bottom", `${Math.max(0, Number(bottom) || 0)}px`);
};

// Обычные уведомления стопкой: до трёх, новое внизу, старые сдвигаются вверх и тускнеют. Карточка (showToastCard) отдельно, как была.
const TOAST_STACK_MAX = 3;
function toastStack() {
  let stack = document.getElementById("toast-stack");
  if (!stack) {
    stack = document.createElement("div");
    stack.id = "toast-stack";
    stack.setAttribute("role", "status");
    stack.setAttribute("aria-live", "polite");
    document.getElementById("toast").insertAdjacentElement("afterend", stack);
  }
  return stack;
}
function refreshToastStack(stack) {
  const items = [...stack.querySelectorAll(":scope > .toast-item")];
  items.forEach((el, i) => {
    const depth = items.length - 1 - i;
    el.classList.toggle("older", depth >= 1);
    el.classList.toggle("deep", depth >= 2);
  });
}
// Сверх трёх сообщения ждут в очереди; «Ещё N» над стопкой показывает, сколько их ждёт.
const toastWaiting = [];
function toastCount(stack) {
  let more = stack.querySelector(".toast-more");
  if (!more) {
    more = document.createElement("div");
    more.className = "toast-more";
    stack.prepend(more);
  }
  more.textContent = "Ещё " + toastWaiting.length;
  more.hidden = toastWaiting.length === 0;
}
function showToast(message, duration = 1900) {
  const stack = toastStack();
  if (stack.querySelectorAll(":scope > .toast-item").length >= TOAST_STACK_MAX) {
    toastWaiting.push([message, duration]);
    toastCount(stack);
    return;
  }
  addToastItem(stack, message, duration);
}
function addToastItem(stack, message, duration) {
  const item = document.createElement("div");
  item.className = "toast-item";
  item.textContent = message;
  stack.appendChild(item);
  refreshToastStack(stack);
  requestAnimationFrame(() => item.classList.add("visible"));
  setTimeout(() => {
    item.classList.remove("visible");
    setTimeout(() => {
      item.remove();
      refreshToastStack(stack);
      const next = toastWaiting.shift();
      if (next) addToastItem(stack, next[0], next[1]);
      toastCount(stack);
    }, 220);
  }, duration);
}

// Toast with a state tone (warning or error): a pill with an icon, and with a description it opens into a card.
// Only the wallpaper messages use it; every other caller keeps showToast's plain pill.
// The gooey filter for the card, made once from script (the page markup is not touched).
function ensureToastGoo() {
  if (document.getElementById("toast-goo")) return;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.setAttribute("aria-hidden", "true");
  svg.style.position = "absolute";
  svg.innerHTML = '<defs><filter id="toast-goo" x="-20%" y="-40%" width="140%" height="180%" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceGraphic" stdDeviation="5" result="b"/><feColorMatrix in="b" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -10" result="g"/><feComposite in="SourceGraphic" in2="g" operator="atop"/></filter></defs>';
  document.body.appendChild(svg);
}

function showToastCard(title, { tone = "warning", description = "", duration = 3000 } = {}) {
  const toast = document.getElementById("toast");
  ensureToastGoo();
  toast.classList.add("toast-card");
  toast.dataset.tone = tone;
  toast.innerHTML = '<div class="toast-wrap"><div class="toast-head"><span class="toast-ico" aria-hidden="true"></span><span class="toast-title"></span></div><div class="toast-body"><p class="toast-desc"></p></div></div>';
  toast.querySelector(".toast-ico").textContent = tone === "error" ? "×" : "!";
  toast.querySelector(".toast-title").textContent = title;
  toast.querySelector(".toast-desc").textContent = description;
  const wrap = toast.querySelector(".toast-wrap");
  wrap.style.width = toast.querySelector(".toast-head").offsetWidth + "px";
  toast.classList.remove("open");
  toast.classList.add("visible");
  clearTimeout(state.toastTimer);
  clearTimeout(state.toastOpenTimer);
  if (description) {
    state.toastOpenTimer = setTimeout(() => {
      toast.classList.add("open");
      wrap.style.width = Math.min(380, window.innerWidth - 40) + "px";
    }, 150);
  }
  state.toastTimer = setTimeout(() => toast.classList.remove("visible"), duration);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[char]);
}

// Day / night: the head unit sends "theme" with mode dark or light. The payload may arrive as an object,
// a JSON string, or a bare word, so all of these forms are accepted.
const THEME_KEY = "generic_launcher_theme_v1";
// Theme chosen by hand in the settings ("light" or "dark"). When it is set, neither the car nor the time of day changes it.
const THEME_MANUAL_KEY = "generic_launcher_theme_manual_v1";
function manualTheme() {
  try {
    const value = localStorage.getItem(THEME_MANUAL_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch (error) { return null; }
}
function themeFromPayload(data) {
  let value = data;
  if (typeof value === "string" && value.trim().startsWith("{")) {
    try { value = JSON.parse(value); } catch (error) { /* keep the raw string */ }
  }
  if (value && typeof value === "object") {
    value = value.mode ?? value.value ?? value.theme ?? value.uiMode ?? value.nightMode
      ?? value.isDark ?? value.isNight ?? value.dark ?? value.night ?? "";
  }
  if (typeof value === "boolean") return value ? "dark" : "light";
  const word = String(value ?? "").trim().toLowerCase();
  if (["dark", "night", "black", "1", "true"].includes(word)) return "dark";
  if (["light", "day", "white", "0", "false"].includes(word)) return "light";
  return null;
}
// Until the head unit has sent a theme, the theme follows the time of day (dark from 19:00 to 07:00).
let carThemeSeen = false;
function timeOfDayTheme() {
  const hour = new Date().getHours();
  return hour >= 19 || hour < 7 ? "dark" : "light";
}
function applyTimeOfDayTheme() {
  if (carThemeSeen || manualTheme()) return;
  const mode = timeOfDayTheme();
  if (document.documentElement.dataset.theme !== mode) document.documentElement.dataset.theme = mode;
}
setTimeout(applyTimeOfDayTheme, 1500);
setInterval(applyTimeOfDayTheme, 60_000);

function applyTheme(data) {
  const mode = themeFromPayload(data);
  if (!mode) {
    console.warn("Тема: не понял значение", data);
    return;
  }
  carThemeSeen = true;
  try { localStorage.setItem(THEME_KEY, mode); }
  catch (error) { console.warn("Тема не сохранена", error); }
  if (manualTheme()) return;
  const changed = document.documentElement.dataset.theme !== mode;
  document.documentElement.dataset.theme = mode;
  if (changed) showToast(mode === "light" ? noticeText("theme_light", "Светлая тема") : noticeText("theme_dark", "Тёмная тема"));
}
try {
  const manual = manualTheme();
  const saved = localStorage.getItem(THEME_KEY);
  if (manual) document.documentElement.dataset.theme = manual;
  else if (saved === "light" || saved === "dark") document.documentElement.dataset.theme = saved;
} catch (error) { console.warn("Тема не прочитана", error); }
// Called by the settings after the choice changes: manual theme, else the car's last theme, else the time of day.
window.reapplyTheme = function reapplyTheme() {
  const manual = manualTheme();
  if (manual) { document.documentElement.dataset.theme = manual; return; }
  let saved = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch (error) { saved = null; }
  if (carThemeSeen && (saved === "light" || saved === "dark")) { document.documentElement.dataset.theme = saved; return; }
  carThemeSeen = false;
  applyTimeOfDayTheme();
};

// Theme can also be read directly from the head unit. Some builds do not send the "theme" event,
// so the launcher checks the same names the other JCarTools projects use, at start and every 20 s.
const THEME_PROPS = ["theme", "uiMode", "nightMode", "systemTheme", "isDark", "isDarkMode", "darkMode"];
const THEME_METHODS = ["getTheme", "getUiMode", "getNightMode", "getDarkMode", "isDarkMode", "getSystemTheme", "getDisplayTheme", "isDark", "getDayNightMode"];
function probeTheme() {
  const api = window.androidApi;
  if (!api || typeof api !== "object") return;
  const seen = [];
  let found = null;
  for (const prop of THEME_PROPS) {
    const value = api[prop];
    if (value == null || typeof value === "function") continue;
    seen.push(`${prop}=${JSON.stringify(value)}`);
    if (!found && themeFromPayload(value)) found = value;
  }
  for (const method of THEME_METHODS) {
    if (typeof api[method] !== "function") continue;
    let value = null;
    try { value = api[method](TOKEN); } catch (error) { continue; }
    if (value == null) continue;
    seen.push(`${method}()=${JSON.stringify(value)}`);
    if (!found && themeFromPayload(value)) found = value;
  }
  if (found !== null && !themeFromEvent) applyTheme(found);
  // Diagnostic: show once what the head unit returned, so the theme source can be checked on the car.
  if (!window.__themeShown) {
    window.__themeShown = true;
    showToast("Тема от машины: " + (seen.length ? seen.join(", ") : "данных нет"), 8000);
  }
}
setTimeout(probeTheme, 500);
setInterval(probeTheme, 20_000);

// Vehicle speed (km/h). Used to block the trunk from opening while the car is moving.
function noteSpeed(data) {
  const value = data && typeof data === "object" ? data.value : data;
  const number = Number(value);
  if (value !== null && value !== "" && Number.isFinite(number)) state.speedKmh = number;
}

// Confirmation before a removal or a reset: a small dialog with Cancel and one red action.
// title and text go into the page as HTML, so pass escaped text only.
function confirmAction({ title, text, label, action }) {
  document.querySelectorAll(".confirm-backdrop").forEach(node => node.remove());
  const box = document.createElement("div");
  box.className = "confirm-backdrop";
  box.innerHTML = `<div class="confirm-sheet" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
      <h3 id="confirm-title">${title}</h3>
      <p>${text}</p>
      <div class="confirm-actions"><button type="button" data-confirm-cancel>Отмена</button><button type="button" class="danger" data-confirm-ok>${label}</button></div>
    </div>`;
  box.addEventListener("click", event => {
    if (event.target === box || event.target.closest("[data-confirm-cancel]")) box.remove();
  });
  box.querySelector("[data-confirm-ok]").addEventListener("click", () => { box.remove(); action(); });
  document.body.appendChild(box);
  box.querySelector("[data-confirm-cancel]").focus();
}
