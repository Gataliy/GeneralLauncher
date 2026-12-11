// Голосовой режим ассистента: разговор через OpenAI Realtime (WebRTC).
// Речь с микрофона распознаёт Realtime, фраза уходит в ask() ассистента тем же путём, что и текст,
// поэтому команды и подтверждения работают как обычно. Ответ читает голос Realtime.
// У Realtime нет инструментов: команды машины выполняет только лаунчер.
(function () {
  "use strict";

  const SECRETS_URL = "https://api.openai.com/v1/realtime/client_secrets";
  const CALLS_URL = "https://api.openai.com/v1/realtime/calls";
  const MODEL = "gpt-realtime-2.1";   // проверить доступность модели в документации OpenAI
  const SPEAK_MAX = 600;              // длиннее не читаем вслух; полный текст остаётся в чате

  let pc = null, dc = null, stream = null, audio = null;
  let active = false, busy = false, hooks = null;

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
      await hooks.ask(text);
      const reply = plain(hooks.lastReply());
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

  function onEvent(event) {
    switch (event.type) {
      case "input_audio_buffer.speech_started":
        note("Слушаю…");
        break;
      case "conversation.item.input_audio_transcription.completed": {
        const text = String(event.transcript || "").trim();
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

  function stop() {
    const wasActive = active;
    active = false;
    busy = false;
    if (dc) { try { dc.close(); } catch (error) { /* уже закрыт */ } dc = null; }
    if (pc) { try { pc.close(); } catch (error) { /* уже закрыт */ } pc = null; }
    stopTracks();
    if (audio) { audio.pause(); audio.srcObject = null; }
    if (wasActive && hooks) hooks.listening(false);
  }

  async function start(h) {
    hooks = h;
    if (!available()) { note("На этой магнитоле голосовой режим недоступен: нет доступа к микрофону."); return; }
    const key = h.openaiKey();
    if (!key) { note("Укажите ключ OpenAI во вкладке «Ассистент» в Настройках."); return; }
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
      if (!secretResponse.ok) throw new Error((secret.error && secret.error.message) || "сервер не выдал сессию");

      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (!active) { stopTracks(); return; }   // чат закрыли, пока спрашивали доступ к микрофону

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
      if (!sdpResponse.ok) throw new Error("канал не открылся");
      await pc.setRemoteDescription({ type: "answer", sdp: await sdpResponse.text() });
    } catch (error) {
      note("Голос не подключился: " + (error && error.message ? error.message : "ошибка"));
      stop();
    }
  }

  function toggle(h) {
    if (active) { stop(); note(""); return; }
    start(h);
  }

  window.assistantVoice = { toggle, stop, isActive: () => active };
})();
