import React, { useState } from 'react';
import { Loader2, UserRoundSearch, Volume2 } from 'lucide-react';
import { AmbientSettings, BookConfig, VoiceName } from '../types';
import { CustomVoice, SpeechPart, VOICES, VOICE_DESCRIPTIONS, speechParts } from '../../shared/bookConfig';
import { atmosphericEngine } from '../utils/ambientEngine';
import { synthesizeNarrationAudio } from '../utils/ttsClient';
import { VoiceFinder } from './VoiceFinder';

interface VoiceCastProps {
  book: BookConfig;
  settings: AmbientSettings;
  onRecast: (voice: VoiceName, characterId?: string) => void;
  onCustomVoice: (voice: CustomVoice, characterId?: string) => void;
  onBeforePreview: () => void;
}

const MAX_PREVIEW_LENGTH = 220;

/** A line from the book that a cast member reads, long enough to judge a voice by. */
function previewLine(book: BookConfig, settings: AmbientSettings, characterId?: string): SpeechPart | undefined {
  let best: SpeechPart | undefined;
  for (const chapter of book.chapters) {
    for (let i = 0; i < chapter.paragraphs.length; i++) {
      const speaker = chapter.paragraphs[i].speaker?.toLowerCase();
      const character = book.characters.find((c) => c.id === speaker || c.name.toLowerCase() === speaker);
      if (character?.id !== characterId) continue;

      const parts = speechParts(book, chapter, i, settings.selectedVoice, settings.tonePrompt);
      const line = characterId ? parts.find((part) => part.voice === character?.voice) : parts[0];
      if (!line) continue;
      if (line.text.length >= 80 && line.text.length <= MAX_PREVIEW_LENGTH) return line;
      if (!best || (best.text.length < 80 && line.text.length > best.text.length)) best = line;
    }
  }
  if (!best || best.text.length <= MAX_PREVIEW_LENGTH) return best;
  const cut = best.text.slice(0, MAX_PREVIEW_LENGTH);
  return { ...best, text: cut.slice(0, Math.max(cut.lastIndexOf('. ') + 1, 80)) };
}

export const VoiceCast: React.FC<VoiceCastProps> = ({ book, settings, onRecast, onCustomVoice, onBeforePreview }) => {
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [finderId, setFinderId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const customVoices = book.customVoices || [];
  const voiceLabel = (voice: VoiceName) => customVoices.find((v) => v.id === voice)?.name || voice;

  const cast: { id?: string; name: string; voice: VoiceName }[] = [
    { name: 'Narrator', voice: settings.selectedVoice },
    ...book.characters,
  ];

  const handlePreview = async (id?: string) => {
    const line = previewLine(book, settings, id);
    if (!line) {
      setError('There is no line for this character in the book yet.');
      return;
    }
    setError(null);
    setLoadingId(id || 'narrator');
    onBeforePreview();
    const result = await synthesizeNarrationAudio({ ...line, ignoreQuotaFlag: true });
    setLoadingId(null);
    if (result.buffer) {
      atmosphericEngine.playAudioBuffer(result.buffer, 1, () => atmosphericEngine.stopSpeech());
    } else {
      setError(`Could not preview this voice: ${result.errorMessage || 'no audio came back.'}`);
    }
  };

  return (
    <div className="space-y-2">
      <div className="text-[11px] font-mono-code uppercase tracking-wider text-white/50">Cast</div>
      {cast.map(({ id, name, voice }) => (
        <React.Fragment key={id || 'narrator'}>
          <div className="flex items-center gap-2">
            <span className="w-24 shrink-0 text-xs text-white/80 truncate">{name}</span>
            <select
              value={voice}
              aria-label={`Voice for ${name}`}
              onChange={(e) => onRecast(e.target.value as VoiceName, id)}
              className="flex-1 min-w-0 bg-white/5 border border-white/15 rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-[#ff4e00] cursor-pointer"
            >
              {customVoices.map((v) => (
                <option key={v.id} value={v.id} className="bg-neutral-900 text-white">
                  {v.name}
                </option>
              ))}
              {VOICES.map((v) => (
                <option key={v} value={v} className="bg-neutral-900 text-white">
                  {v} ({VOICE_DESCRIPTIONS[v]})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handlePreview(id)}
              disabled={loadingId !== null}
              title={`Hear ${name}`}
              aria-label={`Hear ${name}`}
              className="p-2.5 rounded-xl glass-panel-interactive text-[#ff4e00] disabled:opacity-40 transition"
            >
              {loadingId === (id || 'narrator') ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setFinderId(finderId === (id || 'narrator') ? null : id || 'narrator')}
              aria-expanded={finderId === (id || 'narrator')}
              title={`More voices for ${name}`}
              aria-label={`More voices for ${name}`}
              className="p-2.5 rounded-xl glass-panel-interactive text-[#ff4e00] transition"
            >
              <UserRoundSearch className="w-4 h-4" />
            </button>
          </div>
          {finderId === (id || 'narrator') && (
            <VoiceFinder
              newVoiceName={`${name}: custom ${customVoices.length + 1}`}
              currentVoice={{ id: voice, label: voiceLabel(voice) }}
              onVoiceChosen={(chosen) => onCustomVoice(chosen, id)}
            />
          )}
        </React.Fragment>
      ))}
      {error && <p className="text-xs text-amber-200/90">{error}</p>}
    </div>
  );
};
