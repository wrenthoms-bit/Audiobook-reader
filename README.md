# Lectern

An atmospheric audiobook reader. Open it at
**https://wrenthoms-bit.github.io/Audiobook-reader/**

It reads with your browser's built-in voice until you add a Gemini key
(**Add Gemini key** in the sidebar). The key is saved only in that browser and
sent only to Google. Uploaded books are also kept in that browser, so they do
not follow you to other devices.

Never commit a Gemini key: this repository and the website are public.

## Casting and scoring a book

**Soundscape** in the header sets the voice for the narrator and each
character, with a button to hear each one read a line from the book.

For a specific accent, open **More voices** beside a character. It searches
Google's voice library, or creates a voice from a description. Starting from an
existing voice needs a paid Gemini key. Created voices live in the Google
project that the key belongs to, so they do not work with someone else's key.

A `.book.json` file (uploaded like any other book) can also direct the reading:

```json
{
  "title": "Example",
  "narration": { "narratorVoice": "Algieba", "tonePrompt": "Quiet and close." },
  "characters": [
    { "id": "ana", "name": "Ana", "voice": "Achernar", "tonePrompt": "Dry and quick." }
  ],
  "chapters": [
    {
      "title": "Chapter One",
      "soundscape": "deep-space",
      "paragraphs": [
        { "text": "“Ready?” she asked.", "speaker": "ana" },
        {
          "text": "They sat down by the fire.",
          "scene": { "soundscape": "campfire", "tonePrompt": "Warm and hushed." },
          "cues": [{ "sound": "heartbeat", "at": 0.5, "volume": 0.6 }]
        }
      ]
    }
  ]
}
```

A `scene` lasts until the next one or the end of the chapter. A cue's `at` runs
from 0 (start of the paragraph) to 1 (end). The available voices, soundscapes
and sounds are listed in `shared/bookConfig.ts`.

Books in `src/books/` are published with the website, so keep anything private
out of that folder and upload it instead.

## Publishing

Every push to `main` rebuilds and publishes the website
(`.github/workflows/pages.yml`).

## Running it locally

1. Copy `.env.example` to `.env` and set `GEMINI_API_KEY`.
2. Run `npm install`, then `npm run dev`.
3. Open http://localhost:3000.

`npm run build:pages` builds the website version, which has no server and calls
Gemini directly from the browser.
