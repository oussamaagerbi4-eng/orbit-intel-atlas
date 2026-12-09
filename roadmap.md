# TIU UX Corrections & Geo Intelligence Upgrade

## Saved change history
- [x] Add an offline saved-commit history page with dates, affected modules and exact file paths.
- [x] Verify navigation, search, Arabic/French and mobile/desktop display.

- [x] Part 1: Mobile UX — disabled accidental long-press text selection on non-editable UI while preserving inputs, textareas, notes, and document text; verified published badge status (no badge in TIU code; platform badge requires Pro+ plan to hide)
- [ ] Part 2: Geo Core Stability — map appearance decoupled from global Dark/Light theme in CSS; Leaflet lifecycle & persisted base style wiring in GeoScreen still pending
- [ ] Part 3: Advanced Geographic Tools — pure libraries implemented (`src/lib/geo.ts`, `src/lib/tunisiaData.ts`); GeoScreen UI, marker/route modals, vertex editing, and measurement HUD still pending
- [ ] Part 4: KML Support & Data Management — data schema (`src/lib/dataStore.ts`) and KML/KMZ engine (`src/lib/kml.ts`) implemented; UI wiring still pending
- [ ] Part 5: Tunisia Offline Map — Tunisia offline dataset (`src/lib/tunisiaData.ts`) and IndexedDB tile pack store (`src/lib/offlineTiles.ts`) implemented; OfflineTileLayer & Offline Manager UI still pending
- [ ] Part 6 & 7: Layer visibility controls, object categorization, clean responsive Premium Cyber Intelligence Geo workspace (AR RTL & FR LTR, desktop & Samsung Android)
- [ ] Part 8: Automated unit tests + full Playwright verification of all 15 QA items (desktop & mobile, AR & FR, dark & light, offline mode)