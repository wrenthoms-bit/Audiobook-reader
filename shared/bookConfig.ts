/**
 * Book config: the single format every book uses, whether it is bundled with
 * the app (src/books/*.book.json) or produced by uploading a PDF/EPUB/Markdown
 * file. Shared by the client and the server.
 */

export const BOOK_FORMAT_VERSION = 1;

// Gemini prebuilt TTS voices, with Google's own style label for each
export const VOICE_DESCRIPTIONS = {
  Zephyr: 'Bright',
  Puck: 'Upbeat',
  Charon: 'Informative',
  Kore: 'Firm',
  Fenrir: 'Excitable',
  Leda: 'Youthful',
  Orus: 'Firm',
  Aoede: 'Breezy',
  Callirrhoe: 'Easy-going',
  Autonoe: 'Bright',
  Enceladus: 'Breathy',
  Iapetus: 'Clear',
  Umbriel: 'Easy-going',
  Algieba: 'Smooth',
  Despina: 'Smooth',
  Erinome: 'Clear',
  Algenib: 'Gravelly',
  Rasalgethi: 'Informative',
  Laomedeia: 'Upbeat',
  Achernar: 'Soft',
  Alnilam: 'Firm',
  Schedar: 'Even',
  Gacrux: 'Mature',
  Pulcherrima: 'Forward',
  Achird: 'Friendly',
  Zubenelgenubi: 'Casual',
  Vindemiatrix: 'Gentle',
  Sadachbia: 'Lively',
  Sadaltager: 'Knowledgeable',
  Sulafat: 'Warm',
} as const;
type BuiltInVoice = keyof typeof VOICE_DESCRIPTIONS;
export const VOICES = Object.keys(VOICE_DESCRIPTIONS) as BuiltInVoice[];

/** A built-in voice, or the id of one of the book's custom voices. */
export type VoiceName = BuiltInVoice | (string & {});

/** A voice from Google's larger library, or one created from a description. */
export interface CustomVoice {
  id: string;
  name: string;
}

export const DEFAULT_VOICE: VoiceName = 'Charon';

// Procedural ambient soundscapes, named by mood rather than by story location
export const SOUNDSCAPES = [
  'rain',
  'city-night',
  'room-tone',
  'electrical-hum',
  'office',
  'deep-space',
  'shelter',
  're-entry',
  'campfire',
] as const;
export type Soundscape = (typeof SOUNDSCAPES)[number];

// Used when nothing is known about a chapter's setting. The rest only suit
// particular scenes, so they are never picked at random.
export const GENERIC_SOUNDSCAPES: Soundscape[] = ['rain', 'city-night', 'room-tone', 'electrical-hum', 'office'];

export const SOUNDSCAPE_DESCRIPTIONS: Record<Soundscape, string> = {
  rain: 'Layered gentle rain on asphalt and subtle analog room tone.',
  'city-night': 'Slow wind gusts through empty streets with rare distant rumbles.',
  'room-tone': 'A barely-there room presence, quiet and still.',
  'electrical-hum': 'Low electrical hum with a slow tremolo and rare crackles.',
  office: 'Fluorescent buzz, distant HVAC drone, and occasional keyboard clacks.',
  'deep-space': 'A vast, slow drone with a faint breath of cosmic static.',
  shelter: 'A sealed concrete room: muffled rumble and a struggling air scrubber.',
  're-entry': 'The buffeting roar of falling through an atmosphere.',
  campfire: 'Low embers, small crackles, and night wind through long grass.',
};

export const DEFAULT_SOUNDSCAPE: Soundscape = 'rain';

// Procedural one-shot sound effects a book can place at a point in its text
export const SOUND_EFFECT_DESCRIPTIONS = {
  'star-collapse': 'A deep swell and wash of light',
  'machine-hum': 'An old compressor labouring, then fading',
  'hummed-lullaby': 'A few off-key bars hummed low in the chest',
  'signal-pulse': 'Soft, steady terminal blips',
  'distant-rumble': 'A groan rolling through rock',
  'static-burst': 'A feed collapsing into static',
  'glass-shimmer': 'Thin glass fracturing',
  'power-down': 'A system winding down',
  'engine-swell': 'A great engine turning over',
  'resonant-om': 'A low, choral resonance',
  'soft-release': 'An airy exhale, dissolving upward',
  heartbeat: 'A few quiet heartbeats',
  'ceramic-tap': 'A mug touched to a table',
} as const;
export type SoundEffect = keyof typeof SOUND_EFFECT_DESCRIPTIONS;

