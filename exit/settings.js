// Settings sheet with tabs: appearance, wallpapers, cards, about. Opened from the "Настройки" button next to the slots.
(function () {
  const BUILD = window.LAUNCHER_VERSION || (() => {
    const src = document.querySelector('script[src*="settings.js"]')?.getAttribute("src") || "";
    const match = src.match(/v=([\d.]+)/);
    return match ? match[1] : "—";
  })();
  const TABS = [
    { id: "look", title: "Внешний вид" },
    { id: "wallpapers", title: "Обои" },
    { id: "cards", title: "Карточки" },
    { id: "climate", title: "Климат" },
    { id: "screen", title: "Главный экран" },
    { id: "viz", title: "Визуализатор" },
    { id: "google", title: "Google" },
    { id: "assistant", title: "Ассистент" },
    { id: "about", title: "О программе" }
  ];
  const sheet = document.createElement("div");
  sheet.className = "set-sheet";
  sheet.hidden = true;
  sheet.innerHTML = `
    <div class="set-card" role="dialog" aria-modal="true" aria-label="Настройки">
      <div class="set-head"><h2>Настройки</h2><button type="button" class="set-close" aria-label="Закрыть">×</button></div>
      <div class="set-tabs">${TABS.map((tab, i) => `<button type="button" data-tab="${tab.id}"${i === 0 ? ' class="active"' : ""}>${tab.title}</button>`).join("")}</div>
      <div class="set-body"></div>
    </div>`;
  document.body.appendChild(sheet);
  const body = sheet.querySelector(".set-body");
  let tab = "look";
  // Затухание краёв прокрутки: край гаснет, только если сверху или снизу есть скрытое содержимое.
  function updateEdgeFades() {
    const up = body.scrollTop > 0;
    const down = body.scrollTop + body.clientHeight < body.scrollHeight - 1;
    if (up) body.setAttribute("data-above", ""); else body.removeAttribute("data-above");
    if (down) body.setAttribute("data-below", ""); else body.removeAttribute("data-below");
  }
  body.addEventListener("scroll", updateEdgeFades, { passive: true });
  new MutationObserver(updateEdgeFades).observe(body, { childList: true, subtree: true });
  if (typeof ResizeObserver === "function") new ResizeObserver(updateEdgeFades).observe(body);

  function themeChoice() {
    try { return localStorage.getItem("generic_launcher_theme_manual_v1") || "auto"; } catch (e) { return "auto"; }
  }

  function render() {
    sheet.querySelectorAll(".set-tabs button").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
    if (tab === "look") renderLook();
    if (tab === "wallpapers") renderWallpapers();
    if (tab === "cards") renderCards();
    if (tab === "climate") renderClimate();
    if (tab === "screen") renderScreen();
    if (tab === "viz") renderViz();
    if (tab === "google") renderGoogle();
    if (tab === "assistant") renderAssistant();
    if (tab === "about") renderAbout();
  }

  // Card style (solid or glass) and accent colour: stored per viewer, applied on load and on change.
  const CARD_STYLE_KEY = "generic_launcher_card_style_v1";
  const ACCENT_KEY = "generic_launcher_accent_v1";
  const ACCENTS = [["default", "#6fc3fa", "Голубой"], ["green", "#7bd88f", "Зелёный"], ["amber", "#ffb454", "Янтарный"], ["pink", "#ff6b8b", "Розовый"], ["violet", "#b39ddb", "Сиреневый"], ["red", "#ff5c5c", "Красный"], ["orange", "#ff8a3d", "Оранжевый"], ["teal", "#2fc4b2", "Бирюзовый"], ["indigo", "#5b7cfa", "Синий"], ["contrast", "", "Контраст"]];
  window.launcherLabelTarget?.("accents", ACCENTS);
  function cardStyleMode() { try { return localStorage.getItem(CARD_STYLE_KEY) || "solid"; } catch (e) { return "solid"; } }
  function accentMode() { try { return localStorage.getItem(ACCENT_KEY) || "default"; } catch (e) { return "default"; } }
  // Обложка: часы, погода и плеер скрыты, на экране только ассистент и приложения. По умолчанию скрыты, в настройках можно показать.
  const COVER_BARE_KEY = "generic_launcher_cover_bare_v1";
  function coverBare() { try { return localStorage.getItem(COVER_BARE_KEY) !== "off"; } catch (e) { return true; } }
  function applyCoverBare() {
    document.body.classList.toggle("cover-bare", coverBare());
  }
  function initCoverBare() { applyCoverBare(); }
  // Долгое нажатие на фон обложки тоже переключает часы, погоду и плеер. Нажатия по виджетам, кнопкам и альбому не считаются.
  const COVER_HOLD_MS = 600;
  const COVER_HOLD_SKIP = "button, a, input, select, textarea, [role='button'], #album-art, .hero-clock, #weather-widget, .player-widget, #open-assistant, #assistant-cover, #assistant-goo, #assistant-badge, #radial-button, #radial-menu, #toast";
  let coverHoldTimer = null, coverHoldX = 0, coverHoldY = 0, coverHoldFired = false;
  function clearCoverHold() { clearTimeout(coverHoldTimer); coverHoldTimer = null; }
  document.addEventListener("pointerdown", event => {
    clearCoverHold();
    coverHoldFired = false;
    if (event.button !== 0 || !document.body.classList.contains("player-expanded") || document.body.classList.contains("cover-edit")) return;
    const t = event.target;
    if (t instanceof Element && t.closest(COVER_HOLD_SKIP)) return;
    coverHoldX = event.clientX; coverHoldY = event.clientY;
    coverHoldTimer = setTimeout(() => {
      coverHoldTimer = null;
      coverHoldFired = true;
      try { localStorage.setItem(COVER_BARE_KEY, coverBare() ? "off" : "on"); } catch (e) { /* keep going */ }
      applyCoverBare();
    }, COVER_HOLD_MS);
  }, true);
  document.addEventListener("pointermove", event => {
    if (coverHoldTimer && Math.hypot(event.clientX - coverHoldX, event.clientY - coverHoldY) > 10) clearCoverHold();
  }, true);
  ["pointerup", "pointercancel"].forEach(type => document.addEventListener(type, clearCoverHold, true));
  // После сработавшего долгого нажатия отпускание не должно быть тапом.
  document.addEventListener("click", event => {
    if (!coverHoldFired) return;
    coverHoldFired = false;
    event.stopPropagation();
    event.preventDefault();
  }, true);
  // Значки на обложке можно перетащить. Долгое нажатие на значок включает режим правки, тап по фону выходит из него.
  const COVER_POS_KEY = "generic_launcher_cover_pos_v1";
  const COVER_ICON_PX = 64;
  const COVER_EDIT_MS = 700;
  function coverPositions() { try { return JSON.parse(localStorage.getItem(COVER_POS_KEY)) || {}; } catch (e) { return {}; } }
  function saveCoverPosition(name, pos) {
    const all = coverPositions();
    all[name] = pos;
    try { localStorage.setItem(COVER_POS_KEY, JSON.stringify(all)); } catch (e) { /* keep going */ }
  }
  function clampCover(x, y) {
    return {
      x: Math.round(Math.min(Math.max(8, x), window.innerWidth - COVER_ICON_PX - 8)),
      y: Math.round(Math.min(Math.max(8, y), window.innerHeight - COVER_ICON_PX - 8)),
    };
  }
  // Облачко ассистента раскрывается внутрь экрана: правее середины значок закрепляется правым краем.
  function placeAssistant(x, y) {
    const wrap = document.getElementById("assistant-cover");
    if (!wrap) return;
    const pillLeft = x + COVER_ICON_PX / 2 > window.innerWidth / 2;
    wrap.classList.toggle("pill-left", pillLeft);
    wrap.style.top = y + "px";
    wrap.style.left = pillLeft ? "auto" : x + "px";
    wrap.style.right = pillLeft ? (window.innerWidth - x - COVER_ICON_PX) + "px" : "auto";
  }
  function placeApps(x, y) {
    const btn = document.getElementById("radial-button");
    if (!btn) return;
    btn.style.left = x + "px";
    btn.style.top = y + "px";
    btn.style.right = "auto";
  }
  // Без сохранённого места значки остаются на своих местах из CSS.
  function applyCoverPositions() {
    const wrap = document.getElementById("assistant-cover");
    const btn = document.getElementById("radial-button");
    if (wrap) { wrap.classList.remove("pill-left"); wrap.style.left = ""; wrap.style.right = ""; wrap.style.top = ""; }
    if (btn) { btn.style.left = ""; btn.style.right = ""; btn.style.top = ""; }
    if (!document.body.classList.contains("player-expanded")) return;
    const saved = coverPositions();
    if (saved.assistant) { const p = clampCover(saved.assistant.x, saved.assistant.y); placeAssistant(p.x, p.y); }
    if (saved.apps) { const p = clampCover(saved.apps.x, saved.apps.y); placeApps(p.x, p.y); }
  }
  let coverDrag = null;        // { name, el, offX, offY, last }
  let coverEditTimer = null;
  let coverEditStart = null;
  let coverEditIcon = null;
  let coverSwallow = false;    // click после жеста по значку или выхода из режима правки гасим
  function setCoverEdit(on) {
    if (on === document.body.classList.contains("cover-edit")) return;
    document.body.classList.toggle("cover-edit", on);
    if (on && typeof showToast === "function") showToast("Перетащите значок. Тап по фону — готово.", 2600);
  }
  function startCoverDrag(icon, x, y) {
    const name = icon.id === "open-assistant" ? "assistant" : "apps";
    const el = name === "assistant" ? document.getElementById("assistant-cover") : document.getElementById("radial-button");
    if (!el) return;
    const r = icon.getBoundingClientRect();
    coverDrag = { name, el, offX: x - r.left, offY: y - r.top, sx: x, sy: y, last: null, moved: false };
  }
  document.addEventListener("pointerdown", event => {
    coverSwallow = false;
    if (event.button !== 0 || !document.body.classList.contains("player-expanded")) return;
    const icon = event.target instanceof Element ? event.target.closest("#open-assistant, #radial-button") : null;
    if (document.body.classList.contains("cover-edit")) {
      if (icon) { startCoverDrag(icon, event.clientX, event.clientY); return; }
      setCoverEdit(false);
      coverSwallow = true;
      return;
    }
    if (!icon) return;
    coverEditStart = { x: event.clientX, y: event.clientY };
    coverEditIcon = icon;
    clearTimeout(coverEditTimer);
    coverEditTimer = setTimeout(() => {
      coverEditTimer = null;
      coverSwallow = true;
      setCoverEdit(true);
      // Палец ещё на значке: перетаскивание начинается сразу после входа в режим правки.
      if (coverEditIcon && coverEditStart) startCoverDrag(coverEditIcon, coverEditStart.x, coverEditStart.y);
    }, COVER_EDIT_MS);
  }, true);
  document.addEventListener("pointermove", event => {
    if (coverEditTimer && coverEditStart && Math.hypot(event.clientX - coverEditStart.x, event.clientY - coverEditStart.y) > 10) {
      clearTimeout(coverEditTimer);
      coverEditTimer = null;
    }
    if (!coverDrag) return;
    if (!coverDrag.moved && Math.hypot(event.clientX - coverDrag.sx, event.clientY - coverDrag.sy) < 6) return;
    coverDrag.moved = true;
    const p = clampCover(event.clientX - coverDrag.offX, event.clientY - coverDrag.offY);
    if (coverDrag.name === "assistant") placeAssistant(p.x, p.y); else placeApps(p.x, p.y);
    coverDrag.last = p;
  }, true);
  function endCoverPointer() {
    clearTimeout(coverEditTimer);
    coverEditTimer = null;
    if (!coverDrag) return;
    if (coverDrag.moved && coverDrag.last) saveCoverPosition(coverDrag.name, coverDrag.last);
    coverDrag = null;
    coverSwallow = true;
  }
  document.addEventListener("pointerup", endCoverPointer, true);
  document.addEventListener("pointercancel", endCoverPointer, true);
  document.addEventListener("click", event => {
    if (!coverSwallow) return;
    coverSwallow = false;
    event.stopPropagation();
    event.preventDefault();
  }, true);
  let coverWasExpanded = null;
  new MutationObserver(() => {
    const now = document.body.classList.contains("player-expanded");
    if (now === coverWasExpanded) return;
    coverWasExpanded = now;
    if (!now) document.body.classList.remove("cover-edit");
    applyCoverPositions();
  }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("resize", applyCoverPositions);
  applyCoverPositions();
  function applyLook() {
    document.documentElement.dataset.style = cardStyleMode();
    const accent = ACCENTS.find(item => item[0] === accentMode());
    document.documentElement.dataset.accent = accent ? accent[0] : "default";
    if (accent && accent[0] !== "default" && accent[1]) document.documentElement.style.setProperty("--accent", accent[1]);
    else document.documentElement.style.removeProperty("--accent");
  }
  applyLook();
  if (document.body) initCoverBare(); else document.addEventListener("DOMContentLoaded", initCoverBare);

  function renderLook() {
    const current = themeChoice();
    const options = [["auto", "Как в машине"], ["light", "Светлая"], ["dark", "Тёмная"]];
    body.innerHTML = `
      <div class="set-block">
        <h4 class="set-block-title">Тема</h4>
        <p class="set-block-note">Тема по умолчанию берётся из машины. Выберите вручную, если машина присылает не то.</p>
        <div class="set-line stack"><div class="set-subtabs">${options.map(([v, t]) => `<button type="button" data-theme="${v}" class="${current === v ? "active" : ""}" aria-pressed="${current === v}">${t}</button>`).join("")}</div></div>
      </div>
      <div class="set-block">
        <h4 class="set-block-title">Карточки и цвет</h4>
        <div class="set-line"><span class="set-line-text"><span class="set-line-name">Оформление</span><small>Плотные или матовые</small></span><span class="set-row">${[["solid", "Плотные"], ["glass", "Матовое"]].map(([v, t]) => `<button type="button" data-cardstyle="${v}" class="${cardStyleMode() === v ? "on" : ""}">${t}</button>`).join("")}</span></div>
        <div class="set-line"><span class="set-line-text"><span class="set-line-name">Акцентный цвет</span><small>Кнопки и подсветка</small></span><span class="set-row">${ACCENTS.map(([v, c, t]) => `<button type="button" data-accent="${v}" class="accent-dot${accentMode() === v ? " on" : ""}"${c ? ` style="background:${c} !important"` : ""} aria-label="${t}" title="${t}"></button>`).join("")}</span></div>
      </div>`;
    body.insertAdjacentHTML("beforeend", '<div class="set-row set-actions"><button type="button" data-look-reset>Сбросить</button><button type="button" class="primary" data-look-done>Готово</button></div>');
    body.querySelector("[data-look-reset]").addEventListener("click", () => confirmAction({
      title: "Сбросить оформление?",
      text: "Тема, стиль карточек и акцентный цвет вернутся к значениям по умолчанию.",
      label: "Сбросить",
      action: () => {
        try {
          localStorage.removeItem("generic_launcher_theme_manual_v1");
          localStorage.removeItem(CARD_STYLE_KEY);
          localStorage.removeItem(ACCENT_KEY);
        } catch (e) { /* keep going */ }
        applyLook();
        if (window.reapplyTheme) window.reapplyTheme();
        render();
      }
    }));
    body.querySelector("[data-look-done]").addEventListener("click", () => { sheet.hidden = true; });
    body.querySelectorAll("[data-cardstyle]").forEach(button => button.addEventListener("click", () => {
      try { localStorage.setItem(CARD_STYLE_KEY, button.dataset.cardstyle); } catch (e) { /* keep going */ }
      applyLook();
      render();
    }));
    body.querySelectorAll("[data-accent]").forEach(button => button.addEventListener("click", () => {
      try { localStorage.setItem(ACCENT_KEY, button.dataset.accent); } catch (e) { /* keep going */ }
      applyLook();
      render();
    }));
    body.querySelectorAll("[data-theme]").forEach(button => button.addEventListener("click", () => {
      const mode = button.dataset.theme;
      try {
        if (mode === "auto") localStorage.removeItem("generic_launcher_theme_manual_v1");
        else localStorage.setItem("generic_launcher_theme_manual_v1", mode);
      } catch (e) { /* keep going */ }
      if (window.reapplyTheme) window.reapplyTheme();
      render();
    }));
  }

  function renderWallpapers() {
    const favorites = loadWallpaperFavorites();
    const items = favorites.length
      ? favorites.map((url, i) => `<div class="set-fav"><span>Обои ${i + 1}</span><button type="button" data-remove="${i}">Удалить</button></div>`).join("")
      : `<p class="set-block-note">Избранного пока нет. Долгое нажатие на пустом месте главного экрана сохраняет текущие обои.</p>`;
    const favCards = favorites.map((url, i) => `<div class="look-card fav-card"><span class="look-prev"><img src="${escapeHtml(url)}" alt=""></span><span class="look-name">Обои ${i + 1}</span><button type="button" class="fav-remove" data-remove="${i}">Удалить</button></div>`).join("");
    const source = wallpaperSource();
    const servers = enabledServerIds();
    const wallNames = wallpaperNames();
    if (!remoteNames) loadNames().then(ok => { if (ok) render(); });
    const ownKinds = [["local", wallNames.sets.local], ["newyear", wallNames.sets.newyear], ["dark", wallNames.sets.dark]];
    const isOwn = ownKinds.some(([v]) => v === source);
    let details = "";
    if (source === "online") {
      if (!remoteServers) loadServerList().then(ok => { if (ok) render(); });
      details = `
        <div class="set-line stack"><span class="set-line-text"><span class="set-line-name">Серверы</span><small>Используются по очереди. Выключенные не запрашиваются</small></span><div class="set-row">${serverList().length ? serverList().map(server => `<button type="button" data-server="${server.id}" class="${servers.includes(server.id) ? "on" : ""}">${server.name}</button>`).join("") : '<small>Список не загрузился: нужна связь с GitHub</small>'}</div></div>
        <div class="set-line stack"><span class="set-line-text"><span class="set-line-name">Свой сервер</span><small>Адрес картинки, где {w} и {h} заменяются размером экрана. Пусто — не использовать</small></span><div class="set-row set-custom"><input type="url" id="wall-custom" aria-label="Свой сервер картинок" placeholder="https://..." value="${escapeHtml(customServerUrl())}"><button type="button" data-act="custom-save">Сохранить</button></div></div>`;
    } else if (source === "local") {
      const pickedNow = localPickIndex();
      details = localOpen
        ? `<div class="set-line stack"><span class="set-line-text"><span class="set-line-name">Встроенные картинки</span><small>Нажмите картинку, чтобы поставить её на главный экран. Всего: ${LOCAL_WALLPAPERS.length}</small></span><div class="local-grid">${LOCAL_WALLPAPERS.map((url, i) => `<button type="button" data-pick="${i}" class="local-cell${i === (pickedNow >= 0 ? pickedNow : 0) ? " on" : ""}"><img src="${escapeHtml(url)}" alt=""></button>`).join("")}</div><div class="set-row local-close-row"><button type="button" class="local-close" data-local-close aria-label="Закрыть">×</button></div></div>`
        : `<p class="set-block-note">Нажмите на «${escapeHtml(wallNames.sets.local)}» ещё раз, чтобы увидеть все встроенные обои (${LOCAL_WALLPAPERS.length}).</p>`;
    } else if (WALLPAPER_PACKS[source]) {
      const items = packCached(source);
      const pickedPack = packPickIndex(source, items.length);
      if (!items.length) loadPackList(source).then(list => { if (list.length) render(); });
      details = items.length
        ? `<div class="set-line stack"><span class="set-line-text"><span class="set-line-name">${escapeHtml(ownKinds.find(item => item[0] === source)[1])}</span><small>Картинки с сервера, отдельно от встроенных. Всего: ${items.length}</small></span><div class="local-grid">${items.map((item, i) => `<button type="button" data-pack="${source}" data-pack-index="${i}" class="local-cell${i === (pickedPack >= 0 ? pickedPack : 0) ? " on" : ""}"><img src="${escapeHtml(packUrl(source, item))}" alt=""></button>`).join("")}</div></div>`
        : `<p class="set-block-note">В наборе «${escapeHtml(wallNames.sets[source])}» пока нет обоев. Список загрузится с сервера, когда появится связь.</p>`;
    }
    body.innerHTML = `
      <div class="set-block">
        <h4 class="set-block-title">Фон</h4>
        <div class="set-line stack"><div class="set-subtabs">${[["online", "Из сети"], ["own", wallNames.own]].map(([v, t]) => `<button type="button" data-source="${v}" class="${(v === "own" ? isOwn : source === v) ? "active" : ""}" aria-pressed="${v === "own" ? isOwn : source === v}">${t}</button>`).join("")}</div>${isOwn ? `<div class="set-subtabs">${ownKinds.map(([v, t]) => `<button type="button" data-source="${v}" class="${source === v ? "active" : ""}" aria-pressed="${source === v}">${t}</button>`).join("")}</div>` : ""}</div>
        ${details}
      </div>
      <div class="set-block">
        <h4 class="set-block-title">Избранное</h4>
        <div class="set-line"><span class="set-line-text"><span class="set-line-name">Обои на экране</span><small>Новые — случайные из выбранного источника</small></span><span class="set-row"><button type="button" data-act="new">Новые обои</button><button type="button" data-act="save">Сохранить текущие</button></span></div>
        ${favorites.length ? `<div class="fav-grid">${favCards}</div>` : items}
        ${favorites.length ? `<div class="set-row set-actions"><button type="button" data-act="clear">Очистить избранное</button></div>` : ""}
      </div>`;
    body.querySelector('[data-act="new"]').addEventListener("click", () => { setHeroWallpaper(true); });
    body.querySelector('[data-act="save"]').addEventListener("click", () => {
      const url = currentWallpaperUrl();
      if (!url) { showToast(noticeText("wallpapers_not_loaded", "Обои ещё не загружены")); return; }
      const list = loadWallpaperFavorites().filter(item => item !== url);
      list.unshift(url);
      saveWallpaperFavorites(list.slice(0, WALLPAPER_FAVORITES_MAX));
      render();
    });
    body.querySelectorAll("[data-remove]").forEach(button => button.addEventListener("click", () => confirmAction({
      title: `Удалить «Обои ${Number(button.dataset.remove) + 1}» из избранного?`,
      text: "Обои пропадут из избранного.",
      label: "Удалить",
      action: () => {
        const list = loadWallpaperFavorites();
        list.splice(Number(button.dataset.remove), 1);
        saveWallpaperFavorites(list);
        render();
      }
    })));
    body.querySelectorAll("[data-source]").forEach(button => button.addEventListener("click", () => {
      const value = button.dataset.source;
      if (value === "own" && isOwn) return;
      if (value === "local" && source === "local") {
        localOpen = !localOpen;
        render();
        return;
      }
      localOpen = false;
      const next = value === "own" ? savedOwnKind() : value;
      if (ownKinds.some(([kind]) => kind === next)) {
        try { localStorage.setItem(OWN_KIND_KEY, next); } catch (error) { /* keep going */ }
      }
      try { localStorage.setItem(WALLPAPER_SOURCE_KEY, next); } catch (error) { /* keep going */ }
      setHeroWallpaper(true);
      render();
    }));
    const localClose = body.querySelector("[data-local-close]");
    if (localClose) localClose.addEventListener("click", () => { localOpen = false; render(); });
    body.querySelectorAll("[data-pick]").forEach(button => button.addEventListener("click", () => {
      try { localStorage.setItem(LOCAL_PICK_KEY, button.dataset.pick); } catch (error) { /* keep going */ }
      setHeroWallpaper(false);
      render();
    }));
    body.querySelectorAll("[data-pack-index]").forEach(button => button.addEventListener("click", () => {
      try { localStorage.setItem(WALLPAPER_PACKS[button.dataset.pack].pickKey, button.dataset.packIndex); } catch (error) { /* keep going */ }
      setHeroWallpaper(false);
      render();
    }));
    body.querySelectorAll("[data-server]").forEach(button => button.addEventListener("click", () => {
      const id = button.dataset.server;
      const current = enabledServerIds();
      const next = current.includes(id) ? current.filter(item => item !== id) : [...current, id];
      if (!next.length) { showToast(noticeText("server_needed", "Включите хотя бы один сервер")); return; }
      try { localStorage.setItem(WALLPAPER_SERVERS_KEY, JSON.stringify(next)); } catch (error) { /* keep going */ }
      render();
    }));
    const customSave = body.querySelector('[data-act="custom-save"]');
    if (customSave) customSave.addEventListener("click", () => {
      const value = body.querySelector("#wall-custom").value.trim();
      if (value && !/^https?:\/\//i.test(value)) { showToast(noticeText("server_url_http", "Адрес должен начинаться с http:// или https://"), 4000); return; }
      try { localStorage.setItem(WALLPAPER_CUSTOM_KEY, value); } catch (error) { /* keep going */ }
      showToast(value ? noticeText("own_server_saved", "Свой сервер сохранён") : noticeText("own_server_removed", "Свой сервер убран"));
      setHeroWallpaper(true);
      render();
    });
    const clear = body.querySelector('[data-act="clear"]');
    if (clear) clear.addEventListener("click", () => { saveWallpaperFavorites([]); render(); });
  }

  // «Встроенные»: сетка всех картинок открывается вторым нажатием на эту вкладку.
  let localOpen = false;
  const OWN_KIND_KEY = "generic_launcher_wallpaper_own_kind_v1";
  // Вкладка «Свои» помнит, какой набор был открыт последним: «Встроенные», «Новый год» или «Тёмные».
  function savedOwnKind() {
    try {
      const value = localStorage.getItem(OWN_KIND_KEY);
      return ["local", "newyear", "dark"].includes(value) ? value : "local";
    } catch (error) { return "local"; }
  }
  // Small pictures for the widgets in the Cards tab: the same glyph each widget shows on the home screen.
  const SVG_OPEN = '<svg viewBox="0 0 24 24" aria-hidden="true">';
  const CARD_ICONS = {
    state: SVG_OPEN + '<path d="M3 13l2-5a2 2 0 0 1 2-1h10a2 2 0 0 1 2 1l2 5v4h-2v-2H5v2H3z"/><circle cx="7.5" cy="15" r="1"/><circle cx="16.5" cy="15" r="1"/></svg>',
    nav: SVG_OPEN + '<path d="M12 3l7 17-7-4-7 4z"/></svg>',
    compass: SVG_OPEN + '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/></svg>',
    clock: SVG_OPEN + '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    weather: SVG_OPEN + '<path d="M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11.5 1.5A3 3 0 0 0 7 18z"/></svg>'
  };
  function renderCards() {
    const names = window.hwCardNames || {};
    const cardHidden = id => !!(window.hwIsHidden && window.hwIsHidden(id));
    const tileOn = key => !!(window.hwTileEnabled && window.hwTileEnabled(key));
    body.innerHTML = `
      <div class="set-block">
        <h4 class="set-block-title">Виджеты главного экрана</h4>
        <div class="set-grid">${Object.keys(names).map((id, i) => `<div class="set-tile"><span class="set-thumb has-icon t${i % 3}">${CARD_ICONS[id] || ""}</span><span class="set-tile-copy"><strong>${names[id]}</strong><small>${cardHidden(id) ? "Скрыта, вернётся на своё место" : "Показана"}</small></span><button type="button" class="toggle${cardHidden(id) ? "" : " on"}" data-card="${id}" aria-label="${names[id]}"></button></div>`).join("")}</div>
      </div>
      <div class="set-block">
        <h4 class="set-block-title">Плитки состояния автомобиля</h4>
        <div class="set-grid">${(window.hwTileDefs ? window.hwTileDefs() : []).map(t => `<div class="set-tile"><span class="set-tile-copy"><strong>${t.title}</strong><small>${tileOn(t.key) ? "Показана" : "Скрыта"}</small></span><button type="button" class="toggle${tileOn(t.key) ? " on" : ""}" data-tile="${t.key}" aria-label="${t.title}"></button></div>`).join("")}</div>
      </div>
      <div class="set-row set-actions"><button type="button" data-act="layout">Сбросить раскладку карточек</button></div>
      <p class="set-note">Скрытая карточка запоминает своё место и вернётся на него.</p>`;
    body.querySelectorAll("[data-card]").forEach(button => button.addEventListener("click", () => {
      window.hwToggleCard(button.dataset.card);
      render();
    }));
    body.querySelectorAll("[data-tile]").forEach(button => button.addEventListener("click", () => {
      window.hwToggleTile(button.dataset.tile);
      render();
    }));
    body.querySelector('[data-act="layout"]').addEventListener("click", () => confirmAction({
      title: "Сбросить раскладку карточек?",
      text: "Карточки вернутся на свои места.",
      label: "Сбросить",
      action: () => { window.hwResetLayout(); render(); }
    }));
  }

  // Климат по погоде (модуль climate-rules.js): температура, сиденья, уровень, обогревы и вентилятор отдельно для холода и тепла.
  const CLIMATE_LIMITS = { "cold:temp": [-30, 10], "warm:temp": [15, 40], "cold:fan": [0, 10], "warm:fan": [0, 10], "cold:driverTemp": [16, 30], "cold:passengerTemp": [16, 30] };
  const TEMP_SCALE = ["LO", ...Array.from({ length: 29 }, (_, i) => 16 + i * 0.5), "HI"];
  const tempLabel = v => (v == null ? "—" : v === "LO" || v === "HI" ? v : v + " °C");
  const CLIMATE_SEATS = ["Водитель", "Пассажир", "Сзади слева", "Сзади справа"];
  window.launcherLabelTarget?.("climateSeats", CLIMATE_SEATS);
  function renderClimate() {
    if (!window.climateRulesGet) {
      body.innerHTML = '<div class="set-block"><p class="set-note">Модуль климата недоступен.</p></div>';
      return;
    }
    const cfg = window.climateRulesGet();
    const step = (group, field, text) => `<span class="scr-step"><button type="button" data-cl="step:${group}:${field}:-1">−</button><b>${text}</b><button type="button" data-cl="step:${group}:${field}:1">+</button></span>`;
    const temp = (group, off) => `<div class="set-line"><span class="set-line-text"><span class="set-line-name">Включать при</span><small>Выключится при ${off} °C</small></span>${step(group, "temp", cfg[group].temp + " °C")}</div>`;
    const fan = group => `<div class="set-line"><span class="set-line-text"><span class="set-line-name">Вентилятор</span><small>Скорость 1–10, 0 — не менять</small></span>${step(group, "fan", cfg[group].fan > 0 ? String(cfg[group].fan) : "не менять")}</div>`;
    const tempSet = (group, field, name) => `<div class="set-line"><span class="set-line-text"><span class="set-line-name">${name}</span><small>${cfg[group][field] == null ? "Не менять, пока не задано" : "Задано"}</small></span><span class="scr-step"><button type="button" data-cl="tstep:${group}:${field}:-0.5">−</button><b>${tempLabel(cfg[group][field])}</b><button type="button" data-cl="tstep:${group}:${field}:0.5">+</button></span></div>`;
    const air = group => `<div class="set-line stack"><span class="set-line-text"><span class="set-line-name">Обдув</span><small>Можно несколько; ничего не выбрано — не менять${window.climateRulesAirReady && window.climateRulesAirReady() ? "" : ". Пока не применяется: номера уточняются"}</small></span><span class="scr-seg">${[["face", "Лицо"], ["feet", "Ноги"], ["windshield", "Стекло"]].map(([mode, label]) => `<button type="button" data-cl="air:${group}:${mode}" class="${cfg[group].air.includes(mode) ? "on" : ""}">${label}</button>`).join("")}</span></div>`;
    const seats = group => `<div class="set-line stack"><span class="set-line-text"><span class="set-line-name">Сиденья</span></span><span class="scr-seg">${CLIMATE_SEATS.map((name, i) => `<button type="button" data-cl="seat:${group}:${i}" class="${cfg[group].seats[i] ? "on" : ""}">${name}</button>`).join("")}</span></div>`;
    const levels = group => `<div class="set-line"><span class="set-line-text"><span class="set-line-name">Уровень</span></span><span class="scr-seg">${[1, 2, 3].map(n => `<button type="button" data-cl="level:${group}:${n}" class="${cfg[group].level === n ? "on" : ""}">${n}</button>`).join("")}</span></div>`;
    body.innerHTML = `
      <div class="set-block">
        <h4 class="set-block-title">Подогрев и вентиляция по погоде</h4>
        <div class="set-line"><span class="set-line-text"><span class="set-line-name">Включено</span><small>Только при работающем двигателе. Проверка каждые 30 секунд</small></span><span class="set-row"><button type="button" class="toggle${cfg.enabled ? " on" : ""}" data-cl="enable" aria-label="Подогрев и вентиляция по погоде"></button></span></div>
      </div>
      <div class="set-block">
        <h4 class="set-block-title">Холодно</h4>
        ${temp("cold", cfg.cold.temp + 3)}
        ${tempSet("cold", "driverTemp", "Температура водителя")}
        ${tempSet("cold", "passengerTemp", "Температура пассажира")}
        ${seats("cold")}
        ${levels("cold")}
        <div class="set-line stack"><span class="set-line-text"><span class="set-line-name">Обогревы</span></span><span class="scr-seg"><button type="button" data-cl="flag:cold:wheel" class="${cfg.cold.wheel ? "on" : ""}">Руль</button><button type="button" data-cl="flag:cold:windshield" class="${cfg.cold.windshield ? "on" : ""}">Лобовое</button><button type="button" data-cl="flag:cold:rear" class="${cfg.cold.rear ? "on" : ""}">Заднее</button></span></div>
        ${air("cold")}
        ${fan("cold")}
      </div>
      <div class="set-block">
        <h4 class="set-block-title">Тепло</h4>
        ${temp("warm", cfg.warm.temp - 3)}
        ${seats("warm")}
        ${levels("warm")}
        ${fan("warm")}
      </div>
      <p class="set-note">Вентилятор после выхода из диапазона остаётся на выбранной скорости.</p>`;
    body.querySelectorAll("[data-cl]").forEach(button => button.addEventListener("click", () => {
      const parts = button.dataset.cl.split(":");
      const [action, group] = parts;
      if (action === "enable") window.climateRulesUpdate({ enabled: !cfg.enabled });
      if (action === "step") {
        const field = parts[2];
        const [min, max] = CLIMATE_LIMITS[group + ":" + field];
        window.climateRulesUpdate({ [group]: { [field]: Math.min(max, Math.max(min, cfg[group][field] + Number(parts[3]))) } });
      }
      if (action === "level") window.climateRulesUpdate({ [group]: { level: Number(parts[2]) } });
      if (action === "seat") {
        const index = Number(parts[2]);
        window.climateRulesUpdate({ [group]: { seats: cfg[group].seats.map((on, i) => (i === index ? !on : on)) } });
      }
      if (action === "flag") window.climateRulesUpdate({ cold: { [parts[2]]: !cfg.cold[parts[2]] } });
      if (action === "tstep") {
        const field = parts[2];
        let index = TEMP_SCALE.indexOf(cfg[group][field] == null ? 21 : cfg[group][field]);
        if (index < 0) index = TEMP_SCALE.indexOf(21);
        const next = Math.min(TEMP_SCALE.length - 1, Math.max(0, index + (Number(parts[3]) > 0 ? 1 : -1)));
        window.climateRulesUpdate({ [group]: { [field]: TEMP_SCALE[next] } });
      }
      if (action === "air") {
        const list = cfg[group].air;
        window.climateRulesUpdate({ [group]: { air: list.includes(parts[2]) ? list.filter(mode => mode !== parts[2]) : [...list, parts[2]] } });
      }
      render();
    }));
  }

  // Compares dotted versions ("1.2.10" > "1.2.9"): negative when a is older, positive when newer, 0 when equal.
  function compareLauncherVersions(a, b) {
    const left = String(a || "").split(".").map(part => parseInt(part, 10) || 0);
    const right = String(b || "").split(".").map(part => parseInt(part, 10) || 0);
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      const diff = (left[i] || 0) - (right[i] || 0);
      if (diff) return diff;
    }
    return 0;
  }

  // First press: look for a newer version. Second press (the button then says the version): download it and restart.
  async function checkUpdateClicked(event) {
    const button = event.currentTarget;
    const status = body.querySelector("#update-status");
    button.disabled = true;
    try {
      if (pendingUpdate) {
        status.textContent = "Скачиваю " + pendingUpdate.version + "…";
        const bundle = await downloadUpdate(pendingUpdate);
        status.textContent = "Скачано " + bundle.version + ". Перезапуск…";
        setTimeout(() => location.reload(), 600);
        return;
      }
      status.textContent = "Проверяю…";
      const info = await checkForUpdate();
      if (compareLauncherVersions(info.version, BUILD) > 0) {
        pendingUpdate = info;
        button.textContent = "Обновить до " + info.version;
        status.textContent = "Есть новая версия " + info.version + ". Нажмите кнопку, чтобы скачать.";
      } else {
        status.textContent = "Установлена последняя версия " + BUILD + ".";
      }
    } catch (error) {
      status.textContent = "Не получилось: " + error.message;
    } finally {
      button.disabled = false;
    }
  }


  // Calibration: lines on the player frame and its cover art, with the gaps above and below the cover (1.2.502).
  let calibFrame = null;
  function openCalibration() {
    let layer = document.getElementById("calib-layer");
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "calib-layer";
      layer.innerHTML = '<div class="calib-line" data-k="wt"></div><div class="calib-line" data-k="wb"></div><div class="calib-line" data-k="at"></div><div class="calib-line" data-k="ab"></div><div class="calib-info" id="calib-info"></div><div class="calib-hint"><button type="button" data-calib="cover">Открыть обложку</button><button type="button" data-calib="close">Закрыть</button></div>';
      layer.addEventListener("click", event => {
        const act = event.target.closest("[data-calib]");
        if (!act) return;
        if (act.dataset.calib === "close") { layer.hidden = true; cancelAnimationFrame(calibFrame); return; }
        // Expand the cover from here: the overlay stays on and keeps measuring.
        if (typeof window.expandPlayer === "function" && !state.playerExpanded) window.expandPlayer();
      });
      document.body.appendChild(layer);
    }
    layer.hidden = false;
    const place = () => {
      const widget = document.querySelector(".player-widget");
      const art = widget && widget.querySelector(".album-art");
      if (widget && art) {
        const w = widget.getBoundingClientRect();
        const a = art.getBoundingClientRect();
        const set = (k, y) => { layer.querySelector(`[data-k="${k}"]`).style.top = `${Math.round(y)}px`; };
        set("wt", w.top); set("wb", w.bottom); set("at", a.top); set("ab", a.bottom);
        layer.querySelector("#calib-info").textContent = `сверху ${Math.round(a.top - w.top)} px · снизу ${Math.round(w.bottom - a.bottom)} px`;
      }
      if (!layer.hidden) calibFrame = requestAnimationFrame(place);
    };
    place();
  }
  // "Главный экран": схема карточек и настройки выбранной карточки. Меняет раскладку через window.hwEditor (hero-widgets.js).
  let screenSel = null;
  function renderScreen() {
    const api = window.hwEditor;
    if (!api) { body.innerHTML = '<p class="set-note">Редактор главного экрана недоступен.</p>'; return; }
    const lay = api.get();
    const label = id => api.names[id] || (id === "player" ? "Плеер" : id);
    // Only plain cards can be selected; cards inside a group are shown as text on the schematic.
    const selectable = [];
    lay.rows.forEach(rw => rw.items.forEach(it => { if (!it.group) selectable.push(it.id); }));
    if (!selectable.includes(screenSel)) screenSel = selectable[0] || null;
    const where = screenSel ? api.where(screenSel) : null;
    const r = where ? where.r : -1;
    const row = r >= 0 ? lay.rows[r] : null;
    const card = row ? row.items.find(it => !it.group && it.id === screenSel) : null;
    const isPlayer = screenSel === "player";
    const rowsHtml = lay.rows.map((rw, ri) => {
      const cells = rw.items.map(it => {
        const width = `grid-column: span ${it.span}`;
        if (it.group) return `<span class="scr-item fixed" style="${width}">${it.members.map(m => label(m.id)).join(" · ")}</span>`;
        return `<button type="button" class="scr-item${it.id === screenSel ? " sel" : ""}${it.hidden ? " off" : ""}" data-sel="${it.id}" style="${width}">${label(it.id)}</button>`;
      }).join("");
      return `<div class="scr-row-wrap"><span class="scr-row-name">Ряд ${ri + 1}</span><div class="scr-row" style="height:${Math.max(44, Math.round(lay.rowH[ri] * 0.34))}px">${cells}</div></div>`;
    }).join("");
    let panel = '<p class="set-note">В этом ряду нет карточек для настройки.</p>';
    if (card) {
      const last = row.items.length - 1;
      const i = row.items.indexOf(card);
      const hidden = !!card.hidden;
      panel = [
        isPlayer ? "" : `<div class="set-line"><span class="set-line-name">Показывать</span><span class="scr-seg">${api.rules.map(([v, t]) => `<button type="button" data-rule="${v}" class="${card.when === v ? "on" : ""}">${t}</button>`).join("")}</span></div>`,
        `<div class="set-line"><span class="set-line-name">Ширина, колонок</span><span class="scr-step"><button type="button" data-span="-1"${card.span <= api.minSpan(screenSel) ? " disabled" : ""}>−</button><b>${card.span}</b><button type="button" data-span="1"${card.span >= api.maxSpan(screenSel) ? " disabled" : ""}>+</button></span></div>`,
        `<div class="set-line"><span class="set-line-name">Порядок в ряду</span><span class="scr-seg"><button type="button" data-move="-1"${i === 0 ? " disabled" : ""}>◀ раньше</button><button type="button" data-move="1"${i === last ? " disabled" : ""}>позже ▶</button></span></div>`,
        `<div class="set-line"><span class="set-line-name">Ряд</span><span class="scr-seg"><button type="button" data-torow="${r - 1}"${r === 0 ? " disabled" : ""}>▲ выше</button><button type="button" data-torow="${r + 1}"${r >= lay.rows.length - 1 ? " disabled" : ""}>▼ ниже</button></span></div>`,
        `<div class="set-line"><span class="set-line-name">Расположение в ряду</span><span class="scr-seg">${api.aligns.map(([v, t]) => `<button type="button" data-justify="${v}" class="${row.justify === v ? "on" : ""}">${t}</button>`).join("")}</span></div>`,
        `<div class="set-line"><span class="set-line-name">Высота ряда</span><span class="scr-step"><button type="button" data-rowh="-10">−</button><b>${lay.rowH[r]} px</b><button type="button" data-rowh="10">+</button></span></div>`,
        isPlayer ? "" : `<div class="set-line"><span class="set-line-name">Скрыть карточку</span><button type="button" data-hide class="${hidden ? "on" : ""}">${hidden ? "Скрыта" : "Показана"}</button></div>`
      ].join("");
    }
    body.innerHTML = `
      <div class="set-block">
        <h4 class="set-block-title">Схема экрана</h4>
        <p class="set-block-note">Нажмите карточку на схеме и настройте её. Изменения сразу видны на главном экране.</p>
        <div class="scr-map">${rowsHtml}</div>
      </div>
      <div class="set-block">
        <h4 class="set-block-title">${card ? label(screenSel) : "Нет карточек"}</h4>
        ${panel}
      </div>
      <div class="set-block">
        <h4 class="set-block-title">Обложка</h4>
        <div class="set-line"><span class="set-line-text"><span class="set-line-name">Часы, погода и плеер</span><small>Долгое нажатие на фон обложки тоже переключает</small></span><span class="set-row"><button type="button" data-cover-bare class="${coverBare() ? "on" : ""}">${coverBare() ? "Скрыты" : "Показаны"}</button></span></div>
      </div>
      <div class="set-row set-actions"><button type="button" data-act="reset">Сбросить раскладку</button></div>`;
    body.querySelectorAll("[data-sel]").forEach(b => b.addEventListener("click", () => { screenSel = b.dataset.sel; renderScreen(); }));
    if (!card) return;
    body.querySelectorAll("[data-rule]").forEach(b => b.addEventListener("click", () => { api.rule(screenSel, b.dataset.rule); renderScreen(); }));
    body.querySelectorAll("[data-span]").forEach(b => b.addEventListener("click", () => { api.span(screenSel, card.span + Number(b.dataset.span)); renderScreen(); }));
    body.querySelectorAll("[data-move]").forEach(b => b.addEventListener("click", () => { api.move(screenSel, Number(b.dataset.move)); renderScreen(); }));
    body.querySelectorAll("[data-torow]").forEach(b => b.addEventListener("click", () => { api.toRow(screenSel, Number(b.dataset.torow)); renderScreen(); }));
    body.querySelectorAll("[data-justify]").forEach(b => b.addEventListener("click", () => { api.justify(r, b.dataset.justify); renderScreen(); }));
    body.querySelectorAll("[data-rowh]").forEach(b => b.addEventListener("click", () => { api.rowH(r, lay.rowH[r] + Number(b.dataset.rowh)); renderScreen(); }));
    const hideButton = body.querySelector("[data-hide]");
    if (hideButton) hideButton.addEventListener("click", () => { api.hide(screenSel, !card.hidden); renderScreen(); });
    const reset = body.querySelector('[data-act="reset"]');
    reset.addEventListener("click", () => confirmAction({
      title: "Сбросить раскладку?",
      text: "Карточки вернутся на свои места и к размерам по умолчанию.",
      label: "Сбросить",
      action: () => { api.reset(); renderScreen(); }
    }));
    body.querySelector("[data-cover-bare]").addEventListener("click", () => {
      try { localStorage.setItem(COVER_BARE_KEY, coverBare() ? "off" : "on"); } catch (e) { /* keep going */ }
      applyCoverBare();
      renderScreen();
    });
  }

  // Visualizer styles: the same list as the long press on the visualizer (viz.js).
  function renderViz() {
    body.innerHTML = `
      <div class="set-block">
        <h4 class="set-block-title">Стиль</h4>
        <p class="set-block-note">Визуализатор под музыкой. Коротким тапом по нему переключается стиль, долгим нажатием открывается список.</p>
        <div class="set-grid viz-grid">${(window.vizStyles || []).map(([id, title]) => `<button type="button" class="set-tile viz-pick${(window.vizStyle && window.vizStyle()) === id ? " on" : ""}" data-viz="${id}">${title}</button>`).join("")}</div>
      </div>`;
    body.querySelectorAll("[data-viz]").forEach(button => button.addEventListener("click", () => {
      if (window.setVizStyle) window.setVizStyle(button.dataset.viz);
      body.querySelectorAll("[data-viz]").forEach(b => b.classList.toggle("on", b === button));
    }));
  }
  // Настройки ассистента (ключи, модели, режим, память) создаёт assistant.js.
  // Вкладка «Ассистент»: кнопка открывает чат, поля подключения создаёт assistant.js.
  function renderAssistant() {
    body.innerHTML = '<div class="set-block"><div class="set-line set-link" role="button" data-act="assistant-open"><span class="set-line-name">Открыть чат</span><i class="set-link-mark">›</i></div></div><div class="set-slot"></div>';
    body.querySelector('[data-act="assistant-open"]').addEventListener("click", () => {
      sheet.hidden = true;
      if (typeof window.openAssistantChat === "function") window.openAssistantChat();
    });
    const slot = body.querySelector(".set-slot");
    if (typeof window.renderAssistantSettings === "function") window.renderAssistantSettings(slot);
    else slot.innerHTML = '<p class="set-note">Ассистент ещё не загружен.</p>';
  }
  // Вкладка «Google»: окна Google нет, почту и календарь ведёт ассистент. Поля подключения создаёт google-hub.js.
  function renderGoogle() {
    body.innerHTML = '<div class="set-slot"></div>';
    const slot = body.querySelector(".set-slot");
    if (typeof window.renderGoogleSettings === "function") window.renderGoogleSettings(slot);
    else slot.innerHTML = '<p class="set-note">Google ещё не загружен.</p>';
  }
  function renderAbout() {
    const from = window.LAUNCHER_FROM_UPDATE;
    body.innerHTML = `
      <div class="set-block">
        <div class="set-line">
          <span class="set-line-text"><span class="set-line-name">Generic Launcher ${BUILD}</span><small id="update-status">Установлено${from ? " из обновления" : " на ГУ"}.</small></span>
          <span class="set-row"><button type="button" class="primary" data-act="check-update">Проверить обновления</button>${from ? '<button type="button" data-act="drop-update">Вернуть версию с флешки</button>' : ""}</span>
        </div>
      </div>
      <div class="set-block">
        <div class="set-line set-link" role="button" data-act="tour"><span class="set-line-name">Показать обучение</span><i class="set-link-mark">›</i></div>
        <div class="set-line set-link danger" role="button" data-act="reset-all"><span class="set-line-name">Сбросить все настройки</span><i class="set-link-mark">›</i></div>
      </div>
      <p class="set-note">Сбрасываются раскладка, карточки, обои, избранное, тема и слоты. Перед сбросом попросит подтверждение.</p>`;
    body.querySelector('[data-act="check-update"]').addEventListener("click", checkUpdateClicked);
    const dropButton = body.querySelector('[data-act="drop-update"]');
    if (dropButton) dropButton.addEventListener("click", () => confirmAction({
      title: "Вернуть версию с флешки?",
      text: "Обновление будет убрано, лаунчер перезагрузится.",
      label: "Вернуть",
      action: () => { dropUpdate(); location.reload(); }
    }));
    body.querySelector('[data-act="tour"]').addEventListener("click", () => {
      sheet.hidden = true;
      if (typeof window.startTutorial === "function") window.startTutorial();
    });
    body.querySelector('[data-act="reset-all"]').addEventListener("click", () => confirmAction({
      title: "Сбросить все настройки?",
      text: "Сбросятся раскладка, карточки, обои, избранное, тема и слоты. Приложение перезагрузится.",
      label: "Сбросить всё",
      action: () => {
        try {
          Object.keys(localStorage).filter(key => key.startsWith("generic_launcher_")).forEach(key => localStorage.removeItem(key));
        } catch (e) { /* nothing more to do */ }
        location.reload();
      }
    }));
  }

  sheet.querySelector(".set-tabs").addEventListener("click", event => {
    const id = event.target.closest("button")?.dataset.tab;
    if (!id) return;
    tab = id;
    render();
  });
  sheet.querySelector(".set-close").addEventListener("click", () => { sheet.hidden = true; });
  sheet.addEventListener("click", event => { if (event.target === sheet) sheet.hidden = true; });

  // Button next to the slot order button.
  const header = document.querySelector(".actions-title-row");
  if (header) {
    const open = document.createElement("button");
    open.type = "button";
    open.id = "open-settings";
    open.className = "add-slot-button";
    open.textContent = "Настройки";
    open.addEventListener("click", () => { sheet.hidden = false; render(); });
    header.appendChild(open);
  }
})();
