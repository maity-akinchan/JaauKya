"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLongPress, type LongPressPoint } from "./useLongPress";

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export interface ContextMenuReaction {
  key: string;
  emoji: string;
  label: string;
  active?: boolean;
  onSelect: () => void;
}

interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  items: ContextMenuItem[];
  reactions?: ContextMenuReaction[];
  title?: string;
  onClose: () => void;
}

export function clampMenuPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  viewportW: number,
  viewportH: number,
  margin = 12,
): { left: number; top: number } {
  const left = Math.max(margin, Math.min(x, viewportW - width - margin));
  const top = Math.max(margin, Math.min(y, viewportH - height - margin));
  return { left, top };
}

export function ContextMenu({
  open,
  x,
  y,
  items,
  reactions,
  title,
  onClose,
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [activeIndex, setActiveIndex] = useState(0);

  const enabledItems = items.filter((item) => !item.disabled);

  useLayoutEffect(() => {
    if (!open || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    setPos(
      clampMenuPosition(
        x,
        y,
        rect.width || 220,
        rect.height || 180,
        window.innerWidth,
        window.innerHeight,
      ),
    );
    setActiveIndex(0);
  }, [open, x, y, items.length, reactions?.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => (enabledItems.length ? (i + 1) % enabledItems.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) =>
          enabledItems.length ? (i - 1 + enabledItems.length) % enabledItems.length : 0,
        );
      } else if (e.key === "Enter" && enabledItems[activeIndex]) {
        e.preventDefault();
        enabledItems[activeIndex].onSelect();
        onClose();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onScroll = () => onClose();
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, onClose, enabledItems, activeIndex]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={title || "Context menu"}
      style={{ left: pos.left, top: pos.top }}
      className="animate-menu-pop fixed z-[70] min-w-[210px] max-w-[270px] overflow-hidden rounded-2xl border border-[#EAE4DA] bg-white/98 p-1.5 text-[#141923] shadow-2xl backdrop-blur-md"
    >
      {reactions && reactions.length > 0 && (
        <div
          role="group"
          aria-label="Quick reactions"
          className="mb-1 flex items-center justify-between gap-1 border-b border-[#F2EFEA] px-1.5 pb-1.5"
        >
          {reactions.map((r) => (
            <button
              key={r.key}
              type="button"
              aria-label={r.label}
              title={r.label}
              onClick={() => {
                r.onSelect();
                onClose();
              }}
              className={`grid h-8 w-8 place-items-center rounded-full text-base transition hover:scale-125 active:scale-95 ${
                r.active ? "bg-[#FCE0CE] ring-1 ring-[#EE7A44]" : "hover:bg-[#FAF8F5]"
              }`}
            >
              {r.emoji}
            </button>
          ))}
        </div>
      )}
      {title && (
        <p className="truncate px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#6B7280]">
          {title}
        </p>
      )}
      <div className="space-y-0.5">
        {items.map((item) => {
          const enabledIdx = enabledItems.findIndex((e) => e.id === item.id);
          const highlighted = !item.disabled && enabledIdx === activeIndex;
          return (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onMouseEnter={() => {
                if (enabledIdx >= 0) setActiveIndex(enabledIdx);
              }}
              onClick={() => {
                if (item.disabled) return;
                item.onSelect();
                onClose();
              }}
              className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-bold transition disabled:opacity-40 ${
                item.danger
                  ? highlighted
                    ? "bg-rose-50 text-rose-700"
                    : "text-rose-600 hover:bg-rose-50"
                  : highlighted
                    ? "bg-[#FFF4EA] text-[#B85C14]"
                    : "text-[#141923] hover:bg-[#FAF8F5]"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
                <span className="truncate">{item.label}</span>
              </span>
              {item.shortcut && (
                <kbd className="shrink-0 rounded-md bg-[#F1F3F5] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#6B7280]">
                  {item.shortcut}
                </kbd>
              )}
            </button>
          );
        })}
      </div>
    </div>,
    document.body,
  );
}

interface ContextMenuTriggerProps {
  items: ContextMenuItem[];
  reactions?: ContextMenuReaction[];
  title?: string;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}

export function ContextMenuTrigger({
  items,
  reactions,
  title,
  disabled = false,
  className = "",
  children,
}: ContextMenuTriggerProps) {
  const [point, setPoint] = useState<LongPressPoint | null>(null);
  const { pressing, handlers } = useLongPress({
    disabled: disabled || (items.length === 0 && !reactions?.length),
    onTrigger: (pt) => setPoint(pt),
  });

  return (
    <>
      <div
        {...handlers}
        className={`transition-transform duration-150 ${pressing ? "scale-[0.985]" : ""} ${className}`}
      >
        {children}
      </div>
      <ContextMenu
        open={point !== null}
        x={point?.x ?? 0}
        y={point?.y ?? 0}
        items={items}
        reactions={reactions}
        title={title}
        onClose={() => setPoint(null)}
      />
    </>
  );
}
