<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## TIU app structure (migrated from Bolt)
- All app data remains local to the browser (IndexedDB via `src/lib/fileStore.ts`, exposed by `src/context/AppContext.tsx`). Lovable Cloud is connected for explicitly requested backend features, but enabling it does not sync or migrate app data. Why: the app is offline-first by requirement.
- Screens live in `src/screens/*Screen.tsx`; route files in `src/routes/` stay thin wrappers with `head()`. Page ids and paths are defined once in `src/lib/pages.ts`. Why: keeps the imported Bolt screens intact and routing in one place.
- Nothing that reads saved data renders on the server: `AppFrame` in `__root.tsx` shows the loading screen until `ready`. Leaflet loads only via `React.lazy` inside `<ClientOnly>` (`src/routes/geo.tsx`). Why: IndexedDB and Leaflet need the browser.
- Colors use the `surface-*` and `accent-*` palettes and the `glass` utility defined in `src/styles.css`. Why: the imported design is built on them.
- Offline support comes from `vite-plugin-pwa` (config in `vite.config.ts`); the service worker is registered only in `src/lib/register-sw.ts`, never in dev or Lovable previews. Never hand-write `public/sw.js`. Why: a cached worker in preview serves stale code.
- UI text goes through `t()` in `src/lib/i18n.ts` with both `ar` and `fr` entries. Why: the interface is Arabic and French only.
- The change-history page reads a bundled Git snapshot; refresh it with `python3 scripts/export-change-history.py` before saving future changes. Why: real commit dates and changed paths remain available offline without exposing a repository or adding a backend; the snapshot excludes the commit currently being prepared.
