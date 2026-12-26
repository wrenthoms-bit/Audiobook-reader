import React, { useState, useEffect, useRef, useCallback } from 'react';
import { BUNDLED_BOOKS, DEFAULT_BOOK } from './books';
import { BookConfig, Chapter, Paragraph, AmbientSettings, VoiceName } from './types';
import {
  SOUNDSCAPE_DESCRIPTIONS,
  initialToneId,
  openingParts,
  sceneAt,
  speechParts,
  withCustomVoice,
} from '../shared/bookConfig';
import { atmosphericEngine } from './utils/ambientEngine';
import { synthesizeNarrationAudio, prefetchNarrationAudio, resetQuotaFlag } from './utils/ttsClient';
import { ChapterNavigation } from './components/ChapterNavigation';
import { StoryReader } from './components/StoryReader';
import { AudioControls } from './components/AudioControls';
import { AudioMixerModal } from './components/AudioMixerModal';
import { ExportModal } from './components/ExportModal';
import { BookUploadModal } from './components/BookUploadModal';
import { LibraryModal } from './components/LibraryModal';
import { GeminiKeyModal } from './components/GeminiKeyModal';
import { IS_STATIC_SITE } from './utils/backend';
import { getGeminiKey } from './utils/geminiKey';
import { deleteSavedBook, getLastBookId, listSavedBooks, saveBook, setLastBookId } from './utils/bookStore';
import {
  BookOpen,
  Volume2,
  Sliders,
  Download,
  Menu,
  X,
  CloudRain,
  Headphones,
  KeyRound,
  Sparkles,
  UploadCloud,
  Play,
} from 'lucide-react';

const APP_NAME = 'Lectern';

// Breathing room after the book title and after each chapter heading
const HEADING_PAUSE_MS = 900;

/** Everything read for a paragraph, including the title or heading that precedes it. */
function partsToRead(book: BookConfig, chapter: Chapter, paraIdx: number, settings: AmbientSettings) {
  const { selectedVoice, tonePrompt } = settings;
  const opening = paraIdx === 0 ? openingParts(book, chapter, selectedVoice, tonePrompt) : [];
  return { openingCount: opening.length, parts: [...opening, ...speechParts(book, chapter, paraIdx, selectedVoice, tonePrompt)] };
}

