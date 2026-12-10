/**
 * Offline Tunisia geographic dataset:
 * - All 24 Tunisian governorates + major cities/localities (Arabic & French names, real WGS84 coordinates)
 * - Simplified national border outline (for offline map orientation without network tiles)
 * - Primary road corridors connecting major cities
 */

export interface TunisiaPlace {
  id: string;
  nameAr: string;
  nameFr: string;
  governorateAr: string;
  governorateFr: string;
  kind: 'country' | 'governorate' | 'city';
  lat: number;
  lng: number;
  zoom: number;
}

export const TUNISIA_PLACES: TunisiaPlace[] = [
  { id: 'tn', nameAr: 'تونس (الجمهورية التونسية)', nameFr: 'Tunisie', governorateAr: 'البلاد التونسية', governorateFr: 'Tunisie', kind: 'country', lat: 33.8869, lng: 9.5375, zoom: 6 },
  // All 24 Governorates
  { id: 'gov-tunis', nameAr: 'تونس', nameFr: 'Tunis', governorateAr: 'تونس', governorateFr: 'Tunis', kind: 'governorate', lat: 36.8065, lng: 10.1815, zoom: 12 },
  { id: 'gov-ariana', nameAr: 'أريانة', nameFr: 'Ariana', governorateAr: 'أريانة', governorateFr: 'Ariana', kind: 'governorate', lat: 36.8625, lng: 10.1956, zoom: 12 },
  { id: 'gov-benarous', nameAr: 'بن عروس', nameFr: 'Ben Arous', governorateAr: 'بن عروس', governorateFr: 'Ben Arous', kind: 'governorate', lat: 36.7531, lng: 10.2189, zoom: 12 },
  { id: 'gov-manouba', nameAr: 'منوبة', nameFr: 'Manouba', governorateAr: 'منوبة', governorateFr: 'Manouba', kind: 'governorate', lat: 36.808, lng: 10.0972, zoom: 12 },
  { id: 'gov-nabeul', nameAr: 'نابل', nameFr: 'Nabeul', governorateAr: 'نابل', governorateFr: 'Nabeul', kind: 'governorate', lat: 36.4561, lng: 10.7376, zoom: 11 },
  { id: 'gov-zaghouan', nameAr: 'زغوان', nameFr: 'Zaghouan', governorateAr: 'زغوان', governorateFr: 'Zaghouan', kind: 'governorate', lat: 36.4029, lng: 10.1429, zoom: 11 },
  { id: 'gov-bizerte', nameAr: 'بنزرت', nameFr: 'Bizerte', governorateAr: 'بنزرت', governorateFr: 'Bizerte', kind: 'governorate', lat: 37.2744, lng: 9.8739, zoom: 11 },
  { id: 'gov-beja', nameAr: 'باجة', nameFr: 'Béja', governorateAr: 'باجة', governorateFr: 'Béja', kind: 'governorate', lat: 36.7256, lng: 9.1817, zoom: 11 },
  { id: 'gov-jendouba', nameAr: 'جندوبة', nameFr: 'Jendouba', governorateAr: 'جندوبة', governorateFr: 'Jendouba', kind: 'governorate', lat: 36.5011, lng: 8.7802, zoom: 11 },
  { id: 'gov-kef', nameAr: 'الكاف', nameFr: 'Le Kef', governorateAr: 'الكاف', governorateFr: 'Le Kef', kind: 'governorate', lat: 36.1742, lng: 8.7049, zoom: 11 },
  { id: 'gov-siliana', nameAr: 'سليانة', nameFr: 'Siliana', governorateAr: 'سليانة', governorateFr: 'Siliana', kind: 'governorate', lat: 36.085, lng: 9.3708, zoom: 11 },
  { id: 'gov-sousse', nameAr: 'سوسة', nameFr: 'Sousse', governorateAr: 'سوسة', governorateFr: 'Sousse', kind: 'governorate', lat: 35.8256, lng: 10.6369, zoom: 12 },
  { id: 'gov-monastir', nameAr: 'المنستير', nameFr: 'Monastir', governorateAr: 'المنستير', governorateFr: 'Monastir', kind: 'governorate', lat: 35.7643, lng: 10.8113, zoom: 12 },
  { id: 'gov-mahdia', nameAr: 'المهدية', nameFr: 'Mahdia', governorateAr: 'المهدية', governorateFr: 'Mahdia', kind: 'governorate', lat: 35.5047, lng: 11.0622, zoom: 12 },
  { id: 'gov-sfax', nameAr: 'صفاقس', nameFr: 'Sfax', governorateAr: 'صفاقس', governorateFr: 'Sfax', kind: 'governorate', lat: 34.7406, lng: 10.7603, zoom: 12 },
  { id: 'gov-kairouan', nameAr: 'القيروان', nameFr: 'Kairouan', governorateAr: 'القيروان', governorateFr: 'Kairouan', kind: 'governorate', lat: 35.6781, lng: 10.0963, zoom: 11 },
  { id: 'gov-kasserine', nameAr: 'القصرين', nameFr: 'Kasserine', governorateAr: 'القصرين', governorateFr: 'Kasserine', kind: 'governorate', lat: 35.1676, lng: 8.8365, zoom: 11 },
  { id: 'gov-sidibouzid', nameAr: 'سيدي بوزيد', nameFr: 'Sidi Bouzid', governorateAr: 'سيدي بوزيد', governorateFr: 'Sidi Bouzid', kind: 'governorate', lat: 35.0382, lng: 9.4849, zoom: 11 },
  { id: 'gov-gabes', nameAr: 'قابس', nameFr: 'Gabès', governorateAr: 'قابس', governorateFr: 'Gabès', kind: 'governorate', lat: 33.8815, lng: 10.0982, zoom: 11 },
  { id: 'gov-medenine', nameAr: 'مدنين', nameFr: 'Médenine', governorateAr: 'مدنين', governorateFr: 'Médenine', kind: 'governorate', lat: 33.3549, lng: 10.5055, zoom: 11 },
  { id: 'gov-tataouine', nameAr: 'تطاوين', nameFr: 'Tataouine', governorateAr: 'تطاوين', governorateFr: 'Tataouine', kind: 'governorate', lat: 32.9297, lng: 10.4518, zoom: 10 },
  { id: 'gov-gafsa', nameAr: 'قفصة', nameFr: 'Gafsa', governorateAr: 'قفصة', governorateFr: 'Gafsa', kind: 'governorate', lat: 34.425, lng: 8.7842, zoom: 11 },
  { id: 'gov-tozeur', nameAr: 'توزر', nameFr: 'Tozeur', governorateAr: 'توزر', governorateFr: 'Tozeur', kind: 'governorate', lat: 33.9197, lng: 8.1335, zoom: 11 },
  { id: 'gov-kebili', nameAr: 'قبلي', nameFr: 'Kébili', governorateAr: 'قبلي', governorateFr: 'Kébili', kind: 'governorate', lat: 33.7044, lng: 8.969, zoom: 11 },
  // Major cities, ports & strategic localities
  { id: 'city-carthage', nameAr: 'قرطاج', nameFr: 'Carthage', governorateAr: 'تونس', governorateFr: 'Tunis', kind: 'city', lat: 36.8528, lng: 10.3233, zoom: 13 },
  { id: 'city-lamarsa', nameAr: 'المرسى', nameFr: 'La Marsa', governorateAr: 'تونس', governorateFr: 'Tunis', kind: 'city', lat: 36.8782, lng: 10.3247, zoom: 13 },
  { id: 'city-rades', nameAr: 'رادس', nameFr: 'Radès', governorateAr: 'بن عروس', governorateFr: 'Ben Arous', kind: 'city', lat: 36.7681, lng: 10.2753, zoom: 13 },
  { id: 'city-hammamet', nameAr: 'الحمامات', nameFr: 'Hammamet', governorateAr: 'نابل', governorateFr: 'Nabeul', kind: 'city', lat: 36.4, lng: 10.6167, zoom: 12 },
  { id: 'city-kelibia', nameAr: 'قليبية', nameFr: 'Kélibia', governorateAr: 'نابل', governorateFr: 'Nabeul', kind: 'city', lat: 36.8476, lng: 11.0939, zoom: 12 },
  { id: 'city-menzelb', nameAr: 'منزل بورقيبة', nameFr: 'Menzel Bourguiba', governorateAr: 'بنزرت', governorateFr: 'Bizerte', kind: 'city', lat: 37.1537, lng: 9.7859, zoom: 12 },
  { id: 'city-tabarka', nameAr: 'طبرقة', nameFr: 'Tabarka', governorateAr: 'جندوبة', governorateFr: 'Jendouba', kind: 'city', lat: 36.9544, lng: 8.758, zoom: 12 },
  { id: 'city-aindraham', nameAr: 'عين دراهم', nameFr: 'Aïn Draham', governorateAr: 'جندوبة', governorateFr: 'Jendouba', kind: 'city', lat: 36.7786, lng: 8.6872, zoom: 12 },
  { id: 'city-enfidha', nameAr: 'النفيضة', nameFr: 'Enfidha', governorateAr: 'سوسة', governorateFr: 'Sousse', kind: 'city', lat: 36.1353, lng: 10.3808, zoom: 12 },
  { id: 'city-eljem', nameAr: 'الجم', nameFr: 'El Jem', governorateAr: 'المهدية', governorateFr: 'Mahdia', kind: 'city', lat: 35.2964, lng: 10.7069, zoom: 12 },
  { id: 'city-kerkennah', nameAr: 'قرقنة', nameFr: 'Kerkennah', governorateAr: 'صفاقس', governorateFr: 'Sfax', kind: 'city', lat: 34.7031, lng: 11.2016, zoom: 11 },
  { id: 'city-sbeitla', nameAr: 'سبيطلة', nameFr: 'Sbeïtla', governorateAr: 'القصرين', governorateFr: 'Kasserine', kind: 'city', lat: 35.2297, lng: 9.1294, zoom: 12 },
  { id: 'city-metlaoui', nameAr: 'المتلوي', nameFr: 'Métlaoui', governorateAr: 'قفصة', governorateFr: 'Gafsa', kind: 'city', lat: 34.3208, lng: 8.4016, zoom: 12 },
  { id: 'city-nefta', nameAr: 'نفطة', nameFr: 'Nefta', governorateAr: 'توزر', governorateFr: 'Tozeur', kind: 'city', lat: 33.8731, lng: 7.8777, zoom: 12 },
  { id: 'city-douz', nameAr: 'دوز', nameFr: 'Douz', governorateAr: 'قبلي', governorateFr: 'Kébili', kind: 'city', lat: 33.4663, lng: 9.0203, zoom: 12 },
  { id: 'city-matmata', nameAr: 'مطماطة', nameFr: 'Matmata', governorateAr: 'قابس', governorateFr: 'Gabès', kind: 'city', lat: 33.5444, lng: 9.9717, zoom: 12 },
  { id: 'city-djerba', nameAr: 'جربة', nameFr: 'Djerba (Houmt Souk)', governorateAr: 'مدنين', governorateFr: 'Médenine', kind: 'city', lat: 33.875, lng: 10.8575, zoom: 11 },
  { id: 'city-zarzis', nameAr: 'جرجيس', nameFr: 'Zarzis', governorateAr: 'مدنين', governorateFr: 'Médenine', kind: 'city', lat: 33.504, lng: 11.1122, zoom: 12 },
  { id: 'city-bengardane', nameAr: 'بن قردان', nameFr: 'Ben Gardane', governorateAr: 'مدنين', governorateFr: 'Médenine', kind: 'city', lat: 33.1378, lng: 11.2197, zoom: 12 },
  { id: 'city-remada', nameAr: 'رمادة', nameFr: 'Remada', governorateAr: 'تطاوين', governorateFr: 'Tataouine', kind: 'city', lat: 32.3167, lng: 10.4, zoom: 11 },
  { id: 'city-borjelkhadra', nameAr: 'برج الخضراء', nameFr: 'Borj El Khadra', governorateAr: 'تطاوين', governorateFr: 'Tataouine', kind: 'city', lat: 30.245, lng: 9.555, zoom: 10 },
];

