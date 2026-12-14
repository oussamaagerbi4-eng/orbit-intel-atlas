import React, { useState } from "react";
import { MARKER_MAX_SIZE, MARKER_MIN_SIZE, sanitizeMarkerSize } from "@/lib/geo";

/**
 * Marker size slider. Dragging updates only local state; the new size is
 * committed on release/blur (pointer up, touch end, blur, Enter) so
 * IndexedDB is written once per adjustment instead of per tick.
 * Remount via `key` when the underlying marker changes.
 */
export function MarkerSizeControl({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (size: number) => void;
}) {
  const [local, setLocal] = useState(value);
  const shown = sanitizeMarkerSize(local) ?? value;

  function commit(v: number) {
    const next = sanitizeMarkerSize(v);
    if (next !== undefined && next !== value) onCommit(next);
  }

  return (
    <div>
      <p className="text-xs text-surface-400 mb-1">{label}</p>
      <div className="flex items-center gap-2">
        <input
          type="range"
          min={MARKER_MIN_SIZE}
          max={MARKER_MAX_SIZE}
          step={1}
          value={local}
          aria-label={label}
          onChange={(e) => setLocal(Number(e.target.value))}
          onPointerUp={(e) => commit(Number(e.currentTarget.value))}
          onTouchEnd={(e) => commit(Number(e.currentTarget.value))}
          onBlur={(e) => commit(Number(e.currentTarget.value))}
          onKeyUp={(e) => {
            if (e.key === "Enter") commit(local);
          }}
          className="flex-1 accent-accent-500"
        />
        <span className="text-xs text-surface-400 w-10 shrink-0" dir="ltr">
          {shown}px
        </span>
      </div>
    </div>
  );
}
