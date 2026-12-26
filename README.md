# Lectern

An atmospheric audiobook reader. Open it at
**https://wrenthoms-bit.github.io/Audiobook-reader/**

It reads with your browser's built-in voice until you add a Gemini key
(**Add Gemini key** in the sidebar). The key is saved only in that browser and
sent only to Google. Uploaded books are also kept in that browser, so they do
not follow you to other devices.

Never commit a Gemini key: this repository and the website are public.

## Publishing

Every push to `main` rebuilds and publishes the website
(`.github/workflows/pages.yml`).

## Running it locally

1. Copy `.env.example` to `.env` and set `GEMINI_API_KEY`.
2. Run `npm install`, then `npm run dev`.
3. Open http://localhost:3000.

`npm run build:pages` builds the website version, which has no server and calls
Gemini directly from the browser.