/** Simplified real national outline of Tunisia (lat, lng) for offline vector orientation. */
export const TUNISIA_BORDER_POLYGON: Array<[number, number]> = [
  [36.94, 8.62], // Algerian border near Tabarka
  [37.16, 9.14],
  [37.35, 9.75], // Ras Angela
  [37.27, 9.88], // Bizerte
  [37.17, 10.22], // Ghar El Melh
  [36.85, 10.33], // Carthage
  [36.74, 10.37],
  [36.8, 10.56],
  [36.88, 10.69],
  [37.01, 10.9],
  [37.08, 11.04], // Cap Bon / El Haouaria
  [36.84, 11.12], // Kelibia
  [36.73, 10.97],
  [36.57, 10.86],
  [36.45, 10.74], // Nabeul
  [36.39, 10.61], // Hammamet
  [36.05, 10.52],
  [35.83, 10.64], // Sousse
  [35.77, 10.83], // Monastir
  [35.5, 11.07], // Mahdia
  [35.22, 11.15], // Chebba
  [34.74, 10.77], // Sfax
  [34.28, 10.07], // Skhira
  [33.88, 10.1], // Gabès
  [33.65, 10.57],
  [33.72, 10.7],
  [33.65, 10.73],
  [33.5, 10.81],
  [33.57, 10.95],
  [33.65, 11.0],
  [33.5, 11.12], // Zarzis
  [33.17, 11.56], // Ras Jedir (Libya border)
  [32.84, 11.51],
  [32.61, 11.51],
  [32.4, 11.53],
  [32.26, 11.17],
  [32.11, 10.86],
  [32.0, 10.7], // Dehiba
  [31.82, 10.58],
  [31.71, 10.31],
  [31.52, 10.24],
  [31.39, 10.15],
  [31.08, 10.29],
  [30.91, 10.31],
  [30.73, 10.23],
  [30.51, 10.02],
  [30.34, 9.82],
  [30.24, 9.55], // Borj El Khadra (tri-point)
  [31.18, 9.4],
  [31.7, 9.21], // El Borma
  [32.09, 9.08],
  [32.51, 8.36],
  [32.82, 8.32],
  [33.08, 8.14],
  [33.18, 7.85],
  [33.43, 7.74],
  [33.57, 7.63],
  [33.75, 7.59],
  [33.95, 7.54], // West of Nefta
  [34.06, 7.53],
  [34.2, 7.65],
  [34.4, 7.82],
  [34.53, 8.13],
  [34.86, 8.26],
  [35.25, 8.34], // West of Kasserine
  [35.85, 8.32],
  [36.35, 8.38],
  [36.68, 8.4],
  [36.94, 8.62],
];

