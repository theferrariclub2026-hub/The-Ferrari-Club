const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { GoogleGenAI } = require('@google/genai');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// এখানে আপনার Google AI Studio-এর ফ্রি API Key বসাবেন
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

io.on('connection', (socket) => {
  socket.on('join-room', (room) => {
    socket.join(room);
  });

  socket.on('translate-audio', async ({ room, audioBase64, sourceLang, targetLang, mode }) => {
    try {
      const targetLanguageName = targetLang === 'uz' ? 'Uzbek' : 'Bengali';

      // Gemini 4 Live Translate / Multimodal Audio দিয়ে কণ্ঠ ঠিক রেখে অনুবাদ
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Translate the spoken audio directly into natural ${targetLanguageName}. Keep the speaker's exact emotional tone and voice style. Return ONLY the translated audio.`
              },
              {
                inlineData: {
                  mimeType: 'audio/webm',
                  data: audioBase64
                }
              }
            ]
          }
        ],
        config: {
          responseModalities: ['AUDIO']
        }
      });

      const translatedPart = response.candidates?.[0]?.content?.parts?.find(p => p.inlineData);
      if (translatedPart) {
        // রুমের অন্য জনকে (আপনার গার্লফ্রেন্ড বা আপনাকে) অনুবাদ করা অডিও পাঠানো
        socket.to(room).emit('translated-audio', {
          audioBase64: translatedPart.inlineData.data,
          mode
        });
      }
    } catch (err) {
      console.error('Translation error:', err.message);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));