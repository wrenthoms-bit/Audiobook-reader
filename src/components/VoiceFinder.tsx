import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { CustomVoice } from '../../shared/bookConfig';
import type { LibraryVoice } from '../../shared/voices';
import { fetchLibraryVoices, requestNewVoice } from '../utils/backend';

interface VoiceFinderProps {
  /** Name given to a voice created here */
  newVoiceName: string;
  currentVoice: { id: string; label: string };
  onVoiceChosen: (voice: CustomVoice) => void;
}

const MAX_RESULTS = 30;
const FIELD_CLASS =
  'w-full bg-white/5 border border-white/15 rounded-xl p-2.5 text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-[#ff4e00]';
const BUTTON_CLASS =
  'px-3 py-2 rounded-xl glass-panel-interactive text-xs text-[#ff4e00] disabled:opacity-40 transition flex items-center gap-2 shrink-0';

/** Matches from the start of words, so that "male" does not also find "female". */
function matches(voice: LibraryVoice, search: string): boolean {
  const words = `${voice.name} ${voice.details}`.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return search
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => words.some((word) => word.startsWith(term)));
}

/** Finds a voice in Google's library, or creates one from a description. */
export const VoiceFinder: React.FC<VoiceFinderProps> = ({ newVoiceName, currentVoice, onVoiceChosen }) => {
  const [search, setSearch] = useState('');
  const [library, setLibrary] = useState<LibraryVoice[] | null>(null);
  const [description, setDescription] = useState('');
  const [keepSound, setKeepSound] = useState(true);
  const [busy, setBusy] = useState<'search' | 'create' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (kind: 'search' | 'create', action: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await action();
    } catch (err: any) {
      setError(err?.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const handleCreate = () =>
    run('create', async () => {
      const voice = await requestNewVoice({
        name: newVoiceName,
        description: description.trim(),
        baseVoice: keepSound ? currentVoice.id : undefined,
      });
      onVoiceChosen(voice);
    });

  const found = library?.filter((voice) => matches(voice, search)) || [];

  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-4">
      <div className="space-y-2">
        <label className="block text-xs text-white/80" htmlFor="voice-search">
          Find a ready-made voice
        </label>
        <div className="flex gap-2">
          <input
            id="voice-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Australian female"
            className={FIELD_CLASS}
          />
          {!library && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => run('search', async () => setLibrary(await fetchLibraryVoices()))}
              className={BUTTON_CLASS}
            >
              {busy === 'search' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Search
            </button>
          )}
        </div>
        {library && (
          <ul className="max-h-40 overflow-y-auto space-y-1" aria-label="Matching voices">
            {found.slice(0, MAX_RESULTS).map((voice) => (
              <li key={voice.id}>
                <button
                  type="button"
                  onClick={() => onVoiceChosen({ id: voice.id, name: voice.name })}
                  className="w-full text-left rounded-lg px-2 py-1.5 hover:bg-white/10 transition"
                >
                  <span className="block text-xs text-white">{voice.name}</span>
                  <span className="block text-[11px] text-white/50">{voice.details}</span>
                </button>
              </li>
            ))}
            {found.length === 0 && <li className="text-xs text-white/50">No voices match. Try one below instead.</li>}
          </ul>
        )}
      </div>

      <div className="space-y-2">
        <label className="block text-xs text-white/80" htmlFor="voice-description">
          Or describe one
        </label>
        <textarea
          id="voice-description"
          rows={2}
          maxLength={1000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={
            keepSound
              ? 'Give this voice an Australian accent, as heard in Melbourne'
              : 'A softly spoken Australian woman in her thirties, from Melbourne'
          }
          className={FIELD_CLASS}
        />
        <div className="flex items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs text-white/70 cursor-pointer">
            <input
              type="checkbox"
              checked={keepSound}
              onChange={(e) => setKeepSound(e.target.checked)}
              className="accent-[#ff4e00]"
            />
            Start from {currentVoice.label} (needs a paid Gemini key)
          </label>
          <button
            type="button"
            disabled={busy !== null || !description.trim()}
            onClick={handleCreate}
            className={BUTTON_CLASS}
          >
            {busy === 'create' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Create
          </button>
        </div>
      </div>
      {error && <p className="text-xs text-amber-200/90">{error}</p>}
    </div>
  );
};
