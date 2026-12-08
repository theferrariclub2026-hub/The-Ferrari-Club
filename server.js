const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_WS_URL = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${API_KEY}`;

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

function pcmToWavBase64(pcmBuffers, sampleRate = 24000) {
  const pcmData = Buffer.concat(pcmBuffers);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmData.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmData.length, 40);
  return Buffer.concat([header, pcmData]).toString('base64');
}

io.on('connection', (socket) => {
  let geminiWs = null;
  let currentRoom = null;
  let currentMode = 'call';
  let isSelfTest = false;
  let audioOutChunks = [];
  let pendingChunks = [];

  function sendPcmToGemini(pcmBase64) {
    geminiWs.send(JSON.stringify({
      realtimeInput: {
        mediaChunks: [{ mimeType: 'audio/pcm;rate=16000', data: pcmBase64 }]
      }
    }));
  }

  socket.on('join-room', ({ room, targetLang, selfTest }) => {
    currentRoom = room;
    isSelfTest = !!selfTest;
    socket.join(room);

    if (geminiWs) geminiWs.close();
    pendingChunks = [];
    audioOutChunks = [];

    geminiWs = new WebSocket(GEMINI_WS_URL);

    geminiWs.on('open', () => {
      geminiWs.send(JSON.stringify({
        setup: {
          model: 'models/gemini-4-live-translate',
          generationConfig: { responseModalities: ['AUDIO'] },
          targetLanguageCode: targetLang
        }
      }));
      while (pendingChunks.length > 0) {
        sendPcmToGemini(pendingChunks.shift());
      }
    });

    geminiWs.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        const parts = msg?.serverContent?.modelTurn?.parts || [];
        for (const part of parts) {
          if (part.inlineData?.data) {
            audioOutChunks.push(Buffer.from(part.inlineData.data, 'base64'));
          }
        }
        if (msg?.serverContent?.turnComplete && audioOutChunks.length > 0) {
          const wavBase64 = pcmToWavBase64(audioOutChunks, 24000);
          audioOutChunks = [];
          const payload = { audioBase64: wavBase64, mode: currentMode };
          if (isSelfTest) {
            socket.emit('translated-audio', payload);
          } else if (currentRoom) {
            socket.to(currentRoom).emit('translated-audio', payload);
          }
        }
      } catch (e) {
        console.error('Parse error:', e.message);
      }
    });

    geminiWs.on('error', (err) => {
      console.error('Gemini WS Error:', err.message);
      socket.emit('status-error', 'সার্ভার সংযোগে সমস্যা: ' + err.message);
    });
  });

  socket.on('pcm-chunk', ({ pcmBase64, mode }) => {
    currentMode = mode || 'call';
    if (!geminiWs) return;
    if (geminiWs.readyState === WebSocket.OPEN) {
      sendPcmToGemini(pcmBase64);
    } else if (geminiWs.readyState === WebSocket.CONNECTING) {
      pendingChunks.push(pcmBase64);
    }
  });

  socket.on('flush-voice', () => {
    if (geminiWs && geminiWs.readyState === WebSocket.OPEN) {
      geminiWs.send(JSON.stringify({ clientContent: { turnComplete: true } }));
    }
  });

  socket.on('disconnect', () => {
    if (geminiWs) geminiWs.close();
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
