// Mini calendar: a tap on the date under the clock opens it (Monday first).
// A tap on a day selects it and lists its events. A tap on the month name opens the month picker with year arrows.
// New events go straight to Google when it is connected. Events saved on this head unit before that are kept in its localStorage
// and sent to Google as soon as it is connected (see pushLocalEvents).
// Google events (google-hub.js, Apps Script) are shown here too. A tap on an event opens the form to change or delete it: local and Google events alike.
// Google tasks are listed in a block under the events: add one, mark one done, choose the list (the actions are in google-hub.js).
const CAL_MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
const CAL_EVENTS_KEY = "generic_launcher_events_v1";
const GOOGLE_EVENTS_KEY = "generic_launcher_google_events_v1"; // written by google-hub.js
let googleStoreCache = { raw: null, store: {} };              // the parsed Google store, redone only when the stored text changes
let googleCache = { store: null, list: [] };                  // Google events and tasks as calendar items, redone when the store changes
let taskBusy = false;                                         // a task is being added or marked done
let calView = "days";     // "days" or "months"
let calMonth = null;      // a Date on the 1st of the month shown
let calYear = null;       // year shown in the month picker
let calSelected = null;   // the selected Date, or null
let calForm = false;      // the event form is open for the selected day
let calEdit = null;       // the event open in that form for editing (null for a new event)
let calOpenedAt = 0;     // when the calendar was last opened (see the overlay click guard)

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function sameDay(a, b) {
  return !!a && !!b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

// Local date as YYYY-MM-DD, used as the event key.
function dateKey(date) {
  const pad = n => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function readEvents() {
  try {
    const list = JSON.parse(localStorage.getItem(CAL_EVENTS_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch (error) {
    return [];
  }
}

function writeEvents(list) {
  try {
    localStorage.setItem(CAL_EVENTS_KEY, JSON.stringify(list));
  } catch (error) {
    // Storage can be unavailable in some WebViews: the event then lasts until the screen is closed.
  }
}

// Hours and minutes of a date as HH:MM, in the head unit's time.
function timeOfDay(date) {
  return String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
}

// The Russian form the hub shows: "DD.MM.YYYY HH:MM", or "DD.MM HH:MM" for this year; the time part is optional.
function ruDateTime(text) {
  const m = String(text).match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?(?:[ ,]+(\d{1,2}):(\d{2}))?$/);
  if (!m) return null;
  return {
    year: m[3] ? Number(m[3]) : new Date().getFullYear(),
    month: Number(m[2]),
    day: Number(m[1]),
    hour: m[4] === undefined ? null : Number(m[4]),
    minute: m[5] === undefined ? 0 : Number(m[5])
  };
}

// An ISO date-time, or the Russian form above; null when neither reads as a moment.
function parseWhen(text) {
  const ru = ruDateTime(text);
  const at = ru ? new Date(ru.year, ru.month - 1, ru.day, ru.hour || 0, ru.minute) : new Date(String(text));
  return Number.isNaN(at.getTime()) ? null : at;
}

// The day as "DD.MM.YYYY", from "YYYY-MM-DD" (or an ISO date-time) or the Russian "DD.MM[.YYYY]" form; null otherwise.
function dayText(text) {
  const iso = String(text).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return iso[3] + "." + iso[2] + "." + iso[1];
  const ru = ruDateTime(text);
  if (ru && ru.hour === null) return String(ru.day).padStart(2, "0") + "." + String(ru.month).padStart(2, "0") + "." + ru.year;
  return null;
}

// Apps Script gives { title, start, end, location, date }. The start (or time) is an ISO date-time, a Russian date-time,
// a plain YYYY-MM-DD for an all-day event, or only a time ("15:00", "15:00–16:00"): its day then comes from the date field.
// "26.11.2026 15:00–16:00" gives the end too. The place is added to the title as "title · place".
// An all-day event has an empty start, so it is listed first and shown as "весь день". A time with no day is skipped.
function normalizeGoogleEvent(raw) {
  if (!raw || typeof raw !== "object") return null;
  let startText = String(raw.start || raw.time || "").trim();
  let endText = raw.end ? String(raw.end).trim() : "";
  if (!startText) return null;
  const place = String(raw.location || "").trim();
  const rawTitle = String(raw.title || raw.summary || "(Без названия)").trim();
  const title = [rawTitle, place].filter(Boolean).join(" · ").slice(0, 120);
  // The Google id and calendar are kept, so an edit or a delete can name the event; rawTitle is the title without the place.
  const hub = { gid: String(raw.id || ""), calendarId: String(raw.calendarId || ""), rawTitle };
  const onlyTime = startText.match(/^(\d{1,2}:\d{2})(?:\s*[–-]\s*(\d{1,2}:\d{2}))?$/);
  if (onlyTime) {
    const day = dayText(String(raw.date || raw.day || ""));
    if (!day) return null;
    startText = day + " " + onlyTime[1];
    if (onlyTime[2]) endText = day + " " + onlyTime[2];
  }
  const range = startText.match(/^(.*\d)\s+(\d{1,2}:\d{2})\s*[–-]\s*(\d{1,2}:\d{2})$/);
  if (range) {
    startText = range[1] + " " + range[2];
    endText = range[1] + " " + range[3];
  }
  const ru = ruDateTime(startText);
  // Apps Script marks an all-day event with allDay: true; its ISO start is midnight of that day in the script's time zone.
  const allDayAt = raw.allDay === true ? parseWhen(startText) : null;
  if (allDayAt || /^\d{4}-\d{2}-\d{2}$/.test(startText) || (ru && ru.hour === null)) {
    const date = allDayAt
      ? dateKey(allDayAt)
      : ru
        ? ru.year + "-" + String(ru.month).padStart(2, "0") + "-" + String(ru.day).padStart(2, "0")
        : startText;
    return { id: "g|" + date + "||" + title, date, start: "", end: "", title, source: "google", allDay: true, ...hub };
  }
  const startAt = parseWhen(startText);
  if (!startAt) return null;
  const date = dateKey(startAt);
  const start = timeOfDay(startAt);
  const endAt = endText ? parseWhen(endText) : null;
  const end = endAt && dateKey(endAt) === date ? timeOfDay(endAt) : "";
  return { id: "g|" + date + "|" + start + "|" + title, date, start, end, title, source: "google", allDay: false, ...hub };
}

// A Google task with a due date is shown on that day as an all-day "Задача" (read-only). The day is taken as written:
// "2026-11-26T00:00:00.000Z" is the 26th. A task without a due date has no day: it is only in the Задачи block under the events.
function normalizeGoogleTask(task) {
  if (!task || typeof task !== "object") return null;
  const dueText = String(task.due || "").trim();
  let date = null;
  const iso = dueText.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    date = iso[1] + "-" + iso[2] + "-" + iso[3];
  } else {
    const ru = ruDateTime(dueText);
    if (ru && ru.hour === null) date = ru.year + "-" + String(ru.month).padStart(2, "0") + "-" + String(ru.day).padStart(2, "0");
  }
  if (!date) return null;
  const title = "Задача: " + String(task.title || "(Без названия)").trim().slice(0, 110);
  return { id: "t|" + date + "|" + String(task.id || title), date, start: "", end: "", title, source: "task" };
}

// The Google store written by google-hub.js: events, tasks, task lists and the active list. {} when there is none.
function readGoogleStore() {
  let raw = "";
  try {
    raw = localStorage.getItem(GOOGLE_EVENTS_KEY) || "";
  } catch (error) {
    return {};
  }
  if (raw === googleStoreCache.raw) return googleStoreCache.store;
  let store = {};
  try {
    store = raw ? JSON.parse(raw) || {} : {};
  } catch (error) {
    store = {};
  }
  googleStoreCache = { raw, store };
  return store;
}

function readGoogleEvents() {
  const store = readGoogleStore();
  if (store === googleCache.store) return googleCache.list;
  let list = [];
  if (Array.isArray(store.events)) {
    const seen = new Set();   // a copy kept from an older sync is shown once
    list = store.events.map(normalizeGoogleEvent).filter(item => {
      if (!item || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }
  if (Array.isArray(store.tasks)) list = list.concat(store.tasks.map(normalizeGoogleTask).filter(Boolean));
  googleCache = { store, list };
  return list;
}

function eventsOn(date) {
  const key = dateKey(date);
  return readEvents().concat(readGoogleEvents())
    .filter(item => item.date === key)
    .sort((a, b) => (a.start || "").localeCompare(b.start || ""));
}

// For the assistant (assistant.js), read-only: the items from fromKey to toKey (YYYY-MM-DD, both days included),
// and the Google tasks without a due date. It is the same data the calendar shows.
window.launcherSchedule = function (fromKey, toKey) {
  const items = readEvents().concat(readGoogleEvents())
    .filter(item => item && item.date >= fromKey && item.date <= toKey)
    .sort((a, b) => (a.date + (a.start || "")).localeCompare(b.date + (b.start || "")));
  const store = readGoogleStore();
  const undated = (Array.isArray(store.tasks) ? store.tasks : [])
    .filter(task => task && !normalizeGoogleTask(task))
    .map(task => String(task.title || "").trim())
    .filter(Boolean);
  return { items, undated };
};

function ensureCalendarSheet() {
  let sheet = document.getElementById("calendar-sheet");
  if (sheet) return sheet;
  sheet = document.createElement("div");
  sheet.id = "calendar-sheet";
  sheet.className = "forecast-sheet";
  sheet.hidden = true;
  sheet.innerHTML = '<div class="forecast-card calendar-card" role="dialog" aria-label="Календарь">' +
    '<div class="calendar-head"><button type="button" class="calendar-nav" data-step="-1" aria-label="Назад">‹</button>' +
    '<h3><button type="button" class="calendar-title" id="calendar-title" aria-label="Выбрать месяц"></button></h3>' +
    '<button type="button" class="calendar-nav" data-step="1" aria-label="Вперёд">›</button></div>' +
    '<div id="calendar-body"></div>' +
    '<div id="calendar-events"></div>' +
    '<section class="calendar-tasks" id="calendar-tasks" aria-label="Задачи">' +
    '<div class="calendar-tasks-head"><span class="calendar-tasks-title">Задачи</span>' +
    '<select id="calendar-task-list" class="calendar-task-list" aria-label="Список задач"></select></div>' +
    '<form class="calendar-task-form" id="calendar-task-form">' +
    '<input id="calendar-task-input" type="text" maxlength="200" aria-label="Название задачи" placeholder="Новая задача" autocomplete="off">' +
    '<button type="submit" class="calendar-task-add" id="calendar-task-add">Добавить</button></form>' +
    '<p class="calendar-error" id="calendar-task-error" aria-live="polite"></p>' +
    '<div class="calendar-task-rows" id="calendar-task-rows"></div></section>' +
    '<button type="button" class="calendar-today" id="calendar-today">Сегодня</button></div>';
  sheet.addEventListener("click", event => {
    // The click that ends a long press can land on this overlay just as it opens: ignore it for a moment.
    if (event.target === sheet) {
      if (performance.now() - calOpenedAt > 500) sheet.hidden = true;
      return;
    }
    const target = event.target;
    if (target.closest("#calendar-today")) {
      const now = new Date();
      calMonth = startOfMonth(now);
      calSelected = now;
      calView = "days";
      calForm = false;
      renderCalendar();
      return;
    }
    if (target.closest("#calendar-title")) {
      calView = calView === "days" ? "months" : "days";
      calYear = calMonth.getFullYear();
      renderCalendar();
      return;
    }
    const nav = target.closest(".calendar-nav");
    if (nav) {
      const step = Number(nav.dataset.step);
      if (calView === "days") calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + step, 1);
      else calYear += step;
      calForm = false;
      renderCalendar();
      return;
    }
    const day = target.closest("[data-day]");
    if (day) {
      calSelected = new Date(calMonth.getFullYear(), calMonth.getMonth(), Number(day.dataset.day));
      calForm = false;
      renderCalendar();
      return;
    }
    const month = target.closest("[data-month]");
    if (month) {
      calMonth = new Date(calYear, Number(month.dataset.month), 1);
      calView = "days";
      renderCalendar();
      return;
    }
    if (target.closest("[data-add]")) {
      calEdit = null;
      calForm = true;
      renderCalendar();
      return;
    }
    if (target.closest("[data-cancel]")) {
      calForm = false;
      renderCalendar();
      return;
    }
    if (target.closest("[data-save]")) {
      saveEventFromForm();
      return;
    }
    const done = target.closest("[data-task-done]");
    if (done && done.dataset.taskDone) {
      completeTaskFromList(done.dataset.taskDone);
      return;
    }
    if (target.closest("[data-remove]")) {
      deleteEditingEvent();
      return;
    }
    const edit = target.closest("[data-edit]");
    if (edit && !target.closest("[data-del]")) {
      openEventEditor(edit.dataset.edit);
      return;
    }
    const del = target.closest("[data-del]");
    if (del) {
      const item = readEvents().find(entry => entry.id === del.dataset.del);
      confirmAction({
        title: "Удалить событие?",
        text: item ? `«${escapeText(item.title || "")}» пропадёт из календаря лаунчера.` : "Событие пропадёт из календаря лаунчера.",
        label: "Удалить",
        action: () => {
          writeEvents(readEvents().filter(entry => entry.id !== del.dataset.del));
          renderCalendar();
        }
      });
    }
  });
  sheet.addEventListener("submit", event => {
    if (event.target && event.target.id === "calendar-task-form") addTaskFromForm(event);
  });
  sheet.addEventListener("change", event => {
    if (event.target && event.target.id === "calendar-task-list") chooseTaskList(event.target.value);
  });
  document.body.appendChild(sheet);
  return sheet;
}

// Reads the form and saves it: a new event, or the event open for editing (a local one here, a Google one through google-hub.js).
function saveEventFromForm() {
  const title = (document.getElementById("event-title")?.value || "").trim();
  const note = document.getElementById("event-error");
  const editing = calEdit;
  if (!calSelected && !editing) return;
  if (!title) { if (note) note.textContent = "Введите название"; return; }
  if (editing && editing.allDay) {
    saveGoogleEdit(editing, { title }); // an all-day Google event: only its title is changed here
    return;
  }
  const date = document.getElementById("event-date")?.value || (editing ? editing.date : dateKey(calSelected));
  const start = document.getElementById("event-start")?.value || "";
  const end = document.getElementById("event-end")?.value || "";
  if (!date) { if (note) note.textContent = "Укажите дату"; return; }
  if (!start) { if (note) note.textContent = "Укажите время начала"; return; }
  if (end && end <= start) { if (note) note.textContent = "Конец должен быть позже начала"; return; }
  if (editing && editing.source === "google") {
    saveGoogleEdit(editing, { title, date, start, end });
    return;
  }
  if (!editing && googleConnected() && typeof window.googleHubAddEvent === "function") {
    createInGoogle({ title, date, start, end }); // a new event goes to Google; the form closes once Google confirms it
    return;
  }
  if (editing) {
    writeEvents(readEvents().map(entry => entry.id === editing.id
      ? { ...entry, date, start, end: end || "", title: title.slice(0, 120) }
      : entry));
  } else {
    const item = {
      id: String(Date.now()) + Math.random().toString(36).slice(2, 7),
      date,
      start,
      end: end || "",
      title: title.slice(0, 120)
    };
    writeEvents(readEvents().concat(item));
  }
  calForm = false;
  calEdit = null;
  renderCalendar();
}

// Opens an event in the form for editing. Tasks are not edited here.
function openEventEditor(id) {
  const item = eventsOn(calSelected).find(entry => entry.id === id);
  if (!item || item.source === "task") return;
  calEdit = item;
  calForm = true;
  renderCalendar();
}

// Saves a Google event through google-hub.js. The form stays open, with the reason, when Google does not confirm the change.
async function saveGoogleEdit(item, fields) {
  const note = document.getElementById("event-error");
  if (!item.gid) { if (note) note.textContent = "Google не передал код события: обновите Code.gs."; return; }
  if (typeof window.googleHubUpdateEvent !== "function") { if (note) note.textContent = "Google не подключён"; return; }
  const payload = { id: item.gid, calendarId: item.calendarId, title: fields.title };
  if (fields.date) {
    payload.start = localIso(fields.date, fields.start);
    if (fields.end) payload.end = localIso(fields.date, fields.end);
  }
  const save = document.querySelector("#calendar-events [data-save]");
  if (save) save.disabled = true;
  const result = await window.googleHubUpdateEvent(payload);
  if (save) save.disabled = false;
  if (!result || !result.ok) { if (note) note.textContent = (result && result.reason) || "Не получилось сохранить событие"; return; }
  calForm = false;
  calEdit = null;
  renderCalendar();
}

// Deletes the event open in the form: a local one from this head unit, a Google one through google-hub.js.
function deleteEditingEvent() {
  const item = calEdit;
  if (!item) return;
  const name = escapeText(item.rawTitle || item.title || "");
  confirmAction({
    title: "Удалить событие?",
    text: item.source === "google" ? `«${name}» пропадёт из Google Календаря.` : `«${name}» пропадёт из календаря лаунчера.`,
    label: "Удалить",
    action: async () => {
      const note = document.getElementById("event-error");
      if (item.source === "google") {
        if (!item.gid) { if (note) note.textContent = "Google не передал код события: обновите Code.gs."; return; }
        if (typeof window.googleHubDeleteEvent !== "function") { if (note) note.textContent = "Google не подключён"; return; }
        const result = await window.googleHubDeleteEvent({ id: item.gid, calendarId: item.calendarId });
        if (!result || !result.ok) { if (note) note.textContent = (result && result.reason) || "Не получилось удалить событие"; return; }
      } else {
        writeEvents(readEvents().filter(entry => entry.id !== item.id));
      }
      calForm = false;
      calEdit = null;
      renderCalendar();
    }
  });
}

// A day and a time ("YYYY-MM-DD", "HH:MM") as an ISO date-time in this head unit's time zone.
function localIso(date, time) {
  return new Date(date + "T" + time + ":00").toISOString();
}

// A new event goes straight to Google. The form stays open, with the reason, when Google does not confirm it.
async function createInGoogle(fields) {
  const note = document.getElementById("event-error");
  const save = document.querySelector("#calendar-events [data-save]");
  if (save) save.disabled = true;
  const result = await window.googleHubAddEvent(fields.title, localIso(fields.date, fields.start), "", fields.end ? localIso(fields.date, fields.end) : "");
  if (save) save.disabled = false;
  if (!result || !result.ok) { if (note) note.textContent = (result && result.reason) || "Не получилось сохранить событие"; return; }
  calForm = false;
  calEdit = null;
  renderCalendar();
}

// Events kept on this head unit (saved before Google was connected, or not yet sent) go to Google one by one.
// It stops at the first refusal, and the rest wait for the next sync. An event already in Google (same title, day and start)
// is only dropped from here, so a reply that was lost does not make a copy.
let localPushBusy = false;
async function pushLocalEvents() {
  if (localPushBusy || !googleConnected() || typeof window.googleHubAddEvent !== "function") return;
  if (!readEvents().length) return;
  localPushBusy = true;
  try {
    for (const item of readEvents()) {
      if (!googleConnected()) break;
      const inGoogle = readGoogleEvents().some(g => g.date === item.date && g.start === item.start && (g.rawTitle || g.title) === item.title);
      if (!inGoogle) {
        const result = await window.googleHubAddEvent(item.title, localIso(item.date, item.start), "", item.end ? localIso(item.date, item.end) : "");
        if (!result || !result.ok) break;
      }
      writeEvents(readEvents().filter(entry => entry.id !== item.id));
    }
  } finally {
    localPushBusy = false;
  }
}

// Minutes from midnight for "HH:MM", and back (a time before midnight or after it wraps around).
function timeMinutes(hhmm) {
  const [hours, minutes] = String(hhmm).split(":").map(Number);
  return hours * 60 + minutes;
}

function minutesTime(total) {
  const wrapped = ((total % 1440) + 1440) % 1440;
  return String(Math.floor(wrapped / 60)).padStart(2, "0") + ":" + String(wrapped % 60).padStart(2, "0");
}

// For the assistant (assistant.js): the event on this day, with this start ("HH:MM", "" for all-day) and this title,
// as the calendar lists it. null when there is none.
window.launcherFindEvent = function (date, start, title) {
  const wanted = String(title || "").trim().toLowerCase();
  if (!wanted) return null;
  return readEvents().concat(readGoogleEvents()).find(item => item.source !== "task" && item.date === date && (item.start || "") === (start || "") &&
    [item.rawTitle, item.title].some(text => String(text || "").trim().toLowerCase() === wanted)) || null;
};

// For the assistant: changes an event. change has only the fields to change: title, date, start, end.
// A Google event goes through google-hub.js; a local one is changed here. Resolves to { ok, reason }.
window.launcherChangeEvent = async function (item, change) {
  const title = String(change.title || item.rawTitle || item.title || "").trim().slice(0, 120);
  if (!title) return { ok: false, reason: "Напишите название события." };
  const timeGiven = !!(change.date || change.start || change.end);
  if (item.source === "google") {
    if (!item.gid) return { ok: false, reason: "Google не передал код события: обновите Code.gs." };
    if (typeof window.googleHubUpdateEvent !== "function") return { ok: false, reason: "Google не подключён." };
    if (item.allDay && timeGiven) return { ok: false, reason: "У события «весь день» можно менять только название." };
    const payload = { id: item.gid, calendarId: item.calendarId, title };
    if (timeGiven) {
      const date = change.date || item.date;
      payload.start = localIso(date, change.start || item.start);
      if (change.end) payload.end = localIso(date, change.end);
    }
    return window.googleHubUpdateEvent(payload);
  }
  const date = change.date || item.date;
  const start = change.start || item.start;
  // Without a new end, the end moves with the start, so the length of the event stays.
  const delta = change.start && item.start ? timeMinutes(change.start) - timeMinutes(item.start) : 0;
  const end = change.end || (item.end ? minutesTime(timeMinutes(item.end) + delta) : "");
  if (end && start && end <= start) return { ok: false, reason: "Конец должен быть позже начала." };
  writeEvents(readEvents().map(entry => entry.id === item.id ? { ...entry, title: title.slice(0, 120), date, start, end } : entry));
  renderCalendar();
  return { ok: true };
};

// For the assistant: deletes an event. A Google event goes through google-hub.js; a local one is removed here.
window.launcherDeleteEvent = async function (item) {
  if (item.source === "google") {
    if (!item.gid) return { ok: false, reason: "Google не передал код события: обновите Code.gs." };
    if (typeof window.googleHubDeleteEvent !== "function") return { ok: false, reason: "Google не подключён." };
    return window.googleHubDeleteEvent({ id: item.gid, calendarId: item.calendarId });
  }
  writeEvents(readEvents().filter(entry => entry.id !== item.id));
  renderCalendar();
  return { ok: true };
};

function escapeText(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[ch]));
}

function renderDays() {
  const today = new Date();
  const offset = (calMonth.getDay() + 6) % 7; // Monday is the first column
  const days = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < offset; i++) cells.push('<span class="calendar-cell"></span>');
  for (let day = 1; day <= days; day++) {
    const date = new Date(calMonth.getFullYear(), calMonth.getMonth(), day);
    const classes = ["calendar-cell", "calendar-day"];
    if (sameDay(date, today)) classes.push("today");
    if (sameDay(date, calSelected)) classes.push("selected");
    cells.push(`<button type="button" class="${classes.join(" ")}" data-day="${day}">${day}${eventsOn(date).length ? '<i class="calendar-dot"></i>' : ""}</button>`);
  }
  return `<div class="calendar-week"><span>Пн</span><span>Вт</span><span>Ср</span><span>Чт</span><span>Пт</span><span>Сб</span><span>Вс</span></div>` +
    `<div class="calendar-grid">${cells.join("")}</div>`;
}

function renderEventsBlock() {
  if (!calSelected) return "";
  const list = eventsOn(calSelected);
  const rows = list.map(item => {
    const isGoogle = item.source === "google";
    const isTask = item.source === "task";
    const time = !item.start ? "весь день" : item.end ? `${item.start}–${item.end}` : item.start;
    // Google events and tasks get a small mark ("Google" or "Задача"). A tap on an event opens it in the form; tasks stay read-only here.
    const mark = isGoogle || isTask ? `<span class="calendar-event-source">${isTask ? "Задача" : "Google"}</span>` : "";
    // A local event has a × here. A Google event is deleted from its form.
    const del = isGoogle || isTask ? "" : `<button type="button" class="calendar-event-del" data-del="${escapeText(item.id)}" aria-label="Удалить">×</button>`;
    const open = isTask ? "" : ` data-edit="${escapeText(item.id)}"`;
    const editing = calForm && calEdit && calEdit.id === item.id ? " editing" : "";
    return `<div class="calendar-event${isGoogle || isTask ? " " + item.source : ""}${editing}"${open}><span class="calendar-event-time">${escapeText(time)}</span>` +
      `<span class="calendar-event-title">${escapeText(item.title)}</span>${mark}${del}</div>`;
  }).join("");
  const header = `<div class="calendar-selected">Выбрано: ${calSelected.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })}</div>`;
  const empty = list.length ? "" : '<p class="calendar-empty">Событий нет</p>';
  if (calForm) {
    // The same form for a new event and for an edited one. An all-day Google event has only its title here.
    const editing = calEdit;
    const allDay = !!(editing && editing.allDay);
    const fields = allDay ? "" :
      `<input id="event-date" type="date" aria-label="Дата события" value="${editing ? editing.date : dateKey(calSelected)}">` +
      `<div class="calendar-times"><label>Начало <input id="event-start" type="time" value="${escapeText(editing ? (editing.start || "10:00") : "10:00")}"></label>` +
      `<label>Конец <input id="event-end" type="time" value="${escapeText(editing ? (editing.end || "") : "")}"></label></div>`;
    const buttons = editing
      ? '<div class="calendar-form-buttons edit"><button type="button" data-cancel>Отмена</button><button type="button" data-remove>Удалить</button><button type="button" data-save>Сохранить</button></div>'
      : '<div class="calendar-form-buttons"><button type="button" data-cancel>Отмена</button><button type="button" data-save>Сохранить</button></div>';
    return header + rows + empty +
      '<div class="calendar-form">' +
      `<input id="event-title" type="text" maxlength="120" aria-label="Название события" placeholder="Название события" autocomplete="off" value="${escapeText(editing ? (editing.rawTitle || editing.title) : "")}">` +
      fields +
      '<p class="calendar-error" id="event-error"></p>' +
      buttons +
      '</div>';
  }
  return header + rows + empty + '<button type="button" class="calendar-add" data-add>+ Событие</button>';
}

// The Google tasks block under the day's events: open tasks with "Готово", the list they come from, and a box to add one.
// The box is never re-rendered, so what is typed stays while the lists update.

function googleConnected() {
  try {
    return !!(localStorage.getItem("generic_launcher_google_url_v1") || "").trim();
  } catch (error) {
    return false;
  }
}

function renderTasksBlock() {
  const select = document.getElementById("calendar-task-list");
  const rows = document.getElementById("calendar-task-rows");
  if (!select || !rows) return;
  const store = readGoogleStore();
  const lists = Array.isArray(store.taskLists) && store.taskLists.length ? store.taskLists : [{ id: "@default", title: "Мои задачи" }];
  const listKey = JSON.stringify(lists.map(item => [item.id, item.title]));
  if (select.dataset.key !== listKey) {
    select.innerHTML = lists.map(item => `<option value="${escapeText(item.id)}">${escapeText(item.title || "Список")}</option>`).join("");
    select.dataset.key = listKey;
  }
  select.value = store.activeTaskListId || "@default";
  const tasks = Array.isArray(store.tasks) ? store.tasks : null;
  if (!tasks) {
    rows.innerHTML = `<p class="calendar-empty">${googleConnected() ? "Открытых задач нет" : "Задачи появятся после подключения Google (кнопка «Google»)"}</p>`;
  } else if (!tasks.length) {
    rows.innerHTML = '<p class="calendar-empty">Открытых задач нет</p>';
  } else {
    // A task with a due date also shows on its day in the calendar; the "до" mark gives that day here.
    rows.innerHTML = tasks.map(task => {
      const title = String(task.title || "(Без названия)").trim().slice(0, 120);
      const due = task.due ? dayText(String(task.due)) : null;
      const id = String(task.id || "");
      return `<div class="calendar-task-row"><span class="calendar-task-title">${escapeText(title)}` +
        (due ? ` <span class="calendar-task-due">до ${escapeText(due)}</span>` : "") + "</span>" +
        `<button type="button" class="calendar-task-done" data-task-done="${escapeText(id)}">Готово</button></div>`;
    }).join("");
  }
  syncTaskLock();
}

// Adding, marking done and changing the list are off while a task request runs.
function syncTaskLock() {
  const box = document.getElementById("calendar-tasks");
  if (!box) return;
  const add = document.getElementById("calendar-task-add");
  const select = document.getElementById("calendar-task-list");
  if (add) add.disabled = taskBusy;
  if (select) select.disabled = taskBusy;
  box.querySelectorAll("[data-task-done]").forEach(node => {
    node.disabled = taskBusy || !node.dataset.taskDone;
  });
}

async function addTaskFromForm(event) {
  event.preventDefault();
  const input = document.getElementById("calendar-task-input");
  const note = document.getElementById("calendar-task-error");
  const text = (input?.value || "").trim();
  if (!text) { if (note) note.textContent = "Введите текст задачи"; return; }
  if (typeof window.googleHubAddTask !== "function") { if (note) note.textContent = "Google не подключён"; return; }
  taskBusy = true;
  if (note) note.textContent = "";
  syncTaskLock();
  let result = null;
  try {
    result = await window.googleHubAddTask(text);
  } catch (error) {
    result = { ok: false, reason: "Не получилось добавить задачу" };
  }
  taskBusy = false;
  if (result && result.ok) {
    if (input && input.value.trim() === text) input.value = "";
    if (note) note.textContent = "";
  } else if (note) {
    note.textContent = (result && result.reason) || "Не получилось добавить задачу";
  }
  syncTaskLock();
}

async function completeTaskFromList(id) {
  const note = document.getElementById("calendar-task-error");
  if (typeof window.googleHubCompleteTask !== "function") return;
  taskBusy = true;
  syncTaskLock();
  let result = null;
  try {
    result = await window.googleHubCompleteTask(id);
  } catch (error) {
    result = { ok: false, reason: "Не получилось отметить задачу" };
  }
  taskBusy = false;
  if (note) note.textContent = result && result.ok ? "" : ((result && result.reason) || "Не получилось отметить задачу");
  syncTaskLock();
}

function chooseTaskList(id) {
  if (typeof window.googleHubSetTaskList === "function") window.googleHubSetTaskList(id);
}

function renderMonths() {
  const current = calMonth.getMonth();
  const shownYear = calYear;
  const items = CAL_MONTHS.map((name, index) => {
    const classes = ["calendar-month"];
    if (shownYear === calMonth.getFullYear() && index === current) classes.push("selected");
    return `<button type="button" class="${classes.join(" ")}" data-month="${index}">${name.slice(0, 3)}</button>`;
  });
  return `<div class="calendar-grid calendar-months">${items.join("")}</div>`;
}

function renderCalendar() {
  renderHomeCalendar();
  const title = document.getElementById("calendar-title");
  const body = document.getElementById("calendar-body");
  const events = document.getElementById("calendar-events");
  if (!title || !body || !events || !calMonth) return;
  if (calView === "days") {
    title.textContent = calMonth.toLocaleDateString("ru-RU", { month: "long", year: "numeric" });
    body.innerHTML = renderDays();
    events.innerHTML = renderEventsBlock();
  } else {
    title.textContent = String(calYear);
    body.innerHTML = renderMonths();
    events.innerHTML = "";
  }
  renderTasksBlock();
}

function openCalendar() {
  calOpenedAt = performance.now();
  const sheet = ensureCalendarSheet(); // create the markup first, so the render has somewhere to write
  const now = new Date();
  calMonth = startOfMonth(now);
  calSelected = now;
  calView = "days";
  calForm = false;
  renderCalendar();
  sheet.hidden = false;
  // Google events are refreshed in the background when the calendar opens (at most once every 15 minutes).
  if (typeof window.googleHubSyncCalendar === "function") window.googleHubSyncCalendar(false);
  pushLocalEvents();
}

// In cover mode a tap on the clock opens the calendar.
// It is caught on the document in the capture phase, so it runs before the clock's own listeners.
function bindClockInCover() {
  document.addEventListener("click", event => {
    if (!document.body.classList.contains("player-expanded")) return;
    if (!event.target || !event.target.closest || !event.target.closest(".hero-clock")) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    openCalendar();
  }, true);
}

function bindCalendar() {
  const date = document.getElementById("date");
  if (date) {
    date.addEventListener("click", event => {
      // The date sits inside .hero-clock: keep the tap on the date from reaching the clock.
      event.stopPropagation();
      openCalendar();
    });
  }
  bindClockInCover();
}

// Home screen card under the clock and weather: "Календарь · события" with today's and tomorrow's events.
// It sits in the row under those cards, at the same height as the visualizer (viz.js), and a tap opens the calendar.
// Created here, not in index.html, so it also appears on a head unit that gets the launcher only from an update.
// Compact on purpose: three lines must fit the strip between the cards and the tab row (60 px at the smallest).
const HOME_CAL_STYLE = ".home-cal{display:flex;flex-direction:column;justify-content:center;gap:2px;padding:6px 20px 6px 36px;line-height:1.1;color:var(--text);text-align:left}" +
  ".home-cal-title{font-size:12px;color:#8fa0b8;white-space:nowrap}" +
  ".home-cal-line{font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}" +
  ".home-cal-line span{color:var(--muted)}" +
  ".home-cal-line.tomorrow{font-size:13px;color:#6fc3fa}" +
  ".home-cal-line.tomorrow span{color:#6fc3fa}";

function ensureHomeCalendar() {
  let card = document.getElementById("home-calendar");
  if (card) return card;
  if (!document.getElementById("home-calendar-style")) {
    const style = document.createElement("style");
    style.id = "home-calendar-style";
    style.textContent = HOME_CAL_STYLE;
    document.head.appendChild(style);
  }
  card = document.createElement("div");
  card.id = "home-calendar";
  card.className = "viz home-cal";
  card.setAttribute("role", "button");
  card.setAttribute("aria-label", "Открыть календарь");
  card.hidden = true;
  card.innerHTML = '<div class="home-cal-title">Календарь · события</div>' +
    '<div class="home-cal-line" id="home-cal-today"></div>' +
    '<div class="home-cal-line tomorrow" id="home-cal-tomorrow"></div>';
  card.addEventListener("click", openCalendar);
  document.body.appendChild(card);
  return card;
}

// "18:30 Встреча · 20:00 Ужин · ещё 1", or "событий нет".
// For today, events that have already ended are left out, the next timed event comes first ("через 40 мин" when it starts
// within an hour, "сейчас" when it is on), and all-day ones follow. Tomorrow is listed as it is.
function dayEventsText(date) {
  const list = eventsOn(date);
  if (!list.length) return "событий нет";
  const now = new Date();
  let items = list;
  let lead = "";
  if (sameDay(date, now)) {
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const upcoming = list.filter(item => !item.start || timeMinutes(item.end || item.start) >= nowMinutes);
    if (!upcoming.length) return "сегодня больше нет";
    const timed = upcoming.filter(item => item.start);
    items = timed.concat(upcoming.filter(item => !item.start));
    if (timed.length) {
      const startMinutes = timeMinutes(timed[0].start);
      if (startMinutes <= nowMinutes) lead = "сейчас · ";
      else if (startMinutes - nowMinutes <= 60) lead = `через ${startMinutes - nowMinutes} мин · `;
    }
  }
  // A task with a due date shows as "задача" and without the "Задача:" prefix, so the line stays short.
  const when = item => (item.start ? escapeText(item.start) : item.source === "task" ? "задача" : "весь день");
  // An event saved on this head unit that has not reached Google yet (Google is connected, so it will be sent) gets a "•".
  const name = item => (!item.source && googleConnected() ? "• " : "") + escapeText(item.source === "task" ? item.title.replace(/^Задача:\s*/, "") : item.title);
  const shown = items.slice(0, 2).map(item => `${when(item)} ${name(item)}`).join(" · ");
  return lead + (items.length > 2 ? `${shown} · ещё ${items.length - 2}` : shown);
}

function renderHomeCalendar() {
  const card = ensureHomeCalendar();
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const todayLine = document.getElementById("home-cal-today");
  const tomorrowLine = document.getElementById("home-cal-tomorrow");
  if (todayLine) todayLine.innerHTML = `<span>Сегодня:</span> ${dayEventsText(today)}`;
  if (tomorrowLine) tomorrowLine.innerHTML = `<span>Завтра:</span> ${dayEventsText(tomorrow)}`;
  card.title = "Календарь";
}

// Same rules as the visualizer: the card is in the row under the clock and weather, and hidden in cover mode.
function placeHomeCalendar() {
  const card = ensureHomeCalendar();
  const clock = document.querySelector(".hero-clock");
  const weather = document.getElementById("weather-widget");
  const player = document.querySelector(".player-widget");
  const tabs = document.querySelector(".actions-title-row");
  const hidden = !clock || !player || document.body.classList.contains("player-expanded") || document.body.classList.contains("trip-sheet-open");
  card.hidden = hidden;
  if (hidden) return;
  // The strip is drawn over its cell in the editor layout (hero-widgets.js).
  const slot = document.getElementById("hw-slot-calendar");
  const r = slot ? slot.getBoundingClientRect() : null;
  if (!r || r.width < 1) { card.hidden = true; return; }
  card.style.left = r.left + "px";
  card.style.width = r.width + "px";
  card.style.top = r.top + "px";
  card.style.height = r.height + "px";
}

bindCalendar();
setInterval(placeHomeCalendar, 500);
window.addEventListener("resize", placeHomeCalendar);

// New Google events arrive from google-hub.js: the home card and an open calendar show them at once.
window.addEventListener("google-calendar-updated", () => {
  const sheet = document.getElementById("calendar-sheet");
  if (sheet && !sheet.hidden && !calForm) renderCalendar();
  else {
    renderHomeCalendar();
    renderTasksBlock();
  }
  pushLocalEvents();
});

// Reminders: while the launcher is on screen, a toast shows CAL_REMIND_MINUTES before an event today.
// Each event is reminded once per launcher session. Reminders need the launcher open (see the notes on system notifications).
const CAL_REMIND_MINUTES = 10;
const calRemindedKeys = new Set();

function checkReminders() {
  renderHomeCalendar();
  const now = new Date();
  for (const item of eventsOn(now)) {
    const [hours, minutes] = String(item.start || "").split(":").map(Number);
    if (!Number.isFinite(hours) || !Number.isFinite(minutes)) continue;
    const startsAt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, 0);
    const minutesLeft = (startsAt - now) / 60000;
    const key = dateKey(now) + "|" + item.id;
    if (calRemindedKeys.has(key) || minutesLeft <= 0 || minutesLeft > CAL_REMIND_MINUTES) continue;
    calRemindedKeys.add(key);
    if (typeof showToast === "function") {
      showToast(`Через ${Math.ceil(minutesLeft)} мин: ${item.title} (${item.start})`, 6000);
    }
  }
}

setTimeout(checkReminders, 2000);
setInterval(checkReminders, 20000);

