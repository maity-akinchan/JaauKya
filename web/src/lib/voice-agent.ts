"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { VoiceLanguageCode } from "@jaaukya/shared";
import type { AuthSession } from "@/lib/auth";
import { startLiveVoiceCapture, type LiveVoiceController } from "@/lib/transcribe";

export type VoiceLang = VoiceLanguageCode | "hinglish";

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0?: { transcript?: string };
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
  resultIndex: number;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function resolveSpeechLocale(lang: VoiceLang): VoiceLanguageCode {
  return lang === "hinglish" ? "hi-IN" : lang;
}

/**
 * Full-duplex hands-free conversational voice controller shared by Parent Companion
 * and the SafarSaathi DM. Supports continuous turn-taking, silence endpointing,
 * automatic re-listening after TTS finishes, and instant barge-in / interrupt.
 */
export function useHandsFreeVoiceAgent({
  session,
  language,
  onFinalUtterance,
  onInterimTranscript,
  onInterrupt,
  onNotice,
}: {
  session: AuthSession;
  language: VoiceLang;
  onFinalUtterance: (text: string) => void;
  onInterimTranscript: (text: string) => void;
  onInterrupt?: () => void;
  onNotice: (message: string) => void;
}) {
  const [handsFree, setHandsFree] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [listening, setListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const handsFreeRef = useRef(false);
  const voiceEnabledRef = useRef(false);
  const runIdRef = useRef(0);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const liveCaptureRef = useRef<LiveVoiceController | null>(null);
  const endpointTimerRef = useRef<number | null>(null);
  const resumeTimerRef = useRef<number | null>(null);
  const lastTranscriptRef = useRef("");
  const submittedRef = useRef(false);

  const onFinalRef = useRef(onFinalUtterance);
  const onInterimRef = useRef(onInterimTranscript);
  const onInterruptRef = useRef(onInterrupt);
  const onNoticeRef = useRef(onNotice);
  const languageRef = useRef(language);

  useEffect(() => {
    onFinalRef.current = onFinalUtterance;
    onInterimRef.current = onInterimTranscript;
    onInterruptRef.current = onInterrupt;
    onNoticeRef.current = onNotice;
    languageRef.current = language;
  }, [onFinalUtterance, onInterimTranscript, onInterrupt, onNotice, language]);

  const clearTimers = useCallback(() => {
    if (endpointTimerRef.current !== null) {
      window.clearTimeout(endpointTimerRef.current);
      endpointTimerRef.current = null;
    }
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  const stopCaptureOnly = useCallback(() => {
    clearTimers();
    runIdRef.current++;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {
        // Ignore teardown errors
      }
      recognitionRef.current = null;
    }
    if (liveCaptureRef.current) {
      liveCaptureRef.current.stop();
      liveCaptureRef.current = null;
    }
    setListening(false);
  }, [clearTimers]);

  const stopSpeakingOnly = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  }, []);

  const commitTranscript = useCallback((text: string) => {
    const cleaned = text.trim();
    if (!cleaned || submittedRef.current) return;
    submittedRef.current = true;
    lastTranscriptRef.current = "";
    stopCaptureOnly();
    onInterimRef.current("");
    onFinalRef.current(cleaned);
  }, [stopCaptureOnly]);

  const startListening = useCallback(async () => {
    stopSpeakingOnly();
    stopCaptureOnly();
    onInterruptRef.current?.();
    onNoticeRef.current("");

    const runId = runIdRef.current;
    lastTranscriptRef.current = "";
    submittedRef.current = false;
    setListening(true);

    const locale = resolveSpeechLocale(languageRef.current);
    const RecognitionCtor = getSpeechRecognitionCtor();

    if (RecognitionCtor) {
      try {
        const recognition = new RecognitionCtor();
        recognition.lang = locale;
        recognition.continuous = true;
        recognition.interimResults = true;

        recognition.onresult = (event) => {
          if (runId !== runIdRef.current) return;
          let combined = "";
          let hasFinal = false;
          for (let i = 0; i < event.results.length; i++) {
            const res = event.results[i];
            const piece = res?.[0]?.transcript ?? "";
            combined += piece;
            if (res?.isFinal) hasFinal = true;
          }
          const trimmed = combined.trim().slice(0, 500);
          if (!trimmed) return;
          lastTranscriptRef.current = trimmed;
          onInterimRef.current(trimmed);

          if (endpointTimerRef.current !== null) {
            window.clearTimeout(endpointTimerRef.current);
          }
          // Fast auto-submit on natural speech pause
          endpointTimerRef.current = window.setTimeout(
            () => commitTranscript(lastTranscriptRef.current),
            hasFinal ? 1150 : 1850
          );
        };

        recognition.onerror = (evt) => {
          if (runId !== runIdRef.current) return;
          if (evt.error === "no-speech") {
            if (handsFreeRef.current) {
              // Quietly keep listening when no speech was heard
              return;
            }
            stopCaptureOnly();
            return;
          }
          if (evt.error === "aborted") return;
          stopCaptureOnly();
          handsFreeRef.current = false;
          setHandsFree(false);
          onNoticeRef.current("Microphone isn’t available. Check permission or type your message.");
        };

        recognition.onend = () => {
          if (runId !== runIdRef.current) return;
          if (lastTranscriptRef.current.trim() && !submittedRef.current) {
            commitTranscript(lastTranscriptRef.current);
            return;
          }
          setListening(false);
          // Re-arm listening seamlessly in hands-free mode when idle
          if (handsFreeRef.current && !submittedRef.current) {
            resumeTimerRef.current = window.setTimeout(() => {
              if (handsFreeRef.current && runId === runIdRef.current) {
                void startListening();
              }
            }, 250);
          }
        };

        recognitionRef.current = recognition;
        recognition.start();
        return;
      } catch {
        // Fall through to streaming voice capture fallback
      }
    }

    try {
      const capture = await startLiveVoiceCapture({
        session,
        languageCode: locale,
        onTranscript: (text, isFinal) => {
          if (runId !== runIdRef.current) return;
          const trimmed = text.trim().slice(0, 500);
          if (!trimmed) return;
          lastTranscriptRef.current = trimmed;
          onInterimRef.current(trimmed);
          if (endpointTimerRef.current !== null) {
            window.clearTimeout(endpointTimerRef.current);
          }
          endpointTimerRef.current = window.setTimeout(
            () => commitTranscript(lastTranscriptRef.current),
            isFinal ? 1050 : 1900
          );
        },
        onError: (msg) => {
          if (runId !== runIdRef.current) return;
          stopCaptureOnly();
          handsFreeRef.current = false;
          setHandsFree(false);
          onNoticeRef.current(msg);
        },
      });
      if (runId !== runIdRef.current) {
        capture.stop();
      } else {
        liveCaptureRef.current = capture;
      }
    } catch {
      if (runId !== runIdRef.current) return;
      stopCaptureOnly();
      handsFreeRef.current = false;
      setHandsFree(false);
      onNoticeRef.current("Voice input is unavailable. Please type your message.");
    }
  }, [commitTranscript, session, stopCaptureOnly, stopSpeakingOnly]);

  const interruptNow = useCallback((resumeIfHandsFree = false) => {
    stopSpeakingOnly();
    stopCaptureOnly();
    onInterruptRef.current?.();
    if (resumeIfHandsFree && handsFreeRef.current) {
      resumeTimerRef.current = window.setTimeout(() => {
        if (handsFreeRef.current) void startListening();
      }, 150);
    }
  }, [startListening, stopCaptureOnly, stopSpeakingOnly]);

  const speak = useCallback(
    (text: string, lang: VoiceLang, manual = false) => {
      if (!manual && !voiceEnabledRef.current && !handsFreeRef.current) return;
      if (typeof window === "undefined" || !window.speechSynthesis || !window.SpeechSynthesisUtterance) {
        if (manual) onNoticeRef.current("Reading aloud isn’t available on this device.");
        return;
      }
      stopSpeakingOnly();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = resolveSpeechLocale(lang);
      utter.onstart = () => setIsSpeaking(true);
      const finish = () => {
        setIsSpeaking(false);
        // Full-duplex turn-taking: auto-resume listening after reply completes
        if (handsFreeRef.current) {
          resumeTimerRef.current = window.setTimeout(() => {
            if (handsFreeRef.current) void startListening();
          }, 320);
        }
      };
      utter.onend = finish;
      utter.onerror = finish;
      window.speechSynthesis.speak(utter);
    },
    [startListening, stopSpeakingOnly]
  );

  const toggleHandsFree = useCallback(() => {
    if (handsFreeRef.current) {
      handsFreeRef.current = false;
      setHandsFree(false);
      interruptNow(false);
    } else {
      handsFreeRef.current = true;
      voiceEnabledRef.current = true;
      setHandsFree(true);
      setVoiceEnabled(true);
      void startListening();
    }
  }, [interruptNow, startListening]);

  const toggleVoiceReplies = useCallback(() => {
    const next = !voiceEnabledRef.current;
    voiceEnabledRef.current = next;
    setVoiceEnabled(next);
    if (!next) {
      stopSpeakingOnly();
      if (handsFreeRef.current) {
        handsFreeRef.current = false;
        setHandsFree(false);
        stopCaptureOnly();
      }
    }
  }, [stopCaptureOnly, stopSpeakingOnly]);

  const toggleMic = useCallback(() => {
    if (listening) {
      if (lastTranscriptRef.current.trim()) {
        commitTranscript(lastTranscriptRef.current);
      } else {
        stopCaptureOnly();
      }
    } else {
      void startListening();
    }
  }, [commitTranscript, listening, startListening, stopCaptureOnly]);

  const notifyAfterTurnError = useCallback(() => {
    if (handsFreeRef.current) {
      resumeTimerRef.current = window.setTimeout(() => {
        if (handsFreeRef.current) void startListening();
      }, 600);
    }
  }, [startListening]);

  useEffect(() => {
    return () => {
      handsFreeRef.current = false;
      stopSpeakingOnly();
      stopCaptureOnly();
    };
  }, [stopCaptureOnly, stopSpeakingOnly]);

  return {
    handsFree,
    voiceEnabled,
    listening,
    isSpeaking,
    toggleHandsFree,
    toggleVoiceReplies,
    toggleMic,
    speak,
    interruptNow,
    notifyAfterTurnError,
  };
}
