import React, { useState } from 'react';
import { AlertCircle, KeyRound, Loader2, X } from 'lucide-react';
import { checkGeminiKey, clearGeminiKey, getGeminiKey, setGeminiKey } from '../utils/geminiKey';

interface GeminiKeyModalProps {
  onClose: () => void;
  onKeyChanged: (hasKey: boolean) => void;
}

export const GeminiKeyModal: React.FC<GeminiKeyModalProps> = ({ onClose, onKeyChanged }) => {
  const [value, setValue] = useState('');
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasSavedKey = Boolean(getGeminiKey());

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const key = value.trim();
    if (!key) return;

    setError(null);
    setIsChecking(true);
    const problem = await checkGeminiKey(key);
    setIsChecking(false);
    if (problem) {
      setError(problem);
      return;
    }

    try {
      setGeminiKey(key);
    } catch {
      setError('This browser is blocking storage, so the key could not be saved. Private windows often do this.');
      return;
    }
    onKeyChanged(true);
    onClose();
  };

  const handleRemove = () => {
    clearGeminiKey();
    onKeyChanged(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md">
      <form
        onSubmit={handleSave}
        className="w-full max-w-md glass-panel rounded-2xl border border-white/15 shadow-2xl p-6 space-y-4 text-white backdrop-blur-2xl"
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <h3 className="font-semibold text-base flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-[#ff4e00]" />
            Gemini key
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 text-white/50 hover:text-white rounded-lg hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-sm text-white/70 leading-relaxed">
          Your key turns on studio narration, audio export, and smarter PDF chapters. It is saved only in this browser
          and sent only to Google. You can copy it from{' '}
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noreferrer"
            className="text-[#ff4e00] underline hover:text-orange-300"
          >
            Google AI Studio
          </a>
          .
        </p>

        <input
          type="password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={hasSavedKey ? 'Paste a new key to replace the saved one' : 'Paste your key'}
          aria-label="Gemini API key"
          autoComplete="off"
          autoFocus
          className="w-full px-3.5 py-2.5 rounded-xl bg-black/30 border border-white/15 focus:border-[#ff4e00] outline-none text-sm font-mono-code"
        />

        {error && (
          <div className="p-3 rounded-xl bg-red-950/40 border border-red-500/30 text-xs text-red-300 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-3">
          {hasSavedKey && (
            <button
              type="button"
              onClick={handleRemove}
              className="px-4 py-2.5 rounded-xl text-xs font-medium text-white/60 hover:text-white hover:bg-white/5 transition"
            >
              Remove saved key
            </button>
          )}
          <button
            type="submit"
            disabled={!value.trim() || isChecking}
            className="flex items-center gap-2 px-5 py-2.5 bg-[#ff4e00] hover:bg-[#ff5f1a] disabled:opacity-40 text-white font-bold text-xs rounded-xl transition"
          >
            {isChecking && <Loader2 className="w-4 h-4 animate-spin" />}
            {isChecking ? 'Checking...' : 'Save key'}
          </button>
        </div>
      </form>
    </div>
  );
};
