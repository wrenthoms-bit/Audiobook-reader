import type { GoogleGenAI } from '@google/genai';
import type { VoiceName } from './bookConfig';
import { base64ToUint8Array, pcmToWav } from './encoding';

export const TTS_MODEL = 'gemini-3.8-flash-tts';

/** Narrates text with Gemini and returns the bytes of a WAV file. */
export async function synthesizeSpeech(
  ai: GoogleGenAI,
  { text, voice, tonePrompt }: { text: string; voice: VoiceName; tonePrompt: string }
): Promise<Uint8Array> {
  // Gemini 3.8 TTS reads the text as a verbatim transcript, so tone
  // guidance is passed as a style annotation rather than in the text.
  const interaction = await ai.interactions.create({
    model: TTS_MODEL,
    input: [
      {
        type: 'user_input',
        content: [
          {
            type: 'text',
            text: text.trim(),
            annotations: [{ type: 'speech_metadata', style: tonePrompt }],
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [{ voice }],
    },
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('No audio returned from Gemini TTS API');
  }

  // Audio arrives as a WAV file by default; wrap it only if raw PCM came back
  const bytes = base64ToUint8Array(audio.data);
  const isWav = String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF';
  return isWav ? bytes : new Uint8Array(pcmToWav(bytes, audio.sample_rate || 24000, audio.channels || 1));
}

export function isQuotaError(error: any): boolean {
  const message = String(error?.message || error || '');
  return (
    error?.status === 429 ||
    error?.status === 'RESOURCE_EXHAUSTED' ||
    message.includes('429') ||
    message.includes('quota') ||
    message.includes('RESOURCE_EXHAUSTED')
  );
}

/** Google's own explanation of a failed request; the SDK's message leaves it out. */
export function describeApiError(error: any): string {
  try {
    const parsed = JSON.parse(error.body);
    const message = (Array.isArray(parsed) ? parsed[0] : parsed)?.error?.message;
    if (message) return message;
  } catch {
    // Not an API error with a JSON body
  }
  return String(error?.message || error || '');
}