/** Primary highway corridors for offline orientation across Tunisia. */
export const TUNISIA_CORRIDORS: Array<{ id: string; name: string; points: Array<[number, number]> }> = [
  {
    id: 'A1',
    name: 'A1 (Tunis – Sousse – Sfax – Gabès – Médenine – Ben Gardane)',
    points: [
      [36.8065, 10.1815],
      [36.4, 10.6167],
      [36.1353, 10.3808],
      [35.8256, 10.6369],
      [35.2964, 10.7069],
      [34.7406, 10.7603],
      [33.8815, 10.0982],
      [33.3549, 10.5055],
      [33.1378, 11.2197],
    ],
  },
  {
    id: 'A3',
    name: 'A3 (Tunis – Béja – Jendouba – Tabarka)',
    points: [
      [36.8065, 10.1815],
      [36.7256, 9.1817],
      [36.5011, 8.7802],
      [36.9544, 8.758],
    ],
  },
  {
    id: 'A4',
    name: 'A4 (Tunis – Bizerte)',
    points: [
      [36.8065, 10.1815],
      [37.2744, 9.8739],
    ],
  },
  {
    id: 'RN3',
    name: 'RN3 (Tunis – Kairouan – Gafsa – Tozeur – Nefta)',
    points: [
      [36.8065, 10.1815],
      [36.4029, 10.1429],
      [35.6781, 10.0963],
      [35.0382, 9.4849],
      [34.425, 8.7842],
      [33.9197, 8.1335],
      [33.8731, 7.8777],
    ],
  },
  {
    id: 'RN4-RN13',
    name: 'RN4 / RN13 (Tunis – Siliana – Le Kef – Kasserine – Sfax)',
    points: [
      [36.1742, 8.7049],
      [36.085, 9.3708],
      [35.1676, 8.8365],
      [35.0382, 9.4849],
      [34.7406, 10.7603],
    ],
  },
  {
    id: 'RN16-RN19',
    name: 'South Corridor (Tozeur – Kébili – Gabès – Tataouine – Remada)',
    points: [
      [33.9197, 8.1335],
      [33.7044, 8.969],
      [33.8815, 10.0982],
      [33.3549, 10.5055],
      [32.9297, 10.4518],
      [32.3167, 10.4],
    ],
  },
];

function normalizeQuery(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F]/g, '');
}

/** Offline search across Tunisian governorates, cities, and localities (AR & FR). */
export function searchTunisiaPlaces(query: string, limit = 8): TunisiaPlace[] {
  const q = normalizeQuery(query);
  if (!q) return [];
  const scored: Array<{ place: TunisiaPlace; score: number }> = [];
  for (const place of TUNISIA_PLACES) {
    const ar = normalizeQuery(place.nameAr);
    const fr = normalizeQuery(place.nameFr);
    const govAr = normalizeQuery(place.governorateAr);
    const govFr = normalizeQuery(place.governorateFr);
    let score = 0;
    if (ar === q || fr === q) score = 100;
    else if (ar.startsWith(q) || fr.startsWith(q)) score = 80;
    else if (ar.includes(q) || fr.includes(q)) score = 60;
    else if (govAr.includes(q) || govFr.includes(q)) score = 40;
    if (score > 0) {
      if (place.kind === 'governorate') score += 5;
      scored.push({ place, score });
    }
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.place);
}