// Soundscape ids used before presets were renamed to generic moods
const LEGACY_SOUNDSCAPES: Record<string, Soundscape> = {
  'night-rain': 'rain',
  'empty-city': 'city-night',
  'subtle-hum': 'room-tone',
  'deep-lab': 'electrical-hum',
  'late-office': 'office',
};

// Generic narration tone presets. A book may instead supply its own
// narration.tonePrompt, which takes precedence over its tonePreset.
export const TONE_PRESETS = {
  'neutral-storyteller': {
    label: 'Neutral Storyteller',
    prompt:
      'Read as a clear, engaging audiobook narrator with natural pacing and expressive but unforced delivery.',
  },
  'quiet-atmospheric': {
    label: 'Quiet & Atmospheric',
    prompt:
      'Read in a quiet, atmospheric storytelling tone with gentle cadence, deliberate pauses, and introspective depth. Do not shout or rush.',
  },
  'warm-conversational': {
    label: 'Warm & Conversational',
    prompt:
      'Read in a warm, friendly, conversational tone, as if telling the story to a friend. Relaxed pacing with natural emphasis.',
  },
  dramatic: {
    label: 'Dramatic',
    prompt:
      'Read with dramatic energy and a strong sense of tension and release. Vary pace and intensity to match the action, without shouting.',
  },
  'calm-whisper': {
    label: 'Calm Whisper',
    prompt: 'Read with a calm, gentle, measured tone, quiet and contemplative, as if confiding a secret.',
  },
} as const;
export type TonePresetId = keyof typeof TONE_PRESETS;

export const DEFAULT_TONE_PRESET: TonePresetId = 'neutral-storyteller';

// Tone ids used before the presets were made generic
const LEGACY_TONE_PRESETS: Record<string, TonePresetId> = {
  'somber-nocturnal': 'quiet-atmospheric',
  'measured-whisper': 'calm-whisper',
};

/** Tone selection meaning "use the book's own custom tonePrompt". */
export const BOOK_TONE_ID = 'book';

export const MAX_TONE_PROMPT_LENGTH = 600;

export interface Paragraph {
  id: string;
  text: string;
  /** 'narrator', a character id/name from the book's characters, or any other label */
  speaker?: string;
  isQuote?: boolean;
  scene?: Scene;
  cues?: SoundCue[];
}

/** A sound effect placed within a paragraph (or within one spoken part of it). */
export interface SoundCue {
  sound: SoundEffect;
  /** How far through the text it starts: 0 is the beginning, 1 the end */
  at: number;
  /** 0 to 1, relative to the effects level in the mixer */
  volume: number;
}

/** Applies from the paragraph it is set on until the next scene or chapter. */
export interface Scene {
  soundscape?: Soundscape;
  /** Direction for the narrator, replacing the book's tonePrompt */
  tonePrompt?: string;
}

/** A stretch of a paragraph that is spoken in a single voice. */
export interface SpeechPart {
  text: string;
  voice: VoiceName;
  tonePrompt: string;
  cues: SoundCue[];
}

export interface Chapter {
  id: number;
  title: string;
  subtitle?: string;
  paragraphs: Paragraph[];
  mood: string;
  soundscape: Soundscape;
  estimatedDurationSeconds: number;
}

export interface BookCharacter {
  id: string;
  name: string;
  voice: VoiceName;
  /** Optional direction for this character's lines */
  tonePrompt?: string;
}

export interface BookNarration {
  narratorVoice: VoiceName;
  tonePreset: TonePresetId;
  /** Optional custom tone guidance; overrides tonePreset when present */
  tonePrompt?: string;
}

