"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface LongPressPoint {
  x: number;
  y: number;
}

interface UseLongPressOptions {
  delayMs?: number;
  moveThresholdPx?: number;
  disabled?: boolean;
  onTrigger: (point: LongPressPoint) => void;
}

export function useLongPress({
  delayMs = 450,
  moveThresholdPx = 10,
  disabled = false,
  onTrigger,
}: UseLongPressOptions) {
  const [pressing, setPressing] = useState(false);
  const timer = useRef<number | null>(null);
  const start = useRef<LongPressPoint | null>(null);
  const triggered = useRef(false);

  const cancel = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    start.current = null;
    setPressing(false);
  }, []);

  useEffect(() => cancel, [cancel]);

  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      if (disabled) return;
      e.preventDefault();
      e.stopPropagation();
      cancel();
      onTrigger({ x: e.clientX, y: e.clientY });
    },
    [disabled, cancel, onTrigger],
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (disabled || e.pointerType === "mouse") return;
      triggered.current = false;
      start.current = { x: e.clientX, y: e.clientY };
      setPressing(true);
      timer.current = window.setTimeout(() => {
        if (!start.current) return;
        triggered.current = true;
        setPressing(false);
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          navigator.vibrate(12);
        }
        onTrigger(start.current);
        start.current = null;
      }, delayMs);
    },
    [disabled, delayMs, onTrigger],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!start.current) return;
      const dx = Math.abs(e.clientX - start.current.x);
      const dy = Math.abs(e.clientY - start.current.y);
      if (dx > moveThresholdPx || dy > moveThresholdPx) cancel();
    },
    [moveThresholdPx, cancel],
  );

  const onClickCapture = useCallback((e: React.MouseEvent) => {
    if (triggered.current) {
      e.preventDefault();
      e.stopPropagation();
      triggered.current = false;
    }
  }, []);

  return {
    pressing,
    handlers: {
      onContextMenu,
      onPointerDown,
      onPointerMove,
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onClickCapture,
    },
  };
}
