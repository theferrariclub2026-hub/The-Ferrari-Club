const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e7 });

const API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${API_KEY}`;

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

function getLangName(code) {
  return code === 'uz' ? 'Uzbek' : 'Bengali';
}

// টেক্সট অনুবাদ
async function translateText(text, sourceLang, targetLang) {
  const srcName = getLangName(sourceLang);
  const tgtName = getLangName(targetLang);

  const res = await fetch(GEMINI_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [{
          text: `Translate the following ${srcName} message into natural, conversational ${tgtName}. Return ONLY the ${tgtName} translation, nothing else:\n\n${text}`
        }]
      }]
    })
  });

  const data = await res.json();
  if (data.error) throw new Error(data.error.message);
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
}

// ভয়েস অডিও থেকে অনুবাদ
async function translateAudio(audioBase64, mimeType, sourceLang, targetLang) {
  const srcName = getLangName(sourceLang);
  const tgtName = getLangName(targetLang);

  const res = await fetch(GEMINI_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [
          {
            text: `Listen to this ${srcName} audio. If it is silent, noise, or no clear words are spoken, reply ONLY with the word SILENT. Otherwise, translate what was spoken directly into natural ${tgtName}. Return ONLY the ${tgtName} translation text, nothing else.`
          },
          {
            inlineData: {
              mimeType: mimeType || 'audio/webm',
              data: audioBase64
            }
          }
        ]
      }]
    })
  });

  const data = await res.json();
  if (data.error) throw new Error(data.error.message);
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
}

// অনুবাদ করা টেক্সটকে ভয়েসে (MP3) রূপান্তর
async function textToSpeechBase64(text, lang) {
  try {
    const cleanText = text.replace(/[*_#`]/g, '').trim();
    if (!cleanText) return null;

    const chunks = [];
    let remaining = cleanText;
    while (remaining.length > 0) {
      if (remaining.length <= 180) {
        chunks.push(remaining);
        break;
      }
      let idx = remaining.lastIndexOf(' ', 180);
      if (idx <= 0) idx = 180;
      chunks.push(remaining.slice(0, idx));
      remaining = remaining.slice(idx).trim();
    }

    const buffers = [];
    for (const chunk of chunks) {
      const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(chunk)}&tl=${lang}&client=tw-ob`;
      const response = await fetch(ttsUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0' }
      });
      if (response.ok) {
        const arrayBuf = await response.arrayBuffer();
        buffers.push(Buffer.from(arrayBuf));
      }
    }
    if (buffers.length === 0) return null;
    return Buffer.concat(buffers).toString('base64');
  } catch (e) {
    console.error('TTS error:', e.message);
    return null;
  }
}

io.on('connection', (socket) => {
  socket.data.room = 'love-room-1';
  socket.data.myLang = 'bn';
  socket.data.selfTest = true;
  socket.join('love-room-1');

  socket.on('update-settings', ({ room, myLang, selfTest }) => {
    if (socket.data.room) socket.leave(socket.data.room);
    socket.data.room = room || 'love-room-1';
    socket.data.myLang = myLang || 'bn';
    socket.data.selfTest = !!selfTest;
    socket.join(socket.data.room);
  });

  // ১. টেক্সট মেসেজ অনুবাদ ও পাঠানো
  socket.on('send-text', async ({ text }) => {
    try {
      const sourceLang = socket.data.myLang;
      const targetLang = sourceLang === 'bn' ? 'uz' : 'bn';
      const translatedText = await translateText(text, sourceLang, targetLang);
      if (!translatedText) return;

      const audioBase64 = await textToSpeechBase64(translatedText, targetLang);
      const payload = {
        mode: 'text',
        originalText: text,
        translatedText,
        targetLang,
        audioBase64
      };

      if (socket.data.selfTest) {
        socket.emit('receive-message', payload);
      } else {
        socket.to(socket.data.room).emit('receive-message', payload);
        socket.emit('sent-confirm', payload);
      }
    } catch (err) {
      socket.emit('status-error', 'API Error: ' + err.message);
    }
  });

  // ২. ভয়েস মেসেজ ও লাইভ কল অনুবাদ ও পাঠানো
  socket.on('send-audio', async ({ audioBase64, mimeType, mode }) => {
    try {
      const sourceLang = socket.data.myLang;
      const targetLang = sourceLang === 'bn' ? 'uz' : 'bn';
      const translatedText = await translateAudio(audioBase64, mimeType, sourceLang, targetLang);

      if (!translatedText || translatedText.toUpperCase().includes('SILENT')) {
        socket.emit('status-info', 'No speech detected. Speak clearly and try again.');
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

      if (socket.data.selfTest) {
        socket.emit('receive-message', payload);
      } else {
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
