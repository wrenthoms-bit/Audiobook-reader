import type { GoogleGenAI } from '@google/genai';
import type { BookConfig, CustomVoice, VoiceName } from '../../shared/bookConfig';
import { base64ToUint8Array, uint8ArrayToBase64 } from '../../shared/encoding';
import type { LibraryVoice, VoiceDesign } from '../../shared/voices';
import { getGeminiKey } from './geminiKey';

/**
 * True in the GitHub Pages build (`npm run build:pages`), which has no server:
 * narration and book parsing then run in the browser instead of via /api.
 */
export const IS_STATIC_SITE = import.meta.env.MODE === 'pages';

const QUOTA_COOLDOWN_SECONDS = 60;

export interface SpeechRequest {
  text: string;
  voice: VoiceName;
  tonePrompt: string;
}

export interface SpeechResponse {
  wav?: Uint8Array;
  isQuotaExhausted?: boolean;
  retryAfterSeconds?: number;
  errorMessage?: string;
}

let client: { key: string; ai: GoogleGenAI } | null = null;

/** Gemini client for the key saved in this browser, or null without a key. */
async function getBrowserClient(): Promise<GoogleGenAI | null> {
  const key = getGeminiKey();
  if (!key) return null;
  if (client?.key !== key) {
    const { GoogleGenAI } = await import('@google/genai');
    client = { key, ai: new GoogleGenAI({ apiKey: key }) };
  }
  return client.ai;
}

export async function requestSpeech(request: SpeechRequest): Promise<SpeechResponse> {
  if (IS_STATIC_SITE) return requestSpeechFromGemini(request);

  const res = await fetch('/api/tts/synthesize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  const data = await res.json();
  if (data.success && data.audioBase64) return { wav: base64ToUint8Array(data.audioBase64) };
  return {
    isQuotaExhausted: data.isQuotaExhausted,
    retryAfterSeconds: data.remainingCooldownSeconds,
    errorMessage: data.error || data.message,
  };
}

async function requestSpeechFromGemini(request: SpeechRequest): Promise<SpeechResponse> {
  const ai = await getBrowserClient();
  if (!ai) return { errorMessage: 'no Gemini key has been added yet.' };

  const { synthesizeSpeech, isQuotaError, describeApiError } = await import('../../shared/tts');
  try {
    return { wav: await synthesizeSpeech(ai, request) };
  } catch (err: any) {
    console.warn('Gemini TTS error:', err);
    if (isQuotaError(err)) {
      return {
        isQuotaExhausted: true,
        retryAfterSeconds: QUOTA_COOLDOWN_SECONDS,
        errorMessage: 'Gemini TTS quota exceeded.',
      };
    }
    const message = describeApiError(err);
    return {
      errorMessage: /API key|API_KEY/i.test(message) ? 'Google did not accept the saved Gemini key.' : message,
    };
  }
}

function requireBrowserKey(): string {
  const key = getGeminiKey();
  if (!key) throw new Error('Add your Gemini key first.');
  return key;
}

async function voicesFromServer(init?: RequestInit): Promise<any> {
  const res = await fetch('/api/voices', init);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not reach the voice library.');
  return data;
}

export async function fetchLibraryVoices(): Promise<LibraryVoice[]> {
  if (!IS_STATIC_SITE) return (await voicesFromServer()).voices;
  const { listLibraryVoices } = await import('../../shared/voices');
  return listLibraryVoices(requireBrowserKey());
}

export async function requestNewVoice(design: VoiceDesign): Promise<CustomVoice> {
  if (!IS_STATIC_SITE) {
    const headers = { 'Content-Type': 'application/json' };
    return (await voicesFromServer({ method: 'POST', headers, body: JSON.stringify(design) })).voice;
  }
  const { createVoice } = await import('../../shared/voices');
  return createVoice(requireBrowserKey(), design);
}

export async function parseUploadedBook(file: File): Promise<BookConfig> {
  const bytes = new Uint8Array(await file.arrayBuffer());

  if (IS_STATIC_SITE) {
    const { detectBookFileType, parseBookFile } = await import('../../shared/bookParser');
    const fileType = detectBookFileType(file.name);
    if (!fileType) throw new Error('Unsupported file type. Please provide a .pdf, .epub, or .md file.');
    if (fileType === 'pdf') {
      // pdf.js needs to be told where its worker script lives in the browser
      const [{ PDFParse }, { default: workerUrl }] = await Promise.all([
        import('pdf-parse'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ]);
      PDFParse.setWorker(workerUrl);
    }
    return (await parseBookFile(bytes, file.name, fileType, await getBrowserClient())).book;
  }

  const res = await fetch('/api/books/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileBase64: uint8ArrayToBase64(bytes), fileName: file.name }),
  });
  const data = await res.json();
  if (!res.ok || !data.success || !data.book) {
    throw new Error(data.error || 'Failed to parse book content.');
  }
  return data.book;
}
