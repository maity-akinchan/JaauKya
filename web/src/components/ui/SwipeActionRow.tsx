"use client";

import { useEffect, useRef, useState } from "react";
import { hasHintBeenSeen, markHintSeen } from "./GestureHint";

export type SwipeTone = "emerald" | "coral" | "amber" | "rose" | "slate";

export interface SwipeAction {
  label: string;
  icon: React.ReactNode;
  tone?: SwipeTone;
  onTrigger: () => void;
}

interface SwipeActionRowProps {
  leftAction?: SwipeAction; // revealed when swiping RIGHT (dx > 0)
  rightAction?: SwipeAction; // revealed when swiping LEFT (dx < 0)
  thresholdPx?: number;
  peekHintKey?: string;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}

const TONE_BG: Record<SwipeTone, string> = {
  emerald: "bg-[#1D7A56] text-white",
  coral: "bg-[#EE7A44] text-white",
  amber: "bg-[#D97706] text-white",
  rose: "bg-rose-600 text-white",
  slate: "bg-[#141923] text-white",
};

export function SwipeActionRow({
  leftAction,
  rightAction,
  thresholdPx = 68,
  peekHintKey,
  disabled = false,
  className = "",
  children,
}: SwipeActionRowProps) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [shouldPeek, setShouldPeek] = useState(false);

  const startX = useRef(0);
  const startY = useRef(0);
  const lockedAxis = useRef<"x" | "y" | null>(null);
  const swiped = useRef(false);

  useEffect(() => {
    if (!peekHintKey || disabled || (!leftAction && !rightAction)) return;
    if (!hasHintBeenSeen(peekHintKey)) {
      setShouldPeek(true);
      const t = window.setTimeout(() => {
        setShouldPeek(false);
        markHintSeen(peekHintKey);
      }, 1500);
      return () => window.clearTimeout(t);
    }
  }, [peekHintKey, disabled, leftAction, rightAction]);

  const clampDx = (raw: number) => {
    const maxPull = thresholdPx + 36;
    if (raw > 0 && !leftAction) return 0;
    if (raw < 0 && !rightAction) return 0;
    const sign = Math.sign(raw);
    const abs = Math.abs(raw);
    const damped = abs <= thresholdPx ? abs : thresholdPx + (abs - thresholdPx) * 0.35;
    return sign * Math.min(damped, maxPull);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (disabled || (!leftAction && !rightAction)) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    startX.current = e.clientX;
    startY.current = e.clientY;
    lockedAxis.current = null;
    swiped.current = false;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (disabled || (!leftAction && !rightAction)) return;
    if (e.buttons === 0 && e.pointerType === "mouse") return;
    const dx = e.clientX - startX.current;
    const dy = e.clientY - startY.current;
    if (lockedAxis.current === null) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      lockedAxis.current = Math.abs(dx) > Math.abs(dy) * 1.25 ? "x" : "y";
      if (lockedAxis.current === "x") {
        setDragging(true);
        swiped.current = true;
      }
    }
    if (lockedAxis.current === "x") {
      setOffset(clampDx(dx));
    }
  };

  const finishDrag = () => {
    if (!dragging) {
      lockedAxis.current = null;
      return;
    }
    const finalOffset = offset;
    setDragging(false);
    setOffset(0);
    lockedAxis.current = null;

    if (finalOffset >= thresholdPx && leftAction) {
      if (peekHintKey) markHintSeen(peekHintKey);
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(14);
      }
      leftAction.onTrigger();
    } else if (finalOffset <= -thresholdPx && rightAction) {
      if (peekHintKey) markHintSeen(peekHintKey);
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(14);
      }
      rightAction.onTrigger();
    }
  };

  const leftActive = offset > 4 && leftAction;
  const rightActive = offset < -4 && rightAction;
  const leftReady = offset >= thresholdPx;
  const rightReady = offset <= -thresholdPx;

  return (
    <div
      className={`relative overflow-hidden ${className}`}
      style={{ touchAction: "pan-y" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onClickCapture={(e) => {
        if (swiped.current) {
          e.preventDefault();
          e.stopPropagation();
          swiped.current = false;
        }
      }}
    >
      {leftActive && (
        <div
          aria-hidden="true"
          className={`absolute inset-y-0 left-0 flex items-center gap-1.5 px-4 text-xs font-extrabold transition-opacity ${
            TONE_BG[leftAction.tone ?? "emerald"]
          } ${leftReady ? "opacity-100" : "opacity-80"}`}
          style={{ width: Math.max(72, Math.abs(offset) + 20) }}
        >
          <span className={leftReady ? "scale-110 transition-transform" : ""}>
            {leftAction.icon}
          </span>
          <span className="truncate">{leftAction.label}</span>
        </div>
      )}
      {rightActive && (
        <div
          aria-hidden="true"
          className={`absolute inset-y-0 right-0 flex items-center justify-end gap-1.5 px-4 text-xs font-extrabold transition-opacity ${
            TONE_BG[rightAction.tone ?? "rose"]
          } ${rightReady ? "opacity-100" : "opacity-80"}`}
          style={{ width: Math.max(72, Math.abs(offset) + 20) }}
        >
          <span className="truncate">{rightAction.label}</span>
          <span className={rightReady ? "scale-110 transition-transform" : ""}>
            {rightAction.icon}
          </span>
        </div>
      )}
      <div
        className={`relative ${shouldPeek ? "animate-swipe-peek" : ""} ${
          dragging ? "" : "transition-transform duration-200 ease-out"
        }`}
        style={offset !== 0 ? { transform: `translateX(${offset}px)` } : undefined}
      >
        {children}
      </div>
    </div>
  );
}
