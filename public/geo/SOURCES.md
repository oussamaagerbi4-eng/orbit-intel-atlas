# Tunisia administrative boundaries — provenance

Files in this directory (`tunisia-governorates.geojson`,
`tunisia-delegations.geojson`) are derived from:

- Dataset: **Tunisia — Subnational Administrative Boundaries (COD-AB)**
- Publisher: OCHA Field Information Services Section (FISS) on HDX
- Source data: Institut National de la Statistique (INS) Tunisie, via UNICEF
- Dataset page: https://data.humdata.org/dataset/cod-ab-tun
- License: **Creative Commons Attribution for Intergovernmental Organisations
  (CC BY-IGO 3.0)** — https://creativecommons.org/licenses/by/3.0/igo/legalcode
- Levels included: Admin 2 (24 governorates), Admin 3 (264 delegations)
- Processing: geometry simplified with Douglas–Peucker
  (governorates tolerance 0.008°, delegations 0.0035°, coordinates rounded to
  5 decimals) and properties reduced to pcode/name/name_ar plus parent names.
  Attribution must be retained wherever these boundaries are displayed.
