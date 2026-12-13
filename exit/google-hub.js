// Google-хаб (Tomsk Hub, встроен в лаунчер). Окна Google нет: почту, календарь и новости читает и меняет только ассистент.
// Задачи живут в виджете календаря (calendar.js), там же их добавляют и отмечают.
// Всё из Google идёт через Apps Script. Адрес, ключи и лента вводятся в Настройках, вкладка Google, хранятся на этом устройстве и в код не попадают.
// Контракт (как у хаба): GET {адрес}?secret=…&_ts=…&listId=…&action=… → { ok, events[], tasks[], taskLists[], mail[], contacts[], news[] }.
// Действия: addTask и completeTask (с listId), addEvent (title, start, location), replyMail и deleteMail (threadId), getNews (feedUrl, newsApiKey).
// Письма, задачи и события работают и на ходу: ограничений по скорости здесь нет.
// Погода Томска — в карточке на главном экране (weather.js).
(function () {
  const URL_KEY = "generic_launcher_google_url_v1";
  const SECRET_KEY = "generic_launcher_google_secret_v1";
  const EVENTS_KEY = "generic_launcher_google_events_v1";     // кэш для календаря и виджета задач (читает calendar.js)
  const LIST_KEY = "generic_launcher_google_tasklist_v1";     // выбранный список задач
  const NEWS_KEY_KEY = "generic_launcher_google_newsapi_v1";  // ключ NewsAPI (необязательно)
  const FEED_KEY = "generic_launcher_google_newsfeed_v1";     // лента новостей (RSS)
  const NEWS_CACHE_KEY = "generic_launcher_google_news_v1";   // последние новости: ассистент читает их, даже если окно Google не открывали
  const NEWS_FRESH_MS = 30 * 60 * 1000;                       // старше получаса новости обновляем перед ответом ассистента
  const ASSISTANT_FRESH_MS = 10 * 60 * 1000;                  // старше 10 минут письма и календарь обновляем перед ответом ассистента
  const DEFAULT_FEED = "https://ria.ru/export/rss2/index.xml";
  // Лента по умолчанию: первая из списка на GitHub (assistant/texts.json, поле feeds); без списка — из кода.
  // Личную ленту с токеном в адресе сюда не кладём: её задают в настройках.
  function feedDefault() {
    const list = window.assistantTexts && window.assistantTexts.feeds;
    return Array.isArray(list) && list.length ? list[0] : DEFAULT_FEED;
  }
  const CALENDAR_SYNC_MS = 15 * 60 * 1000;                    // событиям не чаще, чем раз в 15 минут
  const CALENDAR_TICK_MS = 5 * 60 * 1000;                     // проверка раз в 5 минут
  const REQUEST_TIMEOUT_MS = 15000;                           // запрос без ответа дольше этого считается неудачным
  const NOT_CONNECTED = "Google не подключён: укажите адрес в Настройках, вкладка Google.";


  const data = { calendar: [], mail: [], news: [] };
  let syncing = false;       // фоновая синхронизация календаря идёт; она не блокирует действия
  let queue = Promise.resolve();   // действия идут по одному, чтобы не перемешивать ответы Apps Script
  let lastError = "";
  let lastCalendarSync = 0;  // когда последний раз получили ответ от Apps Script (мс)
  let newsAt = 0;            // когда последний раз загрузили новости (мс); 0 — никогда
  let settingsRoot = null;

  function readStored(key, fallback) {
    try {
      const value = localStorage.getItem(key);
      return value === null ? fallback : value;
    } catch (error) {
      return fallback;
    }
  }

  function writeStored(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (error) {
      // Storage can be unavailable in some WebViews: the address and key then have to be entered again.
    }
  }

  function readCache() {
    try {
      const raw = localStorage.getItem(EVENTS_KEY);
      return raw ? JSON.parse(raw) || {} : {};
    } catch (error) {
      return {};
    }
  }

  // The launcher starts with the events of the last sync: the same ones the calendar widget shows, even when the sync fails.
  data.calendar = Array.isArray(readCache().events) ? readCache().events : [];
  // The news start with the last load too, so the assistant can read them without any other step.
  try {
    const cachedNews = JSON.parse(readStored(NEWS_CACHE_KEY, "") || "null");
    if (cachedNews && Array.isArray(cachedNews.news)) {
      data.news = normalizeNews(cachedNews.news);
      newsAt = Number(cachedNews.at) || 0;
    }
  } catch (error) {
    data.news = [];
  }

  function execUrl() { return readStored(URL_KEY, "").trim(); }
  function secret() { return readStored(SECRET_KEY, "").trim(); }
  function activeList() { return readStored(LIST_KEY, "").trim() || "@default"; }

  // One request to the Apps Script web app. Every call is a GET (as in Tomsk Hub), so the head unit does not need CORS for POST.
  async function callApi(params) {
    const base = execUrl();
    if (!base) throw new Error("Укажите адрес веб-приложения (/exec) в Настройках, вкладка Google.");
    if (!/^https:\/\//.test(base)) throw new Error(noticeText("google_url_https", "Адрес должен начинаться с https://"));
    const url = new URL(base);
    url.searchParams.set("secret", secret());
    url.searchParams.set("_ts", String(Date.now()));
    if (!("listId" in params)) url.searchParams.set("listId", activeList());
    Object.keys(params).forEach(key => {
      const value = params[key];
      if (value !== undefined && value !== null && String(value) !== "") url.searchParams.set(key, String(value));
    });
    // Без таймаута запрос, который повис в сети, держал бы все действия до разрыва соединения.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url.toString(), { method: "GET", cache: "no-store", signal: controller.signal });
      let body = null;
      try {
        body = await response.json();
      } catch (error) {
        throw new Error("Сервер ответил не JSON (HTTP " + response.status + ").");
      }
      if (!response.ok || !body || body.ok === false) throw new Error((body && body.error) || "HTTP " + response.status);
      return body;
    } catch (error) {
      if (error && error.name === "AbortError") throw new Error("Google не ответил за " + REQUEST_TIMEOUT_MS / 1000 + " секунд.");
      if (error && error.name === "TypeError") throw new Error("Нет связи с Google.");
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  // News: only the Apps Script fetches the feed, so the feed address and the NewsAPI key stay out of the page's own requests.
  function normalizeNews(items) {
    if (!Array.isArray(items)) return [];
    return items
      .map(item => {
        if (!item) return null;
        const title = String(item.title || "").trim();
        if (!title) return null;
        return { source: String(item.source || "Новости").trim() || "Новости", title, date: String(item.date || "").trim() };
      })
      .filter(Boolean)
      .slice(0, 28);
  }

  // Keeps the news and their time, so the assistant reads the same list after a restart.
  function setNews(items) {
    data.news = normalizeNews(items);
    newsAt = Date.now();
    writeStored(NEWS_CACHE_KEY, JSON.stringify({ at: newsAt, news: data.news }));
  }

  // One event can come back more than once (the same event from two calendars): one row per event.
  // The key is the event's day, time, title and place; the calendar widget deduplicates by its own key as well.
  function uniqueEvents(list) {
    const seen = new Set();
    return list.filter(event => {
      if (!event || typeof event !== "object") return false;
      const key = JSON.stringify([
        String(event.date || "").trim(),
        String(event.start || event.time || "").trim(),
        String(event.end || "").trim(),
        String(event.title || event.summary || "").trim().toLowerCase(),
        String(event.location || "").trim().toLowerCase()
      ]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  // Keeps the lists that the response does not carry (a quiet calendar sync does not always return news).
  function apply(body) {
    const cached = readCache();
    data.calendar = uniqueEvents(Array.isArray(body.events) ? body.events : (Array.isArray(body.calendar) ? body.calendar : []));
    data.mail = Array.isArray(body.mail) ? body.mail : [];
    if (Array.isArray(body.news)) setNews(body.news);
    const tasks = Array.isArray(body.tasks) ? body.tasks : (Array.isArray(cached.tasks) ? cached.tasks : []);
    const taskLists = Array.isArray(body.taskLists) ? body.taskLists : (Array.isArray(cached.taskLists) ? cached.taskLists : []);
    writeStored(EVENTS_KEY, JSON.stringify({ at: Date.now(), events: data.calendar, tasks, taskLists, activeTaskListId: activeList() }));
    window.dispatchEvent(new Event("google-calendar-updated"));
  }

  // Runs one request and updates the lists; a failed request keeps the lists as they were and keeps the reason in lastError.
  // Действия идут по очереди: нажатие не отклоняется из-за того, что другой запрос ещё идёт.
  function run(params) {
    const job = queue.then(async () => {
      try {
        apply(await callApi(params));
        return true;
      } catch (error) {
        lastError = error.message || "Ошибка";
        return false;
      }
    });
    queue = job;
    return job;
  }

  // Изменения (добавить, отметить, ответить, удалить) идут в очереди вместе с чтением. Ответ должен содержать результат:
  // без него действие не выполнено, и лаунчер не говорит «готово». Списки после изменения обновляет отдельное чтение.
  const UNCONFIRMED = "Google не подтвердил действие: проверьте, обновлён ли скрипт (Code.gs).";
  function change(params) {
    const job = queue.then(() => callApi(params));
    queue = job.catch(() => null);
    return job;
  }
  function changeFailed(text, error) {
    lastError = (error && error.message) || "Ошибка";
    return { ok: false, reason: text + ": " + lastError };
  }
  function refreshAfterChange() {
    if (typeof window.googleHubSyncCalendar === "function") window.googleHubSyncCalendar(true);
  }

  // Used by the assistant («задача: …») and by the calendar's tasks block: adds a task to the chosen list.
  window.googleHubAddTask = async function (title) {
    const text = String(title || "").trim();
    if (!text) return { ok: false, reason: "Напишите текст задачи." };
    if (!execUrl()) return { ok: false, reason: NOT_CONNECTED };
    try {
      const body = await change({ action: "addTask", title: text });
      if (!body.task || !body.task.id) return { ok: false, reason: UNCONFIRMED };
      refreshAfterChange();
      return { ok: true };
    } catch (error) {
      return changeFailed("Не удалось добавить задачу", error);
    }
  };

  // Used by the calendar's tasks block: marks a task done in the chosen list.
  window.googleHubCompleteTask = async function (taskId) {
    const id = String(taskId || "").trim();
    if (!id) return { ok: false, reason: "Не найдена задача." };
    if (!execUrl()) return { ok: false, reason: NOT_CONNECTED };
    try {
      const body = await change({ action: "completeTask", taskId: id });
      if (!body.result) return { ok: false, reason: UNCONFIRMED };
      refreshAfterChange();
      return { ok: true };
    } catch (error) {
      return changeFailed("Не удалось отметить задачу", error);
    }
  };

  // Used by the calendar's tasks block: switches the list the tasks come from.
  window.googleHubSetTaskList = async function (listId) {
    const id = String(listId || "").trim();
    if (!id || !execUrl()) return false;
    writeStored(LIST_KEY, id);
    return run({});
  };

  // Used by the assistant and by the calendar: adds an event to the Google calendar. start is ISO with the offset (+07:00); end is optional.
  window.googleHubAddEvent = async function (title, start, location, end) {
    const text = String(title || "").trim();
    if (!text) return { ok: false, reason: "Напишите название события." };
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(start || ""))) return { ok: false, reason: "Не поняла время события." };
    if (!execUrl()) return { ok: false, reason: NOT_CONNECTED };
    try {
      const body = await change({ action: "addEvent", title: text, start: String(start), location: String(location || ""), end: String(end || "") });
      if (!body.event || !body.event.id) return { ok: false, reason: UNCONFIRMED };
      refreshAfterChange();
      return { ok: true };
    } catch (error) {
      return changeFailed("Не удалось добавить событие", error);
    }
  };

  // Used by the calendar: changes a Google event. The id comes from the event list; the day and time are sent only when given.
  window.googleHubUpdateEvent = async function (ev) {
    const id = String((ev && ev.id) || "").trim();
    const title = String((ev && ev.title) || "").trim();
    if (!id) return { ok: false, reason: "Не найдено событие." };
    if (!title) return { ok: false, reason: "Напишите название события." };
    if (!execUrl()) return { ok: false, reason: NOT_CONNECTED };
    try {
      const body = await change({ action: "updateEvent", id, title, calendarId: String(ev.calendarId || ""), start: String(ev.start || ""), end: String(ev.end || "") });
      if (!body.event || !body.event.id) return { ok: false, reason: UNCONFIRMED };
      refreshAfterChange();
      return { ok: true };
    } catch (error) {
      return changeFailed("Не удалось изменить событие", error);
    }
  };

  // Used by the calendar: deletes a Google event. The id comes from the event list.
  window.googleHubDeleteEvent = async function (ev) {
    const id = String((ev && ev.id) || "").trim();
    if (!id) return { ok: false, reason: "Не найдено событие." };
    if (!execUrl()) return { ok: false, reason: NOT_CONNECTED };
    try {
      const body = await change({ action: "deleteEvent", id, calendarId: String(ev.calendarId || "") });
      if (!body.result || body.result.deleted !== true) return { ok: false, reason: UNCONFIRMED };
      refreshAfterChange();
      return { ok: true };
    } catch (error) {
      return changeFailed("Не удалось удалить событие", error);
    }
  };

  // Used by the assistant: sends a reply to a message from the mail list.
  window.googleHubReplyMail = async function (threadId, body) {
    const id = String(threadId || "").trim();
    const text = String(body || "").trim();
    if (!id) return { ok: false, reason: "Не нашла это письмо." };
    if (!text) return { ok: false, reason: "Напишите текст ответа." };
    if (!execUrl()) return { ok: false, reason: NOT_CONNECTED };
    try {
      const body2 = await change({ action: "replyMail", threadId: id, body: text });
      if (!body2.result || body2.result.replied !== true) return { ok: false, reason: UNCONFIRMED };
      refreshAfterChange();
      return { ok: true };
    } catch (error) {
      return changeFailed("Не удалось отправить ответ", error);
    }
  };

  // Used by the assistant: deletes a message from the mail list.
  window.googleHubDeleteMail = async function (threadId) {
    const id = String(threadId || "").trim();
    if (!id) return { ok: false, reason: "Не нашла это письмо." };
    if (!execUrl()) return { ok: false, reason: NOT_CONNECTED };
    try {
      const body = await change({ action: "deleteMail", threadId: id });
      if (!body.result || body.result.trashed !== true) return { ok: false, reason: UNCONFIRMED };
      refreshAfterChange();
      return { ok: true };
    } catch (error) {
      return changeFailed("Не удалось удалить письмо", error);
    }
  };

  // Events for the launcher's own calendar: a quiet request. A failed request keeps the events that were stored before.
  window.googleHubSyncCalendar = async function (force) {
    if (!execUrl() || syncing) return false;
    if (!force && Date.now() - lastCalendarSync < CALENDAR_SYNC_MS) return false;
    syncing = true;
    try {
      apply(await callApi({}));
      lastCalendarSync = Date.now();
      return true;
    } catch (error) {
      lastError = error.message || "Ошибка";
      return false;
    } finally {
      syncing = false;
    }
  };

  // The news come with their own action, so they are asked for separately from the mail and the calendar.
  async function loadNews() {
    if (!execUrl()) return;
    try {
      const body = await callApi({ action: "getNews", feedUrl: readStored(FEED_KEY, feedDefault()), newsApiKey: readStored(NEWS_KEY_KEY, "") });
      if (Array.isArray(body.news)) setNews(body.news);
    } catch (error) {
      lastError = error.message || "Ошибка";
    }
  }

  // Письма из уже загруженного списка, без сетевого запроса: уведомления ассистента проверяют новые письма здесь.
  window.googleHubMailItems = function () {
    return data.mail.slice();
  };

  // Почта, календарь и новости для ассистента, только чтение. Старше 10 минут (или пусто) обновляем перед ответом.
  // Ошибка связи не мешает ответу: ассистент получит то, что уже было.
  window.googleHubForAssistant = async function () {
    const connected = !!execUrl();
    if (connected) {
      if (Date.now() - lastCalendarSync > ASSISTANT_FRESH_MS) await window.googleHubSyncCalendar(true);
      if (!data.news.length || Date.now() - newsAt > NEWS_FRESH_MS) await loadNews();
    }
    return {
      connected,
      mail: data.mail.map(item => ({
        threadId: String(item.threadId || item.id || ""),
        subject: String(item.subject || ""),
        from: String(item.from || ""),
        date: String(item.date || ""),
        folder: String(item.folder || "")
      })),
      news: data.news.map(item => ({ source: item.source, title: item.title, date: item.date }))
    };
  };

  function save() {
    const url = settingsRoot.querySelector(".gh-url").value.trim();
    const key = settingsRoot.querySelector(".gh-secret").value.trim();
    const newsKey = settingsRoot.querySelector(".gh-newsapi").value.trim();
    const feed = settingsRoot.querySelector(".gh-feed").value.trim() || feedDefault();
    if (url && !/^https:\/\//.test(url)) {
      setSettingsNote(noticeText("google_url_https", "Адрес должен начинаться с https://"));
      return;
    }
    writeStored(URL_KEY, url);
    writeStored(SECRET_KEY, key);
    writeStored(NEWS_KEY_KEY, newsKey);
    writeStored(FEED_KEY, feed);
    if (!url) {
      data.calendar = [];
      data.mail = [];
      data.news = [];
      newsAt = 0;
      writeStored(NEWS_CACHE_KEY, "");
      writeStored(EVENTS_KEY, "");
      window.dispatchEvent(new Event("google-calendar-updated"));
      setSettingsNote(noticeText("google_reset", "Подключение сброшено."));
      return;
    }
    setSettingsNote(noticeText("google_checking", "Сохранено. Проверяем связь с Google…"));
    run({}).then(async ok => {
      if (ok) await loadNews();
      setSettingsNote(ok ? "Сохранено. Google ответил." : "Сохранено, но Google не ответил: " + lastError);
    });
  }

  // Поля подключения Google живут во вкладке «Google» окна «Настройки» (settings.js).
  const GH_SETTINGS_FORM = (
    '<div class="gh-settings">' +
    '<div class="set-block"><h4 class="set-block-title">Подключение</h4>' +
    '<label class="set-line stack"><span class="set-line-text"><span class="set-line-name">Адрес веб-приложения (/exec)</span></span><input type="url" class="gh-url" autocomplete="off" placeholder="https://script.google.com/macros/s/…/exec"></label>' +
    '<label class="set-line stack"><span class="set-line-text"><span class="set-line-name">Ключ (SECRET)</span></span><input type="password" class="gh-secret" autocomplete="off"></label>' +
    '</div>' +
    '<div class="set-block"><h4 class="set-block-title">Новости</h4>' +
    '<label class="set-line stack"><span class="set-line-text"><span class="set-line-name">Ключ NewsAPI (необязательно)</span></span><input type="password" class="gh-newsapi" autocomplete="off"></label>' +
    '<label class="set-line stack"><span class="set-line-text"><span class="set-line-name">Лента новостей (RSS)</span></span><input type="url" class="gh-feed" autocomplete="off" placeholder="https://…"></label>' +
    '</div>' +
    '<div class="set-row set-actions"><button type="button" class="primary gh-save">Сохранить</button></div><p class="set-note gh-settings-note"></p></div>'
  );

  function setSettingsNote(text) { if (settingsRoot) settingsRoot.querySelector(".gh-settings-note").textContent = text || ""; }
  function fillGoogleSettings() {
    settingsRoot.querySelector(".gh-url").value = execUrl();
    settingsRoot.querySelector(".gh-secret").value = secret();
    settingsRoot.querySelector(".gh-newsapi").value = readStored(NEWS_KEY_KEY, "");
    settingsRoot.querySelector(".gh-feed").value = readStored(FEED_KEY, feedDefault());
  }
  // Вкладка «Google» окна «Настройки»: поля подключения создаются здесь.
  window.renderGoogleSettings = function renderGoogleSettings(container) {
    settingsRoot = container;
    container.innerHTML = GH_SETTINGS_FORM;
    container.querySelector(".gh-save").addEventListener("click", save);
    fillGoogleSettings();
  };

  // Google events and tasks reach the launcher's calendar at start and then on a timer (see CALENDAR_SYNC_MS).
  setTimeout(() => window.googleHubSyncCalendar(true), 3000);
  setInterval(() => window.googleHubSyncCalendar(false), CALENDAR_TICK_MS);

})();
