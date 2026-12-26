import { API_CONFIG } from "@/lib/constants";
import { getSupabase } from "@/services/supabase";
import { envelopeFor } from "../../../../aerobot/display/screen/timeline.js";

export type FaceFrameEvent = {
  action: "speak" | "expression" | "stop" | "wake";
  text?: string;
  emotion?: string;
  severity?: string;
  envelope?: { frameMs: number; durationMs: number; values: number[] };
  localStartAt?: number;
};

const VOWELS = /[aiueoAIUEO]/;
const PAUSE_LONG = /[.!?…]/;
const PAUSE_SHORT = /[,;:·—–-]/;

export function buildSpeechEnvelope(text: string): {
  frameMs: number;
  durationMs: number;
  values: number[];
} {
  const frameMs = 20;
  const clean = (text || "Halo, aku AERO-BOT.").trim();
  const values: number[] = [];

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (PAUSE_LONG.test(ch)) {
      for (let k = 0; k < 14; k++) values.push(0);
    } else if (PAUSE_SHORT.test(ch)) {
      for (let k = 0; k < 7; k++) values.push(0);
    } else if (/\s/.test(ch)) {
      values.push(0.06, 0.02);
    } else if (VOWELS.test(ch)) {
      const peak = 0.62 + ((i * 19) % 33) / 100;
      values.push(peak * 0.72, peak, peak * 0.94, peak * 0.58);
    } else {
      const dip = 0.16 + ((i * 13) % 18) / 100;
      values.push(dip, dip * 0.8);
    }
  }

  const smoothed = values.map((v, i) => {
    const prev = values[i - 1] ?? 0;
    const next = values[i + 1] ?? 0;
    return Math.round((prev * 0.2 + v * 0.6 + next * 0.2) * 1000) / 1000;
  });
  const capped = smoothed.slice(0, 5500);
  if (!capped.length) capped.push(0.4, 0.7, 0.4, 0);
  return {
    frameMs,
    durationMs: capped.length * frameMs,
    values: capped,
  };
}

let cachedVoices: SpeechSynthesisVoice[] = [];
// Prevent Chrome garbage collection from killing active utterances mid-speech
let pinnedUtterance: SpeechSynthesisUtterance | null = null;
let voicesHooked = false;

function refreshVoices(): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
  if (!voicesHooked) {
    voicesHooked = true;
    try {
      window.speechSynthesis.addEventListener?.("voiceschanged", () => {
        const list = window.speechSynthesis.getVoices();
        if (list.length) cachedVoices = list;
      });
    } catch {}
  }
  const list = window.speechSynthesis.getVoices();
  if (list.length) cachedVoices = list;
  return cachedVoices.length ? cachedVoices : list;
}

function pickIndonesianVoice(): SpeechSynthesisVoice | null {
  const pool = refreshVoices();
  return (
    pool.find((v) => /google/i.test(v.name) && v.lang.toLowerCase().startsWith("id")) ||
    pool.find((v) => v.lang.toLowerCase() === "id-id") ||
    pool.find((v) => v.lang.toLowerCase().startsWith("id")) ||
    pool.find((v) => /indonesia|gadis|ardi/i.test(v.name)) ||
    null
  );
}

let unlockedOnce = false;
export function unlockRobotAudio() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      void ctx.resume().then(() => ctx.close()).catch(() => {});
    }
  } catch {}
  try {
    if ("speechSynthesis" in window) {
      refreshVoices();
      if (!unlockedOnce) {
        unlockedOnce = true;
        window.speechSynthesis.resume?.();
        const prime = new SpeechSynthesisUtterance(".");
        prime.lang = "id-ID";
        prime.volume = 0;
        prime.rate = 2;
        pinnedUtterance = prime;
        window.speechSynthesis.speak(prime);
      }
    }
  } catch {}
}

