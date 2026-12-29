"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface UseVoiceNoteRecorderResult {
  recordingVoice: boolean;
  startRecording: () => Promise<void>;
  stopRecording: () => void;
  toggleRecording: () => void;
}

/**
 * Shared browser MediaRecorder hook for voice notes in trip chat and social rooms.
 */
export function useVoiceNoteRecorder(options: {
  onRecorded: (file: File) => Promise<void>;
  onError: (message: string) => void;
  busy?: boolean;
}): UseVoiceNoteRecorderResult {
  const { onRecorded, onError, busy = false } = options;
  const [recordingVoice, setRecordingVoice] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const onRecordedRef = useRef(onRecorded);
  const onErrorRef = useRef(onError);
  onRecordedRef.current = onRecorded;
  onErrorRef.current = onError;

  useEffect(() => {
    return () => {
      const active = recorderRef.current;
      if (active && active.state !== "inactive") {
        active.stream.getTracks().forEach((track) => track.stop());
        active.stop();
      }
    };
  }, []);

  const stopRecording = useCallback(() => {
    const active = recorderRef.current;
    if (active && active.state !== "inactive") {
      active.stop();
    }
  }, []);

  const startRecording = useCallback(async () => {
    if (busy || recordingVoice) return;
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      onErrorRef.current("Voice notes are not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : "";
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        recorderRef.current = null;
        setRecordingVoice(false);
        const mime = recorder.mimeType.includes("mp4") ? "audio/mp4" : "audio/webm";
        const ext = mime === "audio/mp4" ? "m4a" : "webm";
        const blob = new Blob(chunksRef.current, { type: mime });
        if (blob.size < 256) return;
        const file = new File([blob], `voice-note.${ext}`, { type: mime });
        void onRecordedRef.current(file);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecordingVoice(true);
    } catch {
      onErrorRef.current("Allow microphone access to record a voice note.");
      setRecordingVoice(false);
    }
  }, [busy, recordingVoice]);

  const toggleRecording = useCallback(() => {
    if (recordingVoice) {
      stopRecording();
    } else {
      void startRecording();
    }
  }, [recordingVoice, startRecording, stopRecording]);

  return { recordingVoice, startRecording, stopRecording, toggleRecording };
}
