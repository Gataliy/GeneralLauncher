// Apps card: four app slots to the right of the expanded media player (cover mode only, styles.css). Icons only, no labels and no marks.
// It is not part of the home layout. A tap opens the app (an empty slot opens the list of installed apps). A long press replaces or removes it.
(function () {
  const KEY = "generic_launcher_home_apps_v1";
  const COUNT = 4;
  const HOLD_MS = 500;
  const MOVE_TOLERANCE_PX = 12;

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY));
      if (Array.isArray(raw)) return Array.from({ length: COUNT }, (_, i) => (raw[i] && raw[i].packageName ? raw[i] : null));
    } catch { /* best effort: an empty card */ }
    return Array(COUNT).fill(null);
  }

  let apps = load();

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(apps)); } catch { /* best effort */ }
  }

  function entryOf(app) {
    return {
      packageName: appPackage(app),
      label: app.label || app.name || appPackage(app) || "Приложение",
      icon: app.icon || ""
    };
  }

  function iconHtml(entry) {
    if (entry.icon) return `<img src="${imageSource(entry.icon)}" alt="" decoding="async">`;
    return escapeHtml((entry.label || "A").trim().charAt(0).toUpperCase() || "A");
  }

  // The card's element sits in the bottom row, outside the layout editor; CSS shows it only while the player is expanded.
  function slotHost() {
    let slot = document.getElementById("hw-slot-apps");
    if (!slot) {
      const bottom = document.querySelector(".hero-bottom");
      if (!bottom) return null;
      slot = document.createElement("div");
      slot.id = "hw-slot-apps";
      bottom.appendChild(slot);
    }
    return slot;
  }

  function render() {
    const host = slotHost();
    if (!host) return;
    let grid = host.querySelector(".home-apps");
    if (!grid) {
      grid = document.createElement("div");
      grid.className = "home-apps";
      host.appendChild(grid);
    }
    grid.innerHTML = apps.map((entry, i) => entry
      ? `<button type="button" class="home-app" data-i="${i}" aria-label="${escapeHtml(entry.label)}"><span class="home-app-icon">${iconHtml(entry)}</span></button>`
      : `<button type="button" class="home-app empty" data-i="${i}" aria-label="Добавить приложение"><span class="home-app-icon">+</span></button>`
    ).join("");
    grid.querySelectorAll(".home-app").forEach(bind);
  }

  function bind(button) {
    const i = Number(button.dataset.i);
    let timer = null;
    let held = false;
    let startX = 0;
    let startY = 0;
    const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
    button.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      held = false;
      startX = event.clientX;
      startY = event.clientY;
      cancel();
      timer = setTimeout(() => { timer = null; held = true; openMenu(i, button); }, HOLD_MS);
    });
    button.addEventListener("pointermove", event => {
      if (Math.abs(event.clientX - startX) > MOVE_TOLERANCE_PX || Math.abs(event.clientY - startY) > MOVE_TOLERANCE_PX) cancel();
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach(type => button.addEventListener(type, cancel));
    button.addEventListener("click", () => {
      if (held) { held = false; return; }
      if (apps[i]) launchApp(apps[i].packageName, button);
      else openSheet(i);
    });
    button.addEventListener("contextmenu", event => event.preventDefault());
  }

  function openMenu(i, element) {
    document.querySelectorAll(".slot-menu-backdrop").forEach(node => node.remove());
    const filled = !!apps[i];
    const backdrop = document.createElement("div");
    backdrop.className = "slot-menu-backdrop";
    backdrop.innerHTML = `<div class="slot-menu" role="menu" aria-label="Приложение">` +
      `<button type="button" role="menuitem" data-act="replace">Заменить</button>` +
      (filled ? `<button type="button" role="menuitem" class="danger" data-act="delete">Удалить</button>` : "") +
      `</div>`;
    document.body.appendChild(backdrop);
    const menu = backdrop.querySelector(".slot-menu");
    const rect = element.getBoundingClientRect();
    const width = menu.offsetWidth || 200;
    const height = menu.offsetHeight || 120;
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left + rect.width / 2 - width / 2));
    const top = rect.bottom + 8 + height <= window.innerHeight ? rect.bottom + 8 : Math.max(8, rect.top - height - 8);
    menu.style.left = left + "px";
    menu.style.top = top + "px";
    backdrop.addEventListener("click", event => {
      if (event.target === backdrop) { backdrop.remove(); return; }
      const button = event.target.closest("[data-act]");
      if (!button) return;
      backdrop.remove();
      if (button.dataset.act === "replace") openSheet(i);
      else if (button.dataset.act === "delete") {
        confirmAction({
          title: "Убрать из плитки?",
          text: "Плитка станет пустой.",
          label: "Удалить",
          action: () => { apps[i] = null; save(); render(); showToast(noticeText("tile_cleared", "Плитка очищена")); }
        });
      }
    });
  }

  function closeSheet() {
    document.querySelectorAll(".home-app-sheet").forEach(node => node.remove());
  }

  function openSheet(i) {
    if (typeof refreshAppList === "function") refreshAppList();
    closeSheet();
    const list = (Array.isArray(state.apps) ? state.apps : []).filter(app => app && appPackage(app));
    const sheet = document.createElement("div");
    sheet.className = "home-app-sheet";
    const items = list.length
      ? list.map((app, n) => {
        const entry = entryOf(app);
        return `<button type="button" data-n="${n}"><span class="home-app-icon">${iconHtml(entry)}</span><span>${escapeHtml(entry.label)}</span></button>`;
      }).join("")
      : `<p>Список ещё не загружен. Откройте экран позже.</p>`;
    sheet.innerHTML = `<div class="home-app-panel" role="dialog" aria-label="Выбор приложения">
      <div class="home-app-head"><strong>Плитка ${i + 1}</strong><button type="button" data-act="cancel">Отмена</button></div>
      <div class="home-app-list">${items}</div>
    </div>`;
    document.body.appendChild(sheet);
    sheet.addEventListener("click", event => {
      if (event.target === sheet || event.target.closest("[data-act='cancel']")) { closeSheet(); return; }
      const button = event.target.closest("[data-n]");
      if (!button) return;
      apps[i] = entryOf(list[Number(button.dataset.n)]);
      save();
      closeSheet();
      render();
      showToast(noticeText("tile_updated", "Плитка обновлена"));
    });
  }

  window.homeApps = { render, openMenu, get: () => apps.map(entry => (entry ? { ...entry } : null)) };
  render();
})();