export default function App() {
  const [currentStory, setCurrentStory] = useState<BookConfig>(DEFAULT_BOOK);
  const [currentChapterId, setCurrentChapterId] = useState<number>(1);
  const [activeParagraphIndex, setActiveParagraphIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState<boolean>(false);
  const [isFullStoryMode, setIsFullStoryMode] = useState<boolean>(false);
  const [isUsingFallbackTTS, setIsUsingFallbackTTS] = useState<boolean>(false);
  // Why the browser voice is reading instead of Gemini, when it is known
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);
  // The static website has no server, so it uses a key saved in this browser
  const [hasGeminiKey, setHasGeminiKey] = useState<boolean>(() => Boolean(getGeminiKey()));
  const [isKeyOpen, setIsKeyOpen] = useState<boolean>(false);
  const [isMixerOpen, setIsMixerOpen] = useState<boolean>(false);
  const [isExportOpen, setIsExportOpen] = useState<boolean>(false);
  const [isBookUploadOpen, setIsBookUploadOpen] = useState<boolean>(false);
  const [isLibraryOpen, setIsLibraryOpen] = useState<boolean>(false);
  // Uploaded books saved in this browser (IndexedDB)
  const [savedBooks, setSavedBooks] = useState<BookConfig[]>([]);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);

  // Mixer & Soundscape Settings (clean speech + gentle rain & tape warmth)
  const [settings, setSettings] = useState<AmbientSettings>({
    masterVolume: 0.9,
    voiceVolume: 1.0,
    rainVolume: 0.35,
    analogTapeWarmth: 0.15,
    playbackRate: 1.0,
    effectsVolume: 0.6,
    // Narrator voice and tone start from the book config
    selectedVoice: DEFAULT_BOOK.narration.narratorVoice,
    tonePrompt: initialToneId(DEFAULT_BOOK),
  });

  // Current Chapter reference
  const currentChapter =
    currentStory.chapters.find((c) => c.id === currentChapterId) ||
    currentStory.chapters[0] || {
      id: 1,
      title: 'Chapter 1',
      subtitle: '',
      paragraphs: [],
      mood: '',
      soundscape: currentStory.defaultSoundscape,
      estimatedDurationSeconds: 60,
    };

  const activeParagraph = currentChapter.paragraphs[activeParagraphIndex] || null;

  // Refs for tracking playback state across async callbacks
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const currentChapterIdRef = useRef(currentChapterId);
  currentChapterIdRef.current = currentChapterId;

  const currentStoryRef = useRef(currentStory);
  currentStoryRef.current = currentStory;

  const isFullStoryModeRef = useRef(isFullStoryMode);
  isFullStoryModeRef.current = isFullStoryMode;

  // Counts playParagraph calls, so that only the latest one goes on to play
  const playRequestRef = useRef(0);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // Update engine audio mixer parameters whenever settings change
  useEffect(() => {
    atmosphericEngine.updateSettings(settings);
  }, [settings]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      atmosphericEngine.destroy();
    };
  }, []);

  // Pre-fetch the next couple of speech parts to guarantee zero-latency playback
  const prefetchUpcoming = useCallback((chapterId: number, paraIdx: number, partIdx: number) => {
    const story = currentStoryRef.current;
    const chapter = story.chapters.find((c) => c.id === chapterId);
    if (!chapter) return;

    const upcoming = partsToRead(story, chapter, paraIdx, settingsRef.current).parts.slice(partIdx + 1);

    const nextChapter = story.chapters.find((c) => c.id === chapterId + 1);
    if (chapter.paragraphs[paraIdx + 1]) {
      upcoming.push(...partsToRead(story, chapter, paraIdx + 1, settingsRef.current).parts);
    } else if (nextChapter) {
      upcoming.push(...partsToRead(story, nextChapter, 0, settingsRef.current).parts);
    }

    for (const part of upcoming.slice(0, 2)) {
      prefetchNarrationAudio({
        text: part.text,
        voice: part.voice,
        tonePrompt: part.tonePrompt,
      });
    }
  }, []);

  // Play narration for a specific chapter and paragraph index. A paragraph
  // with character dialogue is played as several parts, one per voice.
  const playParagraph = useCallback(async (chapterId: number, paraIdx: number, partIdx = 0) => {
    const request = ++playRequestRef.current;
    const story = currentStoryRef.current;
    const chapter = story.chapters.find((c) => c.id === chapterId);
    if (!chapter || !chapter.paragraphs[paraIdx]) {
      setIsPlaying(false);
      setIsFullStoryMode(false);
      atmosphericEngine.stopSpeech();
      return;
    }

    setCurrentChapterId(chapterId);
    setActiveParagraphIndex(paraIdx);
    setIsLoadingAudio(true);
    setIsPlaying(true);

    const paragraph = chapter.paragraphs[paraIdx];
    // Character dialogue uses the voice assigned in the book config
    const { parts, openingCount } = partsToRead(story, chapter, paraIdx, settingsRef.current);
    const part = parts[partIdx] || parts[0];
    const hasMoreParts = partIdx + 1 < parts.length;
    const speechSettings = () => ({ ...settingsRef.current, selectedVoice: part.voice });

    // Scroll smoothly to active paragraph
    const el = document.getElementById(`para-${paragraph.id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    // Prefetch what comes next in the background
    prefetchUpcoming(chapterId, paraIdx, partIdx);

    try {
      atmosphericEngine.init();
      atmosphericEngine.setPreset(sceneAt(chapter, paraIdx).soundscape);

      const result = await synthesizeNarrationAudio({
        text: part.text,
        voice: part.voice,
        tonePrompt: part.tonePrompt,
      });

      if (request === playRequestRef.current) setIsLoadingAudio(false);

      // Paused, or another paragraph was picked while this one was loading
      if (!isPlayingRef.current || request !== playRequestRef.current) return;

      setIsUsingFallbackTTS(!result.buffer);
      setFallbackReason(result.isQuotaExhausted ? null : result.errorMessage || null);

      const onParagraphCompleted = () => {
        if (!isPlayingRef.current) return;

        if (hasMoreParts) {
          const playNextPart = () => {
            if (isPlayingRef.current && request === playRequestRef.current) {
              playParagraph(chapterId, paraIdx, partIdx + 1);
            }
          };
          if (partIdx < openingCount) setTimeout(playNextPart, HEADING_PAUSE_MS);
          else playNextPart();
          return;
        }

        const currentStorySnap = currentStoryRef.current;
        const currentChapSnap = currentStorySnap.chapters.find((c) => c.id === chapterId);
        if (!currentChapSnap) return;

        const nextParaIdx = paraIdx + 1;
        if (nextParaIdx < currentChapSnap.paragraphs.length) {
          playParagraph(chapterId, nextParaIdx);
        } else {
          // End of chapter: Advance to next chapter
          const nextChapterId = chapterId + 1;
          const nextChapter = currentStorySnap.chapters.find((c) => c.id === nextChapterId);
          if (nextChapter) {
            playParagraph(nextChapterId, 0);
          } else {
            // End of the full story
            setIsPlaying(false);
            setIsFullStoryMode(false);
          }
        }
      };

      if (result.isGeminiTTS && result.buffer) {
        atmosphericEngine.playAudioBuffer(
          result.buffer,
          settingsRef.current.playbackRate,
          onParagraphCompleted,
          part.cues
        );
      } else {
        atmosphericEngine.playWebSpeech(
          part.text,
          speechSettings(),
          onParagraphCompleted,
          part.cues
        );
      }
    } catch (err) {
      console.warn('Playback error, trying browser voice engine:', err);
      try {
        setIsUsingFallbackTTS(true);
        setIsLoadingAudio(false);
        atmosphericEngine.playWebSpeech(
          part.text,
          speechSettings(),
          () => {
            if (!isPlayingRef.current) return;
            if (hasMoreParts) {
              playParagraph(chapterId, paraIdx, partIdx + 1);
              return;
            }
            const nextParaIdx = paraIdx + 1;
            const currentChap = currentStoryRef.current.chapters.find((c) => c.id === chapterId);
            if (currentChap && nextParaIdx < currentChap.paragraphs.length) {
              playParagraph(chapterId, nextParaIdx);
            }
          }
        );
      } catch (fallbackErr) {
        console.error('All playback engines failed:', fallbackErr);
        setIsLoadingAudio(false);
        setIsPlaying(false);
        setIsFullStoryMode(false);
      }
    }
  }, [prefetchUpcoming]);

  // Main Play/Pause toggle
  const handleTogglePlay = () => {
    if (isPlaying) {
      setIsPlaying(false);
      atmosphericEngine.stopSpeech();
    } else {
      playParagraph(currentChapterId, activeParagraphIndex);
    }
  };

  // Start reading aloud the FULL STORY from the very beginning (Chapter 1, Paragraph 1),
  // or pause playback if the story is already playing (mirrors handleTogglePlay).
  const handlePlayFullStory = () => {
    if (isPlaying) {
      setIsPlaying(false);
      atmosphericEngine.stopSpeech();
      return;
    }
    setIsFullStoryMode(true);
    playParagraph(currentStory.chapters[0]?.id || 1, 0);
  };

  // Switch to another book (uploaded or bundled): both are plain book configs
  const handleBookLoaded = (book: BookConfig) => {
    atmosphericEngine.stopSpeech();
    setIsPlaying(false);
    setIsFullStoryMode(false);
    setCurrentStory(book);
    setCurrentChapterId(book.chapters[0]?.id || 1);
    setActiveParagraphIndex(0);
    setSettings((prev) => ({
      ...prev,
      selectedVoice: book.narration.narratorVoice,
      tonePrompt: initialToneId(book),
    }));
    setLastBookId(book.id);
  };

  // Load saved books on startup and reopen whichever book was open last
  useEffect(() => {
    let cancelled = false;
    listSavedBooks().then((books) => {
      if (cancelled) return;
      setSavedBooks(books);
      const lastId = getLastBookId();
      const lastBook = lastId && [...books, ...BUNDLED_BOOKS].find((b) => b.id === lastId);
      if (lastBook && lastBook !== DEFAULT_BOOK) handleBookLoaded(lastBook);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // A newly uploaded book is saved to the browser, then opened
  const handleBookUploaded = (uploaded: BookConfig) => {
    // Keep ids distinct from bundled books so both can sit in the library
    let book = BUNDLED_BOOKS.some((b) => b.id === uploaded.id)
      ? { ...uploaded, id: `${uploaded.id}-uploaded` }
      : uploaded;
    // Voices made for an earlier copy of this book stay available
    const previous = savedBooks.find((b) => b.id === book.id);
    for (const voice of previous?.customVoices || []) {
      if (!book.customVoices?.some((v) => v.id === voice.id)) book = withCustomVoice(book, voice);
    }
    setSavedBooks((prev) => [book, ...prev.filter((b) => b.id !== book.id)]);
    saveBook(book);
    handleBookLoaded(book);
  };

  const handleDeleteBook = (book: BookConfig) => {
    setSavedBooks((prev) => prev.filter((b) => b.id !== book.id));
    deleteSavedBook(book.id);
    if (currentStory.id === book.id) handleBookLoaded(DEFAULT_BOOK);
  };

  // Recasts the narrator (no characterId) or a character. For a book saved in
  // this browser the choice is saved with it.
  const handleRecast = (voice: VoiceName, characterId?: string, story = currentStory) => {
    const book: BookConfig = characterId
      ? {
          ...story,
          characters: story.characters.map((c) => (c.id === characterId ? { ...c, voice } : c)),
        }
      : { ...story, narration: { ...story.narration, narratorVoice: voice } };
    if (!characterId) setSettings((prev) => ({ ...prev, selectedVoice: voice }));
    setCurrentStory(book);
    if (savedBooks.some((b) => b.id === book.id)) {
      setSavedBooks((prev) => prev.map((b) => (b.id === book.id ? book : b)));
      saveBook(book);
    }
  };

  // Navigation handlers
  const handleSelectChapter = (chapterId: number) => {
    setCurrentChapterId(chapterId);
    setActiveParagraphIndex(0);
    if (isPlaying) {
      playParagraph(chapterId, 0);
    } else {
      atmosphericEngine.stopSpeech();
    }
    setIsSidebarOpen(false);
  };

  const handlePrevChapter = () => {
    const currentIndex = currentStory.chapters.findIndex((c) => c.id === currentChapterId);
    if (currentIndex > 0) {
      handleSelectChapter(currentStory.chapters[currentIndex - 1].id);
    }
  };

  const handleNextChapter = () => {
    const currentIndex = currentStory.chapters.findIndex((c) => c.id === currentChapterId);
    if (currentIndex !== -1 && currentIndex < currentStory.chapters.length - 1) {
      handleSelectChapter(currentStory.chapters[currentIndex + 1].id);
    }
  };

  const handleParagraphClick = (paragraph: Paragraph) => {
    const idx = currentChapter.paragraphs.findIndex((p) => p.id === paragraph.id);
    if (idx !== -1) {
      playParagraph(currentChapterId, idx);
    }
  };

  // Seek across chapter paragraphs
  const handleSeek = (progress: number) => {
    const totalParas = currentChapter.paragraphs.length;
    if (totalParas === 0) return;
    const targetIdx = Math.min(totalParas - 1, Math.floor(progress * totalParas));
    playParagraph(currentChapterId, targetIdx);
  };

  const progress = currentChapter.paragraphs.length > 0
    ? (activeParagraphIndex + 1) / currentChapter.paragraphs.length
    : 0;

  const estimatedTotalSeconds = currentChapter.estimatedDurationSeconds || 60;
  const estimatedCurrentSeconds = Math.round(progress * estimatedTotalSeconds);

  const needsGeminiKey = IS_STATIC_SITE && !hasGeminiKey;
  const isBrowserVoice = isUsingFallbackTTS || needsGeminiKey;

  const isCustomBook = !BUNDLED_BOOKS.some((b) => b.id === currentStory.id);
  const currentSoundscape = sceneAt(currentChapter, activeParagraphIndex).soundscape;

  return (
    <div className="relative flex flex-col min-h-screen bg-[#050505] text-neutral-100 font-sans selection:bg-[#ff4e00]/30 selection:text-orange-200 overflow-hidden">
      {/* Frosted Glass Mesh Gradient Background */}
      <div className="mesh-bg" aria-hidden="true" />

      {/* Top Application Bar - Frosted Glass Panel */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/10 glass-panel px-4 py-3 sm:px-8 backdrop-blur-2xl">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="lg:hidden p-2 text-white/60 hover:text-white rounded-lg hover:bg-white/10 transition"
            title="Toggle Chapter Navigation"
          >
            {isSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#ff4e00] flex items-center justify-center text-white shadow-lg shadow-orange-950/50">
              <div className="w-3 h-3 bg-white rotate-45" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-display font-bold tracking-widest text-white flex items-center gap-2">
                {APP_NAME}
                <span className="hidden sm:inline-block text-[10px] font-mono-code font-bold px-2 py-0.5 rounded-full bg-[#ff4e00]/20 text-[#ff4e00] border border-[#ff4e00]/30">
                  {isBrowserVoice ? 'Web Speech Engine' : 'Gemini Pro TTS'}
                </span>
              </h1>
              <p className="text-[11px] font-story italic text-white/50 -mt-0.5">
                {currentStory.title.length > 40 ? `${currentStory.title.slice(0, 38)}...` : currentStory.title}
              </p>
            </div>
          </div>
        </div>

        {/* Header Actions */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          {/* Play Full Story Button in Header */}
          <button
            id="header-play-full-story-btn"
            onClick={handlePlayFullStory}
            className={`hidden sm:flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-mono-code rounded-lg transition shadow-sm backdrop-blur-md ${
              isPlaying
                ? 'bg-[#ff4e00] text-white font-semibold shadow-orange-950/40'
                : 'text-orange-300 bg-[#ff4e00]/15 hover:bg-[#ff4e00]/25 border border-[#ff4e00]/30'
            }`}
            title="Play full story from Chapter 1"
          >
            {isPlaying ? (
              <>
                <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                <span>Playing Story</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Play Full Story</span>
              </>
            )}
          </button>

          {/* Upload PDF / EPUB Button in Header */}
          <button
            id="header-upload-book-btn"
            onClick={() => setIsBookUploadOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono-code text-white/90 hover:text-white glass-panel-interactive border border-white/15 rounded-lg transition"
            title="Upload a PDF or EPUB to listen as an audiobook"
          >
            <UploadCloud className="w-3.5 h-3.5 text-[#ff4e00]" />
            <span className="hidden md:inline">Upload PDF / EPUB</span>
            <span className="md:hidden">Upload</span>
          </button>

          {/* Library: switch between saved and bundled books */}
          <button
            onClick={() => setIsLibraryOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono-code text-white/80 hover:text-white glass-panel-interactive rounded-lg transition"
            title="Open your library"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#ff4e00]" />
            <span className="hidden lg:inline">Library</span>
          </button>

          {/* Soundscape settings */}
          <button
            onClick={() => setIsMixerOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono-code text-white/80 hover:text-white glass-panel-interactive rounded-lg transition"
            title="Soundscape Settings"
          >
            <Sliders className="w-3.5 h-3.5 text-orange-400" />
            <span className="hidden lg:inline">Soundscape</span>
          </button>

          {/* Export WAV */}
          <button
            onClick={() => setIsExportOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-mono-code font-semibold text-white bg-[#ff4e00] hover:bg-[#ff5f1a] rounded-lg transition shadow-lg shadow-orange-950/40"
            title="Export Studio WAV File"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export WAV</span>
          </button>
        </div>
      </header>

      {/* Explains why the browser voice is reading instead of Gemini */}
      {isBrowserVoice && (
        <div className="relative z-10 bg-amber-950/40 border-b border-amber-500/20 px-4 py-1.5 text-center text-[11px] font-mono-code text-amber-200/90 flex items-center justify-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
          <span>
            {needsGeminiKey
              ? 'Reading with your browser\'s built-in voice. Add your Gemini key for studio narration.'
              : fallbackReason
              ? `Reading with your browser's built-in voice: ${fallbackReason}`
              : 'Gemini TTS quota reached. Reading with your browser\'s built-in voice for now.'}
          </span>
          {IS_STATIC_SITE && (
            <button onClick={() => setIsKeyOpen(true)} className="shrink-0 underline font-semibold hover:text-white">
              {hasGeminiKey ? 'Change key' : 'Add key'}
            </button>
          )}
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex overflow-hidden relative z-10">
        {/* Left Sidebar: Chapters & Mood Info */}
        <aside
          className={`fixed inset-y-0 left-0 z-40 w-72 sm:w-80 glass-panel border-y-0 border-l-0 border-r border-white/10 p-5 transform transition-transform duration-300 lg:translate-x-0 lg:static lg:block overflow-y-auto ${
            isSidebarOpen ? 'translate-x-0 shadow-2xl bg-neutral-950/90' : '-translate-x-full'
          }`}
        >
          <div className="space-y-6">
            {/* Story Overview Card */}
            <div className="p-4 rounded-2xl glass-panel-subtle border border-white/10 space-y-2.5 shadow-xl">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-0.5 rounded-full bg-[#ff4e00]/20 border border-[#ff4e00]/30 text-[10px] font-mono-code uppercase tracking-wider text-orange-400 font-bold">
                  {isCustomBook ? 'Uploaded Book' : 'Bundled Book'}
                </span>
                <span className="text-[10px] font-mono-code text-white/40">
                  {currentStory.chapters.length} Chapters
                </span>
              </div>
              <h3 className="font-serif italic font-semibold text-white text-base leading-snug">
                {currentStory.title}
              </h3>
              <p className="text-xs text-white/60 font-story leading-relaxed line-clamp-3">
                {currentStory.description || currentStory.subtitle}
              </p>
              <div className="pt-2 flex items-center justify-between text-[10px] uppercase font-mono-code text-white/40 border-t border-white/10">
                <span>{isBrowserVoice ? 'Browser Voice Engine' : 'Gemini Pro TTS'}</span>
                <span className={isBrowserVoice ? 'text-amber-300 font-semibold' : 'text-emerald-400'}>
                  {isBrowserVoice ? 'Active & Unlimited' : '24kHz Audio'}
                </span>
              </div>
              {IS_STATIC_SITE && (
                <button
                  onClick={() => {
                    setIsSidebarOpen(false);
                    setIsKeyOpen(true);
                  }}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-mono-code text-white/80 hover:text-white glass-panel-interactive rounded-lg transition"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#ff4e00]" />
                  {hasGeminiKey ? 'Gemini key saved' : 'Add Gemini key'}
                </button>
              )}
            </div>

            {/* Chapter Navigation List */}
            <ChapterNavigation
              chapters={currentStory.chapters}
              currentChapterId={currentChapterId}
              isPlaying={isPlaying}
              onSelectChapter={handleSelectChapter}
              onPlayFromBeginning={handlePlayFullStory}
              onOpenUploadModal={() => setIsBookUploadOpen(true)}
            />

            {/* Active Soundscape Badge */}
            <div className="p-3.5 rounded-xl glass-panel-subtle border border-white/10 text-xs font-mono-code space-y-1.5 text-white/60">
              <div className="text-[10px] uppercase tracking-wider text-white/40">
                Atmosphere Preset
              </div>
              <div className="flex items-center gap-2 text-orange-400 font-medium text-xs">
                <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span className="capitalize">{currentSoundscape.replace('-', ' ')}</span>
              </div>
              <p className="text-[11px] text-white/45 leading-normal">
                {SOUNDSCAPE_DESCRIPTIONS[currentSoundscape]}
              </p>
            </div>
          </div>
        </aside>

        {/* Backdrop for mobile drawer */}
        {isSidebarOpen && (
          <div
            onClick={() => setIsSidebarOpen(false)}
            className="fixed inset-0 z-30 bg-black/70 backdrop-blur-md lg:hidden"
          />
        )}

        {/* Literary Story Reader */}
        <main className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
          <StoryReader
            currentChapter={currentChapter}
            activeParagraphId={activeParagraph?.id || null}
            isPlaying={isPlaying}
            isLoadingAudio={isLoadingAudio}
            isFullStoryMode={isFullStoryMode}
            storyTitle={currentStory.title}
            storySubtitle={currentStory.subtitle}
            authorNote={currentStory.description}
            totalChapters={currentStory.chapters.length}
            onParagraphClick={handleParagraphClick}
            onTogglePlay={handleTogglePlay}
            onPlayFullStory={handlePlayFullStory}
            onOpenUploadModal={() => setIsBookUploadOpen(true)}
          />
        </main>
      </div>

      {/* Persistent Audio Controls Dock */}
      <AudioControls
        currentChapter={currentChapter}
        isPlaying={isPlaying}
        isLoadingAudio={isLoadingAudio}
        playbackProgress={progress}
        currentTimeSeconds={estimatedCurrentSeconds}
        totalDurationSeconds={estimatedTotalSeconds}
        settings={settings}
        onTogglePlay={handleTogglePlay}
        onPrevChapter={handlePrevChapter}
        onNextChapter={handleNextChapter}
        onSeek={handleSeek}
        onOpenMixer={() => setIsMixerOpen(true)}
        onOpenExport={() => setIsExportOpen(true)}
        onUpdateSettings={setSettings}
      />

      {/* Audio Mixer Modal */}
      <AudioMixerModal
        isOpen={isMixerOpen}
        onClose={() => setIsMixerOpen(false)}
        settings={settings}
        onUpdateSettings={setSettings}
        book={currentStory}
        onRecast={handleRecast}
        onCustomVoice={(voice, characterId) =>
          handleRecast(voice.id, characterId, withCustomVoice(currentStory, voice))
        }
        onBeforePreview={() => {
          setIsPlaying(false);
          atmosphericEngine.stopSpeech();
        }}
      />

      {/* Studio WAV Export Modal */}
      <ExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        book={currentStory}
        currentChapter={currentChapter}
        settings={settings}
      />

      {/* PDF & EPUB Book Upload Modal */}
      <BookUploadModal
        isOpen={isBookUploadOpen}
        onClose={() => setIsBookUploadOpen(false)}
        onBookLoaded={handleBookUploaded}
        currentStoryTitle={currentStory.title}
      />

      {/* Library: saved and bundled books */}
      <LibraryModal
        isOpen={isLibraryOpen}
        onClose={() => setIsLibraryOpen(false)}
        bundledBooks={BUNDLED_BOOKS}
        savedBooks={savedBooks}
        currentBookId={currentStory.id}
        onSelectBook={handleBookLoaded}
        onDeleteBook={handleDeleteBook}
        onOpenUpload={() => setIsBookUploadOpen(true)}
      />

      {/* Gemini key, only needed on the static website */}
      {isKeyOpen && (
        <GeminiKeyModal
          onClose={() => setIsKeyOpen(false)}
          onKeyChanged={(hasKey) => {
            setHasGeminiKey(hasKey);
            setIsUsingFallbackTTS(false);
            setFallbackReason(null);
            resetQuotaFlag();
          }}
        />
      )}
    </div>
  );
}
