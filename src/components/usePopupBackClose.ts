import { useEffect, useRef } from "react";

interface PopupEntry {
  id: string;
  /** Calls the popup's onClose (stable wrapper around the latest prop). */
  close: () => void;
  /** False once this entry's sentinel history entry has been popped. */
  pushed: boolean;
}

/** Stack of currently open popups, oldest first; only the top may close. */
const popupStack: PopupEntry[] = [];

/**
 * Destination entry ids expected from self-initiated history.back() calls,
 * in order. Closing a popup via its UI pops its own sentinel entry, which
 * fires a popstate that must be absorbed — otherwise the parent popup (now
 * on top of the stack) would wrongly close as well. Matching by destination
 * id (rather than a blind counter) keeps late/stale pops from absorbing a
 * real back press. A single central listener consumes these.
 */
const expectedSelfPops: Array<string | null> = [];
let popupSeq = 0;
let listening = false;

function destinationId(state: unknown): string | null {
  if (state && typeof state === "object") {
    const id = (state as { tiuPopup?: unknown }).tiuPopup;
    if (typeof id === "string") return id;
  }
  return null;
}

function onPopState(event: PopStateEvent) {
  const dest = destinationId(event.state);
  if (expectedSelfPops.length > 0 && expectedSelfPops[0] === dest) {
    expectedSelfPops.shift();
    stopListeningIfIdle();
    return;
  }
  const top = popupStack.pop();
  if (top) {
    top.pushed = false;
    top.close();
  }
  stopListeningIfIdle();
}

function ensureListening() {
  if (listening) return;
  listening = true;
  window.addEventListener("popstate", onPopState);
}

function stopListeningIfIdle() {
  if (listening && popupStack.length === 0 && expectedSelfPops.length === 0) {
    listening = false;
    window.removeEventListener("popstate", onPopState);
  }
}

/**
 * Makes the Android/browser back button close this popup instead of
 * navigating away. While open, a sentinel history entry is pushed; the back
 * button pops it and closes only the topmost popup. Closing the popup any
 * other way pops its sentinel silently (absorbed centrally, see above), so
 * the next back press still navigates normally.
 */
export function usePopupBackClose(open: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const entry: PopupEntry = {
      id: `tiu-popup-${++popupSeq}`,
      close: () => onCloseRef.current(),
      pushed: true,
    };
    popupStack.push(entry);
    ensureListening();
    window.history.pushState({ tiuPopup: entry.id }, "");

    return () => {
      const i = popupStack.indexOf(entry);
      if (i >= 0) {
        // The entry below ours is where our own history.back() lands.
        const below = i > 0 ? popupStack[i - 1] : undefined;
        popupStack.splice(i, 1);
        if (entry.pushed) {
          entry.pushed = false;
          expectedSelfPops.push(below ? below.id : null);
          window.history.back();
        }
      } else if (entry.pushed) {
        entry.pushed = false;
      }
      stopListeningIfIdle();
    };
  }, [open]);
}
