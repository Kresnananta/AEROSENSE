import { useEffect, useRef, useState } from "react";
import { apiRequest } from "@/services/api";
import { answerChunks } from "@/lib/handsfree";
import { fetchCachedSpeech, fetchTemplateVoice, isVoiceTemplateText } from "@/lib/voiceCache";
import { DEMO_MODE } from "@/lib/demoMode";
import { prepareRobotFaceSpeech, publishRobotFace } from "@/lib/robotFaceBus";

export function useChatVoice(userId: string | undefined, onTranscript: (text: string) => void) {
  const [configured, setConfigured] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [preparingSpeech, setPreparingSpeech] = useState(false);
  const [error, setError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const mic = useRef<MediaStream | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const player = useRef<HTMLAudioElement | null>(null);
  const audioUrl = useRef<string | null>(null);
  const audioController = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const acquiring = useRef(false);
  const canUseLocalTts =
    typeof window !== "undefined" && typeof window.speechSynthesis !== "undefined";
  const ttsAvailable = Boolean(configured || canUseLocalTts);
  const supported =
    typeof window !== "undefined" &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof MediaRecorder !== "undefined";

  function stopSpeaker() {
    audioController.current?.abort();
    player.current?.pause();
    player.current = null;
    if (canUseLocalTts) window.speechSynthesis.cancel();
    publishRobotFace(userId, { action: "stop" });
    if (audioUrl.current) URL.revokeObjectURL(audioUrl.current);
    audioUrl.current = null;
    setSpeaking(null);
    setPreparingSpeech(false);
  }
  useEffect(() => {
    ++generation.current;
    const controller = new AbortController();
    setConfigured(false);
    setError("");
    if (userId && !DEMO_MODE) {
      void apiRequest<{ configured: boolean }>("/v1/voice/config", { signal: controller.signal })
        .then((config) => {
          if (!controller.signal.aborted) setConfigured(config.configured);
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setError("Suara AERO-BOT belum dapat diaktifkan. Muat ulang halaman lalu coba lagi.");
        });
    }
    return () => {
      controller.abort();
      cancelSession();
    };
  }, [userId]);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  const transcribeController = useRef<AbortController | null>(null);
  function cancelSession() {
    ++generation.current;
    clearTimeout(timeout.current);
    transcribeController.current?.abort();
    transcribeController.current = null;
    releaseMic();
    stopSpeaker();
    setRecording(false);
    setTranscribing(false);
  }
  function releaseMic() {
    if (recorder.current?.state === "recording") recorder.current.stop();
    recorder.current = null;
    mic.current?.getTracks().forEach((track) => track.stop());
    mic.current = null;
  }

  async function toggleRecording() {
    if (recorder.current?.state === "recording") {
      recorder.current.stop();
      return;
    }
    if (acquiring.current || transcribing || !configured || !supported) return;
    acquiring.current = true;
    setError("");
    stopSpeaker();
    const run = generation.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      if (run !== generation.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      mic.current = stream;
      const mimeType = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"].find(
        (type) => MediaRecorder.isTypeSupported(type),
      );
      if (!mimeType) throw new Error("Format mikrofon belum didukung. Gunakan Chrome atau Edge.");
      const capture = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 48000 });
      recorder.current = capture;
      const chunks: BlobPart[] = [];
      capture.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      capture.onerror = () => {
        clearTimeout(timeout.current);
        stream.getTracks().forEach((track) => track.stop());
        if (run === generation.current) {
          setRecording(false);
          setError("Rekaman terhenti. Periksa mikrofon lalu coba lagi.");
        }
      };
      capture.onstop = () => {
        clearTimeout(timeout.current);
        stream.getTracks().forEach((track) => track.stop());
        if (run !== generation.current) return;
        setRecording(false);
        setTranscribing(true);
        void (async () => {
          try {
            const blob = new Blob(chunks, { type: mimeType });
            if (blob.size === 0) throw new Error("Rekaman kosong. Coba tekan dan bicara lagi.");
            if (blob.size > 1000000)
              throw new Error("Rekaman terlalu besar. Coba pertanyaan lebih singkat.");
            const base64 = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
              reader.onerror = reject;
              reader.readAsDataURL(blob);
            });
            if (!base64) throw new Error("Rekaman belum dapat dibaca.");
            const uploadController = new AbortController();
            transcribeController.current = uploadController;
            const result = await apiRequest<{ text: string }>("/v1/voice/transcribe", {
              method: "POST",
              body: JSON.stringify({ mime_type: mimeType, audio_base64: base64 }),
              signal: uploadController.signal,
            });
            if (run === generation.current) onTranscriptRef.current(result.text);
          } catch (failure) {
            if (run === generation.current)
              setError(failure instanceof Error ? failure.message : "Rekaman belum dapat dibaca.");
          } finally {
            if (run === generation.current) setTranscribing(false);
          }
        })();
      };
      capture.start();
      setRecording(true);
      timeout.current = setTimeout(() => {
        if (capture.state === "recording") capture.stop();
      }, 20000);
    } catch (failure) {
      mic.current?.getTracks().forEach((track) => track.stop());
      if (run === generation.current)
        setError(
          failure instanceof DOMException && failure.name === "NotAllowedError"
            ? "Izin mikrofon ditolak. Izinkan mikrofon di pengaturan situs, lalu coba lagi."
            : failure instanceof Error
              ? failure.message
              : "Mikrofon belum tersedia.",
        );
    } finally {
      acquiring.current = false;
    }
  }

  async function speakLocalTts(text: string, controller: AbortController) {
    if (!canUseLocalTts || !text.trim()) {
      throw new Error("Suara perangkat tidak tersedia di peramban ini.");
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "id-ID";
    utterance.rate = 0.96;
    const voices = window.speechSynthesis.getVoices();
    const idVoice = voices.find((v) => v.lang.toLowerCase().startsWith("id"));
    if (idVoice) utterance.voice = idVoice;

    await new Promise<void>((resolve, reject) => {
      utterance.onend = () => resolve();
      utterance.onerror = () => reject(new Error("Suara perangkat gagal memutar jawaban."));
      controller.signal.addEventListener(
        "abort",
        () => {
          window.speechSynthesis.cancel();
          resolve();
        },
        { once: true },
      );
      window.speechSynthesis.speak(utterance);
    });
  }

  async function speak(jobId?: string, text?: string, emotion?: string) {
    const id = jobId || "test";
    if (speaking === id) {
      stopSpeaker();
      return;
    }
    stopSpeaker();
    setError("");
    setSpeaking(id);
    const controller = new AbortController();
    audioController.current = controller;
    if (!userId || !configured) {
      try {
        await speakLocalTts(text || "Halo, saya AERO-BOT.", controller);
        if (!controller.signal.aborted) stopSpeaker();
      } catch (failure) {
        if (!controller.signal.aborted) {
          stopSpeaker();
          setError(failure instanceof Error ? failure.message : "Suara belum dapat diputar.");
        }
      }
      return;
    }
    try {
      const useTemplate = isVoiceTemplateText(text) || !!jobId?.startsWith("greeting-");
      const parts = useTemplate ? [text!] : jobId && text ? answerChunks(text) : [text || ""];
      const fetchPart = (part: number) =>
        useTemplate
          ? fetchTemplateVoice(
              text!,
              (templateText, fetchSignal) =>
                apiRequest<Blob>(
                  "/v1/voice/speak",
                  {
                    method: "POST",
                    body: JSON.stringify({ template_text: templateText }),
                    signal: fetchSignal,
                  },
                  true,
                  "blob",
                ),
              AbortSignal.any([controller.signal, AbortSignal.timeout(25000)]),
            )
          : fetchCachedSpeech(
              jobId ? `job:${jobId}:${text ? part : "all"}` : "test",
              () =>
                apiRequest<Blob>(
                  "/v1/voice/speak",
                  {
                    method: "POST",
                    body: JSON.stringify(
                      jobId ? { job_id: jobId, ...(text ? { part } : {}) } : { test: true },
                    ),
                    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(25000)]),
                  },
                  true,
                  "blob",
                ),
            );
      setPreparingSpeech(true);

      const pending = new Map<number, Promise<Blob>>();
      const request = (part: number) => {
        if (part < parts.length && !pending.has(part)) {
          const p = fetchPart(part);
          void p.catch(() => {});
          pending.set(part, p);
        }
      };
      request(0);
      request(1);
      for (let part = 0; part < parts.length; part++) {
        const blob = await pending.get(part)!;
        if (controller.signal.aborted) return;
        if (!blob.type.startsWith("audio/wav"))
          throw new Error("Suara belum tersedia. Coba dengarkan kembali.");
        request(part + 1);
        request(part + 2);
        if (audioUrl.current) URL.revokeObjectURL(audioUrl.current);
        audioUrl.current = URL.createObjectURL(blob);
        const audio = new Audio(audioUrl.current);
        player.current = audio;
        audio.onplaying = () => {
          setPreparingSpeech(false);
          publishRobotFace(
            userId,
            { action: "speak", text: parts[part], audio: blob, emotion },
            false,
          );
        };
        audio.load();
        await prepareRobotFaceSpeech(userId, blob, parts[part], controller.signal, emotion);
        if (controller.signal.aborted) return;
        await new Promise<void>((resolve, reject) => {
          audio.onended = () => resolve();
          audio.onerror = () => reject(new Error("Speaker gagal memutar suara."));
          controller.signal.addEventListener("abort", () => resolve(), { once: true });
          audio.play().catch(reject);
        });
        if (controller.signal.aborted) return;
      }
      stopSpeaker();
    } catch (failure) {
      if (
        !controller.signal.aborted &&
        canUseLocalTts &&
        text?.trim() &&
        !(failure instanceof DOMException && failure.name === "NotAllowedError")
      ) {
        try {
          setPreparingSpeech(false);
          await speakLocalTts(text, controller);
          if (!controller.signal.aborted) stopSpeaker();
          return;
        } catch {
        }
      }
      if (!controller.signal.aborted) {
        stopSpeaker();
        setError(
          failure instanceof DOMException && failure.name === "NotAllowedError"
            ? "Browser menahan pemutaran. Klik Dengarkan lagi untuk memutar melalui speaker."
            : failure instanceof Error
              ? failure.message
              : "Suara belum dapat diputar.",
        );
      }
    }
  }
  return {
    configured,
    ttsAvailable,
    supported,
    recording,
    transcribing,
    speaking,
    preparingSpeech,
    error,
    toggleRecording,
    speak,
    stopSpeaker,
  };
}
