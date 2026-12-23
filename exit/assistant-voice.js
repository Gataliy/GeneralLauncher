// Голосовой режим ассистента: разговор через OpenAI Realtime (WebRTC).
// Речь с микрофона распознаёт Realtime, фраза уходит в ask() ассистента тем же путём, что и текст,
// поэтому команды и подтверждения работают как обычно. Ответ читает голос Realtime.
// Если Realtime не подключился, а ключ Groq задан, фраза распознаётся через Groq (запасной вариант).
// У Realtime нет инструментов: команды машины выполняет только лаунчер.
(function () {
  "use strict";

  const SECRETS_URL = "https://api.openai.com/v1/realtime/client_secrets";
  const CALLS_URL = "https://api.openai.com/v1/realtime/calls";
  const MODEL = "gpt-realtime-2.1";   // проверить доступность модели в документации OpenAI
  const SPEAK_MAX = 600;              // длиннее не читаем вслух; полный текст остаётся в чате

  let pc = null, dc = null, stream = null, audio = null;
  let active = false, busy = false, hooks = null;
  let groqRecorder = null, groqStream = null, groqChunks = [];

  function available() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.RTCPeerConnection);
  }

  function plain(text) {
    return String(text || "").replace(/[*_`#>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, SPEAK_MAX);
  }

  function sessionConfig() {
    return {
      type: "realtime",
      model: MODEL,
      output_modalities: ["audio"],
      instructions: "Ты только озвучиваешь текст, который тебе передали. Ничего не добавляй, не отвечай и не пересказывай своими словами.",
      audio: {
        input: {
          noise_reduction: { type: "near_field" },
          transcription: { model: "gpt-4o-mini-transcribe", language: "ru" },
          turn_detection: {
            type: "server_vad",
            threshold: 0.55,
            prefix_padding_ms: 300,
            silence_duration_ms: 650,
            create_response: false,   // отвечает только лаунчер, модель сама не говорит
            interrupt_response: true
          }
        },
        output: { voice: "marin", speed: 1.0 }
      }
    };
  }

  function send(event) {
    if (dc && dc.readyState === "open") dc.send(JSON.stringify(event));
  }

  function note(text) { if (hooks) hooks.note(text); }

  async function handleUtterance(text) {
    busy = true;
    note("Думаю…");
    try {
      const reply = plain(await hooks.ask(text));
      if (reply) send({ type: "response.create", response: { instructions: "Прочитай вслух дословно, без добавлений: " + reply } });
    } catch (error) {
      note("Не получилось ответить.");
    } finally {
      busy = false;
      if (active) note("Слушаю…");
    }
  }

  // Фразы, которыми разговор ставят на паузу или заканчивают. Сама фраза ассистенту не уходит.
  const STOP_PHRASES = ["пауза", "поставь на паузу", "пауза разговор", "закончи разговор", "закончить разговор", "заверши разговор", "завершить разговор", "хватит"];
  // Список можно дополнить в assistant/texts.json на GitHub (поле voiceStop). Без него работает список из кода.
  function isStopPhrase(text) {
    const phrase = String(text).trim().replace(/[.!?,;:]+$/, "").trim().toLowerCase();
    const list = window.assistantTexts && window.assistantTexts.voiceStop ? window.assistantTexts.voiceStop : STOP_PHRASES;
    return list.includes(phrase);
  }

  // --- filler-begin ---
  // Слова-паразиты в расшифровке: «э-э», «хмм», «ну», «типа», «короче». Перенесено из govorun-lite
  // (FillerFilter.kt), лицензия MIT, Copyright (c) 2026 Dmitry Kiselev. Сомнительное слово оставляем:
  // лишний паразит не страшен, потерянное настоящее слово меняет смысл.
  const FILLER_W = "а-яёА-ЯЁa-zA-Z0-9";
  const FILLER_BEFORE = "(?<![" + FILLER_W + "-])";
  const FILLER_AFTER = "(?![" + FILLER_W + "]|-[" + FILLER_W + "])";
  const FILLER_SENTENCE_END = ".!?…\n";
  const FILLER_MAX_PASSES = 64;
  const FILLER_KAK_BY_KEEP = new RegExp("^(?:ты|вы|он|она|оно|они|мы|я|мне|нам|вам|тебе|ему|ей|им|это|то|ни|не|чего|бы)(?![" + FILLER_W + "])", "i");
  function fillerRule(re, kind, ok) {
    return { source: FILLER_BEFORE + "(?:" + re + ")" + FILLER_AFTER, kind, ok: ok || (() => true) };
  }
  const FILLER_RULES = [
    fillerRule("э+(?:-+э+)*(?:-?м+)?", "H"),
    fillerRule("м{2,}(?:-+м+)*|м(?:-+м+)+", "H"),
    fillerRule("х+м+(?:-+м+)*", "H"),
    fillerRule("а(?:-+а+)+|а{2,}", "H"),
    fillerRule("ы+(?:-+ы+)*", "H"),
    fillerRule("uh+|uhm+|um+|erm+|hmm+", "H"),
    fillerRule("типа того", "W", c => c.leftBound),
    fillerRule("короче говоря", "W", c => c.leftBound && c.right !== "NONE"),
    fillerRule("собственно говоря", "W", c => c.leftBound && c.right !== "NONE"),
    fillerRule("в общем(?:-то)?", "W", c => c.leftBound && c.right === "COMMA"),
    fillerRule("так сказать", "W", c => c.leftBound && c.right !== "NONE"),
    fillerRule("это самое", "W", c => c.leftBound && c.right === "COMMA"),
    fillerRule("как[- ]бы", "W", c => !c.sentenceStart && ((c.afterComma && c.right === "COMMA") || !FILLER_KAK_BY_KEEP.test(c.rest))),
    fillerRule("ну(?:-?у+)*", "W", c => c.leftBound),
    fillerRule("типа", "W", c => c.leftBound),
    fillerRule("короче", "W", c => c.leftBound && c.right !== "NONE"),
    fillerRule("собственно", "W", c => c.leftBound && c.right === "COMMA"),
    fillerRule("вот", "W", c => c.leftBound && c.right !== "NONE"),
  ];
  function fillerUpper(c) { return c !== undefined && c !== c.toLowerCase(); }
  function fillerLower(c) { return c !== undefined && c !== c.toUpperCase(); }
  function fillerCapitalise(s) { return s.length > 0 && fillerLower(s[0]) ? s[0].toUpperCase() + s.slice(1) : s; }
  function fillerSkipSpaces(text, from) {
    let i = from;
    while (i < text.length && (text[i] === " " || text[i] === "\t")) i++;
    return i;
  }
  function fillerSkipSpacesBack(text, from) {
    let i = from;
    while (i > 0 && (text[i - 1] === " " || text[i - 1] === "\t")) i--;
    return i;
  }
  function fillerPunctEnd(text, end) {
    const c = text[end];
    if (c === undefined) return end;
    if (c === "," || c === ";") return end + 1;
    let i = end;
    while (i < text.length && ".!?…".includes(text[i])) i++;
    return i;
  }
  function fillerRightPunct(text, end, punctEnd, nextIdx) {
    if (punctEnd === end) return "NONE";
    const punct = text.slice(end, punctEnd);
    if (punct === "," || punct === ";") return "COMMA";
    const isEllipsis = punct === "…" || (/^\.+$/.test(punct) && punct.length >= 2);
    // «я, хмм... не знаю»: многоточие перед строчной буквой — пауза внутри фразы.
    if (isEllipsis && fillerLower(text[nextIdx])) return "COMMA";
    return "TERMINAL";
  }
  function fillerContext(text, start, end) {
    const wsStart = fillerSkipSpacesBack(text, start);
    const prev = wsStart > 0 ? text[wsStart - 1] : undefined;
    const punctEnd = fillerPunctEnd(text, end);
    const nextIdx = fillerSkipSpaces(text, punctEnd);
    const sentenceStart = prev === undefined || FILLER_SENTENCE_END.includes(prev);
    const afterComma = prev === "," || prev === ";";
    return {
      sentenceStart,
      afterComma,
      leftBound: sentenceStart || afterComma,
      right: fillerRightPunct(text, end, punctEnd, nextIdx),
      rest: text.slice(nextIdx),
    };
  }
  function fillerRemovable(text, start, end, rule) {
    const ctx = fillerContext(text, start, end);
    // «Ну?», «Вот!»: слово-паразит отдельным предложением несёт интонацию, оставляем.
    if (rule.kind === "W" && ctx.sentenceStart && ctx.right === "TERMINAL") return false;
    return rule.ok(ctx);
  }
  function fillerRemove(text, start, end, kind) {
    const ctx = fillerContext(text, start, end);
    const wsStart = fillerSkipSpacesBack(text, start);
    const punctEnd = fillerPunctEnd(text, end);
    const nextIdx = fillerSkipSpaces(text, punctEnd);
    if (ctx.sentenceStart) {
      const tail = text.slice(nextIdx);
      return text.slice(0, start) + (fillerUpper(text[start]) ? fillerCapitalise(tail) : tail);
    }
    if (ctx.afterComma) {
      if (ctx.right === "COMMA") {
        return kind === "W"
          ? text.slice(0, wsStart - 1) + text.slice(punctEnd)
          : text.slice(0, wsStart) + text.slice(punctEnd);
      }
      if (ctx.right === "NONE") return text.slice(0, start) + text.slice(nextIdx);
      return text.slice(0, wsStart - 1) + text.slice(end);
    }
    if (wsStart < start) return text.slice(0, wsStart) + text.slice(end);
    return text.slice(0, start) + text.slice(nextIdx);
  }
  // Убирает самое раннее слово-паразит; null, если такого нет.
  function fillerRemoveFirst(text) {
    let best = null;
    for (const rule of FILLER_RULES) {
      const re = new RegExp(rule.source, "gi");
      let m;
      while ((m = re.exec(text)) !== null) {
        if (m[0].length === 0) { re.lastIndex++; continue; }
        const start = m.index;
        const end = m.index + m[0].length;
        if (best && start >= best.start) break;
        if (fillerRemovable(text, start, end, rule)) {
          best = { start, end, rule };
          break;
        }
      }
    }
    if (!best) return null;
    return fillerRemove(text, best.start, best.end, best.rule.kind);
  }
  function fillerTidy(input) {
    const t = input
      .replace(/[ \t]{2,}/g, " ")
      .replace(/[ \t]+([,.!?…;:])/g, "$1")
      .replace(/([,;])[ \t]*[,;]/g, "$1")
      .replace(/([.!?…])[ \t]*[,;]/g, "$1")
      .replace(/^[\s,;:]+/, "")
      .replace(/[ \t]*[,;:]+[ \t]*$/, "")
      .trim();
    // Заглавная буква переходит к следующему слову, если начало было с паразита: «Ну, это пример» → «Это пример».
    return fillerUpper(input.trimStart()[0]) ? fillerCapitalise(t) : t;
  }
  function fillerClean(input) {
    const text = String(input);
    if (text.trim() === "") return text;
    let current = text;
    let passes = 0;
    while (passes < FILLER_MAX_PASSES) {
      const next = fillerRemoveFirst(current);
      if (next === null) break;
      current = next;
      passes++;
    }
    return passes > 0 ? fillerTidy(current) : text;
  }
  // --- filler-end ---

  function onEvent(event) {
    switch (event.type) {
      case "input_audio_buffer.speech_started":
        note("Слушаю…");
        break;
      case "conversation.item.input_audio_transcription.completed": {
        const text = fillerClean(String(event.transcript || "").trim());
        if (!text) return;
        if (isStopPhrase(text)) {
          stop();
          note("Разговор на паузе. Нажмите микрофон, чтобы продолжить.");
          return;
        }
        if (busy) { note("Подождите, отвечаю."); return; }
        handleUtterance(text);
        break;
      }
      case "error":
        note("Ошибка голоса: " + ((event.error && event.error.message) || "Realtime"));
        break;
    }
  }

  function stopTracks() {
    if (stream) { stream.getTracks().forEach(track => track.stop()); stream = null; }
  }

  // Индикатор уровня микрофона: только читаем сигнал, на выход ничего не выводим.
  let meter = null;
  function closeMeter() {
    if (meter) { clearInterval(meter.timer); try { meter.ctx.close(); } catch (error) { /* уже закрыт */ } meter = null; }
  }
  function startMeter(s) {
    closeMeter();
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(s).connect(analyser);
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      const data = new Uint8Array(analyser.fftSize);
      const timer = setInterval(() => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sum += v * v; }
        if (hooks && hooks.level) hooks.level(Math.sqrt(sum / data.length));
      }, 120);
      meter = { ctx, timer };
      if (hooks && hooks.level) hooks.level(0);
    } catch (error) { meter = null; }
  }

  // Запасной вариант: Groq. Фраза записывается, Whisper распознаёт её, ответ ассистента озвучивает браузер.
  // Groq не озвучивает русский, поэтому речь выводит синтез браузера (ru-RU).
  const GROQ_TRANSCRIBE_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
  const GROQ_MODEL = "whisper-large-v3-turbo";

  function reasonNote(reason, text) { return reason ? reason + ". " + text : text; }

  function groqReleaseMic() {
    if (groqStream) { groqStream.getTracks().forEach(track => track.stop()); groqStream = null; }
  }

  // Отмена без отправки: запись выбрасывается, микрофон освобождается.
  function groqCancel() {
    const recorder = groqRecorder;
    groqRecorder = null;
    groqChunks = [];
    if (recorder) {
      recorder.onstop = null;
      if (recorder.state !== "inactive") { try { recorder.stop(); } catch (error) { /* уже остановлен */ } }
      if (hooks) hooks.listening(false);
    }
    groqReleaseMic();
  }

  function groqStopRecording() {
    if (groqRecorder && groqRecorder.state !== "inactive") groqRecorder.stop();
  }

  async function groqTranscribe(blob, key) {
    const form = new FormData();
    form.append("file", blob, "phrase.webm");
    form.append("model", GROQ_MODEL);
    form.append("language", "ru");
    form.append("response_format", "json");
    const response = await fetch(GROQ_TRANSCRIBE_URL, { method: "POST", headers: { Authorization: "Bearer " + key }, body: form });
    if (!response.ok) {
      const failure = new Error("распознавание не сработало");
      failure.status = response.status;
      throw failure;
    }
    const data = await response.json();
    return String(data.text || "").trim();
  }

  // Озвучка ответа по настройке «Голос ответа»: браузер, Gemini или Яндекс. Возвращает текст проблемы или null.
  // Ошибка озвучки не мешает: ответ остаётся в чате.
  const GEMINI_TTS_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-tts:generateContent";
  const GEMINI_VOICE = "Kore";
  const YANDEX_TTS_URL = "https://tts.api.cloud.yandex.net/speech/v1/tts:synthesize";
  const YANDEX_VOICE = "alena";

  // Текст для случая, когда проверку отменили или озвучка не ответила вовремя (см. testVoice в assistant.js).
  const SPEAK_TIMEOUT_TEXT = "Озвучка не ответила за 10 секунд.";

  function browserSpeak(text) {
    if (!text || !window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== "function") return null;
    try {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "ru-RU";
      window.speechSynthesis.speak(utterance);
      return null;
    } catch (error) {
      return "Синтез речи на этой магнитоле не сработал.";
    }
  }

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  // Gemini отдаёт голый PCM 16 бит, 24 кГц: перед проигрыванием к нему добавляется заголовок WAV.
  function wavFromPcm16(pcm, rate) {
    const header = new DataView(new ArrayBuffer(44));
    const text = (offset, s) => { for (let i = 0; i < s.length; i++) header.setUint8(offset + i, s.charCodeAt(i)); };
    text(0, "RIFF"); header.setUint32(4, 36 + pcm.length, true); text(8, "WAVE");
    text(12, "fmt "); header.setUint32(16, 16, true); header.setUint16(20, 1, true); header.setUint16(22, 1, true);
    header.setUint32(24, rate, true); header.setUint32(28, rate * 2, true); header.setUint16(32, 2, true); header.setUint16(34, 16, true);
    text(36, "data"); header.setUint32(40, pcm.length, true);
    return new Blob([header, pcm], { type: "audio/wav" });
  }

  function playBlob(blob) {
    const url = URL.createObjectURL(blob);
    const player = new Audio(url);
    player.onended = () => URL.revokeObjectURL(url);
    return player.play().then(() => null, () => "Не удалось воспроизвести озвучку.");
  }

  async function geminiSpeak(text, signal) {
    const key = hooks.geminiVoiceKey();
    if (!key) return "Ключ Gemini для озвучки не задан.";
    const response = await fetch(GEMINI_TTS_URL, {
      method: "POST",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      signal: signal,
      body: JSON.stringify({
        contents: [{ parts: [{ text: text }] }],
        generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: GEMINI_VOICE } } } }
      })
    });
    if (!response.ok) return "Озвучка Gemini не сработала (код " + response.status + ").";
    const data = await response.json();
    const part = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts[0];
    if (!part || !part.inlineData || !part.inlineData.data) return "Озвучка Gemini вернула пустой ответ.";
    if (signal && signal.aborted) return SPEAK_TIMEOUT_TEXT;
    return playBlob(wavFromPcm16(base64ToBytes(part.inlineData.data), 24000));
  }

  async function yandexSpeak(text, signal) {
    const key = hooks.yandexVoiceKey();
    if (!key) return "Ключ SpeechKit для озвучки не задан.";
    const response = await fetch(YANDEX_TTS_URL, {
      method: "POST",
      headers: { Authorization: "Api-Key " + key, "Content-Type": "application/x-www-form-urlencoded" },
      signal: signal,
      body: new URLSearchParams({ text: text, lang: "ru-RU", voice: YANDEX_VOICE, format: "oggopus" })
    });
    if (!response.ok) return "Озвучка Яндекса не сработала (код " + response.status + ").";
    const blob = await response.blob();
    if (signal && signal.aborted) return SPEAK_TIMEOUT_TEXT;
    return playBlob(blob);
  }

  async function groqSpeak(text, signal) {
    if (!text) return null;
    const mode = hooks.voiceOut ? hooks.voiceOut() : "browser";
    try {
      if (mode === "gemini") return await geminiSpeak(text, signal);
      if (mode === "yandex") return await yandexSpeak(text, signal);
      return browserSpeak(text);
    } catch (error) {
      return signal && signal.aborted ? SPEAK_TIMEOUT_TEXT : "Озвучка не сработала: нет сети или доступа.";
    }
  }

  async function groqFinish(key, mime) {
    const blob = new Blob(groqChunks, { type: mime || "audio/webm" });
    groqChunks = [];
    note("Распознаю…");
    try {
      const text = await groqTranscribe(blob, key);
      if (!text) { note("Ничего не расслышал."); return; }
      note("Думаю…");
      const reply = await hooks.ask(text);
      if (!reply) { note("Ответа не было, причина в чате."); return; }
      note("Озвучиваю…");
      const problem = await groqSpeak(plain(reply));
      note(problem || "");
    } catch (error) {
      note("Распознавание не сработало" + (error.status ? " (код " + error.status + ")" : "") + ".");
    } finally {
      groqRecorder = null;
      groqReleaseMic();
      if (hooks) hooks.listening(false);
    }
  }

  async function groqStart(h, reason) {
    hooks = h;
    if (!window.MediaRecorder || !navigator.mediaDevices) { note(reasonNote(reason, "Запись голоса на этой магнитоле недоступна.")); return; }
    const key = h.groqKey();
    let mic;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      note(reasonNote(reason, "Нет доступа к микрофону."));
      return;
    }
    groqStream = mic;
    groqChunks = [];
    const recorder = new MediaRecorder(mic);
    groqRecorder = recorder;
    recorder.ondataavailable = event => { if (event.data && event.data.size) groqChunks.push(event.data); };
    recorder.onstop = () => groqFinish(key, recorder.mimeType);
    recorder.start();
    h.listening(true);
    note(reasonNote(reason, "Говорите через Groq. Нажмите ещё раз, чтобы отправить."));
  }

  function stop() {
    groqCancel();
    const wasActive = active;
    active = false;
    busy = false;
    if (dc) { try { dc.close(); } catch (error) { /* уже закрыт */ } dc = null; }
    if (pc) { try { pc.close(); } catch (error) { /* уже закрыт */ } pc = null; }
    stopTracks();
    closeMeter();
    if (hooks && hooks.level) hooks.level(null);
    if (audio) { audio.pause(); audio.srcObject = null; }
    if (wasActive && hooks) hooks.listening(false);
  }

  // Ошибка подключения: статус и причина в одной строке. Ключ и тело ответа не выводятся целиком.
  function connectFailText(error) {
    const message = error && error.message ? String(error.message) : "";
    if ((error && error.status === 401) || /код 401/.test(message)) return "Не удалось подключиться: ключ не принят (401)";
    if ((error && error.status === 429) || /код 429/.test(message)) return "Не удалось подключиться: на счёте OpenAI закончились средства";
    if (error && error.name === "TypeError") return "Не удалось подключиться: нет сети на головном устройстве";
    return "Не удалось подключиться: " + (message || "ошибка");
  }

  async function start(h) {
    hooks = h;
    if (!available()) { note("На этой магнитоле голосовой режим недоступен: нет доступа к микрофону."); return; }
    const key = h.openaiKey();
    if (!key) {
      if (h.groqKey && h.groqKey()) { await groqStart(h, "Ключ OpenAI не задан"); return; }
      note("Укажите ключ OpenAI во вкладке «Ассистент» в Настройках."); return;
    }
    active = true;
    h.listening(true);
    note("Подключаюсь…");
    try {
      const secretResponse = await fetch(SECRETS_URL, {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify({ expires_after: { anchor: "created_at", seconds: 600 }, session: sessionConfig() })
      });
      const secret = await secretResponse.json();
      if (!secretResponse.ok) {
        const failure = new Error((secret.error && secret.error.message) || "сервер не выдал сессию");
        failure.status = secretResponse.status;
        throw failure;
      }

      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (!active) { stopTracks(); return; }   // чат закрыли, пока спрашивали доступ к микрофону

      startMeter(stream);
      pc = new RTCPeerConnection();
      pc.ontrack = (event) => {
        if (!audio) {
          audio = document.createElement("audio");
          audio.autoplay = true;
          document.body.append(audio);
        }
        audio.srcObject = event.streams[0];
      };
      stream.getTracks().forEach(track => pc.addTrack(track, stream));
      dc = pc.createDataChannel("oai-events");
      dc.onopen = () => note("Слушаю…");
      dc.onmessage = (event) => {
        try { onEvent(JSON.parse(event.data)); } catch (error) { /* не JSON — пропускаем */ }
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const sdpResponse = await fetch(CALLS_URL, {
        method: "POST",
        body: offer.sdp,
        headers: { Authorization: "Bearer " + secret.value, "Content-Type": "application/sdp" }
      });
      if (!sdpResponse.ok) {
        const body = await sdpResponse.text().catch(() => "");
        let detail = body;
        try { const parsed = JSON.parse(body); detail = (parsed.error && parsed.error.message) || body; } catch (e) { /* ответ не JSON */ }
        throw new Error("канал не открылся (код " + sdpResponse.status + (detail ? ": " + String(detail).slice(0, 200) : "") + ")");
      }
      await pc.setRemoteDescription({ type: "answer", sdp: await sdpResponse.text() });
    } catch (error) {
      const reason = connectFailText(error);
      stop();
      if (h.groqKey && h.groqKey()) { await groqStart(h, reason); return; }
      note(reason);
    }
  }

  function toggle(h) {
    if (groqRecorder) { groqStopRecording(); return; }
    if (active) { stop(); note(""); return; }
    start(h);
  }

  // Проверка ключа тем же запросом, что и голосовой режим. Сессия живёт минуту и нигде не используется.
  async function checkKey(key) {
    const response = await fetch(SECRETS_URL, {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ expires_after: { anchor: "created_at", seconds: 60 }, session: sessionConfig() })
    });
    let message = "";
    try { const body = await response.json(); message = (body.error && body.error.message) || ""; } catch (error) { /* ответ не JSON */ }
    return { ok: response.ok, status: response.status, message: String(message).slice(0, 160) };
  }

  // Проверка озвучки из настроек: короткая фраза выбранным голосом. Без микрофона и без OpenAI.
  function checkSpeech(signal) {
    hooks = window.assistantVoiceHooks;
    return groqSpeak("Проверка озвучки.", signal);
  }

  window.assistantVoice = { toggle, stop, isActive: () => active || !!groqRecorder, checkKey, checkSpeech };
})();
