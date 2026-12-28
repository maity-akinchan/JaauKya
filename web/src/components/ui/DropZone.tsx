"use client";

import { useRef, useState } from "react";
import { UploadCloud } from "lucide-react";

interface DropZoneProps {
  onFiles: (files: FileList, opts: { shiftKey: boolean }) => void;
  title?: string;
  subtitle?: string;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}

export function DropZone({
  onFiles,
  title = "Drop files here",
  subtitle,
  disabled = false,
  className = "",
  children,
}: DropZoneProps) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);

  const hasFiles = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types ?? []).includes("Files");

  const onDragEnter = (e: React.DragEvent) => {
    if (disabled || !hasFiles(e)) return;
    e.preventDefault();
    depth.current += 1;
    setDragging(true);
  };

  const onDragOver = (e: React.DragEvent) => {
    if (disabled || !hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };

  const onDragLeave = (e: React.DragEvent) => {
    if (disabled || !hasFiles(e)) return;
    e.preventDefault();
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setDragging(false);
  };

  const onDrop = (e: React.DragEvent) => {
    if (disabled || !hasFiles(e)) return;
    e.preventDefault();
    depth.current = 0;
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      onFiles(e.dataTransfer.files, { shiftKey: e.shiftKey });
    }
  };

  return (
    <div
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`relative ${className}`}
    >
      {children}
      {dragging && (
        <div
          aria-live="polite"
          className="animate-menu-pop pointer-events-none absolute inset-0 z-40 flex flex-col items-center justify-center rounded-[inherit] border-2 border-dashed border-[#EE7A44] bg-[#FFF4EA]/92 p-4 text-center backdrop-blur-xs"
        >
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#EE7A44] text-white shadow-md">
            <UploadCloud className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="mt-2.5 text-sm font-extrabold text-[#141923]">{title}</p>
          {subtitle && <p className="mt-0.5 text-xs font-semibold text-[#B85C14]">{subtitle}</p>}
        </div>
      )}
    </div>
  );
}
