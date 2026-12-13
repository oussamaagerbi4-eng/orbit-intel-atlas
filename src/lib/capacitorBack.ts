/**
 * Android hardware-back handling inside the Capacitor WebView.
 *
 * Popup sheets/modals push a sentinel history entry (see
 * usePopupBackClose), so while one is open the WebView can go back:
 * history.back() fires popstate and exactly one popup closes. At the root
 * (nothing to go back to) the app exits, as a native app would.
 * On web this is a no-op (browser back is left alone).
 */

export interface BackButtonDeps {
  canGoBack: boolean;
  goBack: () => void;
  exitApp: () => void | Promise<void>;
}

/** Pure routing decision, exported for testing. */
export function handleBackButton(deps: BackButtonDeps): void {
  if (deps.canGoBack) deps.goBack();
  else void deps.exitApp();
}

let registered = false;

export async function initCapacitorBackButton(): Promise<void> {
  if (registered) return;
  const { Capacitor } = await import("@capacitor/core");
  if (!Capacitor.isNativePlatform()) return;
  registered = true;
  const { App } = await import("@capacitor/app");
  await App.addListener("backButton", ({ canGoBack }) => {
    handleBackButton({
      canGoBack,
      goBack: () => window.history.back(),
      exitApp: () => App.exitApp(),
    });
  });
}
