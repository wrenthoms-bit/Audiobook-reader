import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { detectBookFileType, parseBookFile } from './shared/bookParser';
import { uint8ArrayToBase64 } from './shared/encoding';
import { describeApiError, isQuotaError, synthesizeSpeech } from './shared/tts';
import { createVoice, listLibraryVoices } from './shared/voices';
import {
  DEFAULT_TONE_PRESET,
  DEFAULT_VOICE,
  MAX_TONE_PROMPT_LENGTH,
  TONE_PRESETS,
  isVoiceName,
} from './shared/bookConfig';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// In-memory cache for synthesized audio clips
const audioCache = new Map<string, string>();
let ttsQuotaExceededUntil = 0;

let aiClient: GoogleGenAI | null = null;
function getGenAI(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    hasApiKey: Boolean(process.env.GEMINI_API_KEY),
  });
});

// Google's voice library, and voices created from a description
app.all('/api/voices', async (req, res) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return res.status(400).json({ error: 'GEMINI_API_KEY is not configured.' });
  try {
    if (req.method !== 'POST') return res.json({ voices: await listLibraryVoices(apiKey) });
    const { name, description, baseVoice } = req.body;
    if (typeof description !== 'string' || !description.trim()) {
      return res.status(400).json({ error: 'A description of the voice is required.' });
    }
    return res.json({ voice: await createVoice(apiKey, { name: String(name || 'Custom voice'), description, baseVoice }) });
  } catch (err: any) {
    return res.status(502).json({ error: err?.message || 'The voice request failed.' });
  }
});

// TTS Narration API Endpoint
app.post('/api/tts/synthesize', async (req, res) => {
  const { text } = req.body;
  const voice = isVoiceName(req.body.voice) ? req.body.voice : DEFAULT_VOICE;
  // Tone guidance comes from the book config (or a tone preset) on the client
  const toneGuidance =
    typeof req.body.tonePrompt === 'string' && req.body.tonePrompt.trim()
      ? req.body.tonePrompt.trim().slice(0, MAX_TONE_PROMPT_LENGTH)
      : TONE_PRESETS[DEFAULT_TONE_PRESET].prompt;

  if (!text || typeof text !== 'string') {
    return res.status(400).json({ error: 'Text prompt is required.' });
  }

  // Create cache key
  const cacheKey = `${voice}_${toneGuidance}_${text.trim()}`;
  if (audioCache.has(cacheKey)) {
    return res.json({
      success: true,
      audioBase64: audioCache.get(cacheKey),
      mimeType: 'audio/wav',
      sampleRate: 24000,
      cached: true,
    });
  }

  // If in quota cooldown, bypass calling Gemini API and use browser voice engine
  if (Date.now() < ttsQuotaExceededUntil) {
    const remainingSeconds = Math.max(1, Math.ceil((ttsQuotaExceededUntil - Date.now()) / 1000));
    return res.status(200).json({
      success: false,
      fallback: true,
      isQuotaExhausted: true,
      remainingCooldownSeconds: remainingSeconds,
      message: 'Gemini TTS daily quota active. Seamlessly using browser high-fidelity speech engine.',
    });
  }

  const ai = getGenAI();
  if (!ai) {
    return res.status(200).json({
      success: false,
      fallback: true,
      message: 'GEMINI_API_KEY is not configured. Falling back to client-side speech engine.',
    });
  }

  try {
    const wavBase64 = uint8ArrayToBase64(
      await synthesizeSpeech(ai, { text, voice, tonePrompt: toneGuidance })
    );

    // Cache result
    audioCache.set(cacheKey, wavBase64);

    return res.json({
      success: true,
      audioBase64: wavBase64,
      mimeType: 'audio/wav',
      sampleRate: 24000,
      cached: false,
    });
  } catch (error: any) {
    const errorMsg = describeApiError(error);
    if (isQuotaError(error)) {
      // Set cooldown for 60 seconds to avoid repeating failed 429 calls
      ttsQuotaExceededUntil = Date.now() + 60000;
      console.warn('Gemini TTS quota exceeded. Switching seamlessly to browser voice engine.');
      return res.status(200).json({
        success: false,
        fallback: true,
        isQuotaExhausted: true,
        remainingCooldownSeconds: 60,
        message: 'Gemini TTS quota exceeded. Using browser voice engine.',
      });
    }

    console.warn('Gemini TTS synthesis error, using fallback:', errorMsg);
    return res.status(200).json({
      success: false,
      fallback: true,
      error: errorMsg,
      message: 'Falling back to atmospheric client speech engine.',
    });
  }
});

// PDF, EPUB & Markdown Book Upload and Parsing Endpoint
app.post('/api/books/parse', async (req, res) => {
  const { fileBase64, fileName, fileType } = req.body;

  if (!fileBase64 || !fileName) {
    return res.status(400).json({ error: 'fileBase64 and fileName are required.' });
  }

  const bookType = ['pdf', 'epub', 'markdown'].includes(fileType) ? fileType : detectBookFileType(fileName);
  if (!bookType) {
    return res.status(400).json({ error: 'Unsupported file type. Please provide a .pdf, .epub, or .md file.' });
  }

  try {
    const bytes = new Uint8Array(Buffer.from(fileBase64, 'base64'));
    const parsed = await parseBookFile(bytes, fileName, bookType, getGenAI());
    return res.json({ success: true, ...parsed });
  } catch (error: any) {
    console.error('Book parsing server error:', error);
    return res.status(500).json({
      error: error.message || 'Failed to process the uploaded book file.',
    });
  }
});

async function startServer() {
  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Lectern audiobook server running on port ${PORT}`);
  });
}

startServer();
