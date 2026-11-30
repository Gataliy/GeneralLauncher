// Clock card: weekday and date on the home screen.
// Only the digits that changed roll; the rest of the time stays still.
function rollDigit(from, to) {
  const wrap = document.createElement("span");
  wrap.className = "clock-roll";
  wrap.setAttribute("aria-hidden", "true");
  const column = document.createElement("span");
  column.className = "clock-roll-col";
  // 0-9 and a second 0, so a 9 -> 0 change keeps rolling forward instead of back.
  column.innerHTML = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(d => `<span>${d}</span>`).join("");
  wrap.appendChild(column);
  const target = to > from ? to : 10;
  column.style.transform = `translateY(${-from * 10}%)`;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    column.style.transition = "transform .45s cubic-bezier(.2, .7, .2, 1)";
    column.style.transform = `translateY(${-target * 10}%)`;
  }));
  // When the roll ends, leave a plain digit behind; the timer covers a skipped transition.
  const finish = () => { if (wrap.isConnected) wrap.replaceWith(document.createTextNode(String(to))); };
  column.addEventListener("transitionend", finish, { once: true });
  setTimeout(finish, 700);
  return wrap;
}

function setClockText(el, text) {
  const previous = el.dataset.time || "";
  if (previous === text) return;
  el.dataset.time = text;
  el.setAttribute("aria-label", text);
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!previous || previous.length !== text.length || reduceMotion) {
    el.textContent = text;
    return;
  }
  el.replaceChildren();
  for (let i = 0; i < text.length; i++) {
    const from = previous[i];
    const to = text[i];
    const isDigit = /\d/.test(from) && /\d/.test(to);
    const wraps = Number(from) === 9 && Number(to) === 0;
    if (from === to || !isDigit || (Number(to) < Number(from) && !wraps)) {
      el.appendChild(document.createTextNode(to));
    } else {
      el.appendChild(rollDigit(Number(from), Number(to)));
    }
  }
}

function updateClock() {
  const now = new Date();
  setClockText(document.getElementById("clock"), now.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }));
  const weekday = now.toLocaleDateString("ru-RU", { weekday: "long" });
  const weekdayLine = document.createElement("span");
  weekdayLine.textContent = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  const dayLine = document.createElement("span");
  // Non-breaking space keeps the day and month together ("16 ноября"), so the wrap goes before the day.
  dayLine.textContent = now.toLocaleDateString("ru-RU", { day: "numeric", month: "long" }).replace(/ /g, "\u00A0");
  document.getElementById("date").replaceChildren(weekdayLine, document.createTextNode(" "), dayLine);
}

