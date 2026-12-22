"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, PhoneCall, PhoneOff, Sparkles, Square } from "lucide-react";
import { apiFetch } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import type { VoiceLang } from "@/lib/voice-agent";

type Ticket = { token: string; model: string; expiresAt: string };
type ServerMessage = {
  setupComplete?: object;
  goAway?: object;
  serverContent?: {
    interrupted?: boolean;
    turnComplete?: boolean;
    modelTurn?: { parts?: { inlineData?: { data: string; mimeType: string } }[] };
  };
};

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function LiveVoice({
  session,
  language,
  tripId,
  versionNumber,
  onStart,
  onFallbackHandsFree,
  compact = false,
}: {
  session: AuthSession;
  language: VoiceLang;
  tripId?: string;
  versionNumber?: number;
  onStart?: () => void;
  onFallbackHandsFree?: () => void;
  compact?: boolean;
}) {
  const [status, setStatus] = useState<"idle" | "confirm" | "connecting" | "live">("idle");
  const [muted, setMuted] = useState(false);
  const [modelSpeaking, setModelSpeaking] = useState(false);
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [notice, setNotice] = useState("");

  const mutedRef = useRef(false);
  const dispose = useRef<(() => void) | null>(null);
  const interruptPlaybackRef = useRef<(() => void) | null>(null);

  const stop = () => {
    dispose.current?.();
    dispose.current = null;
    interruptPlaybackRef.current = null;
    mutedRef.current = false;
    setMuted(false);
    setModelSpeaking(false);
    setLevel(0);
    setElapsed(0);
    setStatus("idle");
  };

  useEffect(() => {
    stop();
    const hidden = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      dispose.current?.();
      dispose.current = null;
    };
  }, [session, language, tripId, versionNumber]);

  useEffect(() => {
    if (status !== "live") return;
    setElapsed(0);
    const id = window.setInterval(() => setElapsed((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [status]);

  async function start() {
    if (dispose.current) return;
    onStart?.();
    setStatus("connecting");
    setNotice("");
    setMuted(false);
    mutedRef.current = false;

    let closed = false;
    let stream: MediaStream | undefined;
    let socket: WebSocket | undefined;
    let timer: number | undefined;
    let context: AudioContext | undefined;
    let processor: ScriptProcessorNode | undefined;
    const playing = new Set<AudioBufferSourceNode>();
    let nextTime = 0;
    let ready = false;
    let lastLevelAt = 0;

    const clearPlayback = () => {
      for (const source of playing) {
        try {
          source.stop();
        } catch {
          // Ignore already stopped sources
        }
        source.disconnect();
      }
      playing.clear();
      nextTime = 0;
      setModelSpeaking(false);
    };
    interruptPlaybackRef.current = clearPlayback;

    const close = () => {
      if (closed) return;
      closed = true;
      ready = false;
      window.clearTimeout(timer);
      processor?.disconnect();
      if (processor) processor.onaudioprocess = null;
      stream?.getTracks().forEach((t) => t.stop());
      clearPlayback();
      socket?.close();
      void context?.close().catch(() => {});
    };
    dispose.current = close;

    const fail = (fallbackAllowed = true, customMessage?: string) => {
      if (closed) return;
      close();
      dispose.current = null;
      interruptPlaybackRef.current = null;
      setStatus("idle");
      setLevel(0);
      setModelSpeaking(false);
      if (customMessage) {
        setNotice(customMessage);
      } else if (fallbackAllowed && onFallbackHandsFree) {
        setNotice("Live audio unavailable — switched to hands-free voice.");
        onFallbackHandsFree();
      } else {
        setNotice("Live audio could not connect. Use Hands-free voice or type below.");
      }
    };

    try {
      // Request live voice ticket first so we don't prompt/open the microphone when live audio is unavailable (e.g. 503)
      const response = await apiFetch(session, "/v1/voice/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language, tripId, versionNumber }),
      });
      const ticket = (await response.json()) as Ticket;
      if (closed) return;
      if (!ticket.token || !ticket.model) throw new Error("Unavailable");

      context = new AudioContext();
      await context.resume();
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch (micErr) {
        const name = (micErr as { name?: string })?.name;
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          fail(false, "Microphone permission denied. Allow mic access or type below.");
          return;
        }
        if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          fail(false, "No microphone found. Type your question below.");
          return;
        }
        throw micErr;
      }
      if (closed) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      socket = new WebSocket(
        "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=" +
          encodeURIComponent(ticket.token)
      );
      socket.binaryType = "arraybuffer";

      const audio = context;
      const mic = audio.createMediaStreamSource(stream);
      processor = audio.createScriptProcessor(2048, 1, 1);
      mic.connect(processor);
      const silent = audio.createGain();
      silent.gain.value = 0;
      processor.connect(silent);
      silent.connect(audio.destination);

      processor.onaudioprocess = (event) => {
        if (!ready || socket?.readyState !== WebSocket.OPEN || socket.bufferedAmount > 256_000) return;
        const input = event.inputBuffer.getChannelData(0);

        if (mutedRef.current) {
          if (Date.now() - lastLevelAt > 120) {
            lastLevelAt = Date.now();
            setLevel(0);
          }
          return;
        }

        // Compute lightweight RMS for animated voice level bars
        if (Date.now() - lastLevelAt > 90) {
          lastLevelAt = Date.now();
          let sumSq = 0;
          for (let i = 0; i < input.length; i += 8) {
            sumSq += (input[i] ?? 0) * (input[i] ?? 0);
          }
          const rms = Math.sqrt(sumSq / (input.length / 8));
          setLevel(Math.min(1, rms * 6));
        }

        const rate = audio.sampleRate / 16000;
        const samples = new Int16Array(Math.floor(input.length / rate));
        for (let i = 0; i < samples.length; i++) {
          const from = Math.floor(i * rate);
          const to = Math.max(from + 1, Math.floor((i + 1) * rate));
          let sum = 0;
          for (let j = from; j < to; j++) sum += input[j] ?? 0;
          samples[i] = Math.max(-32768, Math.min(32767, (sum / (to - from)) * 32767));
        }
        const bytes = new Uint8Array(samples.buffer);
        let binary = "";
        for (const byte of bytes) binary += String.fromCharCode(byte);
        socket.send(
          JSON.stringify({
            realtimeInput: { audio: { data: btoa(binary), mimeType: "audio/pcm;rate=16000" } },
          })
        );
      };

      socket.onopen = () => {
        if (!closed) {
          socket?.send(JSON.stringify({ setup: { model: "models/" + ticket.model } }));
        }
      };

      socket.onmessage = (event) => {
        if (closed) return;
        try {
          const message = JSON.parse(
            typeof event.data === "string" ? event.data : new TextDecoder().decode(event.data)
          ) as ServerMessage;
          if (message.setupComplete !== undefined) {
            ready = true;
            setStatus("live");
            window.clearTimeout(timer);
            const expiresMs = Date.parse(ticket.expiresAt);
            const ttlMs = Number.isFinite(expiresMs) ? Math.max(5000, expiresMs - Date.now()) : 5 * 60 * 1000;
            timer = window.setTimeout(stop, ttlMs);
          }
          if (message.goAway) {
            fail(false);
            return;
          }
          if (message.serverContent?.interrupted) clearPlayback();
          for (const part of message.serverContent?.modelTurn?.parts ?? []) {
            const data = part.inlineData;
            if (!data?.mimeType.startsWith("audio/pcm") || !data.data) continue;
            const raw = atob(data.data);
            const length = Math.floor(raw.length / 2);
            if (!length) continue;
            const rate = Number(/rate=(\d+)/.exec(data.mimeType)?.[1] ?? 24000);
            const buffer = audio.createBuffer(1, length, rate);
            const floats = buffer.getChannelData(0);
            for (let i = 0; i < length; i++) {
              const n = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8);
              floats[i] = (n >= 32768 ? n - 65536 : n) / 32768;
            }
            const source = audio.createBufferSource();
            source.buffer = buffer;
            source.connect(audio.destination);
            nextTime = Math.max(audio.currentTime, nextTime);
            source.start(nextTime);
            nextTime += buffer.duration;
            playing.add(source);
            setModelSpeaking(true);
            source.onended = () => {
              playing.delete(source);
              source.disconnect();
              if (playing.size === 0) setModelSpeaking(false);
            };
          }
        } catch {
          fail(false);
        }
      };

      socket.onerror = () => fail(true);
      socket.onclose = () => fail(false);
      timer = window.setTimeout(() => fail(true), 12000);
    } catch {
      fail(true);
    }
  }

  const toggleMute = () => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    if (next) setLevel(0);
  };

  if (status === "live" || status === "connecting") {
    const bars = [0.45, 0.8, 1, 0.75, 0.5];
    return (
      <div
        role="status"
        aria-live="polite"
        className="w-full rounded-2xl bg-[#141923] px-4 py-3 text-white shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 items-end gap-0.5 px-1" aria-hidden="true">
              {bars.map((mult, idx) => {
                const activeLevel = status === "connecting" ? 0.25 : modelSpeaking ? 0.8 : Math.max(0.15, level);
                const heightPx = Math.max(6, Math.round(28 * activeLevel * mult));
                return (
                  <span
                    key={idx}
                    style={{ height: `${heightPx}px` }}
                    className={`w-1 rounded-full transition-all duration-100 ${
                      modelSpeaking
                        ? "bg-[#FFA980]"
                        : muted
                          ? "bg-white/25"
                          : "bg-[#57B9AC]"
                    }`}
                  />
                );
              })}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#FFA980]">
                  <Sparkles className="h-3 w-3" />
                  {status === "connecting"
                    ? "Connecting live voice…"
                    : modelSpeaking
                      ? "Safar Saathi speaking"
                      : muted
                        ? "Microphone muted"
                        : "Listening live"}
                </span>
                {status === "live" && (
                  <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] text-white/80">
                    {formatElapsed(elapsed)}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-white/70">
                {status === "connecting"
                  ? "Preparing low-latency voice channel"
                  : "Speak naturally anytime to interrupt"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {status === "live" && (
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? "Unmute microphone" : "Mute microphone"}
                className={`flex h-9 w-9 items-center justify-center rounded-full transition ${
                  muted ? "bg-[#B85C14] text-white" : "bg-white/10 text-white hover:bg-white/20"
                }`}
              >
                {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
            )}
            {status === "live" && modelSpeaking && (
              <button
                type="button"
                onClick={() => interruptPlaybackRef.current?.()}
                className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25"
              >
                <Square className="h-3 w-3" /> Interrupt
              </button>
            )}
            <button
              type="button"
              onClick={stop}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#C0392B] px-3.5 py-1.5 text-xs font-extrabold text-white hover:opacity-90"
            >
              <PhoneOff className="h-3.5 w-3.5" /> End
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (status === "confirm") {
    return (
      <div className="w-full rounded-2xl border border-[#ECEFF3] bg-[#FAF8F5] px-3.5 py-2.5 text-xs">
        <p className="font-bold text-[#141923]">Start live audio call?</p>
        <p className="mt-0.5 text-[#6B7280]">
          Microphone audio streams while connected. You can mute or end anytime.
        </p>
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            onClick={() => void start()}
            className="inline-flex items-center gap-1 rounded-full bg-[#141923] px-3.5 py-1.5 font-bold text-white"
          >
            <PhoneCall className="h-3 w-3" /> Start call
          </button>
          <button
            type="button"
            onClick={() => setStatus("idle")}
            className="rounded-full bg-white px-3 py-1.5 font-bold text-[#6B7280]"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => {
          setNotice("");
          setStatus("confirm");
        }}
        className={`inline-flex items-center gap-1.5 rounded-full font-bold transition ${
          compact
            ? "bg-[#FAF8F5] px-3 py-1.5 text-xs text-[#141923] hover:bg-[#FCE0CE]"
            : "bg-[#141923] px-3.5 py-1.5 text-xs text-white hover:opacity-90"
        }`}
      >
        <PhoneCall className="h-3.5 w-3.5 text-[#EE7A44]" />
        Live audio
      </button>
      {notice && (
        <span role="status" className="text-xs font-semibold text-[#B85C14]">
          {notice}
        </span>
      )}
    </div>
  );
}
