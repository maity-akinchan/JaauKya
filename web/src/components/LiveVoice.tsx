"use client";

import { useEffect, useRef, useState } from "react";
import { PhoneCall, PhoneOff } from "lucide-react";
import { apiFetch } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import type { VoiceLang } from "@/lib/voice-agent";

type Ticket = { token: string; model: string; expiresAt: string };
type ServerMessage = {
  setupComplete?: object;
  goAway?: object;
  serverContent?: { interrupted?: boolean; modelTurn?: { parts?: { inlineData?: { data: string; mimeType: string } }[] } };
};

export function LiveVoice({ session, language, tripId, versionNumber, onStart }: {
  session: AuthSession; language: VoiceLang; tripId?: string; versionNumber?: number; onStart?: () => void;
}) {
  const [status, setStatus] = useState<"idle" | "connecting" | "live">("idle");
  const [notice, setNotice] = useState("");
  const dispose = useRef<(() => void) | null>(null);
  const stop = () => { dispose.current?.(); dispose.current = null; setStatus("idle"); };
  useEffect(() => {
    setStatus("idle");
    const hidden = () => { if (document.hidden) { dispose.current?.(); dispose.current = null; setStatus("idle"); } };
    document.addEventListener("visibilitychange", hidden);
    return () => { document.removeEventListener("visibilitychange", hidden); dispose.current?.(); dispose.current = null; };
  }, [session, language, tripId, versionNumber]);

  async function start() {
    if (dispose.current) return;
    if (!window.confirm("Start a live conversation? Your microphone audio is sent to the voice service for this session. You can end the call anytime.")) return;
    onStart?.();
    setStatus("connecting"); setNotice("");
    let closed = false, stream: MediaStream | undefined, socket: WebSocket | undefined, timer: number | undefined;
    let context: AudioContext | undefined, processor: ScriptProcessorNode | undefined;
    const playing = new Set<AudioBufferSourceNode>();
    let nextTime = 0, ready = false;
    const clearPlayback = () => {
      for (const source of playing) { try { source.stop(); } catch {} source.disconnect(); }
      playing.clear(); nextTime = 0;
    };
    const close = () => {
      if (closed) return;
      closed = true; ready = false; window.clearTimeout(timer);
      processor?.disconnect(); if (processor) processor.onaudioprocess = null;
      stream?.getTracks().forEach(t => t.stop()); clearPlayback();
      socket?.close(); void context?.close().catch(() => {});
    };
    dispose.current = close;
    const fail = () => {
      if (closed) return;
      close(); dispose.current = null; setStatus("idle");
      setNotice("Live voice could not connect or ended. You can use the hands-free or text option instead.");
    };
    try {
      context = new AudioContext();
      await context.resume();
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (closed) { stream.getTracks().forEach(t => t.stop()); return; }
      const response = await apiFetch(session, "/v1/voice/live", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ language, tripId, versionNumber }) });
      const ticket = await response.json() as Ticket;
      if (closed) return;
      if (!ticket.token || !ticket.model) throw new Error("Unavailable");
      socket = new WebSocket("wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=" + encodeURIComponent(ticket.token));
      socket.binaryType = "arraybuffer";
      const audio = context;
      const mic = audio.createMediaStreamSource(stream);
      processor = audio.createScriptProcessor(2048, 1, 1);
      mic.connect(processor); const silent = audio.createGain(); silent.gain.value = 0; processor.connect(silent); silent.connect(audio.destination);
      processor.onaudioprocess = (event) => {
        if (!ready || socket?.readyState !== WebSocket.OPEN || socket.bufferedAmount > 256_000) return;
        const input = event.inputBuffer.getChannelData(0);
        const rate = audio.sampleRate / 16000;
        const samples = new Int16Array(Math.floor(input.length / rate));
        for (let i = 0; i < samples.length; i++) {
          const from = Math.floor(i * rate), to = Math.max(from + 1, Math.floor((i + 1) * rate));
          let sum = 0; for (let j = from; j < to; j++) sum += input[j] ?? 0;
          samples[i] = Math.max(-32768, Math.min(32767, sum / (to - from) * 32767));
        }
        const bytes = new Uint8Array(samples.buffer); let binary = "";
        for (const byte of bytes) binary += String.fromCharCode(byte);
        socket.send(JSON.stringify({ realtimeInput: { audio: { data: btoa(binary), mimeType: "audio/pcm;rate=16000" } } }));
      };
      socket.onopen = () => { if (!closed) socket?.send(JSON.stringify({ setup: { model: "models/" + ticket.model } })); };
      socket.onmessage = (event) => {
        if (closed) return;
        try {
          const message = JSON.parse(typeof event.data === "string" ? event.data : new TextDecoder().decode(event.data)) as ServerMessage;
          if (message.setupComplete !== undefined) { ready = true; setStatus("live"); window.clearTimeout(timer); timer = window.setTimeout(stop, Math.max(0, Date.parse(ticket.expiresAt) - Date.now())); }
          if (message.goAway) { fail(); return; }
          if (message.serverContent?.interrupted) clearPlayback();
          for (const part of message.serverContent?.modelTurn?.parts ?? []) {
            const data = part.inlineData;
            if (!data?.mimeType.startsWith("audio/pcm") || !data.data) continue;
            const raw = atob(data.data); const length = Math.floor(raw.length / 2); if (!length) continue;
            const rate = Number(/rate=(\d+)/.exec(data.mimeType)?.[1] ?? 24000);
            const buffer = audio.createBuffer(1, length, rate);
            const floats = buffer.getChannelData(0);
            for (let i = 0; i < length; i++) { const n = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8); floats[i] = (n >= 32768 ? n - 65536 : n) / 32768; }
            const source = audio.createBufferSource(); source.buffer = buffer; source.connect(audio.destination);
            nextTime = Math.max(audio.currentTime, nextTime); source.start(nextTime); nextTime += buffer.duration;
            playing.add(source); source.onended = () => { playing.delete(source); source.disconnect(); };
          }
        } catch { fail(); }
      };
      socket.onerror = fail; socket.onclose = fail;
      timer = window.setTimeout(fail, 15000);
    } catch { fail(); }
  }
  return <div className="flex flex-wrap items-center gap-2">
    <button type="button" onClick={status === "idle" ? () => void start() : stop}
      className="inline-flex items-center gap-1.5 rounded-full bg-[#141923] px-3 py-1.5 text-xs font-bold text-white">
      {status === "idle" ? <PhoneCall size={14} /> : <PhoneOff size={14} />}
      {status === "idle" ? "Live voice" : status === "connecting" ? "Cancel connection" : "End live voice"}
    </button>
    {status === "live" && <span role="status" className="text-xs font-bold text-[#1D7A56]">Listening · speak naturally to interrupt</span>}
    {notice && <span role="status" className="text-xs text-[#B85C14]">{notice}</span>}
  </div>;
}
