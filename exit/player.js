// Media card: now-playing info, artwork and transport buttons.
const MEDIA_TOGGLE = "TOGGLE_MEDIA_PLAY";
// Hidden from the picker: the player on the home screen already has prev, play/pause and next.
const MEDIA_MERGED = ["MEDIA_PLAY", "MEDIA_PAUSE", "MEDIA_NEXT", "MEDIA_BLACK", "MEDIA_PLAY_PAUSE"];
const PLAY_STATE_KEY = "generic_launcher_play_v1";
let likeTrackTitle = null;   // название трека, для которого последний раз читали реакцию (лайк)

// PlayStat format is not documented: accept clear text or booleans, otherwise leave the state unknown.
function parsePlayStat(value) {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return null;
  const text = value.trim().toLowerCase();
  if (/pause|stop/.test(text)) return false;
  if (/play/.test(text)) return true;
  return null;
}

const PLAY_ICON_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13L19 12z"/></svg>';
const PAUSE_ICON_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1.2"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.2"/></svg>';

function renderPlayButton() {
  const playing = state.isPlaying === true;
  document.querySelectorAll('.player-controls .play').forEach(button => {
    button.innerHTML = playing ? PAUSE_ICON_SVG : PLAY_ICON_SVG;
    button.setAttribute("aria-label", playing ? "Пауза" : "Воспроизвести");
  });
}

function applyPlayStat(data) {
  if (!Object.prototype.hasOwnProperty.call(data, "PlayStat")) return;
  const playing = parsePlayStat(data.PlayStat);
  if (playing == null) return;
  const optimistic = state.playOptimistic;
  if (optimistic && Date.now() < optimistic.until && playing !== optimistic.value) return;
  if (optimistic) state.playOptimistic = null;
  state.isPlaying = playing;
  renderPlayButton();
}

function nextPlayCommand() {
  let playing = state.isPlaying;
  if (playing == null) {
    try { playing = localStorage.getItem(PLAY_STATE_KEY) === "playing"; }
    catch (error) { console.warn("Состояние воспроизведения не прочитано", error); playing = false; }
  }
  const next = playing ? "MEDIA_PAUSE" : "MEDIA_PLAY";
  const target = next === "MEDIA_PLAY";
  state.isPlaying = target;
  state.playOptimistic = { value: target, until: Date.now() + 4_000 };
  try { localStorage.setItem(PLAY_STATE_KEY, target ? "playing" : "paused"); }
  catch (error) { console.warn("Состояние воспроизведения не сохранено", error); }
  renderPlayButton();
  return next;
}

