// Смена песни сейчас только запоминается (см. noteTrackChange); всплывающей пилюли больше нет.
// Полоса радара занимает верхний ряд (см. topPillsElement и radarStripElement).
let lastTrackKey = null;

// One row at the top centre for the track pill, the radar pill and any other top notice.
function topPillsElement() {
  let box = document.getElementById("top-pills");
  if (!box) {
    box = document.createElement("div");
    box.id = "top-pills";
    document.body.appendChild(box);
  }
  return box;
}

// Called on every musicInfo message. The first message after start-up only records the track, so nothing pops up on launch.
function noteTrackChange(title, artist, picture) {
  if (!title) return;
  const key = `${title}|${artist}`;
  if (lastTrackKey === null) { lastTrackKey = key; return; }
  if (key === lastTrackKey) return;
  lastTrackKey = key;
}

// Distance to the radar for the top strip: metres under a km, then km with one decimal.
function radarDistText(m) {
  if (!Number.isFinite(m)) return "";
  return m < 1000 ? `${Math.round(m / 10) * 10} м` : `${(m / 1000).toFixed(1)} км`;
}

// Radar strip at the top: shown while the car reports an active radar (window.navWarning.hud).
function radarStripElement() {
  let strip = document.getElementById("radar-strip");
  if (strip) return strip;
  strip = document.createElement("div");
  strip.id = "radar-strip";
  strip.hidden = true;
  strip.innerHTML = '<span class="ns-radar"></span>';
  topPillsElement().appendChild(strip);
  return strip;
}

function syncRadarStrip() {
  const hud = window.navWarning && window.navWarning.hud;
  const strip = radarStripElement();
  // В режиме обложки предупреждения о радаре и камере приходят только от ассистента (плашка и чат), полоса сверху скрыта.
  strip.hidden = document.body.classList.contains("player-expanded") || !hud;
  document.body.classList.toggle("radar-only", !!hud);
  if (hud) {
    const limit = hud.limit ? ` ${hud.limit}` : "";
    const dist = radarDistText(hud.dist);
    strip.querySelector(".ns-radar").textContent = `Радар${limit}${dist ? " · " + dist : ""}`;
  }
}
setInterval(syncRadarStrip, 1000);
