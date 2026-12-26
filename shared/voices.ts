import type { CustomVoice } from './bookConfig';
import { TTS_MODEL } from './tts';

// Called over REST because the installed SDK does not know `base_voice` yet
const VOICES_URL = 'https://generativelanguage.googleapis.com/v1beta/voices';

export interface VoiceDesign {
  /** Name shown in the cast list */
  name: string;
  /** The voice to create, or what to change about the base voice */
  description: string;
  /** Existing voice to start from; Google only allows this on paid keys */
  baseVoice?: string;
}

export interface LibraryVoice extends CustomVoice {
  /** Accent, language and character of the voice, for display and searching */
  details: string;
}

async function callVoicesApi(apiKey: string, query: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(`${VOICES_URL}${query}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error?.message || `Google answered with error ${res.status}.`);
  return data;
}

function languageName(code: unknown): string {
  if (typeof code !== 'string' || !code) return '';
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || code;
  } catch {
    return code;
  }
}

/** Every ready-made voice in Google's library. */
export async function listLibraryVoices(apiKey: string): Promise<LibraryVoice[]> {
  const voices: LibraryVoice[] = [];
  let pageToken = '';
  do {
    const query = new URLSearchParams({ type: 'prebuilt', page_size: '1000' });
    if (pageToken) query.set('page_token', pageToken);
    const page = await callVoicesApi(apiKey, `?${query}`);
    for (const v of page?.voices || []) {
      if (!v.id) continue;
      const details = [v.accent, languageName(v.language_code), v.gender, v.persona, v.description];
      voices.push({ id: v.id, name: v.display_name || v.id, details: [...new Set(details.filter(Boolean))].join(' · ') });
    }
    pageToken = page?.next_page_token || '';
  } while (pageToken);
  return voices;
}

/** Creates a voice in the key owner's Google project. */
export async function createVoice(apiKey: string, design: VoiceDesign): Promise<CustomVoice> {
  const voice = await callVoicesApi(apiKey, '', {
    method: 'POST',
    body: JSON.stringify({
      store: true,
      voice: {
        type: 'prompted',
        model: TTS_MODEL,
        display_name: design.name,
        prompted: { input: design.description, ...(design.baseVoice && { base_voice: design.baseVoice }) },
      },
    }),
  });
  if (!voice?.id) throw new Error('Google did not return a voice.');
  return { id: voice.id, name: design.name };
}