function musicArtworkUrl(value) {
  const picture = String(value || "").trim();
  if (!picture) return "";
  if (/^data:image\//i.test(picture)) return picture.replace(/\s+/g, "");
  return `data:image/png;base64,${picture.replace(/\s+/g, "")}`;
}

// Track position (Trpos) and length (Trdur) from the JCarTools musicInfo event.
// Both values use one unit, so only their ratio matters; the old names stay as fallbacks.
function applyTrackProgress(data) {
  const duration = Number(data.Trdur ?? data.SongDuration ?? data.duration);
  const position = Number(data.Trpos ?? data.SongPosition ?? data.position ?? data.progress);
  const bar = document.getElementById("track-progress");
  if (!Number.isFinite(duration) || !Number.isFinite(position) || duration <= 0 || position < 0) {
    bar.classList.remove("has-data");
    document.getElementById("track-pos").textContent = "--:--";
    document.getElementById("track-end").textContent = "--:--";
    return;
  }
  // One unit for the whole track, decided by the duration: a long duration means milliseconds.
  // Deciding per value broke early in the track (a small ms position read as seconds, e.g. 205:45).
  const inMs = duration > 36000;
  window.trackClock = { duration, position, at: Date.now(), inMs, playing: data.PlayStat === "PLAY" };
  bar.classList.add("has-data");
  renderTrackClock(position);
}

// Draw position (in the track's unit) as m:ss and the bar; used by musicInfo and by the 1 s ticker.
function renderTrackClock(position) {
  const clock = window.trackClock;
  if (!clock) return;
  const toSeconds = value => (clock.inMs ? value / 1000 : value);
  const percent = Math.min(100, Math.max(0, (position / clock.duration) * 100));
  document.getElementById("track-progress-fill").style.width = `${percent}%`;
  document.getElementById("track-line-fill").style.width = `${percent}%`;
  document.getElementById("track-pos").textContent = formatTrackTime(toSeconds(position));
  document.getElementById("track-end").textContent = formatTrackTime(toSeconds(clock.duration));
}

// musicInfo arrives only every few seconds, so the clock moves on locally while the track plays.
setInterval(() => {
  const clock = window.trackClock;
  if (!clock || !clock.playing || !(clock.duration > 0)) return;
  if (typeof scrubLine !== "undefined" && scrubLine) return; // the finger is moving the bar
  const elapsed = Date.now() - clock.at;
  const position = Math.min(clock.duration, clock.position + (clock.inMs ? elapsed : elapsed / 1000));
  renderTrackClock(position);
}, 1000);

// Name of the app that plays the track (JCarTools getAppInfo, cached per package). Empty when unknown.
const appNameCache = new Map();
function appNameFor(packageName) {
  if (!packageName) return "";
  if (appNameCache.has(packageName)) return appNameCache.get(packageName);
  const info = parseJson(bridge.call("getAppInfo", TOKEN, packageName), null);
  const name = info && typeof info.name === "string" ? info.name.trim() : "";
  appNameCache.set(packageName, name);
  return name;
}

// Two sources under the track: the Yandex Music and Yandex Radio apps. A tap opens the app.
// The packages are the ones the head unit lists for these apps.
const SOURCE_APPS = [
  { label: "Музыка", packageName: "ru.yandex.music" },
  { label: "Радио", packageName: "ru.yandex.mobile.fmradio" }
];
window.launcherLabelTarget?.("sourceApps", SOURCE_APPS);

// The buttons sit above the prev / play / next row. A wrapper keeps the row's place in every player layout.
function bindSourceButtons() {
  const controls = document.querySelector(".player-controls");
  if (!controls || document.getElementById("source-switch")) return;
  const column = document.createElement("div");
  column.className = "source-controls";
  const row = document.createElement("div");
  row.id = "source-switch";
  row.className = "source-switch";
  SOURCE_APPS.forEach(source => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "source-button";
    button.textContent = source.label;
    button.addEventListener("click", () => launchApp(source.packageName, button));
    row.appendChild(button);
  });
  controls.parentNode.insertBefore(column, controls);
  column.appendChild(row);
  column.appendChild(controls);
}
bindSourceButtons();

function applySource(packageName) {
  const element = document.getElementById("track-source");
  if (!element) return;
  const name = appNameFor(packageName);
  element.textContent = name;
  element.hidden = !name;
}

function applyMusicInfo(raw) {
  const data = parseJson(raw, raw) || {};
  state.lastMusicRaw = raw;
  applyPlayStat(data);
  applyTrackProgress(data);
  document.getElementById("track-title").textContent = data.SongName || data.title || "Музыка не выбрана";
  const trackTitle = data.SongName || data.title || "";
  if (trackTitle !== likeTrackTitle) { likeTrackTitle = trackTitle; refreshLikeState(); }
  document.getElementById("track-artist").textContent = data.SongArtist || data.artist || "Исполнитель не указан";
  applySource(typeof data.packageName === "string" ? data.packageName : "");
  const art = document.getElementById("album-art");
  if (Object.prototype.hasOwnProperty.call(data, "SongAlbumPicture") ||
      Object.prototype.hasOwnProperty.call(data, "albumArt")) {
    const picture = musicArtworkUrl(data.SongAlbumPicture || data.albumArt);
    if (picture) {
      art.style.backgroundImage = `url("${picture}")`;
      art.classList.add("has-image");
    } else {
      art.style.backgroundImage = "";
      art.classList.remove("has-image");
    }
  }
  if (typeof noteTrackChange === "function") noteTrackChange(data.SongName || data.title || "", data.SongArtist || data.artist || "", data.SongAlbumPicture || data.albumArt);
}

