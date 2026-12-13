import { useEffect, useRef } from "react";

/**
 * Stack of currently open popups, oldest first. Only the topmost popup may
 * react to a `popstate`, so stacked sheets/modals close one at a time.
 */
const popupStack: symbol[] = [];

/**
 * Makes the Android/browser back button close this popup instead of
 * navigating away. While open, a sentinel history entry is pushed; the back
 * button pops it and closes the popup. Closing any other way pops the
 * sentinel silently so the next back press still navigates normally.
 */
export function usePopupBackClose(open: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const id = Symbol("popup");
    popupStack.push(id);
    window.history.pushState({ tiuPopup: true }, "");
    let pushed = true;

    const onPop = () => {
      if (popupStack[popupStack.length - 1] !== id) return;
      popupStack.pop();
      pushed = false;
      onCloseRef.current();
    };
    window.addEventListener("popstate", onPop);

    return () => {
      window.removeEventListener("popstate", onPop);
      const i = popupStack.indexOf(id);
      if (i >= 0) popupStack.splice(i, 1);
      if (pushed) {
        pushed = false;
        window.history.back();
      }
    };
  }, [open]);
}