export interface BookConfig {
  formatVersion: number;
  id: string;
  title: string;
  author: string;
  subtitle: string;
  description: string;
  narration: BookNarration;
  defaultSoundscape: Soundscape;
  characters: BookCharacter[];
  /** Voices beyond the built-in ones that this book can use */
  customVoices?: CustomVoice[];
  chapters: Chapter[];
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Whether a value has the form of a voice name or id; Google decides if it exists. */
export function isVoiceName(value: unknown): value is VoiceName {
  return typeof value === 'string' && /^[\w.-]{1,100}$/.test(value);
}

function toCustomVoices(value: unknown): CustomVoice[] {
  return (Array.isArray(value) ? value : [])
    .filter((v: any) => isVoiceName(v?.id))
    .map((v: any) => ({ id: v.id, name: asString(v.name) || v.id }));
}

function toVoice(value: unknown, fallback: VoiceName, customVoices: CustomVoice[]): VoiceName {
  if (typeof value !== 'string') return fallback;
  const name = value.trim();
  if (customVoices.some((v) => v.id === name)) return name;
  return VOICES.find((v) => v.toLowerCase() === name.toLowerCase()) || fallback;
}

/** The book with a voice added to the ones it can use. */
export function withCustomVoice(book: BookConfig, voice: CustomVoice): BookConfig {
  const others = (book.customVoices || []).filter((v) => v.id !== voice.id);
  return { ...book, customVoices: [...others, voice] };
}

function toSoundscape(value: unknown, fallback: Soundscape): Soundscape {
  if (typeof value !== 'string') return fallback;
  const key = value.trim().toLowerCase().replace(/[\s_]+/g, '-');
  if ((SOUNDSCAPES as readonly string[]).includes(key)) return key as Soundscape;
  return LEGACY_SOUNDSCAPES[key] || fallback;
}

function toTonePreset(value: unknown): TonePresetId {
  if (typeof value !== 'string') return DEFAULT_TONE_PRESET;
  const key = value.trim().toLowerCase();
  if (key in TONE_PRESETS) return key as TonePresetId;
  return LEGACY_TONE_PRESETS[key] || DEFAULT_TONE_PRESET;
}

function toTonePrompt(value: unknown): string {
  return asString(value).slice(0, MAX_TONE_PROMPT_LENGTH);
}

function toScene(value: any): Scene | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const scene: Scene = {};
  if ((SOUNDSCAPES as readonly unknown[]).includes(value.soundscape)) scene.soundscape = value.soundscape;
  const tonePrompt = toTonePrompt(value.tonePrompt);
  if (tonePrompt) scene.tonePrompt = tonePrompt;
  return scene.soundscape || scene.tonePrompt ? scene : undefined;
}