// Tapping the cover moves the whole top row (clock, weather, player) down into the slot area;
// the cover grows and the row fades in. Tapping the player again, or changing page, puts the row back up.
function expandPlayer() {
  const row = document.querySelector(".hero-bottom");
  const stage = document.getElementById("player-stage");
  if (!row || !stage || state.playerExpanded) return;
  row.classList.add("in-stage");
  stage.replaceChildren(row);
  stage.hidden = false;
  document.getElementById("action-slots").hidden = true;
  document.getElementById("app-drawer").hidden = true;
  state.playerExpanded = true;
  // Only the clock, weather and the player stay on screen while the player is open.
  document.body.classList.add("player-expanded");
  readVolume();
  refreshLikeState();
  // A moment later: the cover starts from its small size and grows (CSS transition).
  setTimeout(() => document.querySelector(".player-widget").classList.add("expanded"), 30);
}

// animated=false is used when the page changes, so the slots appear at once.
function collapsePlayer(animated = true) {
  if (!state.playerExpanded || state.playerLeaving) return;
  const row = document.querySelector("#player-stage .hero-bottom");
  if (!row) return;
  document.querySelector(".player-widget").classList.remove("expanded");
  if (!animated) {
    finishCollapse();
    return;
  }
  state.playerLeaving = true;
  row.classList.add("leaving");
  setTimeout(finishCollapse, 230);
}

function finishCollapse() {
  const stage = document.getElementById("player-stage");
  const row = stage.querySelector(".hero-bottom");
  if (row) {
    row.classList.remove("in-stage", "leaving");
    document.getElementById("hero").appendChild(row);
  }
  stage.replaceChildren();
  stage.hidden = true;
  state.playerExpanded = false;
  state.playerLeaving = false;
  document.body.classList.remove("player-expanded");
  renderPage();
}

// Only the cover opens and closes the top row; the rest of the card does nothing on tap.
function bindPlayerTap() {
  // Как раньше: обложка раскрывает верхний ряд на месте, повторное нажатие возвращает его.
  document.querySelector(".album-art").addEventListener("click", () => (state.playerExpanded ? collapsePlayer() : expandPlayer()));
  // Tapping the empty dark area around the player closes it; the controls and the text do not.
}

// Круговое меню в режиме обложки: кнопка справа сверху, напротив значка ассистента. По нажатию раскрывает дугой
// четыре слота карточки приложений. Пункт нажимает свой слот, поэтому запуск и выбор приложения работают как в карточке.
// Долгое нажатие на пункт открывает то же меню «Заменить / Удалить», что и в карточке.
const RADIAL_RADIUS = 150;
const RADIAL_ANGLES = [90, 120, 150, 180]; // градусы от кнопки: 90 — вниз, 180 — влево
const RADIAL_HOLD_MS = 500;