async function fetchGeminiBulletinWav(text: string, signal?: AbortSignal): Promise<Blob | null> {
  try {
    const { data, error } = await (await getSupabase()).auth.getSession();
    if (error || !data.session?.access_token) return null;
    const timeout = AbortSignal.timeout(7000);
    const merged = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const res = await fetch(`${API_CONFIG.baseUrl}/v1/voice/speak`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${data.session.access_token}`,
      },
      body: JSON.stringify({ bulletin_text: text }),
      signal: merged,
    });
    if (!res.ok) return null;
    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("audio/")) return null;
    const blob = await res.blob();
    return blob.size > 64 ? blob : null;
  } catch {
    return null;
  }
}

async function envelopeFromBlob(blob: Blob, fallbackText: string) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      try {
        const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
        return envelopeFor(decoded.getChannelData(0), decoded.sampleRate, 20);
      } finally {
        void ctx.close().catch(() => {});
      }
    }
  } catch {}
  return buildSpeechEnvelope(fallbackText);
}

/**
 * Speaks a robot bulletin in the TOP-LEVEL window (never blocked by sandboxed iframes)
 * and drives the AERO-BOT face iframe mouth lip-sync accurately:
 * 1) Tries Gemini TTS (/v1/voice/speak) with exact real audio waveform envelope.
 * 2) Automatically falls back to browser speechSynthesis (id-ID) with realistic syllable lip-sync
 *    and Chromium-safe cancel/resume/GC-pinning handling.
 */
export function speakBulletinWithLipSync({
  text,
  mood,
  onFrameEvent,
}: {
  text: string;
  mood: "danger" | "warning" | "happy";
  onFrameEvent?: (event: FaceFrameEvent) => void;
}): () => void {
  const controller = new AbortController();
  const severity = mood === "happy" ? undefined : mood;
  let activeAudio: HTMLAudioElement | null = null;
  let activeAudioUrl: string | null = null;
  let fallbackKickTimer: ReturnType<typeof setTimeout> | null = null;
  let speakDelayTimer: ReturnType<typeof setTimeout> | null = null;
  let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
  let disposed = false;

  const stopAll = () => {
    disposed = true;
    controller.abort();
    if (fallbackKickTimer) clearTimeout(fallbackKickTimer);
    if (speakDelayTimer) clearTimeout(speakDelayTimer);
    if (keepAliveTimer) clearInterval(keepAliveTimer);
    fallbackKickTimer = null;
    speakDelayTimer = null;
    keepAliveTimer = null;
    if (activeAudio) {
      activeAudio.pause();
      activeAudio.src = "";
      activeAudio = null;
    }
    if (activeAudioUrl) {
      URL.revokeObjectURL(activeAudioUrl);
      activeAudioUrl = null;
    }
    pinnedUtterance = null;
    try {
      if (window.speechSynthesis?.speaking || window.speechSynthesis?.pending) {
        window.speechSynthesis.cancel();
      }
    } catch {}
  };

  void (async () => {
    onFrameEvent?.({ action: "expression", text, emotion: mood, severity });

    // 1. Primary path: Gemini TTS WAV + real waveform lip-sync
    const wavBlob = await fetchGeminiBulletinWav(text, controller.signal);
    if (disposed) return;

    if (wavBlob) {
      try {
        const envelope = await envelopeFromBlob(wavBlob, text);
        if (disposed) return;
        const url = URL.createObjectURL(wavBlob);
        activeAudioUrl = url;
        const player = new Audio(url);
        activeAudio = player;
        const finishExpression = () => {
          if (disposed) return;
          onFrameEvent?.({ action: "expression", text, emotion: mood, severity });
        };
        player.onended = finishExpression;
        player.onerror = finishExpression;
        await player.play();
        if (disposed) return;
        onFrameEvent?.({
          action: "speak",
          text,
          emotion: mood,
          severity,
          envelope,
          localStartAt: Date.now(),
        });
        return;
      } catch {
        // Fall through cleanly to browser TTS fallback
      }
    }

    if (disposed) return;

    // 2. Fallback path: Top-level Indonesian speechSynthesis + realistic syllable lip-sync
    const envelope = buildSpeechEnvelope(text);
    let mouthStarted = false;
    const startMouth = () => {
      if (disposed || mouthStarted) return;
      mouthStarted = true;
      onFrameEvent?.({
        action: "speak",
        text,
        emotion: mood,
        severity,
        envelope,
        localStartAt: Date.now(),
      });
    };

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      const synth = window.speechSynthesis;
      const runSpeak = () => {
        if (disposed) return;
        try {
          synth.resume?.();
          const utterance = new SpeechSynthesisUtterance(text);
          pinnedUtterance = utterance;
          utterance.lang = "id-ID";
          utterance.rate = 0.94;
          utterance.volume = 1;
          const voice = pickIndonesianVoice();
          if (voice) utterance.voice = voice;

          utterance.onstart = () => {
            if (fallbackKickTimer) {
              clearTimeout(fallbackKickTimer);
              fallbackKickTimer = null;
            }
            startMouth();
          };
          utterance.onend = () => {
            if (keepAliveTimer) {
              clearInterval(keepAliveTimer);
              keepAliveTimer = null;
            }
            if (pinnedUtterance === utterance) pinnedUtterance = null;
            if (disposed) return;
            onFrameEvent?.({ action: "expression", text, emotion: mood, severity });
          };
          utterance.onerror = () => {
            if (keepAliveTimer) {
              clearInterval(keepAliveTimer);
              keepAliveTimer = null;
            }
            if (pinnedUtterance === utterance) pinnedUtterance = null;
            if (disposed) return;
            startMouth();
          };

          synth.speak(utterance);
          // Work around Chromium's ~15s speechSynthesis pause bug on long utterances
          keepAliveTimer = setInterval(() => {
            if (disposed || !synth.speaking) {
              if (keepAliveTimer) clearInterval(keepAliveTimer);
              keepAliveTimer = null;
              return;
            }
            try {
              synth.pause();
              synth.resume();
            } catch {}
          }, 11000);
          fallbackKickTimer = setTimeout(startMouth, 280);
        } catch {
          startMouth();
        }
      };

      // Chromium Windows bug: calling cancel() then speak() synchronously kills the new utterance!
      if (synth.speaking || synth.pending) {
        try {
          synth.cancel();
        } catch {}
        speakDelayTimer = setTimeout(runSpeak, 90);
      } else {
        runSpeak();
      }
      return;
    }

    startMouth();
  })();

  return stopAll;
}
