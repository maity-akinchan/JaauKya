import { EventStreamCodec } from "@smithy/eventstream-codec";
import { fromUtf8, toUtf8 } from "@smithy/util-utf8";
import type { VoiceLanguageCode } from "@jaaukya/shared";
import { requestVoicePresignedUrl } from "./api";
import type { AuthSession } from "./auth";
import { CONSUMER_MESSAGES } from "./errors";

const codec = new EventStreamCodec(toUtf8, fromUtf8);

function downsampleTo16kPcm(float32: Float32Array, inputRate: number, targetRate = 16000): Uint8Array {
  const ratio = inputRate / targetRate;
  const outLength = Math.floor(float32.length / ratio);
  const buffer = new ArrayBuffer(outLength * 2);
  const view = new DataView(buffer);
  let offset = 0;
  for (let i = 0; i < outLength; i++) {
    const sample = Math.max(-1, Math.min(1, float32[Math.floor(i * ratio)] ?? 0));
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    offset += 2;
  }
  return new Uint8Array(buffer);
}

function encodeAudioEvent(pcmBytes: Uint8Array): Uint8Array {
  return codec.encode({
    headers: {
      ":content-type": { type: "string", value: "application/octet-stream" },
      ":event-type": { type: "string", value: "AudioEvent" },
      ":message-type": { type: "string", value: "event" },
    },
    body: pcmBytes,
  });
}

export interface LiveVoiceController {
  stop: () => void;
}

/**
 * Starts real-time voice capture streaming 16 kHz PCM frames to the authenticated backend voice endpoint.
 */
export async function startLiveVoiceCapture(opts: {
  session: AuthSession;
  languageCode: VoiceLanguageCode;
  onTranscript: (text: string, isFinal: boolean) => void;
  onError: (message: string) => void;
}): Promise<LiveVoiceController> {
  if (!opts.session?.idToken || !process.env.NEXT_PUBLIC_API_BASE_URL) {
    throw new Error(CONSUMER_MESSAGES.voiceUnavailable);
  }

  const { url, sampleRate } = await requestVoicePresignedUrl(
    opts.session,
    opts.languageCode
  );
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const audioCtx = new AudioContext();
  const source = audioCtx.createMediaStreamSource(stream);
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  const ws = new WebSocket(url);
  ws.binaryType = "arraybuffer";

  let finalized = "";

  ws.onmessage = (evt) => {
    try {
      const decoded = codec.decode(new Uint8Array(evt.data as ArrayBuffer));
      const bodyText = toUtf8(decoded.body);
      const json = JSON.parse(bodyText);
      const results = json?.Transcript?.Results ?? [];
      for (const r of results) {
        const text = r?.Alternatives?.[0]?.Transcript ?? "";
        if (!text) continue;
        if (r.IsPartial) {
          opts.onTranscript(`${finalized} ${text}`.trim(), false);
        } else {
          finalized = `${finalized} ${text}`.trim();
          opts.onTranscript(finalized, true);
        }
      }
    } catch {
      // Ignore control frames
    }
  };

  ws.onerror = () => opts.onError(CONSUMER_MESSAGES.voiceInterrupted);

  processor.onaudioprocess = (event) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    const input = event.inputBuffer.getChannelData(0);
    const pcm = downsampleTo16kPcm(input, audioCtx.sampleRate, sampleRate);
    ws.send(encodeAudioEvent(pcm));
  };

  const silent = audioCtx.createGain();
  silent.gain.value = 0;
  source.connect(processor);
  processor.connect(silent);
  silent.connect(audioCtx.destination);

  return {
    stop: () => {
      processor.disconnect();
      silent.disconnect();
      source.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      void audioCtx.close();
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(encodeAudioEvent(new Uint8Array(0)));
        ws.close();
      }
    },
  };
}