function toCues(value: unknown): SoundCue[] {
  const fraction = (n: unknown, fallback: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fallback;
  return (Array.isArray(value) ? value : [])
    .filter((c) => c && typeof c.sound === 'string' && Object.hasOwn(SOUND_EFFECT_DESCRIPTIONS, c.sound))
    .map((c) => ({ sound: c.sound, at: fraction(c.at, 0), volume: fraction(c.volume, 1) }));
}

function estimateDurationSeconds(paragraphs: Paragraph[]): number {
  const wordCount = paragraphs.reduce((sum, p) => sum + p.text.split(/\s+/).length, 0);
  return Math.max(30, Math.round((wordCount / 130) * 60));
}

/**
 * Validates and fills in defaults for a raw book config (hand-written JSON,
 * a parser result, or AI output) so the rest of the app can rely on its shape.
 * Throws if the input has no readable chapters.
 */
export function normalizeBookConfig(raw: unknown, options: { fallbackTitle?: string } = {}): BookConfig {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Book config must be a JSON object.');
  }
  const input = raw as Record<string, any>;

  const title = asString(input.title) || asString(options.fallbackTitle) || 'Untitled Book';
  const narrationInput = input.narration && typeof input.narration === 'object' ? input.narration : {};
  const customVoices = toCustomVoices(input.customVoices);
  const narratorVoice = toVoice(narrationInput.narratorVoice, DEFAULT_VOICE, customVoices);
  const tonePrompt = toTonePrompt(narrationInput.tonePrompt);
  const defaultSoundscape = toSoundscape(input.defaultSoundscape, DEFAULT_SOUNDSCAPE);

  const characters: BookCharacter[] = [];
  for (const c of Array.isArray(input.characters) ? input.characters : []) {
    if (!c || typeof c !== 'object') continue;
    const name = asString(c.name) || asString(c.id);
    const id = slugify(asString(c.id) || name);
    if (!id || id === 'narrator' || characters.some((existing) => existing.id === id)) continue;
    const character: BookCharacter = { id, name, voice: toVoice(c.voice, narratorVoice, customVoices) };
    const characterTone = toTonePrompt(c.tonePrompt);
    if (characterTone) character.tonePrompt = characterTone;
    characters.push(character);
  }

  const chapters: Chapter[] = [];
  for (const ch of Array.isArray(input.chapters) ? input.chapters : []) {
    if (!ch || typeof ch !== 'object') continue;
    // Chapters are renumbered sequentially: playback advances by chapter id + 1
    const chapterId = chapters.length + 1;

    const paragraphs: Paragraph[] = [];
    const seenIds = new Set<string>();
    for (const p of Array.isArray(ch.paragraphs) ? ch.paragraphs : []) {
      const text = asString(typeof p === 'string' ? p : p?.text);
      if (!text) continue;
      let id = asString(p?.id);
      if (!id || seenIds.has(id)) id = `${chapterId}-${paragraphs.length + 1}`;
      seenIds.add(id);

      const paragraph: Paragraph = { id, text };
      const speaker = asString(p?.speaker);
      if (speaker) paragraph.speaker = speaker;
      if (typeof p?.isQuote === 'boolean') paragraph.isQuote = p.isQuote;
      const scene = toScene(p?.scene);
      if (scene) paragraph.scene = scene;
      const cues = toCues(p?.cues);
      if (cues.length > 0) paragraph.cues = cues;
      paragraphs.push(paragraph);
    }
    if (paragraphs.length === 0) continue;

    const duration = Number(ch.estimatedDurationSeconds);
    const chapter: Chapter = {
      id: chapterId,
      title: asString(ch.title) || `Chapter ${chapterId}`,
      paragraphs,
      mood: asString(ch.mood),
      soundscape: toSoundscape(ch.soundscape ?? ch.ambientPreset, defaultSoundscape),
      estimatedDurationSeconds:
        Number.isFinite(duration) && duration > 0 ? Math.round(duration) : estimateDurationSeconds(paragraphs),
    };
    const subtitle = asString(ch.subtitle);
    if (subtitle) chapter.subtitle = subtitle;
    chapters.push(chapter);
  }

  if (chapters.length === 0) {
    throw new Error('Book config has no chapters with readable paragraphs.');
  }

  const narration: BookNarration = { narratorVoice, tonePreset: toTonePreset(narrationInput.tonePreset) };
  if (tonePrompt) narration.tonePrompt = tonePrompt;

  return {
    formatVersion: BOOK_FORMAT_VERSION,
    id: slugify(asString(input.id) || title) || 'book',
    title,
    author: asString(input.author),
    subtitle: asString(input.subtitle),
    description: asString(input.description) || asString(input.authorNote),
    narration,
    defaultSoundscape,
    characters,
    ...(customVoices.length > 0 && { customVoices }),
    chapters,
  };
}

/** The scene in effect at a paragraph, with the chapter's own soundscape as the default. */
export function sceneAt(chapter: Chapter, paragraphIndex: number): Scene & { soundscape: Soundscape } {
  for (let i = Math.min(paragraphIndex, chapter.paragraphs.length - 1); i >= 0; i--) {
    const scene = chapter.paragraphs[i].scene;
    if (scene) return { ...scene, soundscape: scene.soundscape || chapter.soundscape };
  }
  return { soundscape: chapter.soundscape };
}

function findCharacter(book: BookConfig, paragraph: Paragraph): BookCharacter | undefined {
  const speaker = paragraph.speaker?.trim().toLowerCase();
  if (!speaker || speaker === 'narrator') return undefined;
  return book.characters.find((c) => c.id === speaker || c.name.toLowerCase() === speaker);
}

/**
 * Splits a paragraph into the parts each voice should read. For a paragraph
 * spoken by a character, the quoted speech is read in the character's voice
 * and everything outside the quotes ("he said") by the narrator. A character
 * paragraph without quotation marks is read entirely in the character's voice.
 *
 * The book's own direction (for the narrator, a scene or a character) applies
 * while the listener has "Book Default" selected; a tone preset replaces it.
 */
