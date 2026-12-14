import { ROBOT_GREETING } from "./robot-presence";

const VOICE_CACHE_NAME = "aerobot-voice-templates-v1";
const MAX_MEMORY_ENTRIES = 60;
const memoryCache = new Map<string, Blob>();
const inflightSpeech = new Map<string, Promise<Blob>>();

function rememberSpeech(key: string, blob: Blob) {
  memoryCache.delete(key);
  memoryCache.set(key, blob);
  while (memoryCache.size > MAX_MEMORY_ENTRIES) {
    const oldest = memoryCache.keys().next().value;
    if (oldest) memoryCache.delete(oldest);
  }
}

const STATIC_VOICE_FILES: Record<string, string> = {
  [ROBOT_GREETING]: "/assets/aerobot/voice/greeting.wav",
  "Maaf, layanan sedang sibuk. Silakan ulangi pertanyaan Anda.": "/assets/aerobot/voice/busy.wav",
  "Maaf, suara belum terdengar jelas. Silakan ulangi.": "/assets/aerobot/voice/unclear.wav",
  "Maaf, belum terdengar jelas. Silakan ulangi.": "/assets/aerobot/voice/unclear-short.wav",
  "Pertanyaan belum terkirim. Silakan coba lagi.": "/assets/aerobot/voice/send-failed.wav",
  "Maaf, pertanyaan belum dapat dijawab. Silakan coba lagi.": "/assets/aerobot/voice/unanswered.wav",
  "Jawaban masih diproses. Silakan tanyakan lagi sebentar lagi.": "/assets/aerobot/voice/still-processing.wav",
};

export function isVoiceTemplateText(text: string | undefined): text is string {
  return !!text && Object.prototype.hasOwnProperty.call(STATIC_VOICE_FILES, text);
}

async function tryStaticAudio(url: string, signal?: AbortSignal): Promise<Blob | null> {
  if (typeof fetch !== "function") return null;
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") || "";
    if (!type.startsWith("audio/")) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

async function readPersistentCache(key: string): Promise<Blob | null> {
  if (typeof caches === "undefined") return null;
  try {
    const cache = await caches.open(VOICE_CACHE_NAME);
    const match = await cache.match(key);
    if (!match) return null;
    const blob = await match.blob();
    return blob.type.startsWith("audio/") ? blob : null;
  } catch {
    return null;
  }
}

async function writePersistentCache(key: string, blob: Blob): Promise<void> {
  if (typeof caches === "undefined" || !blob.type.startsWith("audio/")) return;
  try {
    const cache = await caches.open(VOICE_CACHE_NAME);
    await cache.put(key, new Response(blob, { headers: { "Content-Type": blob.type } }));
  } catch {
  }
}

export async function fetchTemplateVoice(
  text: string,
  fetchFromApi: (templateText: string, signal: AbortSignal) => Promise<Blob>,
  signal: AbortSignal,
): Promise<Blob> {
  const cached = memoryCache.get(text);
  if (cached) return cached;

  const staticUrl = STATIC_VOICE_FILES[text];
  if (staticUrl) {
    const staticBlob = await tryStaticAudio(staticUrl, signal);
    if (staticBlob) {
      memoryCache.set(text, staticBlob);
      return staticBlob;
    }
  }

  const cacheKey = `/__voice_template__/${encodeURIComponent(text)}`;
  const stored = await readPersistentCache(cacheKey);
  if (stored) {
    memoryCache.set(text, stored);
    return stored;
  }

  const blob = await fetchFromApi(text, signal);
  if (blob.type.startsWith("audio/")) {
    rememberSpeech(text, blob);
    void writePersistentCache(cacheKey, blob);
  }
  return blob;
}

export async function fetchCachedSpeech(
  cacheId: string,
  fetchFromApi: () => Promise<Blob>,
): Promise<Blob> {
  const memKey = `speech:${cacheId}`;
  const cached = memoryCache.get(memKey);
  if (cached) return cached;

  const existing = inflightSpeech.get(memKey);
  if (existing) return existing;

  const task = (async () => {
    const cacheKey = `/__voice_speech__/${encodeURIComponent(cacheId)}`;
    const stored = await readPersistentCache(cacheKey);
    if (stored) {
      rememberSpeech(memKey, stored);
      return stored;
    }

    const blob = await fetchFromApi();
    if (blob.type.startsWith("audio/")) {
      rememberSpeech(memKey, blob);
      void writePersistentCache(cacheKey, blob);
    }
    return blob;
  })().finally(() => {
    inflightSpeech.delete(memKey);
  });

  inflightSpeech.set(memKey, task);
  return task;
}
