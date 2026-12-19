// DUSKLINE — an ember-coast courier flight game.
// Original design, art and sound; pure canvas, no external assets.
//
// World units are metres. x grows east, z grows south, y is altitude above
// the sea. Heading 0 is north (-z), increasing clockwise seen from above.

export const WORLD = {
  size: 24000,          // heightmap covers [-12000, 12000]^2
  cells: 1024,
  seaLevel: 0,
  // Runway 36 on Ember Isle: land heading north, approach over the sea.
  runway: { x: -900, zNear: 3900, zFar: 2400, halfWidth: 38, elev: 16, heading: 0 },
};

export const PLANE = {
  stallSpeed: 27,        // m/s
  maxSpeed: 118,
  cruiseThrottle: 0.62,
  fuelBurn: 0.55,        // units/s at full throttle (tank = 100)
  ringRadius: 36,
};

// Per-mission light. tint multiplies terrain colour; fog blends to fogColor.
export const PALETTES = {
  golden: {
    skyTop: '#2e4a7a', skyMid: '#7e7fb4', skyLow: '#e8956d', horizon: '#ffc98a',
    sun: '#fff3c4', sunGlow: 'rgba(255,176,92,', sunAz: 272, sunEl: 0.085,
    fog: [238, 178, 128], fogNear: 2600, fogFar: 10500,
    tint: [1.06, 0.94, 0.82], seaDeep: [22, 66, 96], seaShallow: [48, 116, 134],
    cloud: 'rgba(255,214,178,', cloudShade: 'rgba(146,110,140,',
    stars: 0.0, townLight: 0.55, ambient: 1.0,
  },
  magenta: {
    skyTop: '#232a5e', skyMid: '#6b4a8f', skyLow: '#c65d7e', horizon: '#ff9e7a',
    sun: '#ffd9a8', sunGlow: 'rgba(255,140,110,', sunAz: 284, sunEl: 0.045,
    fog: [196, 130, 140], fogNear: 2200, fogFar: 9500,
    tint: [0.92, 0.78, 0.9], seaDeep: [24, 56, 92], seaShallow: [58, 110, 138],
    cloud: 'rgba(255,190,190,', cloudShade: 'rgba(110,80,130,',
    stars: 0.25, townLight: 0.85, ambient: 0.88,
  },
  night: {
    skyTop: '#060d24', skyMid: '#12264a', skyLow: '#274a72', horizon: '#4a6d94',
    sun: '#e8efff', sunGlow: 'rgba(170,200,255,', sunAz: 318, sunEl: 0.34, // moon
    fog: [38, 58, 86], fogNear: 1800, fogFar: 8800,
    tint: [0.4, 0.48, 0.66], seaDeep: [10, 30, 54], seaShallow: [26, 62, 88],
    cloud: 'rgba(150,175,215,', cloudShade: 'rgba(40,58,92,',
    stars: 1.0, townLight: 1.0, ambient: 0.62,
  },
};

// Ring courses: [x, z, altitude]. The last objective is always the runway.
export const MISSIONS = [
  {
    id: 1, name: 'Golden Hour Courier', palette: 'golden',
    brief: 'Nine mail rings around Ember Isle before the light goes, then put her down on runway 36.',
    start: { x: -6800, z: 4000, y: 320, heading: 52, speed: 58 },
    par: 260, wind: 1.6, gust: 0.6,
    rings: [
      [-5300, 2750, 280], [-3950, 1550, 320], [-2650, 350, 400], [-1350, -750, 540],
      [250, -1450, 500], [1550, -650, 400], [1600, 950, 320], [650, 3300, 250],
      [-250, 5400, 210],
    ],
  },
  {
    id: 2, name: 'Canyon Post', palette: 'magenta',
    brief: 'Thread the north valley and the high island in a crosswind. Mind the gusts off the ridge.',
    start: { x: -800, z: -7600, y: 460, heading: 88, speed: 62 },
    par: 320, wind: 4.2, gust: 2.6,
    rings: [
      [900, -6900, 420], [2600, -5800, 560], [4200, -4600, 760], [5450, -3300, 640],
      [4900, -1750, 480], [3300, -900, 420], [1750, -1500, 470], [350, -2350, 560],
      [-1150, -1900, 520], [-2350, -750, 430], [-1900, 850, 340], [-350, 2500, 260],
      [-250, 5400, 210],
    ],
  },
  {
    id: 3, name: 'Night Mail', palette: 'night',
    brief: 'The whole archipelago by moonlight and town-light. Fourteen rings, then a lit runway home.',
    start: { x: -8600, z: 2600, y: 380, heading: 64, speed: 60 },
    par: 430, wind: 5.5, gust: 3.8,
    rings: [
      [-6900, 900, 330], [-5200, -500, 420], [-3300, -1500, 540], [-1200, -2100, 580],
      [1100, -2300, 560], [3300, -3300, 700], [5100, -2600, 600], [6200, -600, 430],
      [6600, 1700, 360], [5000, 3600, 340], [3350, 5050, 330], [1500, 5650, 280],
      [-300, 5850, 230], [-250, 5400, 210],
    ],
  },
];

export const GRADES = [
  { min: 0.92, grade: 'S', word: 'Postmaster' },
  { min: 0.78, grade: 'A', word: 'Ace courier' },
  { min: 0.6, grade: 'B', word: 'Steady hand' },
  { min: 0.42, grade: 'C', word: 'Delivered, mostly' },
  { min: 0, grade: 'D', word: 'The mail survived' },
];
