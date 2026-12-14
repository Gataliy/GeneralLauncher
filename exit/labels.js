// Подписи лаунчера: с GitHub (labels/labels.json). Если файл не открылся, работают подписи из кода.
// Последний удачный файл хранится на машине и применяется сразу при запуске.
// Меняется только текст. Ключи, ID и команды остаются в коде.
(function () {
  const LABELS_KEY = "generic_launcher_labels_v1";
  const LABELS_URL = "https://raw.githubusercontent.com/Gataliy/generallauncher/main/labels/labels.json";
  const NET_TIMEOUT_MS = 8000;
  const KEY_PATTERN = /^[A-Za-z0-9_.-]{1,60}$/;

  // Где лежит подпись в коде: "map" — объект «ключ: текст»; "list" — массив текстов по порядку;
  // ["pairs", n] — массив [id, ..., текст], текст на позиции n; ["records", поле ключа, поле текста] —
  // объекты с полем-ключом; "nested" — объект, у каждого ключа которого есть поле label.
  const SHAPES = {
    cardNames: "map",
    stateWords: "map",
    sheetStateWords: "map",
    carAnimText: "map",
    sheetWindowNames: "list",
    climateSeats: "list",
    sheetWheels: ["pairs", 1],
    rules: ["pairs", 1],
    aligns: ["pairs", 1],
    accents: ["pairs", 2],
    vizStyles: ["pairs", 1],
    sourceApps: ["records", "packageName", "label"],
    tempZones: "nested"
  };

  let overrides = {};     // что пришло с GitHub (или из сохранённого файла): группа → { ключ: текст }
  const defaults = {};    // подписи из кода, запоминаются при первом объявлении списка
  const targets = {};     // группа → { target, shape }: живые списки, которые лаунчер уже объявил

  function isLabel(text) {
    return typeof text === "string" && text.trim().length > 0 && text.trim().length <= 40
      && !/[<>&"`\\\u0000-\u001f]/.test(text);
  }

  function readMap(target, shape) {
    const map = {};
    if (shape === "list") target.forEach((text, i) => { map[String(i)] = text; });
    else if (shape === "map") Object.keys(target).forEach(key => { if (typeof target[key] === "string") map[key] = target[key]; });
    else if (shape === "nested") Object.keys(target).forEach(key => { if (target[key] && typeof target[key].label === "string") map[key] = target[key].label; });
    else if (shape[0] === "pairs") target.forEach(item => { map[item[0]] = item[shape[1]]; });
    else if (shape[0] === "records") target.forEach(item => { map[item[shape[1]]] = item[shape[2]]; });
    return map;
  }

  function writeMap(target, shape, map) {
    if (shape === "list") target.forEach((_, i) => { if (map[String(i)] !== undefined) target[i] = map[String(i)]; });
    else if (shape === "map") Object.keys(map).forEach(key => { if (Object.prototype.hasOwnProperty.call(target, key)) target[key] = map[key]; });
    else if (shape === "nested") Object.keys(map).forEach(key => { if (target[key]) target[key].label = map[key]; });
    else if (shape[0] === "pairs") target.forEach(item => { if (map[item[0]] !== undefined) item[shape[1]] = map[item[0]]; });
    else if (shape[0] === "records") target.forEach(item => { const key = item[shape[1]]; if (map[key] !== undefined) item[shape[2]] = map[key]; });
  }

  // Проверяет файл: только известные группы, короткие ключи, тексты без разметки. Лишнее пропускается.
  function cleanOverrides(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const result = {};
    Object.keys(SHAPES).forEach(name => {
      let source = data[name];
      if (Array.isArray(source)) {
        if (SHAPES[name] !== "list") return;
        const asMap = {};
        source.forEach((text, i) => { asMap[String(i)] = text; });
        source = asMap;
      }
      if (!source || typeof source !== "object") return;
      const map = {};
      Object.keys(source).forEach(key => {
        if (KEY_PATTERN.test(key) && isLabel(source[key])) map[key] = source[key].trim();
      });
      if (Object.keys(map).length) result[name] = map;
    });
    return result;
  }

  function applyTarget(name) {
    const entry = targets[name];
    if (!entry) return;
    writeMap(entry.target, entry.shape, Object.assign({}, defaults[name], overrides[name] || {}));
  }

  // Лаунчер вызывает это сразу после объявления своего списка подписей. Текст берётся из сохранённого файла, если он есть.
  window.launcherLabelTarget = function (name, target) {
    const shape = SHAPES[name];
    if (!shape || !target || typeof target !== "object") return target;
    if (!defaults[name]) defaults[name] = readMap(target, shape);
    targets[name] = { target, shape };
    applyTarget(name);
    return target;
  };

  async function loadLabels() {
    let data = null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), NET_TIMEOUT_MS);
    try {
      const response = await fetch(`${LABELS_URL}?r=${Date.now()}`, { cache: "no-store", signal: controller.signal });
      if (response.ok) data = await response.json();
    } catch (error) {
      console.warn("Подписи не загрузились", error);
    } finally { clearTimeout(timer); }
    const clean = cleanOverrides(data);
    if (!clean) return;   // файл не открылся: остаются прежние подписи
    overrides = clean;
    try { localStorage.setItem(LABELS_KEY, JSON.stringify(clean)); } catch (error) { /* keep going */ }
    Object.keys(targets).forEach(applyTarget);
  }

  try {
    overrides = cleanOverrides(JSON.parse(localStorage.getItem(LABELS_KEY) || "null")) || {};
  } catch (error) { overrides = {}; }
  loadLabels();
})();
