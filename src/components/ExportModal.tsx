import React, { useEffect, useState } from 'react';
import { BookConfig, Chapter, AmbientSettings } from '../types';
import { resolveTonePrompt, titleText, toneLabel } from '../../shared/bookConfig';
import { atmosphericEngine } from '../utils/ambientEngine';
import { synthesizeNarrationAudio } from '../utils/ttsClient';
import { audioBufferToWavBlob, audioBufferToMp3Blob, concatAudioBuffersWithOffsets, computeRms, normalizeBuffersToMatchLoudness, limitPeaks } from '../utils/audioUtils';
import { NarrationRun, NarrationTrack, chapterRuns, joinTracks, runToTrack, scoreTrack } from '../utils/narrationTrack';
import { Download, X, Music, CheckCircle2, Loader2, Sparkles, Disc } from 'lucide-react';

type ExportFormat = 'wav' | 'mp3';
type ExportScope = 'current' | 'chapters' | 'full';

// How many times to wait out a Gemini rate limit before stopping an export
const MAX_QUOTA_RETRIES = 5;

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  book: BookConfig;
  currentChapter: Chapter;
  settings: AmbientSettings;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  book,
  currentChapter,
  settings,
}) => {
  const [exportScope, setExportScope] = useState<ExportScope>('current');
  const [exportFormat, setExportFormat] = useState<ExportFormat>('mp3');
  const [includeTitle, setIncludeTitle] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloadFileName, setDownloadFileName] = useState('');
  const [audioDuration, setAudioDuration] = useState<number | null>(null);
  const [masteredBuffer, setMasteredBuffer] = useState<AudioBuffer | null>(null);
  const [masteredBaseName, setMasteredBaseName] = useState('');

  // A finished file no longer matches once what it was made from has changed
  const exportedChapterId = exportScope === 'current' ? currentChapter.id : null;
  useEffect(() => {
    setDownloadUrl(null);
    setMasteredBuffer(null);
    setProgressText('');
  }, [book, settings, exportedChapterId]);

  if (!isOpen) return null;

  const chapters = book.chapters;
  const totalMinutes = Math.round(chapters.reduce((sum, ch) => sum + ch.estimatedDurationSeconds, 0) / 60);
  const titleIntroText = titleText(book);

  const fileSafe = (name: string) => name.trim().replace(/[^\w\s-]/g, '').replace(/\s+/g, '_') || 'Audiobook';

  const encodeAndSetDownload = async (buffer: AudioBuffer, baseName: string, format: ExportFormat) => {
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);

    if (format === 'mp3') {
      setProgressText('Encoding shareable MP3 (128kbps)...');
      const mp3Blob = await audioBufferToMp3Blob(buffer);
      setDownloadUrl(URL.createObjectURL(mp3Blob));
      setDownloadFileName(`${baseName}.mp3`);
      setProgressText('MP3 ready — perfect for sharing with friends & family.');
    } else {
      setProgressText('Encoding Studio WAV (44.1kHz / 16-bit)...');
      const wavBlob = audioBufferToWavBlob(buffer);
      setDownloadUrl(URL.createObjectURL(wavBlob));
      setDownloadFileName(`${baseName}.wav`);
      setProgressText('Studio WAV ready.');
    }
  };

  const handleFormatChange = async (format: ExportFormat) => {
    setExportFormat(format);
    // A zip of chapters is not kept around as audio, so it has to be rendered again
    if (!masteredBuffer) setDownloadUrl(null);
    if (masteredBuffer) {
      setIsExporting(true);
      try {
        await encodeAndSetDownload(masteredBuffer, masteredBaseName, format);
      } catch (err: any) {
        console.error('Audio encode error:', err);
        setProgressText(`Encode error: ${err?.message || 'Failed to encode audio'}`);
      } finally {
        setIsExporting(false);
      }
    }
  };

  const handleStartExport = async () => {
    setIsExporting(true);
    setDownloadUrl(null);
    setMasteredBuffer(null);

    try {
      // Synthesizes a run of same-voice paragraphs as one TTS call. If the API fails to
      // return audio for the whole group (this happens occasionally for long
      // text — it's not quota exhaustion, since later chapters still succeed),
      // bisect the group and retry each half, isolating the failure to the
      // smallest possible section instead of losing the whole chapter to a
      // multi-minute placeholder drone.
      const synthesizeTextGroup = async (
        pieces: string[],
        { voice, tonePrompt }: Pick<NarrationRun, 'voice' | 'tonePrompt'>,
        label: string
      ): Promise<AudioBuffer> => {
        const text = pieces.join('\n\n');

        // When the API rate limit is hit, wait it out and retry rather than
        // giving up on real narration for the rest of the book.
        let result = await synthesizeNarrationAudio({ text, voice, tonePrompt, ignoreQuotaFlag: true });
        for (let attempt = 1; result.isQuotaExhausted && attempt <= MAX_QUOTA_RETRIES; attempt++) {
          const waitSeconds = Math.max(15, (result.retryAfterSeconds || 60) + 2);
          for (let remaining = waitSeconds; remaining > 0; remaining--) {
            setProgressText(
              `Gemini rate limit reached during ${label}. Resuming in ${remaining}s (retry ${attempt} of ${MAX_QUOTA_RETRIES})...`
            );
            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
          setProgressText(`Resuming narration for ${label}...`);
          result = await synthesizeNarrationAudio({ text, voice, tonePrompt, ignoreQuotaFlag: true });
        }

        if (result.buffer) return result.buffer;

        if (result.isQuotaExhausted) {
          throw new Error(
            'Gemini TTS quota is still exhausted, so the export was stopped. Narration generated so far is cached; start the export again later to continue from there.'
          );
        }

        if (pieces.length > 1) {
          setProgressText(`Retrying ${label} in smaller sections after a synthesis hiccup...`);
          const mid = Math.ceil(pieces.length / 2);
          const firstBuffer = await synthesizeTextGroup(pieces.slice(0, mid), { voice, tonePrompt }, label);
          const secondBuffer = await synthesizeTextGroup(pieces.slice(mid), { voice, tonePrompt }, label);
          const { buffer } = await concatAudioBuffersWithOffsets([firstBuffer, secondBuffer], 0.35, 44100);
          return buffer;
        }

        // A single passage still failed: stop rather than export a file with
        // a placeholder tone where the narration should be.
        throw new Error(
          `Could not generate narration for ${label}${result.errorMessage ? ` (${result.errorMessage})` : ''}. Narration generated so far is cached; start the export again to retry.`
        );
      };

      const synthesizeChapter = async (chapter: Chapter, label: string): Promise<NarrationTrack> => {
        const runs = chapterRuns(book, chapter, settings.selectedVoice, settings.tonePrompt);
        const tracks: NarrationTrack[] = [];
        for (const [i, run] of runs.entries()) {
          setProgressText(`Synthesizing narration for ${label} (part ${i + 1} of ${runs.length})...`);
          tracks.push(runToTrack(run, await synthesizeTextGroup(run.pieces, run, label)));
        }
        // A new paragraph gets a fuller pause than a change of voice within one
        return joinTracks(tracks, runs.slice(1).map((run) => (run.startsParagraph ? 0.45 : 0.2)));
      };

      const master = async (track: NarrationTrack, extraPadding: number): Promise<AudioBuffer> => {
        const { ambientSegments, cues } = scoreTrack(track, track.buffer.duration + extraPadding);
        return limitPeaks(
          await atmosphericEngine.renderMasterAudiobookBuffer(track.buffer, settings, ambientSegments, extraPadding, cues)
        );
      };

      // Optional book title read by the narrator before the first chapter
      const intro: NarrationTrack[] = [];
      if (includeTitle) {
        setProgressText('Synthesizing the book title...');
        const narrator = { voice: settings.selectedVoice, tonePrompt: resolveTonePrompt(settings.tonePrompt, book) };
        const buffer = await synthesizeTextGroup([titleIntroText], narrator, 'the book title');
        intro.push({ buffer, cues: [], scenes: [] });
      }

      if (exportScope === 'chapters') {
        // One file per chapter, each mastered and encoded before the next is
        // started, so a long book never has to fit in memory as raw audio.
        const { default: JSZip } = await import('jszip');
        const zip = new JSZip();
        let targetRms: number | undefined;
        for (const [i, chapter] of chapters.entries()) {
          const label = `Chapter ${chapter.id}`;
          const track = await synthesizeChapter(chapter, label);
          targetRms ??= computeRms(track.buffer);
          normalizeBuffersToMatchLoudness([track.buffer], targetRms);
          setProgressText(`Mastering ${label} (${i + 1} of ${chapters.length})...`);
          const rendered = await master(i === 0 ? await joinTracks([...intro, track], 1.4) : track, 3);
          const blob =
            exportFormat === 'mp3' ? await audioBufferToMp3Blob(rendered) : audioBufferToWavBlob(rendered);
          zip.file(`${String(i + 1).padStart(2, '0')}_${fileSafe(chapter.title)}.${exportFormat}`, blob);
        }
        setProgressText('Packing the chapters into a zip...');
        setDownloadUrl(URL.createObjectURL(await zip.generateAsync({ type: 'blob' })));
        setDownloadFileName(`${fileSafe(book.title)}_Chapters.zip`);
        setProgressText(`${chapters.length} chapter files ready.`);
        return;
      }

      let track: NarrationTrack;
      let baseName: string;
      if (exportScope === 'current') {
        track = await joinTracks([...intro, await synthesizeChapter(currentChapter, currentChapter.title)], 1.4);
        baseName = `${fileSafe(book.title)}_${fileSafe(currentChapter.title)}_Master`;
      } else {
        const tracks = [...intro];
        for (const chapter of chapters) {
          tracks.push(await synthesizeChapter(chapter, `Chapter ${chapter.id} of ${chapters.length}`));
        }
        setProgressText('Leveling narration loudness across chapters...');
        normalizeBuffersToMatchLoudness(tracks.map((t) => t.buffer));

        setProgressText('Assembling chapters into a continuous narrative...');
        track = await joinTracks(tracks, 1.4);
        baseName = `${fileSafe(book.title)}_Complete_Audiobook_Master`;
      }

      setProgressText('Mastering studio audio: soundscapes, sound effects & analog tape warmth...');
      const renderedBuffer = await master(track, exportScope === 'current' ? 3 : 5);

      setMasteredBuffer(renderedBuffer);
      setMasteredBaseName(baseName);
      setAudioDuration(renderedBuffer.duration);

      await encodeAndSetDownload(renderedBuffer, baseName, exportFormat);
    } catch (err: any) {
      console.error('Audio export error:', err);
      setProgressText(`Export error: ${err?.message || 'Failed to render audio'}`);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in duration-200">
      <div
        id="export-audiobook-modal"
        className="w-full max-w-md glass-panel rounded-2xl border border-white/15 shadow-2xl p-6 sm:p-7 space-y-5 max-h-[90vh] overflow-y-auto text-white backdrop-blur-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#ff4e00]/20 border border-[#ff4e00]/30 flex items-center justify-center text-[#ff4e00]">
              <Disc className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-semibold text-white text-base tracking-wide">
                Export Studio Audiobook File
              </h3>
              <p className="text-[11px] text-white/50 font-story italic -mt-0.5">
                Broadcast-quality file with each scene's own soundscape scored in
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-white/50 hover:text-white rounded-lg hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scope Selector */}
        <div className="space-y-2">
          <label className="block text-[11px] font-mono-code uppercase tracking-widest text-white/50">
            Export Scope
          </label>
          <div className="grid grid-cols-3 gap-2.5">
            {(
              [
                ['current', 'This Chapter', currentChapter.title],
                ['chapters', 'Every Chapter', `${chapters.length} separate files, zipped`],
                ['full', 'Complete Book', 'One continuous file'],
              ] as [ExportScope, string, string][]
            ).map(([scope, label, detail]) => (
              <button
                key={scope}
                disabled={isExporting}
                onClick={() => {
                  setExportScope(scope);
                  setDownloadUrl(null);
                  setMasteredBuffer(null);
                }}
                className={`p-3 rounded-xl border text-left transition backdrop-blur-md disabled:opacity-50 ${
                  exportScope === scope
                    ? 'bg-[#ff4e00]/20 border-[#ff4e00]/50 text-white shadow-lg shadow-orange-950/20'
                    : 'glass-panel-subtle border-white/10 text-white/60 hover:text-white hover:border-white/20'
                }`}
              >
                <div className="text-xs font-semibold text-white">{label}</div>
                <div className="text-[11px] text-white/50 font-serif italic line-clamp-2">{detail}</div>
              </button>
            ))}
          </div>
          {exportScope === 'full' && totalMinutes > 30 && (
            <p className="text-[11px] text-amber-200/80">
              This book runs about {totalMinutes} minutes. Every Chapter is safer: one long file needs several
              gigabytes of memory.
            </p>
          )}
        </div>

        {/* Title Read Option */}
        <label className="flex items-start gap-3 p-3 rounded-xl glass-panel-subtle border border-white/10 cursor-pointer">
          <input
            type="checkbox"
            checked={includeTitle}
            disabled={isExporting}
            onChange={(e) => {
              setIncludeTitle(e.target.checked);
              setDownloadUrl(null);
              setMasteredBuffer(null);
            }}
            className="mt-0.5 accent-[#ff4e00] cursor-pointer"
          />
          <span className="min-w-0">
            <span className="block text-xs font-semibold text-white">Read the book title at the start</span>
            <span className="block text-[11px] text-white/50 font-serif italic truncate">"{titleIntroText}"</span>
          </span>
        </label>

        {/* Format Selector */}
        <div className="space-y-2">
          <label className="block text-[11px] font-mono-code uppercase tracking-widest text-white/50">
            File Format
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              onClick={() => handleFormatChange('mp3')}
              disabled={isExporting}
              className={`p-3 rounded-xl border text-left transition backdrop-blur-md disabled:opacity-50 ${
                exportFormat === 'mp3'
                  ? 'bg-[#ff4e00]/20 border-[#ff4e00]/50 text-white shadow-lg shadow-orange-950/20'
                  : 'glass-panel-subtle border-white/10 text-white/60 hover:text-white hover:border-white/20'
              }`}
            >
              <div className="text-xs font-semibold text-white">MP3</div>
              <div className="text-[11px] text-white/50 font-serif italic">Small & easy to share</div>
            </button>

            <button
              onClick={() => handleFormatChange('wav')}
              disabled={isExporting}
              className={`p-3 rounded-xl border text-left transition backdrop-blur-md disabled:opacity-50 ${
                exportFormat === 'wav'
                  ? 'bg-[#ff4e00]/20 border-[#ff4e00]/50 text-white shadow-lg shadow-orange-950/20'
                  : 'glass-panel-subtle border-white/10 text-white/60 hover:text-white hover:border-white/20'
              }`}
            >
              <div className="text-xs font-semibold text-white">WAV</div>
              <div className="text-[11px] text-white/50 font-serif italic">Studio lossless quality</div>
            </button>
          </div>
        </div>

        {/* Format Spec */}
        <div className="rounded-xl glass-panel-subtle border border-white/10 p-3.5 space-y-1.5 text-xs font-mono-code text-white/60">
          <div className="flex justify-between">
            <span>Audio Container:</span>
            <span className="text-white font-medium">
              {exportFormat === 'mp3' ? 'MP3 (.mp3, 128kbps)' : 'Studio Broadcast WAV (.wav)'}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Sample Rate & Depth:</span>
            <span className="text-white font-medium">
              {exportFormat === 'mp3' ? '44,100 Hz Stereo' : '44,100 Hz / 16-Bit Stereo'}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Ambient Soundscape:</span>
            <span className="text-orange-400 font-medium capitalize">
              {exportScope === 'current'
                ? currentChapter.soundscape.replace('-', ' ')
                : 'Multi-Scene'}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Voice Tone:</span>
            <span className="text-orange-300">{toneLabel(settings.tonePrompt)}</span>
          </div>
        </div>

        {/* Progress Display */}
        {progressText && (
          <div className="p-3 rounded-xl glass-panel-subtle border border-white/15 text-xs font-mono-code text-white/80 flex items-start gap-2.5">
            {isExporting ? (
              <Loader2 className="w-4 h-4 text-[#ff4e00] animate-spin shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            )}
            <div className="flex-1 leading-relaxed">{progressText}</div>
          </div>
        )}

        {/* Download Button or Start Action */}
        <div className="pt-2 border-t border-white/10">
          {downloadUrl ? (
            <div className="space-y-3">
              {exportScope !== 'chapters' && <audio controls src={downloadUrl} className="w-full h-8" />}
              <a
                href={downloadUrl}
                download={downloadFileName}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-emerald-500 hover:bg-emerald-400 text-neutral-950 font-bold text-xs font-mono-code uppercase tracking-wider rounded-xl transition shadow-lg shadow-emerald-950/40"
              >
                <Download className="w-4 h-4" />
                Download {exportScope === 'chapters' ? 'Zip' : `${exportFormat.toUpperCase()} File`}
              </a>
            </div>
          ) : (
            <button
              onClick={handleStartExport}
              disabled={isExporting}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-[#ff4e00] hover:bg-[#ff5f1a] disabled:opacity-50 text-white font-bold text-xs font-mono-code uppercase tracking-wider rounded-xl transition shadow-lg shadow-orange-950/40"
            >
              {isExporting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Mastering Audiobook...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  Render & Master Audiobook
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
