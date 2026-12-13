import React, { useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { useAppOptional } from "@/context/AppContext";
import { t, type Lang } from "@/lib/i18n";
import { Sheet } from "./Sheet";

export interface SelectOption {
  value: string;
  label: string;
}

const DEFAULT_TRIGGER_CLS =
  "w-full glass rounded-xl px-3 py-2.5 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40 flex items-center justify-between gap-2 cursor-pointer";

/**
 * Custom dropdown replacing native <select> popups: the trigger looks like a
 * field; options open in a bottom Sheet with a clear selected state. Set
 * `searchable` for long lists (e.g. the 24 governorates).
 */
export function CustomSelect({
  options,
  value,
  onChange,
  ariaLabel,
  className,
  searchable = false,
  lang: langProp,
}: {
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
  className?: string;
  searchable?: boolean;
  lang?: Lang;
}) {
  const ctx = useAppOptional();
  const lang = langProp ?? ctx?.data.language ?? "ar";
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const selected = options.find((o) => o.value === value);
  const q = query.trim().toLowerCase();
  const filtered =
    searchable && q
      ? options.filter(
          (o) => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q),
        )
      : options;

  function openSheet() {
    setQuery("");
    setOpen(true);
  }

  function pick(v: string) {
    onChange(v);
    setOpen(false);
  }

  return (
    <>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={openSheet}
        className={className ?? DEFAULT_TRIGGER_CLS}
      >
        <span className="truncate">{selected?.label ?? ""}</span>
        <ChevronDown size={16} className="shrink-0 text-surface-400" />
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={ariaLabel ?? selected?.label ?? ""}
        lang={lang}
      >
        {searchable && (
          <div className="relative mb-3">
            <Search
              size={15}
              className="absolute start-3 top-1/2 -translate-y-1/2 text-surface-400"
            />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t(lang, "searchPlaceholder")}
              aria-label={t(lang, "searchPlaceholder")}
              className="w-full glass rounded-xl py-2.5 ps-9 pe-3 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40"
            />
          </div>
        )}
        <div role="listbox" aria-label={ariaLabel} className="space-y-1">
          {filtered.map((o) => {
            const isSelected = o.value === value;
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => pick(o.value)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-sm text-start transition-colors ${
                  isSelected
                    ? "bg-accent-500/15 text-accent-600 dark:text-accent-400 font-semibold ring-2 ring-accent-500/50"
                    : "hover:bg-surface-200/60 dark:hover:bg-surface-800/60"
                }`}
              >
                <span className="truncate">{o.label}</span>
                {isSelected && <Check size={16} className="shrink-0" />}
              </button>
            );
          })}
          {filtered.length === 0 && (
            <p className="text-sm text-surface-400 text-center py-4">{t(lang, "noResults")}</p>
          )}
        </div>
      </Sheet>
    </>
  );
}
