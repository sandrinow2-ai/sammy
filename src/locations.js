// Real-world destinations. All lat/lon are genuine WGS-84 coordinates.
// Coastlines are rendered from Natural Earth 1:10m data (world-atlas).

const D2R = Math.PI / 180;

export const LOCATIONS = [
  {
    id: 'sf',
    flag: '🌉',
    name: 'San Francisco Bay',
    country: 'United States',
    blurb: 'Blast over the Pacific, thread the Golden Gate and skim the Bay past Alcatraz and the downtown skyline.',
    lat: 37.78, lon: -122.42,
    region: 175000,              // metres across the playable area
    tz: 'America/Los_Angeles',
    spawn: { lat: 37.800, lon: -122.540, alt: 950, hdg: 118, aim: { lat: 37.8257, lon: -122.4786 } }, // ocean side of the Golden Gate
    // San Francisco International — runway 28L, the classic bay approach
    airport: { name: 'San Francisco Intl', icao: 'KSFO', lat: 37.6188, lon: -122.3830, hdg: 284, length: 3618, width: 61, elev: 4 },
    modifiers: [
      { type: 'flatten', lat: 37.795, lon: -122.39, radius: 7000, level: 8 },   // downtown SF
    ],
    landmarks: [
      { type: 'bridgeGG', name: 'Golden Gate Bridge',
        a: { lat: 37.8111, lon: -122.4769 }, b: { lat: 37.8257, lon: -122.4786 },
        deckH: 66, towerH: 227 },
      { type: 'skyline', name: 'San Francisco',
        centers: [
          { lat: 37.7925, lon: -122.3970, radius: 2600, maxH: 260, count: 90 },   // FiDi / SoMa
          { lat: 37.7870, lon: -122.4300, radius: 1800, maxH: 130, count: 55 },   // Civic Center
        ],
        seed: 77 },
      { type: 'island', name: 'Alcatraz', lat: 37.8267, lon: -122.4230, radius: 380, h: 34 },
    ],
  },
  {
    id: 'nyc',
    flag: '🗽',
    name: 'New York City',
    country: 'United States',
    blurb: 'Bank around Manhattan, dive past One World Trade and follow the Hudson up the island.',
    lat: 40.72, lon: -74.01,
    region: 175000,
    tz: 'America/New_York',
    spawn: { lat: 40.640, lon: -74.060, alt: 850, hdg: 18, aim: { lat: 40.7130, lon: -74.0134 } }, // harbour, aimed at One WTC
    // John F. Kennedy International — runway 04L
    airport: { name: 'John F. Kennedy Intl', icao: 'KJFK', lat: 40.6397, lon: -73.7781, hdg: 44, length: 3682, width: 61, elev: 4 },
    modifiers: [
      { type: 'flatten', lat: 40.750, lon: -73.990, radius: 9000, level: 6 },    // Manhattan
      { type: 'flatten', lat: 40.705, lon: -74.020, radius: 6000, level: 5 },    // financial district
    ],
    landmarks: [
      { type: 'skyline', name: 'Manhattan',
        centers: [
          { lat: 40.7075, lon: -74.0110, radius: 1500, maxH: 340, count: 70 },    // Financial District
          { lat: 40.7540, lon: -73.9860, radius: 2100, maxH: 320, count: 110 },   // Midtown
          { lat: 40.7350, lon: -73.9950, radius: 1600, maxH: 150, count: 60 },    // Chelsea / Village
        ],
        seed: 311 },
      { type: 'tower', name: 'One World Trade', lat: 40.7130, lon: -74.0134, h: 541, w: 60, color: 0x9fb8cc },
      { type: 'tower', name: 'Empire State', lat: 40.7484, lon: -73.9857, h: 443, w: 56, color: 0xd8d2c4 },
      { type: 'tower', name: 'Chrysler Building', lat: 40.7516, lon: -73.9755, h: 319, w: 46, color: 0xcfd4da },
      { type: 'monumentLiberty', name: 'Statue of Liberty', lat: 40.6892, lon: -74.0445, scale: 1 },
      { type: 'bridgeCable', name: 'Brooklyn Bridge',
        a: { lat: 40.7061, lon: -73.9977 }, b: { lat: 40.7059, lon: -73.9903 },
        deckH: 40, towerH: 84 },
    ],
  },
  {
    id: 'syd',
    flag: '⛵',
    name: 'Sydney Harbour',
    country: 'Australia',
    blurb: 'Sunrise runs up the harbour, under the Coathouse arch and around the Opera House sails.',
    lat: -33.855, lon: 151.21,
    region: 150000,
    tz: 'Australia/Sydney',
    spawn: { lat: -33.905, lon: 151.260, alt: 800, hdg: 335, aim: { lat: -33.8568, lon: 151.2153 } }, // Pacific heads toward the Opera House
    // Sydney Kingsford Smith — runway 34L, departing north toward the harbour
    airport: { name: 'Sydney Kingsford Smith', icao: 'YSSY', lat: -33.9550, lon: 151.1772, hdg: 340, length: 3962, width: 45, elev: 6 },
    modifiers: [
      { type: 'flatten', lat: -33.8555, lon: 151.2100, radius: 3500, level: 12 }, // CBD (elevated ridge)
      { type: 'flatten', lat: -33.8568, lon: 151.2153, radius: 700, level: 6 },   // Bennelong Point
    ],
    landmarks: [
      { type: 'bridgeArch', name: 'Sydney Harbour Bridge',
        a: { lat: -33.8517, lon: 151.2107 }, b: { lat: -33.8474, lon: 151.2111 },
        deckH: 49, archH: 134 },
      { type: 'opera', name: 'Opera House', lat: -33.8568, lon: 151.2153, rot: 30 },
      { type: 'skyline', name: 'Sydney CBD',
        centers: [{ lat: -33.8680, lon: 151.2090, radius: 1900, maxH: 260, count: 95 }],
        seed: 909 },
      { type: 'tower', name: 'Sydney Tower Eye', lat: -33.8690, lon: 151.2100, h: 309, w: 22, color: 0xd9c98a },
    ],
  },
  {
    id: 'rio',
    flag: '🌴',
    name: 'Rio de Janeiro',
    country: 'Brazil',
    blurb: 'Swoop over Guanabara Bay, orbit Sugarloaf and buzz the beaches of Copacabana.',
    lat: -22.94, lon: -43.18,
    region: 150000,
    tz: 'America/Sao_Paulo',
    spawn: { lat: -23.000, lon: -43.230, alt: 900, hdg: 40, aim: { lat: -22.9519, lon: -43.2105 } },
    // Santos Dumont — runway 20L, right beside Sugarloaf and the bay
    airport: { name: 'Santos Dumont', icao: 'SBRJ', lat: -22.9105, lon: -43.1631, hdg: 200, length: 1750, width: 45, elev: 4 },
    modifiers: [
      { type: 'bump', lat: -22.9493, lon: -43.2113, radius: 1500, h: 396 },   // Sugarloaf (real 396 m)
      { type: 'bump', lat: -22.9519, lon: -43.2105, radius: 3200, h: 710 },   // Corcovado (real 710 m)
      { type: 'flatten', lat: -22.9080, lon: -43.2080, radius: 4500, level: 8 }, // Centro
    ],
    landmarks: [
      { type: 'crossStatue', name: 'Christ the Redeemer', lat: -22.9519, lon: -43.2105 },
      { type: 'skyline', name: 'Centro',
        centers: [{ lat: -22.9080, lon: -43.2080, radius: 2100, maxH: 190, count: 90 }],
        seed: 555 },
      { type: 'tower', name: 'Rio Sul Center', lat: -22.9095, lon: -43.1795, h: 170, w: 44, color: 0xb9c4cf },
    ],
  },
  {
    id: 'cpt',
    flag: '🗻',
    name: 'Cape Town',
    country: 'South Africa',
    blurb: 'Cruise the Atlantic seaboard, climb the flat crown of Table Mountain and round the Cape of Good Hope.',
    lat: -33.93, lon: 18.43,
    region: 150000,
    tz: 'Africa/Johannesburg',
    spawn: { lat: -33.980, lon: 18.400, alt: 900, hdg: 55, aim: { lat: -33.9620, lon: 18.4260 } },
    // Cape Town International — runway 19, departing south toward the Peninsula
    airport: { name: 'Cape Town Intl', icao: 'FACT', lat: -33.9715, lon: 18.6021, hdg: 190, length: 3200, width: 61, elev: 46 },
    modifiers: [
      { type: 'plateau', lat: -33.9620, lon: 18.4260, radius: 3600, h: 1050, edge: 900 }, // Table Mountain
      { type: 'bump', lat: -34.0380, lon: 18.4480, radius: 2400, h: 330 },               // Simonsberg
      { type: 'flatten', lat: -33.9250, lon: 18.4230, radius: 4200, level: 10 },          // City Bowl
    ],
    landmarks: [
      { type: 'skyline', name: 'Cape Town CBD',
        centers: [{ lat: -33.9250, lon: 18.4230, radius: 1700, maxH: 150, count: 80 }],
        seed: 4242 },
      { type: 'lighthouse', name: 'Cape Point Lighthouse', lat: -34.3590, lon: 18.4950, h: 26 },
    ],
  },
];

// spawn helpers ------------------------------------------------------------
export function spawnState(loc) {
  const s = loc.spawn;
  return { lat: s.lat, lon: s.lon, alt: s.alt, hdg: s.hdg };
}

// geodetic -> local ENU metres (equirectangular around the location centre)
export function makeProjection(loc) {
  const lat0 = loc.lat, lon0 = loc.lon;
  const latRad = lat0 * D2R;
  const mPerLat = 111132.92 - 559.82 * Math.cos(2 * latRad) + 1.175 * Math.cos(4 * latRad);
  const mPerLon = 111412.84 * Math.cos(latRad) - 93.5 * Math.cos(3 * latRad);
  return {
    lat0, lon0, mPerLat, mPerLon,
    toLocal(lat, lon) {
      return { x: (lon - lon0) * mPerLon, z: -(lat - lat0) * mPerLat };
    },
    toGeo(x, z) {
      return { lat: lat0 - z / mPerLat, lon: lon0 + x / mPerLon };
    },
  };
}

// heading helpers: hdg 0 = north, 90 = east (compass degrees)
export function hdgToDir(hdgDeg) {
  const h = hdgDeg * D2R;
  return { x: Math.sin(h), z: -Math.cos(h) };
}
