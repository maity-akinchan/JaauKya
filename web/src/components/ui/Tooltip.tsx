"use client";

import { useEffect, useId, useRef, useState } from "react";

export type TooltipSide = "top" | "bottom" | "left" | "right";

interface TooltipProps {
  label: string;
  shortcut?: string;
  side?: TooltipSide;
  delayMs?: number;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}

const SIDE_CLASSES: Record<TooltipSide, string> = {
  top: "bottom-full left-1/2 -translate-x-1/2 mb-2",
  bottom: "top-full left-1/2 -translate-x-1/2 mt-2",
  left: "right-full top-1/2 -translate-y-1/2 mr-2",
  right: "left-full top-1/2 -translate-y-1/2 ml-2",
};

export function Tooltip({
  label,
  shortcut,
  side = "bottom",
  delayMs = 180,
  disabled = false,
  className = "inline-flex",
  children,
}: TooltipProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const timer = useRef<number | null>(null);

  const clear = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  useEffect(() => clear, []);

  const isCoarsePointer = () =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches;

  const scheduleOpen = () => {
    if (disabled || !label || isCoarsePointer()) return;
    clear();
    timer.current = window.setTimeout(() => setOpen(true), delayMs);
  };

  const close = () => {
    clear();
    setOpen(false);
  };

  return (
    <span
      className={`relative ${className}`}
      aria-describedby={open ? id : undefined}
      onMouseEnter={scheduleOpen}
      onMouseLeave={close}
      onFocus={() => {
        if (!disabled && label && !isCoarsePointer()) setOpen(true);
      }}
      onBlur={close}
      onPointerDown={close}
    >
      {children}
      {open && !disabled && (
        <span
          id={id}
          role="tooltip"
          className={`animate-menu-pop pointer-events-none absolute z-50 flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#141923] px-2.5 py-1.5 text-[11px] font-bold text-white shadow-lg ring-1 ring-white/10 ${SIDE_CLASSES[side]}`}
        >
          <span>{label}</span>
          {shortcut && (
            <kbd className="rounded-md bg-white/15 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#FCE0CE]">
              {shortcut}
            </kbd>
          )}
        </span>
      )}
    </span>
  );
}
