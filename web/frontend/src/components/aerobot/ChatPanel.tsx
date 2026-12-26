import { MonitoringSelect } from "@/components/shared/MonitoringSelect";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { createPortal } from "react-dom";
import {
  ArrowUp,
  CloudRain,
  CloudSun,
  Ear,
  Footprints,
  Leaf,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  RefreshCw,
  Square,
  Volume2,
} from "@/components/ui/aeroIcons";
import { AeroMascot } from "@/components/environment/AeroMascot";
import { chatService } from "@/services/chat.service";
import { useAuth } from "@/hooks/useAuth";
import { useLiveData } from "@/hooks/useLiveData";
import type { LiveNode } from "@/types/live.types";
import { useChatVoice } from "@/hooks/useChatVoice";
import { useHandsFreeVoice } from "@/hooks/useHandsFreeVoice";
import type { HandsFreePhase } from "@/lib/handsfreeEngine";
import { DEMO_MODE } from "@/lib/demoMode";
import { configureRobotFace, publishRobotFace } from "@/lib/robotFaceBus";
import { useAccess } from "@/hooks/useAccess";
import { ROBOT_SLOTS, useRobotSlot } from "@/hooks/useRobotSlot";
import { detectWakePhrase } from "@/lib/handsfree";
import { useRobotPresence } from "@/hooks/useRobotPresence";
import {
  presenceUrl,
  reportPresenceState,
  ROBOT_GREETING,
  type PresenceCommand,
} from "@/lib/robotPresence";
import { startProcessingSound } from "@/lib/processingSound";
import { distanceKm, distanceLabel, validPoint, type GeoPoint } from "@/lib/nearbyNodes";

import { ChatSide } from "@/components/aerobot/ChatSide";

const CHAT_LOCATION_RADIUS_KM = 5;