function bindRadialMenu() {
  const button = document.createElement("button");
  button.type = "button";
  button.id = "radial-button";
  button.setAttribute("aria-label", "Приложения");
  button.setAttribute("aria-expanded", "false");
  button.title = "Приложения";
  button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/></svg>';
  const menu = document.createElement("div");
  menu.id = "radial-menu";
  document.body.append(button, menu);

  // Пункты строим заново при каждом открытии: в карточке может смениться приложение.
  const buildItems = () => {
    const slots = [...document.querySelectorAll("#hw-slot-apps .home-app")].slice(0, RADIAL_ANGLES.length);
    const r = button.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    // Дуга раскрывается внутрь экрана. Кнопка справа сверху — как раньше; при переносе дуга зеркалится.
    const mirrorX = cx > window.innerWidth / 2 ? 1 : -1;
    const mirrorY = cy < window.innerHeight / 2 ? 1 : -1;
    menu.replaceChildren(...slots.map((slot, i) => {
      const label = slot.getAttribute("aria-label") || "Приложение";
      const el = document.createElement("button");
      el.type = "button";
      el.className = "radial-item";
      el.title = label;
      el.setAttribute("aria-label", label);
      el.innerHTML = slot.querySelector(".home-app-icon").innerHTML;
      el.style.transitionDelay = `${i * 30}ms`;
      const a = (RADIAL_ANGLES[i] * Math.PI) / 180;
      el.style.left = `${cx}px`;
      el.style.top = `${cy}px`;
      el.style.setProperty("--dx", `${Math.round(RADIAL_RADIUS * Math.cos(a) * mirrorX)}px`);
      el.style.setProperty("--dy", `${Math.round(RADIAL_RADIUS * Math.sin(a) * mirrorY)}px`);
      // Долгое нажатие: меню открываем, пока пункт ещё стоит на дуге (от него берётся положение), и только потом закрываем круг.
      let timer = null;
      let held = false;
      let startX = 0;
      let startY = 0;
      const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
      el.addEventListener("pointerdown", event => {
        if (event.button !== 0) return;
        held = false;
        startX = event.clientX;
        startY = event.clientY;
        cancel();
        timer = setTimeout(() => {
          timer = null;
          held = true;
          if (window.homeApps) window.homeApps.openMenu(Number(slot.dataset.i), el);
          setRadial(false);
        }, RADIAL_HOLD_MS);
      });
      el.addEventListener("pointermove", event => {
        if (Math.abs(event.clientX - startX) > 12 || Math.abs(event.clientY - startY) > 12) cancel();
      });
      ["pointerup", "pointerleave", "pointercancel"].forEach(type => el.addEventListener(type, cancel));
      el.addEventListener("click", () => {
        if (held) { held = false; return; }
        setRadial(false);
        slot.click();
      });
      return el;
    }));
  };

  const setRadial = open => {
    if (open) {
      // Пункты появляются в центре кнопки и разъезжаются по дуге, поэтому сначала ставим их, потом открываем.
      buildItems();
      void menu.offsetWidth;
    }
    button.classList.toggle("open", open);
    button.setAttribute("aria-expanded", String(open));
    menu.classList.toggle("open", open);
  };
  button.addEventListener("click", () => setRadial(!button.classList.contains("open")));
  // Тап мимо кнопки и пунктов закрывает меню.
  document.addEventListener("pointerdown", event => {
    if (button.classList.contains("open") && !button.contains(event.target) && !menu.contains(event.target)) setRadial(false);
  });
  // Обложка закрылась тапом по обложке — меню тоже закрываем.
  new MutationObserver(() => {
    if (!document.body.classList.contains("player-expanded")) setRadial(false);
  }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
}

// Expanded player: track start / end time and a volume slider. The slider uses the media volume (setvol / getvol, 0..100 %)
// when the bridge provides them; otherwise it steps with the car's own Volume_Up / Volume_Down.
function formatTrackTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

let volumeShown = 50;
let volumeSentLevel = null;

function setVolumeView(value) {
  const level = Math.max(0, Math.min(100, Math.round(value)));
  volumeShown = level;
  document.getElementById("player-vol-fill").style.width = `${level}%`;
  document.getElementById("player-vol-thumb").style.left = `${level}%`;
  document.getElementById("player-vol-val").textContent = `${level}%`;
  document.getElementById("player-vol-line").setAttribute("aria-valuenow", String(level));
}

function readVolume() {
  if (!bridge.has("getvol")) return;
  const value = Number(bridge.call("getvol", TOKEN));
  if (!Number.isFinite(value)) return;
  volumeSentLevel = value;
  setVolumeView(value);
}

function sendVolume(target) {
  if (bridge.has("setvol")) {
    volumeSentLevel = target;
    bridge.call("setvol", TOKEN, target);
    return;
  }
  // Volume_Up / Volume_Down change the level by 1 % each (core_manifest). At most 30 presses per move; the rest follows on the next move.
  const from = volumeSentLevel ?? target;
  const steps = Math.round(target - from);
  const count = Math.min(Math.abs(steps), 30);
  const command = steps > 0 ? "Volume_Up" : "Volume_Down";
  for (let i = 0; i < count; i += 1) bridge.runEnum(command);
  volumeSentLevel = from + Math.sign(steps) * count;
}

function bindVolumeSlider() {
  const line = document.getElementById("player-vol-line");
  if (!line) return;
  let dragging = false;
  let lastSent = 0;
  const pick = event => {
    const rect = line.getBoundingClientRect();
    return Math.round(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * 100);
  };
  line.addEventListener("pointerdown", event => {
    if (!state.playerExpanded) return;
    dragging = true;
    line.setPointerCapture(event.pointerId);
    setVolumeView(pick(event));
    lastSent = Date.now();
    sendVolume(volumeShown);
  });
  line.addEventListener("pointermove", event => {
    if (!dragging) return;
    setVolumeView(pick(event));
    if (Date.now() - lastSent > 150) { lastSent = Date.now(); sendVolume(volumeShown); }
  });
  const finish = () => {
    if (!dragging) return;
    dragging = false;
    if (volumeShown !== volumeSentLevel) sendVolume(volumeShown);
  };
  line.addEventListener("pointerup", finish);
  line.addEventListener("pointercancel", finish);
}
bindVolumeSlider();

// Лайк текущего трека Яндекс Музыки через JCarTools: getMusicReaction читает трек и реакцию, setMusicLike ставит или снимает лайк.
// В API нет команды дизлайка, поэтому кнопка только для лайка. Метод setMusicLike возвращает true, когда команда отправлена;
// результат проверяем повторным чтением реакции.
const LIKE_ICON_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z"/></svg>';

function readTrackReaction() {
  const data = parseJson(bridge.call("getMusicReaction", TOKEN), null);
  if (!data || typeof data !== "object" || data.error) return null;
  return {
    trackId: typeof data.trackId === "string" && data.trackId ? data.trackId : null,
    liked: data.state === "liked"
  };
}

function renderLikeButton(liked) {
  const button = document.getElementById("track-like");
  if (!button) return;
  button.setAttribute("aria-pressed", liked ? "true" : "false");
  button.classList.toggle("is-on", liked);
}

function refreshLikeState() {
  const reaction = readTrackReaction();
  renderLikeButton(!!(reaction && reaction.liked));
}

// Ставит (like = true) или снимает (like = false) лайк текущего трека. Возвращает { ok, text } для тоста или чата.
async function setTrackLike(like) {
  if (!bridge.available() || !bridge.has("setMusicLike")) return { ok: false, text: "Команду можно выполнить только на магнитоле." };
  const before = readTrackReaction();
  if (!before) return { ok: false, text: "Яндекс Музыка не отвечает. Включите трек и попробуйте снова." };
  if (!before.trackId) return { ok: false, text: "Сейчас не играет трек Яндекс Музыки." };
  if (before.liked === like) return { ok: true, text: like ? "Трек уже в лайках." : "Лайка на этом треке нет." };
  const sent = bridge.call("setMusicLike", TOKEN, before.trackId, like) === true;
  if (!sent) return { ok: false, text: "Лайк не отправлен. Попробуйте ещё раз." };
  // Пауза перед повторным чтением: Яндекс Музыка обновляет реакцию не мгновенно.
  await new Promise(resolve => setTimeout(resolve, 800));
  const after = readTrackReaction();
  if (after) renderLikeButton(after.liked);
  if (after && after.liked === like) return { ok: true, text: like ? "Лайк поставлен." : "Лайк снят." };
  return { ok: false, text: "Команда отправлена, но Яндекс Музыка пока не подтвердила изменение." };
}
window.setTrackLike = setTrackLike;

// Кнопка лайка стоит справа от кнопки «следующий», перед скрытой кнопкой плейлиста. На главном экране её прячет CSS.
function bindLikeButton() {
  const controls = document.querySelector(".player-controls");
  if (!controls || document.getElementById("track-like")) return;
  const button = document.createElement("button");
  button.type = "button";
  button.id = "track-like";
  button.className = "track-like";
  button.setAttribute("aria-label", "Лайк трека");
  button.setAttribute("aria-pressed", "false");
  button.innerHTML = LIKE_ICON_SVG;
  button.addEventListener("click", async () => {
    const like = button.getAttribute("aria-pressed") !== "true";
    button.disabled = true;
    const result = await setTrackLike(like);
    button.disabled = false;
    if (!result.ok) showToast(result.text);
  });
  controls.insertBefore(button, document.getElementById("player-queue"));
}
bindLikeButton();
