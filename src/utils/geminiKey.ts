// The static website has no server to hold a Gemini key, so each visitor's own
// key is kept in their browser. It is only ever sent to Google.
const KEY_STORAGE = 'lectern:geminiKey';

export function getGeminiKey(): string | null {
  try {
    return localStorage.getItem(KEY_STORAGE);
  } catch {
    return null;
  }
}

export function setGeminiKey(key: string): void {
  localStorage.setItem(KEY_STORAGE, key);
}

export function clearGeminiKey(): void {
  localStorage.removeItem(KEY_STORAGE);
}

/** Asks Google whether a key works. Returns a problem to show, or null if it is fine. */
export async function checkGeminiKey(key: string): Promise<string | null> {
  let res: Response;
  try {
    res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', {
      headers: { 'x-goog-api-key': key },
    });
  } catch {
    return 'Could not reach Google to check the key. Check your connection and try again.';
  }
  if (res.ok || res.status === 429) return null;
  if (res.status >= 500) return 'Google could not check the key just now. Try again in a minute.';
  return 'Google did not accept that key. Check that you copied all of it.';
}
