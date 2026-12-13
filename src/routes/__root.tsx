import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { AppProvider, useApp } from "@/context/AppContext";
import { Shell } from "@/components/Shell";
import { t } from "@/lib/i18n";
import { registerOfflineSupport } from "@/lib/register-sw";
import { StartupIntro } from "@/components/StartupIntro";
import { shouldShowIntro } from "@/lib/intro";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "theme-color", content: "#0f172a" },
      { title: "TIU — وحدة الاستعلامات التكتيكية" },
      { name: "description", content: "TIU — Tactical Intelligence Unit Office Management" },
      { property: "og:title", content: "TIU — وحدة الاستعلامات التكتيكية" },
      { property: "og:description", content: "TIU — Tactical Intelligence Unit Office Management" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "apple-touch-icon", href: "/icon.svg" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&family=Inter:wght@400;500;600;700;800&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className="dark" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  useEffect(() => {
    void registerOfflineSupport();
    // Android hardware back inside the APK (no-op on web).
    void import("@/lib/capacitorBack").then((m) => m.initCapacitorBackButton());
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AppFrame />
      </AppProvider>
    </QueryClientProvider>
  );
}

function AppFrame() {
  const { ready, data, toast } = useApp();
  const [intro, setIntro] = useState(false);

  // The intro plays once per launch of the tab; page-to-page navigation never replays it.
  useEffect(() => {
    setIntro(shouldShowIntro());
  }, []);

  const introLayer = intro ? (
    <StartupIntro lang={data.language} onDone={() => setIntro(false)} />
  ) : null;

  // Saved data lives in the browser, so the server and first paint show the loading screen.
  if (!ready) {
    return (
      <>
        {introLayer}
        <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-surface-50 dark:bg-surface-950">
          <div className="w-12 h-12 rounded-2xl bg-surface-900 dark:bg-accent-500/10 border border-accent-500/30 flex items-center justify-center animate-pulse">
            <svg
              viewBox="0 0 24 24"
              className="w-6 h-6 text-accent-400"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="12" cy="12" r="8" />
              <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
            </svg>
          </div>
          <p className="text-sm text-surface-400">{t(data.language, "loadingApp")}</p>
        </div>
      </>
    );
  }

  return (
    <>
      {introLayer}
      <Shell>
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <Outlet />
      </Shell>
      {toast && (
        <div className="fixed bottom-6 inset-x-0 z-[60] flex justify-center px-4 pointer-events-none">
          <div className="glass rounded-xl px-5 py-3 text-sm font-medium shadow-lg animate-fade-up max-w-sm text-center">
            {toast}
          </div>
        </div>
      )}
    </>
  );
}
