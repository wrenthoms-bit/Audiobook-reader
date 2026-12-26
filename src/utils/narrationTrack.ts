import { BookConfig, Chapter, Soundscape, VoiceName } from '../types';
import { SoundCue, sceneAt, speechParts } from '../../shared/bookConfig';
import type { AmbientSegment, TimedCue } from './ambientEngine';
import { concatAudioBuffersWithOffsets } from './audioUtils';

// Silence before the narration starts in a mastered export
export const LEAD_IN_SECONDS = 0.8;
// About four minutes of speech: a voice can drift in tone over a longer clip
const MAX_RUN_LENGTH = 3500;
const SCENE_CROSSFADE_SECONDS = 1.2;

/** Narration with everything that has to stay in step with it, in seconds. */
export interface NarrationTrack {
  buffer: AudioBuffer;
  cues: TimedCue[];
  scenes: { preset: Soundscape; start: number }[];
}

/** Consecutive text read in one voice with one direction: a single TTS call. */
export interface NarrationRun {
  voice: VoiceName;
  tonePrompt: string;
  pieces: string[];
  cues: SoundCue[];
  /** Set when a new scene begins with this run */
  scene?: Soundscape;
  /** False when the run continues the paragraph of the run before it */
  startsParagraph: boolean;
}

/**
 * Batches a chapter's text for TTS. A run also starts wherever a sound effect
 * or scene is placed: a clip's length is only known once it is spoken, so the
 * nearer a cue is to the start of its clip, the more precisely it lands.
 */
export function chapterRuns(book: BookConfig, chapter: Chapter, narratorVoice: VoiceName, toneId: string): NarrationRun[] {
  const heading = chapter.subtitle ? `${chapter.title}: ${chapter.subtitle}` : chapter.title;
  const [first] = speechParts(
    { ...book, characters: [] },
    { ...chapter, paragraphs: [{ ...chapter.paragraphs[0], text: heading, cues: [] }] },
    0,
    narratorVoice,
    toneId
  );
  const runs: NarrationRun[] = [
    {
      voice: first.voice,
      tonePrompt: first.tonePrompt,
      pieces: [heading],
      cues: [],
      scene: sceneAt(chapter, 0).soundscape,
      startsParagraph: true,
    },
  ];

  let soundscape = runs[0].scene;
  chapter.paragraphs.forEach((_, paragraphIndex) => {
    const next = sceneAt(chapter, paragraphIndex).soundscape;
    speechParts(book, chapter, paragraphIndex, narratorVoice, toneId).forEach((part, partIndex) => {
      const last = runs[runs.length - 1];
      const scene = partIndex === 0 && next !== soundscape ? next : undefined;
      const isSameReader = last.voice === part.voice && last.tonePrompt === part.tonePrompt;
      const hasRoom = last.pieces.join('').length + part.text.length <= MAX_RUN_LENGTH;
      if (isSameReader && hasRoom && !scene && part.cues.length === 0) {
        last.pieces.push(part.text);
        return;
      }
      runs.push({
        voice: part.voice,
        tonePrompt: part.tonePrompt,
        pieces: [part.text],
        cues: part.cues,
        scene,
        startsParagraph: partIndex === 0,
      });
    });
    soundscape = next;
  });
  return runs;
}

/** Turns a spoken run into a track, placing its cues by their share of the text. */
export function runToTrack(run: NarrationRun, buffer: AudioBuffer): NarrationTrack {
  const totalLength = run.pieces.reduce((sum, text) => sum + text.length, 0);
  const cuedShare = run.pieces[0].length / totalLength;
  return {
    buffer,
    cues: run.cues.map(({ sound, volume, at }) => ({ sound, volume, time: at * cuedShare * buffer.duration })),
    scenes: run.scene ? [{ preset: run.scene, start: 0 }] : [],
  };
}

export async function joinTracks(tracks: NarrationTrack[], gapSeconds: number | number[]): Promise<NarrationTrack> {
  if (tracks.length === 1) return tracks[0];
  const { buffer, offsets } = await concatAudioBuffersWithOffsets(tracks.map((t) => t.buffer), gapSeconds, 44100);
  return {
    buffer,
    cues: tracks.flatMap((t, i) => t.cues.map((cue) => ({ ...cue, time: cue.time + offsets[i] }))),
    scenes: tracks.flatMap((t, i) => t.scenes.map((scene) => ({ ...scene, start: scene.start + offsets[i] }))),
  };
}

/** Lays a track's scenes and cues out on the mastered timeline. */
export function scoreTrack(
  track: NarrationTrack,
  totalDuration: number
): { ambientSegments: AmbientSegment[]; cues: TimedCue[] } {
  // Back-to-back scenes that share a soundscape play as one
  const scenes = track.scenes.filter((scene, i) => i === 0 || scene.preset !== track.scenes[i - 1].preset);
  const ambientSegments = scenes.map((scene, i) => {
    // The first soundscape also plays under anything read before it, like the title
    const startTime = i === 0 ? LEAD_IN_SECONDS : scene.start + LEAD_IN_SECONDS;
    const next = scenes[i + 1];
    const end = next ? next.start + LEAD_IN_SECONDS + SCENE_CROSSFADE_SECONDS : totalDuration;
    return { preset: scene.preset, startTime, duration: Math.max(0.5, Math.min(end, totalDuration) - startTime) };
  });
  return { ambientSegments, cues: track.cues.map((cue) => ({ ...cue, time: cue.time + LEAD_IN_SECONDS })) };
}