interface Message {
  id: string;
  sender: "bot" | "user";
  text: string;
  emotion?: string;
}
const handsFreeLabels: Record<HandsFreePhase, [string, string]> = {
  off: ["Mode suara mati", "Aktifkan untuk bertanya tanpa menekan tombol."],
  starting: ["Menyiapkan mode suara…", "Izinkan mikrofon jika browser meminta."],
  blocked: [
    "Ketuk layar atau tekan tombol apa saja",
    "Browser perlu satu sentuhan untuk menyalakan suara.",
  ],
  waiting: ["Ucapkan “Halo AERO-BOT”", "Lalu langsung sampaikan pertanyaan Anda."],
  listening: ["Mendengarkan…", "Silakan bicara. Pertanyaan terkirim otomatis saat Anda berhenti."],
  transcribing: ["Menyalin suara…", "AERO-BOT sedang memahami pertanyaan Anda."],
  thinking: ["Menyiapkan jawaban…", "AERO-BOT sedang memproses pertanyaan Anda."],
  speaking: ["Membacakan jawaban", "Tekan Esc atau tombol Hentikan suara untuk berhenti."],
};
const suggestions = [
  { icon: CloudSun, topic: "weather", text: "Bagaimana cuaca di sekitarku hari ini?" },
  { icon: CloudRain, topic: "rain", text: "Apakah nanti akan hujan?" },
  { icon: Footprints, topic: "activity", text: "Aman tidak olahraga di luar sekarang?" },
  { icon: Leaf, topic: "air", text: "Bagaimana cara mengurangi polusi?" },
];
export function ChatPanel() {
  const { user, isLoading, error: authError } = useAuth();
  const userId = user?.id;
  const [slot, setSlot] = useRobotSlot(userId);
  const onChat = useLocation().pathname === "/aerobot";
  const { canUseRobotScreen, role } = useAccess();
  useEffect(() => {
    configureRobotFace(userId, canUseRobotScreen, slot);
    return () => configureRobotFace(undefined, false);
  }, [userId, canUseRobotScreen, slot]);
  const [params] = useSearchParams();
  const [robotParam, setRobotId] = useState<string | undefined>(
    params.get("robot_id") || undefined,
  );
  useEffect(() => {
    if (onChat) setRobotId(params.get("robot_id") || undefined);
  }, [onChat, params]);

  const robotId = user ? robotParam : undefined;
  const viewer = userId ?? "guest";
  const nodes = useLiveData<{ nodes: LiveNode[] }>(
    isLoading ? null : user ? "/v1/dashboard" : "/v1/dashboard?guest=1",
    60000,
  );
  const robots = useLiveData<{ robots: { id: string; node_id: string }[] }>(
    robotId && onChat ? "/v1/robots" : null,
    300000,
  );
  const [nodeId, setNodeId] = useState("");
  const [devicePoint, setDevicePoint] = useState<{ owner: string; point: GeoPoint } | null>(null);
  const [locationStatus, setLocationStatus] = useState<"idle" | "locating" | "unavailable">("idle");
  const locate = useCallback(() => {
    if (!navigator.geolocation) return;
    setLocationStatus("locating");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocationStatus(validPoint(coords) ? "idle" : "unavailable");
        if (validPoint(coords)) {
          setDevicePoint({
            owner: viewer,
            point: { latitude: coords.latitude, longitude: coords.longitude },
          });
          setNodeId("");
        }
      },
      () => setLocationStatus("unavailable"),
      { timeout: 10000, maximumAge: 60000 },
    );
  }, [viewer]);
  useEffect(() => {
    if (!onChat || robotId || !navigator.permissions || !navigator.geolocation) return;
    let active = true;
    void navigator.permissions
      .query({ name: "geolocation" })
      .then((permission) => {
        if (active && permission.state === "granted") locate();
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userId, onChat, robotId, locate]);
  const availableNodes = nodes.data?.nodes || [];
  const point = devicePoint?.owner === viewer ? devicePoint?.point : undefined;
  const nearest =
    point &&
    availableNodes
      .filter(validPoint)
      .map((node) => ({ node, distance: distanceKm(point, node) }))
      .filter(({ distance }) => distance <= CHAT_LOCATION_RADIUS_KM)
      .sort((a, b) => a.distance - b.distance)[0];
  const manual = availableNodes.find((node) => node.id === nodeId);
  const robotNodeId = robots.data?.robots.find((robot) => robot.id === robotId)?.node_id;
  const defaultNode = !user || (!point && availableNodes.length === 1) ? availableNodes[0] : undefined;
  const contextNode = robotId
    ? availableNodes.find((node) => node.id === robotNodeId)
    : manual ?? nearest?.node ?? defaultNode;
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      sender: "bot",
      text: "Halo! Ada yang ingin ditanyakan soal lingkungan?",
    },
  ]);
  const [input, setInput] = useState(params.get("question") || "");
  useEffect(() => {
    if (onChat && params.get("question")) setInput(params.get("question")!);
  }, [onChat, params]);
  const voiceJobs = useRef(new Map<string, "manual" | "handsfree">());
  const sendRef = useRef<(text: string, fromVoice?: boolean) => Promise<string | null>>(
    async () => null,
  );
  const voice = useChatVoice(userId, (text) => {
    const wake = detectWakePhrase(text, true);
    if (!wake.matched || !wake.remainder.trim()) {
      setError("Awali pertanyaan suara dengan Halo AERO-BOT.");
      return;
    }
    void sendRef.current(wake.remainder, true).then((id) => {
      if (id) voiceJobs.current.set(id, "manual");
      else setInput(text);
    });
  });
  const canUseFullVoice = role === "robot" || role === "admin" || role === "super_admin";
  const handsFree = useHandsFreeVoice({
    userId,
    available: canUseFullVoice && voice.configured && !DEMO_MODE,
    onQuestion: async (text) => {
      const id = await sendRef.current(text, true);
      if (id) voiceJobs.current.set(id, "handsfree");
      return !!id;
    },
  });
  const handsFreeControls = handsFree.controls;
  const cameraEnabled =
    onChat &&
    !!userId &&
    canUseRobotScreen &&
    (role === "robot" || params.get("camera") === "1") &&
    handsFree.supported &&
    voice.configured &&
    !DEMO_MODE;
  const handsFreePhase = useRef(handsFree.phase);
  handsFreePhase.current = handsFree.phase;
  const greetWhenReady = useRef(false);
  const greetedThisWake = useRef(false);
  const requestGreeting = useRef<() => void>(() => {});
  const [robotSleeping, setRobotSleeping] = useState(false);
  const presenceEventsUrl = presenceUrl(params.get("camera_url"));
  const presenceLink = useRobotPresence({
    enabled: cameraEnabled,
    url: presenceEventsUrl,
    onCommand: (command: PresenceCommand) => {
      if (command.kind === "sleep") {
        setRobotSleeping(true);
        greetWhenReady.current = false;
        greetedThisWake.current = false;
        handsFreeControls.disable();
        voiceStop.current();
        publishRobotFace(userId, { action: "sleep" });
        return;
      }
      setRobotSleeping(false);
      publishRobotFace(userId, { action: "wake" });
      const phase = handsFreePhase.current;
      if (phase === "off") handsFreeControls.enable();
      if (!command.greet || greetedThisWake.current) return;
      if (phase === "waiting" || phase === "listening") requestGreeting.current();
      else greetWhenReady.current = true;
    },
  });
  useEffect(() => {
    if (greetWhenReady.current && handsFree.phase === "waiting") requestGreeting.current();
  }, [handsFree.phase]);
  const voiceSpeak = useRef(voice.speak);
  voiceSpeak.current = voice.speak;
  const voiceStop = useRef(voice.stopSpeaker);
  voiceStop.current = voice.stopSpeaker;
  const [pending, setPending] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!cameraEnabled) return;
    const isSpeaking =
      (!!voice.speaking && !voice.preparingSpeech) || handsFree.phase === "speaking";
    const isThinking = busy || voice.preparingSpeech || handsFree.phase === "thinking";
    const mode = robotSleeping
      ? "sleeping"
      : isSpeaking
        ? "speaking"
        : isThinking
          ? "thinking"
          : "listening";
    reportPresenceState(presenceEventsUrl, mode);
  }, [
    cameraEnabled,
    presenceEventsUrl,
    robotSleeping,
    voice.speaking,
    voice.preparingSpeech,
    busy,
    handsFree.phase,
  ]);
  useEffect(() => {
    const userActive =
      input.trim().length > 0 ||
      busy ||
      voice.recording ||
      voice.transcribing ||
      voice.speaking ||
      (handsFree.active && ["recording", "thinking", "speaking"].includes(handsFree.phase));
    if (userActive) {
      document.body.dataset.aerobotUserActive = "true";
    } else {
      delete document.body.dataset.aerobotUserActive;
    }
    return () => {
      delete document.body.dataset.aerobotUserActive;
    };
  }, [input, busy, voice.recording, voice.transcribing, voice.speaking, handsFree.active, handsFree.phase]);

  useEffect(() => {
    if ((busy || voice.preparingSpeech) && !handsFree.active) return startProcessingSound();
  }, [busy, voice.preparingSpeech, handsFree.active]);
  const [error, setError] = useState("");
  const [pollRun, setPollRun] = useState(0);
  const [replyStatus, setReplyStatus] = useState<"pending" | "running" | "slow">("pending");
  const sending = useRef(false);
  const submission = useRef<{ scope: string; key: string } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLInputElement>(null);
  const owner = useRef<string | undefined>(undefined);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (owner.current !== user?.id) {
      setMessages([
        {
          id: "welcome",
          sender: "bot",
          text: "Halo! Ada yang ingin ditanyakan soal lingkungan?",
        },
      ]);
      setPending(null);
      setBusy(false);
      setError("");
      setNodeId("");
      setDevicePoint(null);
      setLocationStatus("idle");
      owner.current = user?.id;
    }
  }, [user?.id]);
  useEffect(() => {
    if (onChat) end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [messages, busy, onChat]);
  useEffect(() => {
    if (!pending) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const started = Date.now();
    let connectionRetries = 0;
    setReplyStatus("pending");
    setBusy(true);
    setError("");
    async function poll() {
      const timeout = AbortSignal.timeout(8_000);
      try {
        const job = await chatService.result(pending!, AbortSignal.any([controller.signal, timeout]));
        connectionRetries = 0;
        if (controller.signal.aborted) return;
        const spoken = voiceJobs.current.get(job.id);
        if (job.status === "done") {
          if (!job.result?.text) throw new Error("Jawaban belum tersedia. Coba cek lagi sebentar.");
          setMessages((prev) =>
            prev.some((m) => m.id === job.id)
              ? prev
              : [
                  ...prev,
                  {
                    id: job.id,
                    sender: "bot",
                    text: job.result!.text!,
                    emotion: job.result!.emotion,
                  },
                ],
          );
          setPending(null);
          setBusy(false);
          publishRobotFace(userId, {
            action: "expression",
            text: job.result.text,
            emotion: job.result.emotion,
          });
          if (spoken) {
            voiceJobs.current.delete(job.id);
            if (spoken === "handsfree")
              void handsFreeControls.speakAnswer(job.id, job.result!.text!, job.result!.emotion);
            else void voiceSpeak.current(job.id, job.result!.text!, job.result!.emotion);
          }
          return;
        }
        if (job.status === "failed") {
          setPending(null);
          if (spoken === "handsfree") {
            voiceJobs.current.delete(job.id);
            void handsFreeControls.announce(
              "Maaf, pertanyaan belum dapat dijawab. Silakan coba lagi.",
            );
          }
          throw new Error(
            job.error || "Permintaan gagal diproses. Silakan kirim ulang pertanyaan.",
          );
        }
        if (Date.now() - started > 120000) {
          if (spoken === "handsfree")
            void handsFreeControls.announce(
              "Jawaban masih diproses. Silakan tanyakan lagi sebentar lagi.",
            );
          throw new Error(
            "Jawaban masih diproses. Tekan Cek jawaban untuk melanjutkan tanpa mengirim pertanyaan baru.",
          );
        }

        const elapsed = Date.now() - started;
        setReplyStatus(elapsed >= 10_000 ? "slow" : job.status === "running" ? "running" : "pending");
        timer = setTimeout(poll, elapsed < 5_000 ? 600 : elapsed < 15_000 ? 1_400 : 2_800);
      } catch (e) {
        if (!controller.signal.aborted) {
          if ((timeout.aborted || e instanceof TypeError) && connectionRetries < 2 && Date.now() - started < 120_000) {
            connectionRetries += 1;
            setReplyStatus("slow");
            timer = setTimeout(poll, 800 * connectionRetries);
            return;
          }
          setBusy(false);
          setError(e instanceof Error ? e.message : "Koneksi terputus. Cek jawaban lagi.");
        }
      }
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [pending, userId, pollRun, handsFreeControls]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      handsFreeControls.stopSpeaking();
      voiceStop.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handsFreeControls]);
  async function send(text = input, fromVoice = false): Promise<string | null> {

    const targetNode = robotId ? undefined : contextNode?.id;
    if (!text.trim() || sending.current || pending || isLoading) return null;
    if (!user && !targetNode) {
      setError("Belum ada titik pemantauan publik untuk dijadikan acuan.");
      return null;
    }
    if (!fromVoice && (voice.recording || voice.transcribing)) return null;
    voice.stopSpeaker();
    sending.current = true;
    setReplyStatus("pending");
    setBusy(true);
    setError("");
    const sender = user?.id;
    const scope = JSON.stringify([sender, text.trim(), targetNode, robotId]);
    if (submission.current?.scope !== scope)
      submission.current = { scope, key: crypto.randomUUID() };
    try {
      const job = user
        ? await chatService.send(
            text.trim(),
            submission.current!.key,
            targetNode,
            robotId,
            fromVoice,
          )
        : await chatService.sendGuest(text.trim(), targetNode!);
      if (!active.current || owner.current !== sender) return null;
      submission.current = null;
      setMessages((prev) => [
        ...prev,
        { id: crypto.randomUUID(), sender: "user", text: text.trim() },
      ]);
      setInput("");
      setPending(job.id);
      publishRobotFace(sender, { action: "thinking" });
      return job.id;
    } catch (e) {
      if (active.current) {
        setError(e instanceof Error ? e.message : "Pesan belum terkirim.");
        setBusy(false);
      }
      return null;
    } finally {
      sending.current = false;
    }
  }
  sendRef.current = send;
  requestGreeting.current = () => {
    greetWhenReady.current = false;
    if (greetedThisWake.current) return;
    greetedThisWake.current = true;
    if (!user || sending.current || pending) return;
    setMessages((prev) => [
      ...prev,
      { id: "greeting-" + crypto.randomUUID(), sender: "bot", text: ROBOT_GREETING, emotion: "happy" },
    ]);
    void handsFreeControls.greet(ROBOT_GREETING);
  };
  const [handsFreeTitle, handsFreeHint] = handsFreeLabels[handsFree.phase];
  const showChatSide = false;
  const headerSubtitle = busy
    ? "Sedang menyiapkan jawaban…"
    : robotId
      ? cameraEnabled
        ? presenceLink === "connected"
          ? "Layar robot (kamera aktif)"
          : "Layar robot (kamera siaga)"
        : "Layar robot"
      : contextNode?.name || "Asisten lingkungan";
  const resetChat = () => {
    if (busy || !!pending) return;
    setMessages((prev) => prev.slice(0, 1));
    setInput("");
  };
  return (
    <div className={`${showChatSide ? "chat-workspace" : "chat-workspace is-single"}${robotSleeping ? " is-robot-idle" : ""}`}>
      {cameraEnabled && robotSleeping && (
        <div
          className="robot-idle-screen"
          role="status"
          aria-live="polite"
        >
          <span className="robot-idle-status">Mode siaga · mikrofon nonaktif</span>
          <img
            src="/assets/aerobot/falcon/watch.webp"
            alt=""
            width={112}
            height={112}
            className="robot-idle-avatar"
          />
          <div className="robot-idle-copy">
            <h2>AERO-BOT sedang beristirahat</h2>
            <p>
              Mendekat ke kamera atau sentuh tombol di bawah untuk membangunkan layar dan mengaktifkan mode suara.
            </p>
          </div>
          <button
            type="button"
            className="robot-idle-wake-btn"
            onClick={() => {
              setRobotSleeping(false);
              publishRobotFace(userId, { action: "wake" });
              if (handsFreePhase.current === "off") handsFreeControls.enable();
            }}
          >
            Sentuh layar untuk mulai
          </button>
        </div>
      )}
      <section className="live-chat" aria-label="Percakapan AERO-BOT">
        <header className="chat-pro-header">
          <div className="chat-pro-identity">
            <span className="chat-avatar-wrap">
              <img
                className="chat-header-icon"
                alt=""
                width={40}
                height={40}
                src={busy ? "/assets/aerobot/falcon/watch.webp" : "/assets/aerobot/falcon/talk.webp"}
              />
            </span>
            <div className="chat-pro-meta">
              <strong>AERO-BOT</strong>
              <small>{headerSubtitle}</small>
            </div>
          </div>
          <div className="chat-pro-actions">
            {busy ? (
              <span className="chat-status-pill" role="status">
                <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                Mengetik…
              </span>
            ) : (
              messages.length > 1 && (
                <button
                  type="button"
                  className="chat-reset-btn"
                  onClick={resetChat}
                  title="Mulai obrolan baru"
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>Obrolan baru</span>
                </button>
              )
            )}
          </div>
        </header>
        {authError && (
          <p className="live-notice" role="alert">
            {authError}
          </p>
        )}
        {(canUseRobotScreen || (!robotId && availableNodes.length > 0)) && (
          <div className="chat-scope-stack">
            {canUseRobotScreen && (
              <div className="chat-scope chat-scope--robot">
                <label htmlFor="chat-robot-slot">Layar robot</label>
                <div className="chat-robot-controls">
                  <MonitoringSelect
                    id="chat-robot-slot"
                    label="Layar robot"
                    value={slot}
                    onValueChange={setSlot}
                    disabled={busy || !!pending || !!voice.speaking || handsFree.phase === "speaking"}
                    options={ROBOT_SLOTS.map((id, i) => ({ value: id, label: `Robot ${i + 1}` }))}
                  />
                  <Link
                    to="/robot-screen"
                    className="chat-inline-action"
                  >
                    Buka layar
                  </Link>
                </div>
              </div>
            )}
            {!robotId && availableNodes.length > 0 && (
              <div
                className="chat-scope chat-scope--location"
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <div className="chat-location-row" style={{ flex: "0 1 auto", margin: 0 }}>
                  <span className="chat-location-pill" aria-live="polite">
                    <MapPin size={14} aria-hidden="true" />
                    <span>
                      {locationStatus === "locating"
                        ? "Mencari titik terdekat…"
                        : contextNode
                          ? `Acuan: ${contextNode.name}${!manual && nearest ? ` · ${distanceLabel(nearest.distance)}` : ""}`
                          : point
                            ? "Tidak ada node dalam 5 km"
                            : "Tanpa acuan lokasi"}
                      {locationStatus === "unavailable" && " · Lokasi perangkat tidak tersedia"}
                    </span>
                  </span>
                  {typeof navigator !== "undefined" && navigator.geolocation && (
                    <button
                      type="button"
                      className="chat-inline-action is-icon"
                      disabled={busy || !!pending || locationStatus === "locating"}
                      onClick={locate}
                      aria-label={point ? "Perbarui lokasi" : "Gunakan lokasi saya"}
                      title={point ? "Perbarui lokasi" : "Gunakan lokasi saya"}
                    >
                      <RefreshCw
                        size={15}
                        className={locationStatus === "locating" ? "animate-spin" : undefined}
                        aria-hidden="true"
                      />
                    </button>
                  )}
                </div>
                {availableNodes.length > 1 && (
                  <div
                    className="chat-node-picker chat-node-picker--inline"
                    style={{ flex: "1 1 180px", maxWidth: 260, margin: 0 }}
                  >
                    <MonitoringSelect
                      label="Acuan percakapan"
                      value={nodeId || "__auto__"}
                      onValueChange={(value) => setNodeId(value === "__auto__" ? "" : value)}
                      disabled={busy || !!pending || locationStatus === "locating"}
                      options={[
                        { value: "__auto__", label: "Otomatis" },
                        ...availableNodes.map((n) => ({ value: n.id, label: n.name })),
                      ]}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {nodes.error && <p className="live-notice">{nodes.error}</p>}
        <div className="live-messages" role="log" aria-live="polite">
          {messages.length === 1 && !busy && (
            <div className="chat-welcome">
              <div className="chat-welcome-heading">
                <div className="chat-welcome-mascot">
                  <AeroMascot pose="welcome" />
                </div>
                <h2>Mau tanya apa?</h2>
              </div>
              <div className="chat-suggestions">
                {suggestions.map(({ icon: Icon, text, topic }) => (
                  <button
                    key={text}
                    data-topic={topic}
                    type="button"
                    disabled={busy || !!pending || isLoading}
                    onClick={() => void send(text)}
                  >
                    <Icon size={18} aria-hidden="true" />
                    {text}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.slice(messages.length === 1 && !busy ? 1 : 0).map((m) => (
            <div className={"live-message " + m.sender} key={m.id}>
              <div className="chat-message-content">
                {(m.sender === "bot" ? m.text.trim().split(/\n\s*\n/) : [m.text]).map(
                  (paragraph, index) => (
                    <p
                      key={index}
                      className={
                        paragraph.startsWith("Sumber:") ? "chat-message-sources" : undefined
                      }
                    >
                      {paragraph}
                    </p>
                  ),
                )}
              </div>
              {m.sender === "bot" && m.id !== "welcome" && voice.ttsAvailable && (
                <button
                  className="chat-listen"
                  type="button"
                  onClick={() => void voice.speak(m.id, m.text, m.emotion)}
                  disabled={voice.recording || voice.transcribing}
                >
                  {voice.speaking === m.id && voice.preparingSpeech ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : voice.speaking === m.id ? (
                    <Square size={14} />
                  ) : (
                    <Volume2 size={15} />
                  )}
                  {voice.speaking === m.id
                    ? voice.preparingSpeech
                      ? "Menyiapkan suara…"
                      : "Hentikan suara"
                    : "Dengarkan"}
                </button>
              )}
            </div>
          ))}
          {busy && (
            <p className="chat-progress" role="status">
              <Loader2 size={16} className="motion-safe:animate-spin" />
              {replyStatus === "slow" ? "Jawaban masih diproses…" :
                replyStatus === "running" ? "AERO-BOT menyiapkan jawaban…" :
                pending ? "Pertanyaan diterima…" : "Mengirim pertanyaan…"}
            </p>
          )}
          <div ref={end} />
        </div>
        {error && (
          <div className="live-notice" role="alert">
            {error}
            {pending && (
              <button className="live-button secondary" onClick={() => setPollRun((n) => n + 1)}>
                <RefreshCw size={14} />
                Cek jawaban
              </button>
            )}
          </div>
        )}
        {(() => {
          const hasText = input.trim().length > 0;
          const isVoiceMode =
            !hasText &&
            ((canUseFullVoice && Boolean(voice.configured && voice.supported && user)) ||
              voice.recording ||
              voice.transcribing);
          const sendDisabled =
            isLoading ||
            !hasText ||
            busy ||
            !!pending ||
            voice.recording ||
            voice.transcribing;
          const micDisabled =
            !canUseFullVoice ||
            !user ||
            !voice.configured ||
            !voice.supported ||
            voice.transcribing ||
            busy ||
            !!pending ||
            handsFree.active;

          return (
            <form
              className="chat-composer-bar"
              onSubmit={(e) => {
                e.preventDefault();
                if (hasText && !sendDisabled) {
                  void send();
                }
              }}
            >
              <div className="chat-input-pill">
                <label className="sr-only" htmlFor="chatInput">
                  Pertanyaan lingkungan
                </label>
                <input
                  id="chatInput"
                  ref={composer}
                  aria-describedby={
                    voice.recording || voice.transcribing ? "chat-recording-status" : undefined
                  }
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  maxLength={2000}
                  disabled={isLoading || busy || !!pending || voice.recording || voice.transcribing}
                  placeholder="Tanya kondisi udara atau cuaca"
                  autoComplete="off"
                />
              </div>
              <button
                type={isVoiceMode ? "button" : "submit"}
                className={`chat-action-btn ${
                  isVoiceMode
                    ? `is-mic${voice.recording ? " is-recording" : ""}`
                    : hasText
                      ? "is-send"
                      : "is-idle"
                }`}
                onClick={isVoiceMode ? () => void voice.toggleRecording() : undefined}
                disabled={isVoiceMode ? micDisabled : sendDisabled}
                aria-label={
                  isVoiceMode
                    ? voice.recording
                      ? "Selesai rekam dan kirim"
                      : "Rekam pertanyaan"
                    : "Kirim pesan"
                }
                title={
                  isVoiceMode
                    ? voice.recording
                      ? "Selesai rekam dan kirim"
                      : "Rekam pertanyaan"
                    : "Kirim pesan"
                }
                aria-pressed={isVoiceMode ? voice.recording : undefined}
              >
                <span className="chat-action-icon" aria-hidden="true">
                  {isVoiceMode ? (
                    voice.recording ? (
                      <Square size={16} />
                    ) : voice.transcribing ? (
                      <Loader2 size={19} className="animate-spin" />
                    ) : (
                      <Mic size={19} />
                    )
                  ) : (
                    <ArrowUp size={20} strokeWidth={2.4} />
                  )}
                </span>
              </button>
            </form>
          );
        })()}
        {(voice.recording || voice.transcribing) && (
          <p id="chat-recording-status" className="chat-note" role="status">
            {voice.recording
              ? "Merekam… Tekan tombol berhenti untuk mengirim."
              : "AERO-BOT sedang memahami rekaman…"}
          </p>
        )}
        {canUseFullVoice && user && voice.configured && handsFree.supported && (
          <div className={`handsfree-card is-${handsFree.phase}`}>
            <button
              className="handsfree-toggle"
              type="button"
              aria-pressed={handsFree.active}
              onClick={() =>
                handsFree.active ? handsFreeControls.disable() : handsFreeControls.enable()
              }
            >
              {handsFree.active ? <MicOff size={20} /> : <Ear size={20} />}
              {handsFree.active ? "Matikan mode suara" : "Aktifkan mode suara"}
            </button>
            {handsFree.active && (
              <div className="handsfree-status" role="status" aria-live="polite">
                <span
                  className="handsfree-meter"
                  aria-hidden="true"
                  style={{ "--level": handsFree.level } as CSSProperties}
                >
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
                <span>
                  <strong>{handsFreeTitle}</strong>
                  <small>{handsFree.notice || handsFreeHint}</small>
                </span>
              </div>
            )}
            {handsFree.heard && handsFree.active && (
              <p className="handsfree-heard">Terdengar: “{handsFree.heard}”</p>
            )}
            {handsFree.phase === "speaking" && (
              <button
                className="chat-voice-button"
                type="button"
                onClick={() => handsFreeControls.stopSpeaking()}
              >
                <Square size={16} />
                Hentikan suara
              </button>
            )}
            {handsFree.phase === "blocked" && (
              <button
                className="chat-voice-button"
                type="button"
                onClick={() => handsFreeControls.resume()}
              >
                <Volume2 size={16} />
                Nyalakan suara
              </button>
            )}
            {handsFree.error && (
              <p className="live-notice" role="alert">
                {handsFree.error}
              </p>
            )}
            {handsFree.active && (
              <details className="chat-voice-privacy">
                <summary>Privasi mikrofon</summary>
                <p>
                  Mikrofon aktif selama mode suara menyala. Potongan ucapan, termasuk sebelum
                  panggilan, dikirim ke layanan transkripsi suara. Chat hanya memproses pertanyaan
                  setelah “Halo AERO-BOT”. Rekaman tidak disimpan AEROSENSE.
                </p>
              </details>
            )}
          </div>
        )}
        {voice.error && (
          <p className="live-notice" role="alert">
            {voice.error}
          </p>
        )}
        {voice.configured && !voice.supported && (
          <p className="chat-note">
            Untuk merekam, buka situs HTTPS ini di Chrome atau Edge dan izinkan mikrofon.
          </p>
        )}
      </section>
      {showChatSide && (
        <ChatSide
          node={contextNode}
          loading={isLoading || nodes.loading || (!!robotId && robots.loading)}
          refreshFailed={!!nodes.error || (!!robotId && !!robots.error)}
          fixedLocation={!!robotId}
        />
      )}
      {!onChat &&
        (handsFree.active || voice.speaking) &&
        createPortal(
          <div className="robot-voice-session" role="status">
            <Link to="/aerobot">
              {slot.replace("robot-", "Robot ")} · {handsFreeTitle}
            </Link>
            <button
              onClick={() => {
                handsFreeControls.disable();
                voice.stopSpeaker();
              }}
            >
              Matikan suara
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}
