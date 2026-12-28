"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { CheckCircle2, Info, Sparkles, X } from "lucide-react";

export type ToastTone = "default" | "success" | "warn";

export interface ToastOptions {
  message: string;
  tone?: ToastTone;
  action?: { label: string; onClick: () => void };
  durationMs?: number;
}

interface ToastItem extends ToastOptions {
  id: number;
}

interface ToastContextValue {
  toast: (options: ToastOptions | string) => void;
}

const noopContext: ToastContextValue = { toast: () => {} };
const ToastContext = createContext<ToastContextValue>(noopContext);

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef<Map<number, number>>(new Map());

  const dismiss = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (t) {
      window.clearTimeout(t);
      timers.current.delete(id);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (input: ToastOptions | string) => {
      const opts: ToastOptions = typeof input === "string" ? { message: input } : input;
      const id = nextId.current++;
      const duration = opts.durationMs ?? (opts.action ? 4200 : 2800);
      setItems((prev) => [...prev.slice(-2), { ...opts, id }]);
      const timer = window.setTimeout(() => dismiss(id), duration);
      timers.current.set(id, timer);
    },
    [dismiss],
  );

  useEffect(() => {
    const activeTimers = timers.current;
    return () => {
      for (const timer of activeTimers.values()) window.clearTimeout(timer);
      activeTimers.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      {items.length > 0 && (
        <div
          aria-live="polite"
          aria-atomic="true"
          className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4 md:bottom-6"
        >
          {items.map((item) => {
            const Icon =
              item.tone === "success" ? CheckCircle2 : item.tone === "warn" ? Info : Sparkles;
            const iconTone =
              item.tone === "success"
                ? "text-emerald-300"
                : item.tone === "warn"
                  ? "text-amber-300"
                  : "text-[#FCE0CE]";
            return (
              <div
                key={item.id}
                role="status"
                className="animate-toast-in pointer-events-auto flex max-w-md items-center gap-2.5 rounded-full bg-[#141923] px-4 py-2.5 text-xs font-bold text-white shadow-xl ring-1 ring-white/10"
              >
                <Icon className={`h-4 w-4 shrink-0 ${iconTone}`} aria-hidden="true" />
                <span className="truncate">{item.message}</span>
                {item.action && (
                  <button
                    type="button"
                    onClick={() => {
                      item.action?.onClick();
                      dismiss(item.id);
                    }}
                    className="ml-1 shrink-0 rounded-full bg-[#EE7A44] px-2.5 py-0.5 text-[11px] font-extrabold text-white transition hover:brightness-110"
                  >
                    {item.action.label}
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Dismiss message"
                  onClick={() => dismiss(item.id)}
                  className="ml-0.5 shrink-0 rounded-full p-0.5 text-white/60 transition hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
}
