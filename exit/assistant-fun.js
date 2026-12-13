// Развлечения и быстрые ответы ассистента: погода, новости, анекдоты, скороговорки, стихи, факты, загадки, викторина и «Быки и коровы».
// Идёт перед Groq: window.assistantFun(text) возвращает готовый текст или null. Если реплика не про развлечения,
// вернётся null, и её получит обычный ассистент. Реплики с глаголом команды (открой, закрой, включи, ответь и т. п.) сюда не попадают.
// Тексты шуток, загадок, стихов и фактов пишет Groq, ChatGPT или GigaChat (window.assistantPlain, ключ из Настроек, вкладка «Ассистент»).
// Погода: Open-Meteo, без ключа, как в weather.js. Новости: лента Google-хаба (window.assistantNews), отдельного ключа нет.
// Викторина, «Быки и коровы» и ответ на загадку живут в памяти: после перезапуска лаунчера сбрасываются.
(function () {
  const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";
  const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
  const TOMSK = { lat: 56.4977, lon: 84.9744, label: "Томске" };
  const NEWS_COUNT = 5;          // заголовков в одном ответе
  const QUESTION_MAX = 500;      // длина реплики, которую отдаём GigaChat
  const FUN_TEMPERATURE = 0.9;   // выше обычного, чтобы тексты не повторялись
  const NET_TIMEOUT_MS = 8000;
  const FUN_RULES = "Отвечай по-русски, только текстом, без вступления, пояснений и markdown. " +
    "Без мата и без шуток про национальности, религию и другие группы людей.";
  const NO_KEY_TEXT = "Для шуток, загадок, стихов и фактов нужен ключ Groq, ChatGPT или GigaChat: укажите его во вкладке «Ассистент» в Настройках.";

  // Глаголы команд: такие реплики всегда уходят обычному ассистенту (окна, люк, климат, приложения, письма, задачи).
  // Границы слов: \b в JavaScript не считает кириллицу буквами, поэтому конец слова проверяем вручную.
  const COMMAND_RE = /^\s*(открой|открыть|закрой|закрыть|запусти|запустить|включи|включить|выключи|выключить|поставь|поставить|установи|удали|удалить|ответь|напиши|позвони|сделай|разблокируй|заблокируй|сними|подними|опусти|задача)(?![а-яё])/i;
  const STOP_RE = /(?<![а-яё])(хватит|стоп|закончи|заверши|достаточно)(?![а-яё])/i;
  const WEATHER_RE = /погод/i;
  const CITY_RE = /погод[а-яё]*.*?(?<![а-яё])(?:в|во|по)\s+([а-яё-]+)/i;
  const NEWS_RE = /новост/i;
  const NEWS_MORE_RE = /ещ[её](?![а-яё]).*новост/i;
  const RIDDLE_RE = /загадк/i;
  const ANSWER_ASK_RE = /^\s*(?:(?:скажи|назови|а|так|ну)\s+)?(?:(?:какой|что\s+за|что)\s+)?ответ(?:\s+на\s+(?:эту\s+|ту\s+|последнюю\s+)?загадку)?[\s?!.]*$|^\s*(?:я\s+)?(?:не\s+знаю|сдаюсь)(?:\s+ответ)?[\s?!.]*$/i;
  const HINT_RE = /^\s*(?:подскажи|подсказка|дай\s+подсказку|намекни|подсказку)[\s?!.]*$/i;
  const YES_RE = /^\s*(?:да|давай|ещё|еще|ещё\s+одну|давай\s+ещё|давай\s+еще)[\s?!.]*$/i;
  const MORE_RE = /^\s*(?:(?:давай|ну)\s+)?(?:ещ[её]|ещ[её]\s+(?:одн[уо]|один|раз|вариант)|другой|другую|другое|следующ(?:ий|ую|ее)|новый|новую|давай\s+(?:другой|другую|ещ[её]))[\s?!.]*$/i;
  const TIMER_RE = /(?<![а-яё])(таймер[а-яё]*|засеки|засеч[а-яё]*)(?![а-яё])/i;
  const TIMER_CANCEL_RE = /(отмени|отменить|сбрось|сбросить|выключи|выключить|убери|убрать|останови|остановить)(?![а-яё]).*таймер|таймер.*(отмени|сбрось|выключи|убери|останови)/i;
  const TIMER_LEFT_RE = /(сколько|осталось|остался|остаток).*таймер|таймер.*(сколько|осталось)/i;
  const TIMER_MAX_SEC = 12 * 3600;
  const TRIP_RE = /поездк|проехал|проехала|проехали|(сколько|какой|какая|какое).*(ехал|ехала|ехали|километр|расход)|расход/i;
  const CURRENCY_RE = /курс\s+(доллар|евро|юан|фунт|иен|лир)|(сколько|почём|почем)\s+(стоит\s+)?(доллар|евро|юан|фунт)/i;
  const CURRENCY_NAME = { "доллар": "доллара", "евро": "евро", "юан": "юаня", "фунт": "фунта", "иен": "иены", "лир": "лиры" };
  // Падежи валют можно поменять на GitHub (поле currencies). Ключи берём только из встроенного списка.
  function currencyCase(cur) {
    const list = window.assistantTexts && window.assistantTexts.currencies;
    return list && Object.prototype.hasOwnProperty.call(CURRENCY_NAME, cur) && typeof list[cur] === "string" ? list[cur] : "";
  }
  const LANG_RE = /^(англ|немец|франц|испан|итальян|китай|турец|японск|русск)/i;
  const DAY_MS = 86400000;
  const FUEL_RE = /запас\s+хода|хватит.*(бензин|топлив)|(бензин|топлив).*(хватит|осталось|остал|запас)|сколько.*(бензин|топлив)/i;
  const EXPLAIN_RE = /^\s*(?:объясни|поясни|почему|а\s+почему|как\s+так)[\s?!.]*$/i;
  const GUESS_RE = /^(?!.*\?)(?!\s*(?:какой|какая|какое|какие|что|сколько|когда|где|почему|зачем|как|куда|кто|чей|сейчас|скажи|расскажи|включи|выключи|открой|закрой|поставь)(?=\s|[?!.]|$))[^\s?!.]+(?:\s+[^\s?!.]+){0,2}[\s?!.]*$/i;
  const QUIZ_RE = /викторин/i;
  const QUIZ_SKIP_RE = /^\s*(ответ|не знаю|дальше|пропусти|пропустить|сдаюсь)(?![а-яё])/i;
  const BC_RE = /быки\s+(и\s+)?коров|быков\s+и\s+коров/i;

  const FUN_TASKS = [
    [/анекдот|шутк/i, "Ты рассказываешь анекдоты в автомобильном ассистенте. Анекдот короткий, в три-пять строк. " +
      "Если просят про конкретную тему, держись её. " + FUN_RULES],
    [/скороговорк/i, "Ты говоришь скороговорки в автомобильном ассистенте. Придумай одну весёлую скороговорку в две-три строки, " +
      "которую трудно выговорить. " + FUN_RULES],
    [/стишок|стихотворен|(?<![а-яё])стихи?(?![а-яё])/i, "Ты читаешь стишки в автомобильном ассистенте. Сочини короткий смешной стишок из четырёх строк. " +
      FUN_RULES],
    [/интересн[а-яё]*\s+факт/i, "Ты рассказываешь интересные факты в автомобильном ассистенте. Расскажи один факт в двух-трёх предложениях. " +
      "Если не уверен, что факт точный, выбери другой. " + FUN_RULES, true],
  ];
  const RIDDLE_SYSTEM = "Ты загадываешь загадки в автомобильном ассистенте. Придумай одну короткую загадку, которую можно отгадать. " +
    "Ответь в два шага: первая строка — сама загадка, вторая строка — «ОТВЕТ:» и ответ из одного-двух слов. " + FUN_RULES;
  const HINT_SYSTEM = "Ты помогаешь отгадать загадку в автомобильном ассистенте. Дай одну короткую подсказку к загадке, но не называй ответ и не произноси его. " + FUN_RULES;
  const EXPLAIN_SYSTEM = "Ты объясняешь факт в автомобильном ассистенте простыми словами, в двух-трёх предложениях. " + FUN_RULES;
  const CITY_PROMPT = "Ты переводишь название города. Ответь только английским названием этого города в именительном падеже, " +
    "одним словом, без пояснений и знаков препинания.";

  // ---- Тексты с GitHub: assistant/texts.json. Инструкции для шуток, загадок и фактов и фразы паузы.
  // Если файл не открылся, работают тексты из кода. Последний удачный файл хранится на машине.
  const TEXTS_KEY = "generic_launcher_assistant_texts_v1";
  const TEXTS_URL = "https://raw.githubusercontent.com/Gataliy/generallauncher/main/assistant/texts.json";
  const PROMPT_KEYS = ["joke", "tongue", "poem", "fact", "riddle", "hint", "explain"];
  const FUN_TASK_KEYS = ["joke", "tongue", "poem", "fact"];
  const CONTENT_KEYS = { joke: "jokes", tongue: "tongue", poem: "poems", fact: "facts" };   // какие списки с GitHub (поле content) берутся для задачи
  let remoteTexts = null;

  // Пустое или слишком длинное значение пропускается: остаётся текст из кода.
  function cleanTexts(data) {
    if (!data || typeof data !== "object") return null;
    const clean = (value, max) => typeof value === "string" && value.trim() && value.trim().length <= max ? value.trim() : null;
    const source = data.prompts && typeof data.prompts === "object" ? data.prompts : {};
    const prompts = {};
    for (const key of PROMPT_KEYS) {
      const value = clean(source[key], 1500);
      if (value) prompts[key] = value;
    }
    let voiceStop = null;
    if (Array.isArray(data.voiceStop)) {
      const list = data.voiceStop
        .filter(item => typeof item === "string" && item.trim() && item.trim().length <= 40)
        .map(item => item.trim().toLowerCase());
      if (list.length && list.length <= 40) voiceStop = list;
    }
    const funRules = clean(data.funRules, 1000);
    let quiz = null;
    if (Array.isArray(data.quiz)) {
      const ok = item => Array.isArray(item) && typeof item[0] === "string" && item[0].trim() && item[0].trim().length <= 200
        && Array.isArray(item[1]) && item[1].length >= 1 && item[1].length <= 6
        && item[1].every(a => typeof a === "string" && a.trim() && a.trim().length <= 40)
        && typeof item[2] === "string" && item[2].trim() && item[2].trim().length <= 60;
      const list = data.quiz.filter(ok).map(item => [item[0].trim(), item[1].map(a => a.trim().toLowerCase()), item[2].trim()]);
      if (list.length >= 3 && list.length <= 100) quiz = list;
    }
    let tutorial = null;
    if (Array.isArray(data.tutorial)) {
      const list = data.tutorial.slice(0, 14).map(item => typeof item === "string" && item.trim() && item.trim().length <= 200 ? item.trim() : null);
      if (list.some(Boolean)) tutorial = list;
    }
    let models = null;
    if (data.models && typeof data.models === "object") {
      const name = value => typeof value === "string" && /^[A-Za-z0-9._\/-]{1,80}$/.test(value.trim()) ? value.trim() : null;
      const retiredList = Array.isArray(data.models.retired) ? data.models.retired.map(name).filter(Boolean).slice(0, 20) : null;
      const found = { main: name(data.models.main), fallback: name(data.models.fallback), openai: name(data.models.openai), backup: name(data.models.backup), retired: retiredList };
      if (found.main || found.fallback || found.openai || found.backup || (retiredList && retiredList.length)) models = found;
    }
    let content = null;
    if (data.content && typeof data.content === "object") {
      const strings = (value, max, count) => Array.isArray(value)
        ? value.filter(x => typeof x === "string" && x.trim() && x.trim().length <= max).map(x => x.trim()).slice(0, count)
        : [];
      const riddleList = Array.isArray(data.content.riddles)
        ? data.content.riddles
          .filter(r => r && typeof r.q === "string" && r.q.trim() && r.q.trim().length <= 200 && typeof r.a === "string" && r.a.trim() && r.a.trim().length <= 20)
          .map(r => ({ q: r.q.trim(), a: r.a.trim() }))
          .slice(0, 300)
        : [];
      const found = { jokes: strings(data.content.jokes, 600, 300), tongue: strings(data.content.tongue, 300, 200), poems: strings(data.content.poems, 1200, 100), riddles: riddleList, facts: strings(data.content.facts, 600, 300) };
      if (found.jokes.length || found.tongue.length || found.poems.length || found.riddles.length || found.facts.length) content = found;
    }
    let feeds = null;
    if (Array.isArray(data.feeds)) {
      const list = data.feeds
        .filter(x => typeof x === "string" && /^https:\/\/\S{4,290}$/.test(x.trim()))
        .map(x => x.trim())
        .slice(0, 10);
      if (list.length) feeds = list;
    }
    let gameStop = null;
    if (Array.isArray(data.gameStop)) {
      const list = data.gameStop
        .filter(x => typeof x === "string" && /^[а-яёa-z ]{2,30}$/i.test(x.trim()))
        .map(x => x.trim().toLowerCase())
        .slice(0, 20);
      if (list.length) gameStop = list;
    }
    let holidays = null;
    if (Array.isArray(data.holidays)) {
      const validDay = md => {
        if (typeof md !== "string" || !/^\d{2}-\d{2}$/.test(md)) return false;
        const d = new Date("2024-" + md + "T00:00:00Z");
        return !isNaN(d) && d.toISOString().slice(5, 10) === md;
      };
      const list = data.holidays
        .filter(h => h && validDay(h.md) && typeof h.name === "string" && h.name.trim() && h.name.trim().length <= 60)
        .map(h => ({ md: h.md, name: h.name.trim(), greeting: typeof h.greeting === "string" ? h.greeting.trim().slice(0, 300) : "" }))
        .slice(0, 100);
      if (list.length) holidays = list;
    }
    let replies = null;
    if (data.replies && typeof data.replies === "object" && !Array.isArray(data.replies)) {
      const found = {};
      for (const [key, value] of Object.entries(data.replies)) {
        const text = typeof value === "string" ? value.trim() : "";
        if (/^[a-z_]{1,40}$/.test(key) && text && text.length <= 200) found[key] = text;
      }
      if (Object.keys(found).length) replies = found;
    }
    const shortTexts = (value, keyOk) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return null;
      const found = {};
      for (const [key, raw] of Object.entries(value)) {
        const text = typeof raw === "string" ? raw.trim() : "";
        if (keyOk(key) && text && text.length <= 200) found[key] = text;
      }
      return Object.keys(found).length ? found : null;
    };
    const notices = shortTexts(data.notices, key => /^[a-z_]{1,40}$/.test(key));
    const currencies = shortTexts(data.currencies, key => Object.prototype.hasOwnProperty.call(CURRENCY_NAME, key));
    return funRules || Object.keys(prompts).length || voiceStop || quiz || tutorial || models || content || feeds || gameStop || holidays || replies || notices || currencies
      ? { funRules, prompts, voiceStop, quiz, tutorial, models, content, feeds, gameStop, holidays, replies, notices, currencies } : null;
  }

  // Инструкция с GitHub, если она есть; иначе текст из кода. Общие правила добавляются в конец, как раньше.
  function assistantPrompt(key, fallback) {
    const body = remoteTexts && remoteTexts.prompts[key];
    return body ? body + " " + (remoteTexts.funRules || FUN_RULES) : fallback;
  }

  async function loadAssistantTexts() {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), NET_TIMEOUT_MS);
      let data = null;
      try {
        const response = await fetch(`${TEXTS_URL}?r=${Date.now()}`, { cache: "no-store", signal: controller.signal });
        if (response.ok) data = await response.json();
      } finally { clearTimeout(timer); }
      const texts = cleanTexts(data);
      if (!texts) return false;
      try { localStorage.setItem(TEXTS_KEY, JSON.stringify(texts)); } catch (error) { /* keep going */ }
      remoteTexts = texts;
      window.assistantTexts = texts;
      return true;
    } catch (error) {
      console.warn("Тексты ассистента не загрузились", error);
      return false;
    }
  }

  try {
    remoteTexts = cleanTexts(JSON.parse(localStorage.getItem(TEXTS_KEY) || "null"));
    window.assistantTexts = remoteTexts;
  } catch (error) { remoteTexts = null; }
  loadAssistantTexts();

  // Вопросы викторины: [вопрос, варианты ответа в нижнем регистре, как показать правильный ответ].
  const QUIZ_CODE = [
    ["Какая планета самая большая в Солнечной системе?", ["юпитер"], "Юпитер"],
    ["Сколько ног у паука?", ["восемь", "8"], "восемь"],
    ["Какой химический символ у золота?", ["au", "ау"], "Au"],
    ["Какой город является столицей Австралии?", ["канберра"], "Канберра"],
    ["Какое животное самое высокое на Земле?", ["жираф"], "жираф"],
    ["Сколько сторон у шестиугольника?", ["шесть", "6"], "шесть"],
    ["Кто написал роман «Война и мир»?", ["толстой"], "Лев Толстой"],
    ["Сколько планет в Солнечной системе?", ["восемь", "8"], "восемь"],
    ["Какой газ больше всего в воздухе?", ["азот"], "азот"],
    ["Сколько минут в часе?", ["шестьдесят", "60"], "шестьдесят"],
    ["В какой стране находится город Каир?", ["египет"], "Египет"],
    ["Как называется самый большой океан?", ["тихий"], "Тихий океан"],
    ["Сколько будет семь умножить на восемь?", ["пятьдесят шесть", "56"], "пятьдесят шесть"],
    ["Какая птица не умеет летать и живёт в Антарктиде?", ["пингвин"], "пингвин"],
    ["Кто был первым человеком в космосе?", ["гагарин"], "Юрий Гагарин"],
    ["Сколько цветов в радуге?", ["семь", "7"], "семь"],
    ["Какой металл жидкий при комнатной температуре?", ["ртуть"], "ртуть"],
    ["Сколько сердец у осьминога?", ["три", "3"], "три"],
    ["Какой город является столицей Японии?", ["токио"], "Токио"],
  ];
  const NUM_WORDS = new Map([
    ["ноль", "0"], ["нуль", "0"], ["один", "1"], ["одна", "1"], ["два", "2"], ["две", "2"], ["три", "3"],
    ["четыре", "4"], ["пять", "5"], ["шесть", "6"], ["семь", "7"], ["восемь", "8"], ["девять", "9"],
  ]);
  const NUM_FILLERS = new Set(["это", "число", "моё", "мое", "моя", "мой", "догадка", "пожалуйста", "наверное", "будет", "ну"]);

  // Состояние игр и новостей: только в памяти этой сессии лаунчера.
  let riddleAnswer = null;   // ответ на загадку, который ещё не назвали
  let riddleQuestion = null; // сама загадка, пока ответ не назван
  let riddleOffer = false;   // после ответа можно сказать «да» — новая загадка
  let timers = [];           // активные таймеры: { id, endAt, handle, total } (total в мс, 0 — неизвестно после перезапуска)
  let timerSeq = 0;
  let timerCardId = null;    // таймер, поставленный в этом ответе: карточка выводится под ответом
  const timerEnd = new Map(); // почему таймер закончился: "done" или "stopped" (для карточки)
  const TIMERS_KEY = "generic_launcher_assistant_timers_v1";
  const RIDDLE_KEY = "generic_launcher_assistant_riddle_v1";
  let lastFun = null;        // последний анекдот, стишок, скороговорка или факт: для «ещё» и «объясни»
  let bc = null;             // «Быки и коровы»: { secret, tries }
  let quiz = null;           // викторина: { idx, score, asked }
  let newsList = null;       // заголовки, которые читаем по частям
  let newsPos = 0;

  const hasText = () => typeof window.assistantPlain === "function" && typeof window.assistantHasAny === "function" && !!window.assistantHasAny();

  // После ответа про погоду короткое «а завтра» или «завтра» — тоже про погоду, а не про календарь.
  let weatherFollowUp = false;
  const FOLLOW_DAY_RE = /^\s*(а|и)?\s*(послезавтра|завтра)\s*\??\s*$/i;
  async function answerFun(text) {
    const t = String(text || "").trim();
    const follow = weatherFollowUp && FOLLOW_DAY_RE.test(t);
    weatherFollowUp = false;
    const offered = riddleOffer;
    riddleOffer = false;
    const prevFun = lastFun;
    lastFun = null;
    if (!t) return null;
    if (TIMER_RE.test(t)) return timerReply(t);
    if (FUEL_RE.test(t)) return fuelReply();
    if (TRIP_RE.test(t)) return tripsReply(t);
    if (CURRENCY_RE.test(t)) return currencyText(t);
    const tr = translateRequest(t);
    if (tr) return translateText(tr.text, tr.lang);
    try {
      const media = typeof window.assistantMedia === "function" ? window.assistantMedia(t) : null;
      if (media) return media;
      const app = typeof window.assistantOpenApp === "function" ? window.assistantOpenApp(t) : null;
      if (app) return app;
    } catch (e) { /* разберёт обычный путь */ }
    if (COMMAND_RE.test(t)) return null;
    try {
      if ((bc || quiz) && gameStopRe().test(t)) return endGame();
      if (bc) {
        const digits = parseNumbers(t);
        if (digits && digits.length) return guess(digits);
      }
      if (quiz && t.split(/\s+/).length <= 4) {
        const reply = quizAnswer(t);
        if (reply !== null) return reply;
      }
      if (BC_RE.test(t)) return startBc();
      if (QUIZ_RE.test(t)) return startQuiz();
      if (riddleAnswer !== null && ANSWER_ASK_RE.test(t)) return revealRiddle();
      if (riddleAnswer !== null && HINT_RE.test(t)) return riddleHint();
      if (offered && YES_RE.test(t)) return riddle("Загадку");
      if (prevFun && MORE_RE.test(t)) return funMore(prevFun);
      if (prevFun && prevFun.search && EXPLAIN_RE.test(t)) return funExplain(prevFun);
      if (RIDDLE_RE.test(t)) return riddle(t);
      for (const [index, [rx, fallback, search]] of FUN_TASKS.entries()) {
        if (rx.test(t)) return funTask(t, assistantPrompt(FUN_TASK_KEYS[index], fallback), search, FUN_TASK_KEYS[index]);
      }
      if (WEATHER_RE.test(t) || follow) {
        weatherFollowUp = true;
        return weather(t);
      }
      if (NEWS_RE.test(t)) return news(t);
      if (riddleAnswer !== null && GUESS_RE.test(t)) return riddleGuess(t);
      return null;
    } catch (error) {
      console.error("[Generic Launcher] assistant fun", error);
      return "Сейчас не получилось ответить. Попробуйте ещё раз.";
    }
  }

  // ---- тексты от GigaChat ----

  async function funText(t, system, search) {
    // Факты: сначала поиск в интернете, если он включён в настройках; иначе обычный ответ.
    if (search && typeof window.assistantSearch === "function") {
      const found = await window.assistantSearch(t.slice(0, QUESTION_MAX), system);
      if (found) return found;
    }
    if (!hasText()) return NO_KEY_TEXT;
    return window.assistantPlain([
      { role: "system", content: system },
      { role: "user", content: t.slice(0, QUESTION_MAX) }
    ], FUN_TEMPERATURE);
  }

  async function riddle(t) {
    const pick = pickContent("riddles", null);
    if (pick) {
      const previous = riddleAnswer !== null && /ещ[её]|следующ|друг|нов/i.test(t) ? "Прошлый ответ: " + riddleAnswer + ".\n" : "";
      riddleOffer = false;
      riddleQuestion = pick.item.q;
      riddleAnswer = pick.item.a;
      return previous + pick.item.q;
    }
    if (!hasText()) return NO_KEY_TEXT;
    const raw = await window.assistantPlain([
      { role: "system", content: assistantPrompt("riddle", RIDDLE_SYSTEM) },
      { role: "user", content: t.slice(0, QUESTION_MAX) }
    ], FUN_TEMPERATURE);
    const m = raw.match(/ответ\s*:/i);
    const previous = riddleAnswer !== null && /ещ[её]|следующ|друг|нов/i.test(t) ? "Прошлый ответ: " + riddleAnswer + ".\n" : "";
    riddleOffer = false;
    if (!m) {
      riddleAnswer = null;
      riddleQuestion = null;
      return previous + raw.trim();
    }
    const question = raw.slice(0, m.index).trim() || raw.trim();
    const answer = raw.slice(m.index + m[0].length).trim().split("\n")[0].replace(/\.+$/, "").trim().slice(0, 20).trim();
    riddleAnswer = answer || null;
    riddleQuestion = question;
    return previous + question;
  }

  function revealRiddle() {
    const answer = riddleAnswer;
    riddleAnswer = null;
    riddleQuestion = null;
    riddleOffer = true;
    return "Ответ: " + answer + ". Ещё загадку?";
  }

  // Догадка: верно — подтверждаем и предлагаем ещё одну; неверно — остаёмся на той же загадке.
  function normWords(text) { return String(text).toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean); }
  function sameWord(a, b) { const n = Math.min(a.length, b.length); return n >= 4 ? a.slice(0, 4) === b.slice(0, 4) : a === b; }
  function riddleGuess(t) {
    const hit = normWords(riddleAnswer).some(aw => normWords(t).some(gw => sameWord(aw, gw)));
    if (!hit) return "Не угадали. Скажите «подскажи», «ответ» или «ещё загадку».";
    const answer = riddleAnswer;
    riddleAnswer = null;
    riddleQuestion = null;
    riddleOffer = true;
    return "Верно! Ответ: " + answer + ". Ещё загадку?";
  }
  async function riddleHint() {
    if (!hasText()) return NO_KEY_TEXT;
    const raw = await window.assistantPlain([
      { role: "system", content: assistantPrompt("hint", HINT_SYSTEM) },
      { role: "user", content: String(riddleQuestion || "").slice(0, QUESTION_MAX) }
    ], FUN_TEMPERATURE);
    return raw.trim() || "Подсказки нет. Скажите «ответ», и назову.";
  }

  // Шутка, стишок, скороговорка или факт: запоминаем, чтобы «ещё» и «объясни» знали, о чём речь.
  // Списки с GitHub: шутки, скороговорки, стихи и загадки берутся случайно и не повторяются, пока список не кончится.
  const usedContent = new Map();
  function contentList(key) {
    const list = remoteTexts && remoteTexts.content && remoteTexts.content[key];
    return Array.isArray(list) && list.length ? list : null;
  }
  function pickContent(key, avoid) {
    const list = contentList(key);
    if (!list) return null;
    const used = usedContent.get(key) || new Set();
    let pool = list.map((_, i) => i).filter(i => !used.has(i) && i !== avoid);
    if (!pool.length) { used.clear(); pool = list.map((_, i) => i).filter(i => i !== avoid); }
    if (!pool.length) return null;
    const index = pool[Math.floor(Math.random() * pool.length)];
    used.add(index);
    usedContent.set(key, used);
    return { index, item: list[index] };
  }

  async function funTask(t, system, search, key) {
    const listKey = CONTENT_KEYS[key];
    const pick = listKey ? pickContent(listKey, null) : null;
    if (pick) {
      lastFun = { system, search, text: pick.item, listKey, index: pick.index };
      return pick.item;
    }
    const reply = await funText(t, system, search);
    if (reply && reply !== NO_KEY_TEXT) lastFun = { system, search, text: reply };
    return reply;
  }
  // «Ещё» — другой такой же текст, не повторяя прошлый.
  async function funMore(prev) {
    if (prev.listKey) {
      const pick = pickContent(prev.listKey, prev.index);
      if (pick) { lastFun = { ...prev, text: pick.item, index: pick.index }; return pick.item; }
    }
    const note = String(prev.text || "").slice(0, 200);
    const query = prev.search
      ? "Расскажи другой интересный факт, не повторяй: «" + note + "»"
      : "Придумай другой, не повторяй прошлый: «" + note + "»";
    const reply = await funText(query, prev.system, prev.search);
    if (reply && reply !== NO_KEY_TEXT) lastFun = { system: prev.system, search: prev.search, text: reply };
    return reply;
  }
  // «Объясни» — простыми словами про последний факт.
  async function funExplain(prev) {
    if (!hasText()) return NO_KEY_TEXT;
    const reply = await window.assistantPlain([
      { role: "system", content: assistantPrompt("explain", EXPLAIN_SYSTEM) },
      { role: "user", content: "Объясни простыми словами: «" + String(prev.text).slice(0, QUESTION_MAX) + "»" }
    ], FUN_TEMPERATURE);
    lastFun = { system: prev.system, search: prev.search, text: prev.text, listKey: prev.listKey, index: prev.index };
    return reply.trim() || "Объяснения нет.";
  }

  // ---- таймер: хранится в памяти, при перезапуске лаунчера сбрасывается; по окончании — уведомление ----
  // acc — винительный падеж («на 1 минуту»), иначе именительный («осталось 1 минута»).
  function fmtDuration(sec, acc) {
    if (sec >= 3600 && sec % 3600 === 0) { const h = sec / 3600; return h + " " + plural(h, ["час", "часа", "часов"]); }
    if (sec >= 60 && sec % 60 === 0) { const mins = sec / 60; return mins + " " + plural(mins, [acc ? "минуту" : "минута", "минуты", "минут"]); }
    return sec + " " + plural(sec, [acc ? "секунду" : "секунда", "секунды", "секунд"]);
  }
  // Числа словами («пять минут», «двадцать пять секунд») → цифрами.
  function wordsToDigits(s) {
    const tens = { "двадцать": 20, "тридцать": 30, "сорок": 40, "пятьдесят": 50 };
    const single = {
      "один": 1, "одну": 1, "одна": 1, "два": 2, "две": 2, "три": 3, "четыре": 4, "пять": 5, "шесть": 6,
      "семь": 7, "восемь": 8, "девять": 9, "десять": 10, "одиннадцать": 11, "двенадцать": 12, "пятнадцать": 15,
      "двадцать": 20, "тридцать": 30, "сорок": 40, "пятьдесят": 50, "шестьдесят": 60
    };
    const units = { "один": 1, "одну": 1, "одна": 1, "два": 2, "две": 2, "три": 3, "четыре": 4, "пять": 5, "шесть": 6, "семь": 7, "восемь": 8, "девять": 9 };
    return s
      .replace(/(?<![а-я])(двадцать|тридцать|сорок|пятьдесят)\s+(один|одну|одна|два|две|три|четыре|пять|шесть|семь|восемь|девять)(?![а-я])/g,
        (x, a, b) => String(tens[a] + units[b]))
      .replace(/(?<![а-я])(один|одну|одна|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|одиннадцать|двенадцать|пятнадцать|двадцать|тридцать|сорок|пятьдесят|шестьдесят)(?![а-я])/g,
        (x, w) => String(single[w]));
  }
  // Сколько секунд в просьбе: «5 минут», «полчаса», «минуту», «30 секунд», «час». Не нашли — null.
  function timerSeconds(t) {
    const s = wordsToDigits(String(t).toLowerCase().replace(/ё/g, "е"));
    if (/(?<![а-я])полчаса(?![а-я])/.test(s)) return 1800;
    const found = s.match(/(\d+(?:[.,]\d+)?)\s*(секунд[а-я]*|сек|минут[а-я]*|мин|час[а-я]*)(?![а-я])/);
    if (found) {
      const n = Number(found[1].replace(",", "."));
      if (!(n > 0)) return null;
      if (found[2].startsWith("сек")) return Math.round(n);
      if (found[2].startsWith("мин")) return Math.round(n * 60);
      return Math.round(n * 3600);
    }
    if (/(?<![а-я])минут[ау](?![а-я])/.test(s)) return 60;
    if (/(?<![а-я])час(?![а-я])/.test(s)) return 3600;
    return null;
  }
  function timerReply(t) {
    if (TIMER_CANCEL_RE.test(t)) {
      if (!timers.length) return "Таймера нет.";
      timers.forEach(x => { clearTimeout(x.handle); timerEnd.set(x.id, "stopped"); });
      timers = [];
      saveTimers();
      return "Таймер отменён.";
    }
    if (TIMER_LEFT_RE.test(t)) {
      if (!timers.length) return "Таймера нет.";
      const first = timers.reduce((a, b) => (b.endAt < a.endAt ? b : a));
      const left = Math.max(1, Math.ceil((first.endAt - Date.now()) / 1000));
      return "Осталось " + fmtDuration(left) + ".";
    }
    const sec = timerSeconds(t);
    if (sec === null || !(sec >= 1)) return "На сколько поставить таймер? Например, на пять минут.";
    if (sec > TIMER_MAX_SEC) return "Таймер можно поставить не больше чем на 12 часов.";
    timerCardId = startTimer(Date.now() + sec * 1000, sec * 1000);
    return "Таймер на " + fmtDuration(sec, true) + " поставлен.";
  }

  // ---- поездки: данные из trips.js (window.tripsLog), без сети ----
  function fmtKm(v) { return String(Math.round(v * 10) / 10).replace(".", ","); }
  function fmtTripTime(ms) {
    const mins = Math.round(ms / 60000);
    const h = Math.floor(mins / 60), m = mins % 60;
    return h ? h + " ч " + m + " мин" : m + " мин";
  }
  function dayStart(offset) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + offset); return d.getTime(); }
  function fmtDay(ms) { const d = new Date(ms); const p = n => String(n).padStart(2, "0"); return p(d.getDate()) + "." + p(d.getMonth() + 1); }
  function tripsReply(t) {
    try {
      const list = typeof window.tripsLog === "function" ? window.tripsLog() : [];
      if (!list.length) return "Поездок пока не записано.";
      const last = list[list.length - 1];
      if (/расход/i.test(t)) {
        const withFuel = list.slice().reverse().find(x => typeof x.per100 === "number");
        if (!withFuel) return "Расход не посчитан: за поездки нет данных о топливе.";
        return "Расход на последней поездке с данными: " + fmtKm(withFuel.per100) + " л/100 км (" + fmtDay(withFuel.start) + ").";
      }
      if (/последн/i.test(t)) {
        return "Последняя поездка: " + fmtKm(last.distKm) + " км, в пути " + fmtTripTime(last.movingMs) + ", средняя " + last.avgKmh + " км/ч, максимум " + last.maxKmh + " км/ч.";
      }
      let from = dayStart(0), to = Infinity, title = "Сегодня";
      if (/вчера/i.test(t)) { from = dayStart(-1); to = dayStart(0); title = "Вчера"; }
      else if (/недел|7 дн/i.test(t)) { from = Date.now() - 7 * DAY_MS; title = "За неделю"; }
      else if (/всего|за все|за всё/i.test(t)) { from = 0; title = "Всего"; }
      const sel = list.filter(x => x.start >= from && x.start < to);
      if (!sel.length) return title + " поездок не было.";
      const km = sel.reduce((s, x) => s + x.distKm, 0);
      const ms = sel.reduce((s, x) => s + x.movingMs, 0);
      return title + ": " + fmtKm(km) + " км, поездок " + sel.length + ", в пути " + fmtTripTime(ms) + ".";
    } catch (e) {
      return "Не смогла посчитать поездки. Попробуйте ещё раз.";
    }
  }

  // ---- перевод: «переведи X на английский», «как будет X по-английски» ----
  function translateRequest(t) {
    let m = t.match(/^\s*переведи(?:те)?\s+(?:«([^»]+)»|"([^"]+)"|(.+?))\s+на\s+(\S+?)[\s?!.]*$/i);
    if (m && LANG_RE.test(m[4])) return { text: m[1] || m[2] || m[3], lang: m[4] };
    m = t.match(/^\s*как\s+(?:будет\s+)?(.+?)\s+по[- ]?(\S+?)[\s?!.]*$/i);
    if (m && LANG_RE.test(m[2])) return { text: m[1], lang: m[2] };
    return null;
  }
  async function translateText(text, lang) {
    try {
      if (!hasText()) return NO_KEY_TEXT;
      const reply = await window.assistantPlain([
        { role: "system", content: "Переведи текст на язык: " + lang + ". Ответь только переводом, без кавычек, пояснений и транскрипции." },
        { role: "user", content: String(text).slice(0, QUESTION_MAX) }
      ]);
      return reply || "Не получилось перевести. Попробуйте ещё раз.";
    } catch (e) {
      return "Не получилось перевести. Попробуйте ещё раз.";
    }
  }

  // ---- курс валют: поиск в интернете, если он включён в настройках ----
  async function currencyText(t) {
    try {
      const cur = ((t.match(/доллар|евро|юан|фунт|иен|лир/i) || ["евро"])[0]).toLowerCase();
      const name = currencyCase(cur) || CURRENCY_NAME[cur] || cur;
      if (typeof window.assistantSearch !== "function") return "Курс ищу в интернете. Включите поиск во вкладке «Ассистент» в настройках.";
      const found = await window.assistantSearch("курс " + name + " к рублю сегодня", "Ответь коротко: курс к рублю на сегодня, с датой. Если точных данных нет, так и скажи.");
      return found || "Поиск выключен. Включите его во вкладке «Ассистент» в настройках, и я найду курс.";
    } catch (e) {
      return "Курс сейчас не получилось узнать. Попробуйте ещё раз.";
    }
  }

  // ---- запас хода: уровень топлива из trips.js, расход — из последних поездок с данными ----
  function fmtNum(v) { return String(Math.round(v * 10) / 10).replace(".", ","); }
  function fuelReply() {
    try {
      const fuel = typeof window.tripsFuel === "function" ? window.tripsFuel() : null;
      if (!fuel || typeof fuel.pct !== "number") return "Уровень топлива сейчас неизвестен: машина его не отдаёт.";
      const liters = fuel.pct * fuel.tankLiters / 100;
      const head = "Осталось примерно " + fmtNum(liters) + " л (" + Math.round(fuel.pct) + "%).";
      const list = typeof window.tripsLog === "function" ? window.tripsLog() : [];
      const rates = list.filter(x => typeof x.per100 === "number").slice(-10).map(x => x.per100);
      if (!rates.length) return head + " Расход пока не посчитан, поэтому запас хода не назову.";
      const avg = rates.reduce((s, v) => s + v, 0) / rates.length;
      return head + " Средний расход за последние поездки: " + fmtNum(avg) + " л/100 км. Хватит примерно на " + Math.round(liters / avg * 100) + " км.";
    } catch (e) {
      return "Не смогла посчитать запас хода. Попробуйте ещё раз.";
    }
  }

  // ---- сохранение таймеров и загадки между перезапусками лаунчера (localStorage; без него всё остаётся в памяти) ----
  function saveTimers() {
    try { localStorage.setItem(TIMERS_KEY, JSON.stringify(timers.map(x => x.endAt))); } catch (e) { /* без хранилища — только в памяти */ }
  }
  function startTimer(endAt, totalMs) {
    const id = ++timerSeq;
    const handle = setTimeout(() => timerDone(id), Math.max(0, endAt - Date.now()));
    timers.push({ id, endAt, handle, total: totalMs || 0 });
    saveTimers();
    return id;
  }
  function timerDone(id) {
    timers = timers.filter(x => x.id !== id);
    timerEnd.set(id, "done");
    saveTimers();
    if (typeof window.assistantNotifyNow === "function") window.assistantNotifyNow("Таймер", "Время вышло");
  }
  function restoreTimers() {
    let ends = [];
    try { ends = JSON.parse(localStorage.getItem(TIMERS_KEY) || "[]"); } catch (e) { ends = []; }
    if (!Array.isArray(ends)) return;
    for (const endAt of ends) {
      if (typeof endAt !== "number") continue;
      if (endAt <= Date.now()) {
        // Закончился, пока лаунчер был закрыт: сообщаем, когда интерфейс уже поднялся.
        setTimeout(() => { if (typeof window.assistantNotifyNow === "function") window.assistantNotifyNow("Таймер", "Время вышло"); }, 3000);
      } else startTimer(endAt);
    }
    saveTimers();
  }
  // ---- карточка таймера в чате: песок убывает вместе со временем; «+1 мин» и «Стоп» относятся только к этому таймеру ----
  function timerCard(id) {
    const card = document.createElement("div");
    card.className = "assistant-timer";
    card.innerHTML =
      '<svg class="assistant-timer-glass" viewBox="0 0 60 80" aria-hidden="true">' +
      '<rect x="6" y="3" width="48" height="6" rx="2" fill="currentColor"/>' +
      '<rect x="6" y="71" width="48" height="6" rx="2" fill="currentColor"/>' +
      '<path d="M12 9 H48 L33 40 L48 71 H12 L27 40 Z" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/>' +
      '<path class="assistant-timer-sand top" d="M13.9 13 H46.1 L34.9 36 H25.1 Z" fill="currentColor" opacity=".9"/>' +
      '<path class="assistant-timer-sand bottom" d="M14.4 66 H45.6 L48 71 H12 Z" fill="currentColor" opacity=".9"/>' +
      '</svg>' +
      '<div class="assistant-timer-main">' +
      '<div class="assistant-timer-label">Таймер · осталось</div>' +
      '<div class="assistant-timer-time"></div>' +
      '<div class="assistant-timer-bar"><i></i></div>' +
      '<div class="assistant-timer-actions">' +
      '<button type="button" class="assistant-timer-btn" data-act="plus">+1 мин</button>' +
      '<button type="button" class="assistant-timer-btn" data-act="stop">Стоп</button>' +
      '</div></div>';
    const timeEl = card.querySelector(".assistant-timer-time");
    const barWrap = card.querySelector(".assistant-timer-bar");
    const bar = barWrap.querySelector("i");
    const topSand = card.querySelector(".assistant-timer-sand.top");
    const bottomSand = card.querySelector(".assistant-timer-sand.bottom");
    const plus = card.querySelector('[data-act="plus"]');
    const stop = card.querySelector('[data-act="stop"]');
    const pad = n => String(n).padStart(2, "0");
    const render = () => {
      const t = timers.find(x => x.id === id);
      if (!t) {
        const why = timerEnd.get(id) || "done";
        card.classList.add("ended");
        timeEl.textContent = why === "stopped" ? "Остановлен" : "Время вышло";
        topSand.style.transform = "scaleY(0)";
        bottomSand.style.transform = "scaleY(1)";
        bar.style.width = "0%";
        plus.disabled = true;
        stop.disabled = true;
        return false;
      }
      const left = Math.max(0, t.endAt - Date.now());
      const secs = Math.ceil(left / 1000);
      const h = Math.floor(secs / 3600);
      const m = Math.floor((secs % 3600) / 60);
      const s = secs % 60;
      timeEl.textContent = h ? h + ":" + pad(m) + ":" + pad(s) : pad(m) + ":" + pad(s);
      const f = t.total > 0 ? Math.min(1, left / t.total) : 1;
      barWrap.hidden = !(t.total > 0);
      bar.style.width = (f * 100) + "%";
      topSand.style.transform = "scaleY(" + f.toFixed(3) + ")";
      bottomSand.style.transform = "scaleY(" + Math.max(0.1, 1 - f).toFixed(3) + ")";
      return true;
    };
    plus.addEventListener("click", event => {
      event.stopPropagation();
      const t = timers.find(x => x.id === id);
      if (!t) return;
      clearTimeout(t.handle);
      t.endAt += 60000;
      if (t.total > 0) t.total += 60000;
      t.handle = setTimeout(() => timerDone(id), Math.max(0, t.endAt - Date.now()));
      saveTimers();
      render();
    });
    stop.addEventListener("click", event => {
      event.stopPropagation();
      const t = timers.find(x => x.id === id);
      if (!t) return;
      clearTimeout(t.handle);
      timerEnd.set(id, "stopped");
      timers = timers.filter(x => x.id !== id);
      saveTimers();
      render();
    });
    render();
    const ticker = setInterval(() => {
      if (!card.isConnected || !render()) clearInterval(ticker);
    }, 1000);
    return card;
  }
  // assistant.js берёт карточку один раз, сразу после ответа о таймере.
  window.assistantTimerCard = function () {
    if (timerCardId === null) return null;
    const id = timerCardId;
    timerCardId = null;
    return timerCard(id);
  };
  function persistRiddle() {
    try {
      if (riddleQuestion && riddleAnswer) localStorage.setItem(RIDDLE_KEY, JSON.stringify({ q: riddleQuestion, a: riddleAnswer }));
      else localStorage.removeItem(RIDDLE_KEY);
    } catch (e) { /* без хранилища — только в памяти */ }
  }
  function restoreRiddle() {
    try {
      const s = JSON.parse(localStorage.getItem(RIDDLE_KEY) || "null");
      if (s && typeof s.q === "string" && typeof s.a === "string") { riddleQuestion = s.q; riddleAnswer = s.a; riddleOffer = false; }
    } catch (e) { /* пусто */ }
  }

  // ---- погода: Open-Meteo, без ключа ----

  async function weather(t) {
    try {
      const m = t.match(CITY_RE);
      let place = { lat: TOMSK.lat, lon: TOMSK.lon };
      let label = TOMSK.label;
      if (m) {
        const word = m[1];
        label = word.charAt(0).toUpperCase() + word.slice(1);
        const found = await findPlace(word);
        if (!found) return "Не нашёл город " + word + ".";
        place = found;
      } else if (typeof state !== "undefined" && state && state.weatherLocation) {
        place = { lat: state.weatherLocation.lat, lon: state.weatherLocation.lon };
        label = "";
      }
      // «Завтра» и «послезавтра» — из дневного прогноза; без этих слов — текущая погода, как раньше.
      const day = /послезавтра/i.test(t) ? 2 : /завтра/i.test(t) ? 1 : 0;
      const data = await getJson(FORECAST_URL + "?" + new URLSearchParams({
        latitude: String(place.lat),
        longitude: String(place.lon),
        current: "temperature_2m,weather_code,wind_speed_10m",
        daily: "weather_code,temperature_2m_max,temperature_2m_min",
        forecast_days: "3",
        wind_speed_unit: "ms",
        timezone: "auto",
      }));
      if (day) {
        const daily = data && data.daily;
        const max = daily && daily.temperature_2m_max ? daily.temperature_2m_max[day] : undefined;
        const min = daily && daily.temperature_2m_min ? daily.temperature_2m_min[day] : undefined;
        if (typeof max !== "number" || typeof min !== "number") throw new Error("no daily forecast");
        const degrees = n => (Math.round(n) < 0 ? "минус " : "") + Math.abs(Math.round(n));
        const condition = typeof onlineWeatherCondition === "function" ? onlineWeatherCondition(daily.weather_code[day]) : "";
        const dayWord = day === 1 ? "Завтра" : "Послезавтра";
        return dayWord + (label ? " в " + label : "") + ": от " + degrees(min) + " до " + degrees(max) + " градусов" +
          (condition ? ", " + condition : "") + ".";
      }
      const current = data && data.current;
      if (!current || typeof current.temperature_2m !== "number") throw new Error("no current weather");
      const temp = Math.round(current.temperature_2m);
      const wind = Math.round(current.wind_speed_10m || 0);
      const tempText = (temp < 0 ? "минус " : "") + Math.abs(temp) + " " +
        plural(Math.abs(temp), ["градус", "градуса", "градусов"]);
      const windText = wind + " " + plural(wind, ["метр", "метра", "метров"]);
      const condition = typeof onlineWeatherCondition === "function" ? onlineWeatherCondition(current.weather_code) : "";
      const head = label ? "В " + label + " сейчас" : "Сейчас";
      return head + " " + tempText + (condition ? ", " + condition : "") + ", ветер " + windText + " в секунду.";
    } catch (error) {
      console.error("[Generic Launcher] assistant weather", error);
      return "Не получилось узнать погоду. Попробуйте позже.";
    }
  }

  // Город ищем по-русски; если не нашли и есть GigaChat, переводим название на английский и ищем снова.
  async function findPlace(word) {
    const direct = await geocode(word);
    if (direct || !hasText()) return direct;
    const english = await window.assistantPlain([
      { role: "system", content: CITY_PROMPT },
      { role: "user", content: word }
    ], 0.1);
    const name = String(english || "").trim().split("\n")[0].replace(/[.\s]+$/, "");
    return /^[A-Za-z][A-Za-z\- ]{1,40}$/.test(name) ? geocode(name) : null;
  }

  async function geocode(name) {
    const data = await getJson(GEOCODE_URL + "?" + new URLSearchParams({ name, count: "1", language: "ru", format: "json" }));
    const hit = data && Array.isArray(data.results) ? data.results[0] : null;
    return hit ? { lat: hit.latitude, lon: hit.longitude } : null;
  }

  async function getJson(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), NET_TIMEOUT_MS);
    try {
      const response = await fetch(url, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("HTTP " + response.status);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  // ---- новости: лента Google-хаба ----

  async function news(t) {
    try {
      if (!(NEWS_MORE_RE.test(t) && newsList)) {
        const list = typeof window.assistantNews === "function" ? await window.assistantNews() : null;
        if (list === null) return "Google не подключён: подключите его во вкладке «Google» в Настройках, и я прочитаю новости.";
        newsList = list.map(item => String(item.title || "")).filter(Boolean);
        newsPos = 0;
      }
      if (!newsList.length) {
        newsList = null;
        return "Новостей нет.";
      }
      if (newsPos >= newsList.length) {
        newsList = null;
        newsPos = 0;
        return "Новостей больше нет. Спросите «Какие новости?», и я начну сначала.";
      }
      const first = newsPos === 0;
      const picked = newsList.slice(newsPos, newsPos + NEWS_COUNT);
      newsPos += picked.length;
      return (first ? "Главные новости: " : "Ещё новости: ") + picked.join("; ") + ".";
    } catch (error) {
      console.error("[Generic Launcher] assistant news", error);
      return "Не получилось прочитать новости. Попробуйте позже.";
    }
  }

  // ---- «Быки и коровы» ----

  function startBc() {
    bc = { secret: newSecret(), tries: 0 };
    quiz = null;
    return "Я загадал четыре разные цифры. Назовите первую догадку.";
  }

  function guess(digits) {
    if (digits.length !== 4 || new Set(digits).size !== 4) return "Назовите четыре разные цифры.";
    bc.tries += 1;
    const { bulls, cows } = bullsCows(bc.secret, digits.join(""));
    if (bulls === 4) {
      const text = "Вы угадали за " + bc.tries + " " + plural(bc.tries, ["попытку", "попытки", "попыток"]) +
        "! Это было " + bc.secret + ". Чтобы сыграть ещё, скажите «Быки и коровы».";
      bc = null;
      return text;
    }
    if (!bulls && !cows) return "Ни быков, ни коров.";
    return bulls + " " + plural(bulls, ["бык", "быка", "быков"]) + ", " +
      cows + " " + plural(cows, ["корова", "коровы", "коров"]) + ".";
  }

  // Цифры из реплики: «1234», «1 2 3 4» или «один два три четыре». null, если есть посторонние слова.
  function parseNumbers(t) {
    const digits = [];
    const tokens = t.toLowerCase().replace(/ё/g, "е").match(/\d+|[а-я]+/g) || [];
    for (const token of tokens) {
      if (/^\d+$/.test(token)) digits.push(...token.split(""));
      else if (NUM_WORDS.has(token)) digits.push(NUM_WORDS.get(token));
      else if (!NUM_FILLERS.has(token)) return null;
    }
    return digits;
  }

  function bullsCows(secret, guessed) {
    let bulls = 0;
    for (let i = 0; i < 4; i++) if (secret[i] === guessed[i]) bulls += 1;
    const common = [...new Set(secret)].filter(d => guessed.includes(d)).length;
    return { bulls, cows: common - bulls };
  }

  function newSecret() {
    for (;;) {
      const pool = "0123456789".split("");
      const pick = [];
      while (pick.length < 4) pick.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      if (pick[0] !== "0") return pick.join("");
    }
  }

  // ---- викторина ----

  // Слова, которыми заканчивают викторину и игру БК: с GitHub (assistant/texts.json, поле gameStop), иначе из кода.
  function gameStopRe() {
    const list = window.assistantTexts && window.assistantTexts.gameStop;
    if (!Array.isArray(list) || !list.length) return STOP_RE;
    const escaped = list.map(w => w.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"));
    return new RegExp("(?<![а-яё])(" + escaped.join("|") + ")(?![а-яё])", "i");
  }

  // Вопросы с GitHub, если их хватает (не меньше трёх) и они прошли проверку; иначе список из кода.
  function quizItems() {
    const list = remoteTexts && remoteTexts.quiz;
    return list && list.length >= 3 ? list : QUIZ_CODE;
  }

  function startQuiz() {
    const list = quizItems();
    quiz = { list, idx: Math.floor(Math.random() * list.length), score: 0, asked: 0 };
    bc = null;
    return "Викторина! Первый вопрос: " + quiz.list[quiz.idx][0];
  }

  function quizAnswer(t) {
    const accepted = quiz.list[quiz.idx][1];
    const shown = quiz.list[quiz.idx][2];
    if (answerOk(t, accepted)) {
      quiz.score += 1;
      quiz.asked += 1;
      return "Верно! Следующий вопрос: " + nextQuestion();
    }
    if (QUIZ_SKIP_RE.test(t)) {
      quiz.asked += 1;
      return "Нет, правильный ответ: " + shown + ". Следующий вопрос: " + nextQuestion();
    }
    return null;
  }

  function nextQuestion() {
    const others = quiz.list.map((_, i) => i).filter(i => i !== quiz.idx);
    quiz.idx = others[Math.floor(Math.random() * others.length)];
    return quiz.list[quiz.idx][0];
  }

  function endGame() {
    if (bc) {
      const secret = bc.secret;
      bc = null;
      return "Игра окончена. Загаданное число было " + secret + ".";
    }
    const text = "Викторина окончена. Верных ответов: " + quiz.score + " из " + quiz.asked + ".";
    quiz = null;
    return text;
  }

  // Ответ засчитывается, если вариант стоит в реплике целиком (а не внутри другого слова).
  function norm(text) {
    return " " + String(text).toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9\s]/g, " ").split(/\s+/).filter(Boolean).join(" ") + " ";
  }

  function answerOk(t, accepted) {
    const padded = norm(t);
    return accepted.some(a => padded.includes(" " + norm(a).trim() + " "));
  }

  function plural(n, forms) {
    const m = Math.abs(n) % 100;
    if (m >= 11 && m <= 14) return forms[2];
    const r = m % 10;
    if (r === 1) return forms[0];
    if (r >= 2 && r <= 4) return forms[1];
    return forms[2];
  }

  // После каждого ответа сохраняем загадку, чтобы «какой ответ» работал и после перезапуска.
  window.assistantFun = async function (text) {
    const reply = await answerFun(text);
    persistRiddle();
    return reply;
  };
  restoreRiddle();
  restoreTimers();
})();
