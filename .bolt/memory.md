# Project memory

## Product intent & audience

- Offline-first geo/intel atlas app ("Orbit Intel Atlas"), originally built in Lovable (live at https://orbit-intel-atlas.lovable.app).
- Features: projects, folders, geo markers, routes, settings, file uploads; Leaflet/OpenStreetMap maps, Recharts charts, PowerPoint parsing via JSZip.
- Bilingual Arabic/French interface.

## Brand personality & voice

- Professional, documentation-friendly; codebase has an explicit project guide with conventions.

## Visual design & UX direction

- Tailwind CSS 4 + shadcn/ui (Radix primitives), lucide-react icons; colors via defined palettes.
- PWA with offline support (service worker) and lazy-loaded browser-only maps.

## Decisions, constraints & rationale

- Stack: React 19 + TanStack Start (SSR) with TanStack Router; Vite 8 via `@lovable.dev/vite-tanstack-config`; deploys to Cloudflare Workers (Nitro).
- Deliberately no backend/database — all persistence is browser IndexedDB (via `idb`); data is per browser/device. Adding Supabase sync would be a new feature, not a fix.
- Tests: Vitest, 15 tests across 5 files, all passing; production build succeeds.
- Repo is synced with Lovable — avoid rewriting git history; use Bolt Version History for restores in Bolt.
- Project conventions: screens in one place, routes as thin wrappers, all Arabic/French text through a single translation file.

## Open questions & assumptions

- Dependency installs fail with an npm peer-dependency error ("Cannot read properties of null (reading 'edgesOut')"); use `npm install <pkg> --legacy-peer-deps`. Bun lockfile ships but bun isn't installed; npm works.
- Harmless build warning about an offline-cache file-matching pattern (ignored for now).
- Cross-device sync/backup beyond built-in export remains unaddressed.