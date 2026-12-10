// Подогрев, вентиляция и вентилятор по наружной температуре. Настройки во вкладке «Климат» окна «Настройки».
// Холодно: выбранные сиденья греем, выбранные обогревы включаем, вентилятор ставим на выбранную скорость.
// Тепло: выбранные сиденья вентилируем, вентилятор ставим на выбранную скорость.
// Машину меняем только при смене диапазона или настроек и при работающем двигателе.
// Выход из диапазона выключает только то, что включил модуль. Вентилятор после выхода не возвращаем.
(function () {
  const KEY = "generic_launcher_climate_settings_v1";
  const CHECK_MS = 30_000;
  const GAP_C = 3;   // выключаем на 3 °C дальше от порога, чтобы не дёргалось у границы

  const LIMITS = {
    "cold:temp": [-30, 10], "warm:temp": [15, 40],
    "cold:driverTemp": [16, 30], "cold:passengerTemp": [16, 30],
    "cold:level": [1, 3], "warm:level": [1, 3],
    "cold:fan": [0, 10], "warm:fan": [0, 10]
  };
  const DEFAULTS = {
    enabled: false,
    cold: { temp: 5, seats: [true, true, true, true], level: 2, wheel: true, windshield: true, rear: true, fan: 0, driverTemp: null, passengerTemp: null, air: [] },
    warm: { temp: 25, seats: [true, true, true, true], level: 2, fan: 0 }
  };

  // Сиденья в том же порядке, что в настройках: водитель, пассажир, сзади слева, сзади справа.
  const SEATS = [
    { name: "водителя", side: ["front", "frontLeft"], heat: "heat_seat_l", vent: "vent_seat_l", heatOff: "heat_seat_l_0", ventOff: "vent_seat_l_0" },
    { name: "пассажира", side: ["front", "frontRight"], heat: "heat_seat_r", vent: "vent_seat_r", heatOff: "heat_seat_r_0", ventOff: "vent_seat_r_0" },
    { name: "сзади слева", side: ["rear", "rearLeft"], heat: "heat_zad_seat_l", vent: "vent_zad_seat_l", heatOff: "heat_zad_seat_l_0", ventOff: "vent_zad_seat_l_0" },
    { name: "сзади справа", side: ["rear", "rearRight"], heat: "heat_zad_seat_r", vent: "vent_zad_seat_r", heatOff: "heat_zad_seat_r_off", ventOff: "vent_zad_seat_r_off" }
  ];
  const GLASS = {
    wheel: { key: "rulHeat", name: "Обогрев руля", on: "heat_wheel_on", off: "heat_wheel_off" },
    windshield: { key: "lobHeat", name: "Обогрев лобового стекла", on: "heat_windshield_on", off: "heat_windshield_off" },
    rear: { key: "zadHeat", name: "Обогрев заднего стекла", on: "heat_rearwindow_on", off: "heat_rearwindow_off" }
  };

  function num(value, fallback) {
    const n = Number(value);
    return value !== null && value !== "" && value !== undefined && Number.isFinite(n) ? n : fallback;
  }
  function clamp(value, [min, max]) { return Math.min(max, Math.max(min, Math.round(value))); }
  function flag(value, fallback) { return typeof value === "boolean" ? value : fallback; }
  // Температура зоны: null — не менять; LO и HI — крайние положения шкалы; иначе число в пределах, шаг 0.5.
  // На машине LO — 15 °C, HI — 31 (машина отдаёт 15 и 31, а их показывает как LO и HI): в команду уходят эти числа.
  function tempWire(value) { return value === "LO" ? 15 : value === "HI" ? 31 : value; }
  function tempOrNull(value, [min, max]) {
    if (value === "LO" || value === "HI") return value;
    const n = Number(value);
    if (value === null || value === undefined || value === "" || !Number.isFinite(n)) return null;
    return Math.min(max, Math.max(min, Math.round(n * 2) / 2));
  }
  // Обдув: любое сочетание направлений (лицо, ноги, стекло); пусто — не менять.
  const AIR_MODES = ["face", "feet", "windshield"];
  function airModes(list) { return Array.isArray(list) ? AIR_MODES.filter(mode => list.includes(mode)) : []; }
  function airKey(list) { return airModes(list).join("+"); }
  // Номера обдува (climate_set_air_mode, 0–6) пока не расшифрованы: null — не отправляем. Заполнить, когда станут известны.
  const AIR_MODE_NUMBER = { face: null, feet: null, windshield: null, "face+feet": null, "face+windshield": null, "feet+windshield": null, "face+feet+windshield": null };

  // Приводим настройки к допустимым значениям: что испорчено или отсутствует, берём по умолчанию.
  function clean(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const cold = src.cold && typeof src.cold === "object" ? src.cold : {};
    const warm = src.warm && typeof src.warm === "object" ? src.warm : {};
    const seats = (list, fallback) => SEATS.map((_, i) => (Array.isArray(list) ? list[i] === true : fallback[i]));
    const d = DEFAULTS;
    return {
      enabled: src.enabled === true,
      cold: {
        temp: clamp(num(cold.temp, d.cold.temp), LIMITS["cold:temp"]),
        seats: seats(cold.seats, d.cold.seats),
        level: clamp(num(cold.level, d.cold.level), LIMITS["cold:level"]),
        wheel: flag(cold.wheel, d.cold.wheel),
        windshield: flag(cold.windshield, d.cold.windshield),
        rear: flag(cold.rear, d.cold.rear),
        fan: clamp(num(cold.fan, d.cold.fan), LIMITS["cold:fan"]),
        driverTemp: tempOrNull(cold.driverTemp, LIMITS["cold:driverTemp"]),
        passengerTemp: tempOrNull(cold.passengerTemp, LIMITS["cold:passengerTemp"]),
        air: airModes(cold.air)
      },
      warm: {
        temp: clamp(num(warm.temp, d.warm.temp), LIMITS["warm:temp"]),
        seats: seats(warm.seats, d.warm.seats),
        level: clamp(num(warm.level, d.warm.level), LIMITS["warm:level"]),
        fan: clamp(num(warm.fan, d.warm.fan), LIMITS["warm:fan"])
      }
    };
  }

  let cfg = clean(null);
  try { cfg = clean(JSON.parse(localStorage.getItem(KEY) || "null")); }
  catch (error) { console.warn("Климат по погоде: настройки не прочитаны", error); }

  let band = "neutral";      // диапазон, который модуль уже применил: cold, warm или neutral
  let running = false;       // работал ли двигатель в прошлый раз
  const owned = new Map();   // пункты, которые включил модуль; выход из диапазона выключает только их

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(cfg)); }
    catch (error) { console.warn("Климат по погоде: настройки не сохранены", error); }
  }

  // Порог включения и порог выключения: холод выключается на GAP_C выше порога, тепло — на GAP_C ниже.
  function nextBand(current, temp) {
    if (current !== "cold" && temp <= cfg.cold.temp) return "cold";
    if (current !== "warm" && temp >= cfg.warm.temp) return "warm";
    if (current === "cold" && temp < cfg.cold.temp + GAP_C) return "cold";
    if (current === "warm" && temp > cfg.warm.temp - GAP_C) return "warm";
    return "neutral";
  }

  function engineRunning(vehicle) {
    return vehicle.engine === true || Number(vehicle.rpm) > 0 || Number(vehicle.speed) > 0;
  }

  // Так же, как в car.js: новый и старый формат ответа seats.
  function seatGroup(data, group) {
    const seats = data.seats || data;
    return (group === "front" ? seats.front || seats.frontSeats : seats.rear || seats.rearSeats) || {};
  }

  // Наружная температура машины; если датчика нет, берём значение из карточки погоды.
  function outsideTemp(vehicle) {
    const value = Number(vehicle.outTemp);
    if (vehicle.outTemp != null && vehicle.outTemp !== "" && Number.isFinite(value)) return value;
    const text = (document.getElementById("weather-temperature")?.textContent || "").replace("−", "-");
    const match = text.match(/-?\d+(?:[.,]\d+)?/);
    return match ? Number(match[0].replace(",", ".")) : null;
  }

  function readCar() {
    if (!bridge.available()) return null;
    const data = parseJson(bridge.call("getCarData", TOKEN, "all"), null);
    return data && typeof data === "object" ? data : null;
  }

  function seatItem(index, kind, level) {
    const seat = SEATS[index];
    const heat = kind === "heat";
    return {
      key: kind + ":" + index,
      name: (heat ? "Подогрев" : "Вентиляция") + " сиденья " + seat.name + ": уровень " + level,
      current: data => normalizeLevel((seatGroup(data, seat.side[0])[seat.side[1]] || {})[kind]),
      target: level,
      on: (heat ? seat.heat : seat.vent) + "_" + level,
      off: heat ? seat.heatOff : seat.ventOff
    };
  }

  function glassItem(glass) {
    return {
      key: glass.key,
      name: glass.name,
      current: data => normalizeBoolean((data.heat || data)[glass.key]),
      target: true,
      on: glass.on,
      off: glass.off
    };
  }

  // Что включаем в этом диапазоне по текущим настройкам.
  function itemsFor(group) {
    const c = cfg[group];
    const items = [];
    c.seats.forEach((on, i) => { if (on) items.push(seatItem(i, group === "cold" ? "heat" : "vent", c.level)); });
    if (group === "cold") ["wheel", "windshield", "rear"].forEach(k => { if (c[k]) items.push(glassItem(GLASS[k])); });
    return items;
  }

  // Включает только то, что сейчас не в нужном состоянии, и запоминает это для выключения.
  function switchOn(group, data) {
    itemsFor(group).forEach(item => {
      if (item.current(data) === item.target) return;
      owned.set(item.key, item);
      enqueueEnumCommand(item.on, item.name);
    });
    // Та же команда, что у слота вентилятора на главном экране.
    if (cfg[group].fan > 0) enqueueEnumCommand("profile:climate_fan_" + cfg[group].fan, "Вентилятор климата: " + cfg[group].fan);
    if (group === "cold") sendColdSettings();
  }

  // Температура водителя и пассажира и обдув из холодного диапазона. Не заданное (null) не трогаем.
  function sendColdSettings() {
    if (!bridge.has("requestCarCommandAsync")) return;
    [[1, cfg.cold.driverTemp], [2, cfg.cold.passengerTemp]].forEach(([zone, value]) => {
      if (value == null) return;
      bridge.requestCarCommandAsync("cl_tset_" + zone + "_" + Date.now(), JSON.stringify({ cmd: "climate_set_temperature", zone, value: tempWire(value) }));
    });
    const number = cfg.cold.air.length ? AIR_MODE_NUMBER[airKey(cfg.cold.air)] : null;
    if (number != null) bridge.requestCarCommandAsync("cl_air_" + Date.now(), JSON.stringify({ cmd: "climate_set_air_mode", value: number }));
  }

  function release() {
    owned.forEach(item => enqueueEnumCommand(item.off, item.name + ": выключить"));
    owned.clear();
  }

  // Смена диапазона: снимаем прошлое и включаем новое. Тот же диапазон после смены настроек:
  // снимаем то, чего больше нет в настройках, и докладываем недостающее (например, другой уровень).
  function evaluate(data, changed) {
    const temp = outsideTemp(data.vehicle || {});
    if (temp == null) return;
    const next = nextBand(band, temp);
    if (next !== band) {
      band = next;
      release();
      if (next !== "neutral") switchOn(next, data);
      return;
    }
    if (!changed || band === "neutral") return;
    const keep = new Set(itemsFor(band).map(item => item.key + "|" + item.on));
    owned.forEach((item, key) => {
      if (keep.has(key + "|" + item.on)) return;
      enqueueEnumCommand(item.off, item.name + ": выключить");
      owned.delete(key);
    });
    switchOn(band, data);
  }

  function tick(changed = false) {
    if (!cfg.enabled) return;
    const data = readCar();
    const isRunning = !!data && engineRunning(data.vehicle || {});
    if (isRunning && !running) {
      // Двигатель завёлся: машина могла сама выключить сиденья, поэтому диапазон проверяем заново.
      band = "neutral";
      owned.clear();
    }
    running = isRunning;
    if (!isRunning) return;
    evaluate(data, changed === true);
  }

  // Новые настройки из окна «Климат».
  function update(patch) {
    const p = patch && typeof patch === "object" ? patch : {};
    cfg = clean({
      enabled: p.enabled ?? cfg.enabled,
      cold: { ...cfg.cold, ...(p.cold || {}) },
      warm: { ...cfg.warm, ...(p.warm || {}) }
    });
    save();
    if (!cfg.enabled) {
      // Выключенный модуль ничего не отменяет: сиденья остаются как есть.
      owned.clear();
      band = "neutral";
      return;
    }
    tick(true);
  }

  window.climateRulesGet = () => JSON.parse(JSON.stringify(cfg));
  window.climateRulesAirReady = () => Object.values(AIR_MODE_NUMBER).every(number => number != null);
  window.climateRulesUpdate = update;
  setInterval(tick, CHECK_MS);
  setTimeout(tick, 5_000);
})();