export function speechParts(
  book: BookConfig,
  chapter: Chapter,
  paragraphIndex: number,
  narratorVoice: VoiceName,
  toneId: string
): SpeechPart[] {
  const paragraph = chapter.paragraphs[paragraphIndex];
  const character = findCharacter(book, paragraph);
  const useBookTone = toneId === BOOK_TONE_ID;
  const bookTone = resolveTonePrompt(toneId, book);

  const narrator = {
    voice: narratorVoice,
    tonePrompt: (useBookTone && sceneAt(chapter, paragraphIndex).tonePrompt) || bookTone,
  };
  const speaker = character
    ? { voice: character.voice, tonePrompt: (useBookTone && character.tonePrompt) || bookTone }
    : narrator;

  const parts: SpeechPart[] = [];
  const pieces = character ? paragraph.text.split(/("[^"]*"|“[^”]*”)/) : [paragraph.text];
  pieces.forEach((piece, idx) => {
    const text = piece.trim();
    if (!text) return;
    const reader = pieces.length === 1 || idx % 2 === 1 ? speaker : narrator;
    const last = parts[parts.length - 1];
    const isSameReader = last && last.voice === reader.voice && last.tonePrompt === reader.tonePrompt;
    // Stray punctuation between quotes isn't worth its own narration clip
    if (last && (isSameReader || !/[\p{L}\p{N}]/u.test(text))) {
      last.text = `${last.text} ${text}`;
    } else {
      parts.push({ text, ...reader, cues: [] });
    }
  });

  // Move each cue from its place in the paragraph to its place in a part
  const totalLength = parts.reduce((sum, part) => sum + part.text.length, 0);
  for (const cue of paragraph.cues || []) {
    let position = cue.at * totalLength;
    for (const part of parts) {
      if (position <= part.text.length || part === parts[parts.length - 1]) {
        part.cues.push({ ...cue, at: Math.min(1, position / part.text.length) });
        break;
      }
      position -= part.text.length;
    }
  }
  return parts;
}

function sentence(value: string): string {
  return /[.!?]$/.test(value) ? value : `${value}.`;
}

/** Short spoken introduction: the book title, then its subtitle or author. */
export function titleText(book: BookConfig): string {
  return [book.title, book.subtitle || (book.author ? `By ${book.author}` : '')].filter(Boolean).map(sentence).join(' ');
}

/** A chapter's title as it is read aloud. */
export function headingText(chapter: Chapter): string {
  // "Section 4" is a label the file parsers add, not something the author wrote
  const subtitle = /^(section|part) \d+$/i.test(chapter.subtitle || '') ? '' : chapter.subtitle;
  return subtitle ? `${chapter.title}: ${subtitle}` : chapter.title;
}

/** What the narrator reads ahead of a chapter's first paragraph. */
export function openingParts(
  book: BookConfig,
  chapter: Chapter,
  narratorVoice: VoiceName,
  toneId: string
): SpeechPart[] {
  const bookTone = resolveTonePrompt(toneId, book);
  const chapterTone = (toneId === BOOK_TONE_ID && sceneAt(chapter, 0).tonePrompt) || bookTone;
  const heading: SpeechPart = { text: headingText(chapter), voice: narratorVoice, tonePrompt: chapterTone, cues: [] };
  if (chapter !== book.chapters[0]) return [heading];
  return [{ text: titleText(book), voice: narratorVoice, tonePrompt: bookTone, cues: [] }, heading];
}

/** Tone selection a book starts with: its own prompt if it has one, else its preset. */
export function initialToneId(book: BookConfig): string {
  return book.narration.tonePrompt ? BOOK_TONE_ID : book.narration.tonePreset;
}

/** Resolves a tone selection (preset id or BOOK_TONE_ID) to the guidance text sent to TTS. */
export function resolveTonePrompt(toneId: string, book: BookConfig): string {
  if (toneId === BOOK_TONE_ID && book.narration.tonePrompt) return book.narration.tonePrompt;
  const preset = TONE_PRESETS[toneId as TonePresetId] || TONE_PRESETS[book.narration.tonePreset];
  return (preset || TONE_PRESETS[DEFAULT_TONE_PRESET]).prompt;
}

export function toneLabel(toneId: string): string {
  if (toneId === BOOK_TONE_ID) return 'Book Default';
  return TONE_PRESETS[toneId as TonePresetId]?.label || toneId;
}
