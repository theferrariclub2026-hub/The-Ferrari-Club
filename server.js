<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Bangla ↔ Uzbek Translator</title>
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <script src="https://cdn.socket.io/4.7.5/socket.io.min.js"></script>
  <style>
    body {
      font-family: 'Segoe UI', sans-serif;
      background: #0f172a;
      color: #f8fafc;
      margin: 0;
      padding: 12px;
      display: flex;
      justify-content: center;
    }
    .app {
      background: #1e293b;
      padding: 18px;
      border-radius: 18px;
      width: 100%;
      max-width: 420px;
      box-shadow: 0 10px 25px rgba(0,0,0,0.4);
    }
    h2 { margin: 0 0 12px; text-align: center; color: #38bdf8; font-size: 20px; }
    label { font-size: 12px; color: #94a3b8; display: block; margin-top: 8px; }
    select, input, button {
      width: 100%;
      padding: 12px;
      margin: 6px 0;
      border-radius: 10px;
      border: none;
      font-size: 14px;
      box-sizing: border-box;
    }
    select, input { background: #334155; color: white; }
    .btn-mic { background: #f59e0b; color: #0f172a; font-weight: bold; cursor: pointer; }
    .btn-call { background: #22c55e; color: white; font-weight: bold; cursor: pointer; }
    .btn-end { background: #ef4444; color: white; font-weight: bold; cursor: pointer; display: none; }
    .btn-voice { background: #3b82f6; color: white; font-weight: bold; cursor: pointer; user-select: none; }
    .btn-voice:active { background: #1d4ed8; }
    .test-row {
      display: flex;
      align-items: center;
      gap: 8px;
      background: #0f172a;
      padding: 8px 12px;
      border-radius: 10px;
      margin: 6px 0;
      font-size: 13px;
    }
    .test-row input { width: auto; margin: 0; }
    .chat-box {
      background: #0f172a;
      height: 170px;
      overflow-y: auto;
      border-radius: 12px;
      padding: 10px;
      margin: 10px 0;
      font-size: 14px;
      text-align: left;
    }
    .msg {
      background: #334155;
      padding: 8px 10px;
      border-radius: 10px;
      margin-bottom: 8px;
    }
    .msg small { color: #94a3b8; display: block; font-size: 11px; }
    .text-row { display: flex; gap: 6px; }
    .text-row input { flex: 1; margin: 0; }
    .text-row button { width: 80px; margin: 0; background: #0ea5e9; color: white; font-weight: bold; cursor: pointer; }
    .status {
      text-align: center;
      font-size: 13px;
      color: #38bdf8;
      margin-top: 8px;
      min-height: 18px;
    }
  </style>
</head>
<body>
  <div class="app">
    <h2>Bangla ↔ Uzbek Live Translator</h2>

    <button id="enableMicBtn" class="btn-mic">1. Allow Microphone Access</button>

    <label>Select Your Language:</label>
    <select id="myLang">
      <option value="bn">Bengali (I speak/type Bengali → Uzbek)</option>
      <option value="uz">Uzbek (I speak/type Uzbek → Bengali)</option>
    </select>

    <label>Room Code (Must be same for both):</label>
    <input type="text" id="roomCode" value="love-room-1" placeholder="Enter room code" />

    <div class="test-row">
      <input type="checkbox" id="selfTestCheck" checked />
      <label for="selfTestCheck" style="margin:0; color:#e2e8f0;">Self-Test Mode (Hear & see your own translation)</label>
    </div>

    <button id="startCallBtn" class="btn-call">Start Live Audio Call</button>
    <button id="endCallBtn" class="btn-end">End Live Audio Call</button>

    <button id="voiceMsgBtn" class="btn-voice">Hold to Send Voice Message</button>

    <div class="chat-box" id="chatBox">
      <div style="color:#64748b; text-align:center; margin-top:60px;">Translated messages will appear here...</div>
    </div>

    <div class="text-row">
      <input type="text" id="textInput" placeholder="Type message in Bengali or Uzbek..." />
      <button id="sendTextBtn">Send</button>
    </div>

    <div class="status" id="statusText">Ready. Tap "1. Allow Microphone Access" for voice/call.</div>
  </div>

  <script>
    if (window.Telegram?.WebApp) window.Telegram.WebApp.expand();

    const socket = io();
    const statusText = document.getElementById('statusText');
    const chatBox = document.getElementById('chatBox');
    const enableMicBtn = document.getElementById('enableMicBtn');
    const startCallBtn = document.getElementById('startCallBtn');
    const endCallBtn = document.getElementById('endCallBtn');
    const voiceMsgBtn = document.getElementById('voiceMsgBtn');
    const textInput = document.getElementById('textInput');
    const sendTextBtn = document.getElementById('sendTextBtn');

    let micStream = null;
    let voiceRecorder = null;
    let voiceChunks = [];
    let isCallActive = false;
    let firstMsg = true;

    function syncSettings() {
      socket.emit('update-settings', {
        room: document.getElementById('roomCode').value.trim(),
        myLang: document.getElementById('myLang').value,
        selfTest: document.getElementById('selfTestCheck').checked
      });
    }

    document.getElementById('myLang').onchange = syncSettings;
    document.getElementById('roomCode').onchange = syncSettings;
    document.getElementById('selfTestCheck').onchange = syncSettings;
    socket.on('connect', syncSettings);

    function addChatMessage(title, original, translated, audioBase64) {
      if (firstMsg) { chatBox.innerHTML = ''; firstMsg = false; }
      const div = document.createElement('div');
      div.className = 'msg';
      div.innerHTML = `<small>${title}: ${original}</small><strong>${translated}</strong>`;
      if (audioBase64) {
        const playBtn = document.createElement('button');
        playBtn.innerText = '🔊 Play Voice';
        playBtn.style.cssText = 'padding:5px 10px; margin-top:5px; width:auto; font-size:12px; background:#22c55e; color:white; cursor:pointer;';
        playBtn.onclick = () => new Audio('data:audio/mp3;base64,' + audioBase64).play();
        div.appendChild(document.createElement('br'));
        div.appendChild(playBtn);
      }
      chatBox.appendChild(div);
      chatBox.scrollTop = chatBox.scrollHeight;
    }

    // 1. Allow Microphone
    enableMicBtn.onclick = async () => {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        enableMicBtn.style.background = '#10b981';
        enableMicBtn.style.color = 'white';
        enableMicBtn.innerText = 'Microphone Enabled ✓';
        statusText.innerText = 'Microphone ready! You can now call or send voice.';
      } catch (e) {
        statusText.innerText = 'Mic blocked! Tap top-right menu (⋮) -> Open in Chrome.';
      }
    };

    // 2. Send Text Message
    function sendText() {
      const text = textInput.value.trim();
      if (!text) return;
      syncSettings();
      textInput.value = '';
      statusText.innerText = 'Translating text...';
      socket.emit('send-text', { text });
    }
    sendTextBtn.onclick = sendText;
    textInput.addEventListener('keypress', (e) => { if (e.key === 'Enter') sendText(); });

    // Send audio blob helper
    function sendAudioBlob(blob, mode) {
      if (blob.size < 1000) return;
      const reader = new FileReader();
      reader.readAsDataURL(blob);
      reader.onloadend = () => {
        const base64 = reader.result.split(',')[1];
        socket.emit('send-audio', { audioBase64: base64, mimeType: blob.type || 'audio/webm', mode });
      };
    }

    // 3. Hold to Send Voice Message
    async function startVoiceMsg() {
      if (!micStream) {
        statusText.innerText = 'Tap "1. Allow Microphone Access" first!';
        return;
      }
      syncSettings();
      voiceChunks = [];
      voiceRecorder = new MediaRecorder(micStream);
      voiceRecorder.ondataavailable = (e) => { if (e.data.size > 0) voiceChunks.push(e.data); };
      voiceRecorder.onstop = () => {
        const blob = new Blob(voiceChunks, { type: voiceRecorder.mimeType });
        sendAudioBlob(blob, 'voice');
      };
      voiceRecorder.start();
      statusText.innerText = 'Recording voice... Release to send';
    }

    function stopVoiceMsg() {
      if (voiceRecorder && voiceRecorder.state === 'recording') {
        voiceRecorder.stop();
        statusText.innerText = 'Translating voice...';
      }
    }

    voiceMsgBtn.addEventListener('mousedown', startVoiceMsg);
    voiceMsgBtn.addEventListener('mouseup', stopVoiceMsg);
    voiceMsgBtn.addEventListener('touchstart', (e) => { e.preventDefault(); startVoiceMsg(); });
    voiceMsgBtn.addEventListener('touchend', (e) => { e.preventDefault(); stopVoiceMsg(); });

    // 4. Live Audio Call
    startCallBtn.onclick = async () => {
      if (!micStream) await enableMicBtn.onclick();
      if (!micStream) return;
      syncSettings();
      isCallActive = true;
      startCallBtn.style.display = 'none';
      endCallBtn.style.display = 'block';
      statusText.innerText = 'Live Call Active... Speak now';

      function recordLoop() {
        if (!isCallActive) return;
        const rec = new MediaRecorder(micStream);
        const chunks = [];
        rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
        rec.onstop = () => {
          const blob = new Blob(chunks, { type: rec.mimeType });
          sendAudioBlob(blob, 'call');
          if (isCallActive) recordLoop();
        };
        rec.start();
        setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, 3500);
      }
      recordLoop();
    };

    endCallBtn.onclick = () => {
      isCallActive = false;
      startCallBtn.style.display = 'block';
      endCallBtn.style.display = 'none';
      statusText.innerText = 'Call ended.';
    };

    // Receive Translated Message & Auto-Play Voice
    socket.on('receive-message', (data) => {
      statusText.innerText = 'Translated & Received!';
      addChatMessage('Received', data.originalText, data.translatedText, data.audioBase64);
      if (data.audioBase64) {
        new Audio('data:audio/mp3;base64,' + data.audioBase64).play().catch(() => {});
      }
    });

    socket.on('sent-confirm', (data) => {
      statusText.innerText = 'Sent & Translated!';
      addChatMessage('You Sent', data.originalText, data.translatedText, null);
    });

    socket.on('status-info', (msg) => { statusText.innerText = msg; });
    socket.on('status-error', (msg) => { statusText.innerText = msg; });
  </script>
</body>
</html>
