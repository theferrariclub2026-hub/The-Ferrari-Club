const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e7 });

const API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${API_KEY}`;

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

function getLangName(code) {
  return code === 'uz' ? 'Uzbek' : 'Bengali';
}

async function translateText(text, sourceLang, targetLang) {
  const res = await fetch(GEMINI_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [{
          text: `Translate the following ${getLangName(sourceLang)} message into natural ${getLangName(targetLang)}. Return ONLY the translation:\n\n${text}`
        }]
      }]
    })
  });
  const data = await res.json();
  if (data.error) throw new Error(data.error.message);
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
}

async function translateAudio(audioBase64, mimeType, sourceLang, targetLang) {
  const res = await fetch(GEMINI_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [
          { text: `Listen to this ${getLangName(sourceLang)} audio. If silent/noise, reply ONLY: SILENT. Otherwise translate directly into natural ${getLangName(targetLang)}. Return ONLY the translation.` },
          { inlineData: { mimeType: mimeType || 'audio/webm', data: audioBase64 } }
        ]
      }]
    })
  });
  const data = await res.json();
  if (data.error) throw new Error(data.error.message);
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
}

// নির্ভরযোগ্য সার্ভার সাইড ভয়েস জেনারেটর (Telegram WebView-তে কাজ করার জন্য)
async function textToSpeechBase64(text, lang) {
  try {
    const clean = text.replace(/[*_#`]/g, '').trim().slice(0, 180);
    if (!clean) return null;

    // ১ম চেষ্টা: VoiceRSS / Google GTX এন্ডপয়েন্ট
    const url1 = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=${lang}&q=${encodeURIComponent(clean)}`;
    const r1 = await fetch(url1, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
    if (r1.ok) {
      const buf = Buffer.from(await r1.arrayBuffer());
      if (buf.length > 500) return buf.toString('base64');
    }

    // ২য় চেষ্টা: ব্যাকআপ এন্ডপয়েন্ট
    const url2 = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang}&q=${encodeURIComponent(clean)}`;
    const r2 = await fetch(url2, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (r2.ok) {
      const buf = Buffer.from(await r2.arrayBuffer());
      if (buf.length > 500) return buf.toString('base64');
    }
    return null;
  } catch (e) {
    return null;
  }
}

io.on('connection', (socket) => {
  socket.data.room = 'love-room-1';
  socket.data.myLang = 'bn';
  socket.data.selfTest = false;
  socket.join('love-room-1');

  socket.on('update-settings', ({ room, myLang, selfTest }) => {
    if (socket.data.room) socket.leave(socket.data.room);
    socket.data.room = room || 'love-room-1';
    socket.data.myLang = myLang || 'bn';
    socket.data.selfTest = !!selfTest;
    socket.join(socket.data.room);
  });

  socket.on('send-text', async ({ text }) => {
    try {
      const sourceLang = socket.data.myLang;
      const targetLang = sourceLang === 'bn' ? 'uz' : 'bn';
      const translatedText = await translateText(text, sourceLang, targetLang);
      if (!translatedText) return;
      const audioBase64 = await textToSpeechBase64(translatedText, targetLang);
      const payload = { mode: 'text', originalText: text, translatedText, targetLang, audioBase64 };
      if (socket.data.selfTest) socket.emit('receive-message', payload);
      else {
        socket.to(socket.data.room).emit('receive-message', payload);
        socket.emit('sent-confirm', payload);
      }
    } catch (err) {
      socket.emit('status-error', 'API Error: ' + err.message);
    }
  });

  socket.on('send-audio', async ({ audioBase64, mimeType, mode }) => {
    try {
      const sourceLang = socket.data.myLang;
      const targetLang = sourceLang === 'bn' ? 'uz' : 'bn';
      const translatedText = await translateAudio(audioBase64, mimeType, sourceLang, targetLang);
      if (!translatedText || translatedText.toUpperCase().includes('SILENT')) {
        socket.emit('status-info', 'No speech detected.');
        return;
      }
      const outAudioBase64 = await textToSpeechBase64(translatedText, targetLang);
      const payload = {
        mode,
        originalText: mode === 'call' ? '(Live Voice)' : '(Voice Message)',
        translatedText,
        targetLang,
        audioBase64: outAudioBase64
      };
      if (socket.data.selfTest) socket.emit('receive-message', payload);
      else {
        socket.to(socket.data.room).emit('receive-message', payload);
        socket.emit('sent-confirm', payload);
      }
    } catch (err) {
      socket.emit('status-error', 'API Error: ' + err.message);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
