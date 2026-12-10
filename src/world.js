// Real-world terrain, ocean, sky and weather.
// Geography comes from Natural Earth 1:10m land polygons (world-atlas), projected
// into a local east/north metric square around each destination.

import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import { Airport } from './airport.js';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
const WHITE = new THREE.Color(0xffffff);

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ */
/*  Geography data                                                     */
/* ------------------------------------------------------------------ */
let landPromise = null;
/** Optional pre-parsed TopoJSON (used by the headless smoke tests). */
export let landOverride = null;
export function setLandOverride(t) { landOverride = t; landPromise = null; }
export function loadLandPolygons() {
  if (!landPromise) {
    landPromise = (async () => {
      const topo = landOverride || (await import('world-atlas/land-10m.json')).default;
      const { feature } = await import('topojson-client');
      const fc = feature(topo, topo.objects.land);
      const polys = [];
      for (const f of fc.features) {
        const g = f.geometry;
        if (!g) continue;
        if (g.type === 'MultiPolygon') for (const p of g.coordinates) polys.push(p);
        else if (g.type === 'Polygon') polys.push(g.coordinates);
      }
      return polys;
    })();
  }
  return landPromise;
}

function ringBBox(ring) {
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    if (p[0] < minLon) minLon = p[0];
    if (p[0] > maxLon) maxLon = p[0];
    if (p[1] < minLat) minLat = p[1];
    if (p[1] > maxLat) maxLat = p[1];
  }
  return { minLon, maxLon, minLat, maxLat };
}

/* Rasterise land polygons into a mask canvas for the region square. */
function rasterizeMask(polys, proj, R, size) {
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);

  const half = R / 2;
  // proj.lat0 / lon0 are in degrees
  const lonMin = proj.lon0 - half / proj.mPerLon;
  const lonMax = proj.lon0 + half / proj.mPerLon;
  const latMax = proj.lat0 + half / proj.mPerLat;
  const latMin = proj.lat0 - half / proj.mPerLat;
  const pad = 0.25;

  ctx.fillStyle = '#fff';
  ctx.beginPath();
  for (const poly of polys) {
    const outer = poly[0];
    const bb = ringBBox(outer);
    if (bb.maxLon < lonMin - pad || bb.minLon > lonMax + pad) continue;
    if (bb.maxLat < latMin - pad || bb.minLat > latMax + pad) continue;
    for (const ring of poly) {
      for (let i = 0; i < ring.length; i++) {
        const lon = ring[i][0], lat = ring[i][1];
        const x = ((lon - lonMin) / (lonMax - lonMin)) * size;
        const y = ((latMax - lat) / (latMax - latMin)) * size;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
  }
  ctx.fill('evenodd');
  return canvas;
}

function blurredCopy(src, size, px) {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.filter = `blur(${px}px)`;
  ctx.drawImage(src, 0, 0, size, size);
  return c;
}

/* ------------------------------------------------------------------ */
/*  Sun position (NOAA low-precision solar position)                   */
/* ------------------------------------------------------------------ */
export function sunPosition(date, lat, lon) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const L = ((280.460 + 0.9856474 * n) % 360 + 360) % 360;
  const g = (((357.528 + 0.9856003 * n) % 360) + 360) % 360 * D2R;
  const lambda = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * D2R;
  const eps = (23.439 - 0.0000004 * n) * D2R;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(clamp(Math.sin(eps) * Math.sin(lambda), -1, 1));
  const gmst = (((18.697374558 + 24.06570982441908 * n) % 24) + 24) % 24;
  const H = ((gmst + lon / 15) * 15) * D2R - ra; // hour angle
  const latr = lat * D2R;
  const sinEl = Math.sin(latr) * Math.sin(dec) + Math.cos(latr) * Math.cos(dec) * Math.cos(H);
  const el = Math.asin(clamp(sinEl, -1, 1));
  let az = Math.atan2(
    -Math.sin(H) * Math.cos(dec),
    Math.cos(latr) * Math.sin(dec) - Math.sin(latr) * Math.cos(dec) * Math.cos(H)
  );
  az = ((az % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return { elevation: el / D2R, azimuth: az / D2R };
}

export function sunDirection(elDeg, azDeg) {
  const el = elDeg * D2R, az = azDeg * D2R;
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
}

const SKY_STOPS = [
  { e: 75, zen: 0x1f5fc4, hor: 0xcfe4f5, sun: 0xfffbf0, light: 0xfff7e8, li: 3.4, ai: 0.72, amb: 0xbdd7f0, fog: 0xc3dcee, water: 0x0a2a55, shallow: 0x1e7f96 },
  { e: 30, zen: 0x2a6bcc, hor: 0xbdd8ee, sun: 0xfff4de, light: 0xfff3dc, li: 3.1, ai: 0.62, amb: 0xb4d0ea, fog: 0xb7d2e7, water: 0x0b2b57, shallow: 0x22808f },
  { e: 12, zen: 0x24509c, hor: 0xf0c49a, sun: 0xffe0b0, light: 0xffdca8, li: 2.5, ai: 0.5, amb: 0x9aa9cf, fog: 0xd7b79c, water: 0x0a2348, shallow: 0x2e7e88 },
  { e: 4, zen: 0x173a72, hor: 0xff9b57, sun: 0xffab63, light: 0xff9d55, li: 1.8, ai: 0.38, amb: 0x8d8ab0, fog: 0xd8977a, water: 0x081c3a, shallow: 0x3a6f78 },
  { e: -1, zen: 0x0f2350, hor: 0xf06a35, sun: 0xff7a3c, light: 0xff7a42, li: 1.05, ai: 0.3, amb: 0x6a6e96, fog: 0xbb6149, water: 0x06152c, shallow: 0x2c4f5c },
  { e: -7, zen: 0x071022, hor: 0x8e3452, sun: 0xff5f33, light: 0x8a4a5e, li: 0.3, ai: 0.2, amb: 0x3b4468, fog: 0x392a3f, water: 0x030a16, shallow: 0x1c3340 },
  { e: -16, zen: 0x02040c, hor: 0x0a1730, sun: 0x1b2c4d, light: 0x2c3c63, li: 0.06, ai: 0.12, amb: 0x16203a, fog: 0x0a1324, water: 0x01040a, shallow: 0x0b1d2a },
];

function paletteFor(el) {
  const s = SKY_STOPS;
  if (el >= s[0].e) return interpStops(s[0], s[0], 0);
  for (let i = 0; i < s.length - 1; i++) {
    if (el <= s[i].e && el >= s[i + 1].e) {
      const t = (s[i].e - el) / (s[i].e - s[i + 1].e);
      return interpStops(s[i], s[i + 1], t);
    }
  }
  return interpStops(s[s.length - 1], s[s.length - 1], 0);
}
function interpStops(a, b, t) {
  const mix = (x, y) => new THREE.Color(x).lerp(new THREE.Color(y), t);
  return {
    zen: mix(a.zen, b.zen),
    hor: mix(a.hor, b.hor),
    sun: mix(a.sun, b.sun),
    light: mix(a.light, b.light),
    amb: mix(a.amb, b.amb),
    fog: mix(a.fog, b.fog),
    water: mix(a.water, b.water),
    shallow: mix(a.shallow, b.shallow),
    li: lerp(a.li, b.li, t),
    ai: lerp(a.ai, b.ai, t),
  };
}

/* ------------------------------------------------------------------ */
/*  Clouds                                                             */
/* ------------------------------------------------------------------ */
function cloudTexture(seed) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const rnd = mulberry32(seed);
  const n2 = createNoise2D(rnd);
  const blobCx = size * 0.5 + (rnd() - 0.5) * 30;
  const blobCy = size * 0.5 + (rnd() - 0.5) * 30;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - blobCx) / (size * 0.42);
      const dy = (y - blobCy) / (size * 0.34);
      const r = Math.sqrt(dx * dx + dy * dy);
      let n = 0, amp = 0.55, f = 0.02;
      for (let o = 0; o < 5; o++) {
        n += n2(x * f + o * 31.3, y * f + o * 17.7) * amp;
        amp *= 0.5; f *= 2.1;
      }
      n = n * 0.5 + 0.5;
      let a = smoothstep(1.02, 0.28, r + (n - 0.5) * 0.55);
      a *= 0.55 + n * 0.75;
      a = clamp(a, 0, 1);
      const i = (y * size + x) * 4;
      img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* Grayscale detail texture: mottling + fine grain for near-ground relief. */
function detailTexture() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const n2 = createNoise2D(mulberry32(2024));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let n = 0, a = 0.6, f = 0.012;
      for (let o = 0; o < 5; o++) {
        n += n2(x * f + o * 11.1, y * f + o * 7.3) * a;
        a *= 0.55; f *= 2.17;
      }
      const v = clamp(0.74 + n * 0.4, 0.4, 1.1);
      const g = Math.round(v * 255);
      const i = (y * size + x) * 4;
      img.data[i] = g; img.data[i + 1] = g; img.data[i + 2] = g; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/* ------------------------------------------------------------------ */
/*  Sky dome shader                                                    */
/* ------------------------------------------------------------------ */
const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w; // push to far plane
}`;

const SKY_FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uZenith, uHorizon, uSunColor, uSunDir, uMoonDir;
uniform float uTime, uNight, uCloudCover;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash13(i);
  float n100 = hash13(i + vec3(1,0,0));
  float n010 = hash13(i + vec3(0,1,0));
  float n110 = hash13(i + vec3(1,1,0));
  float n001 = hash13(i + vec3(0,0,1));
  float n101 = hash13(i + vec3(1,0,1));
  float n011 = hash13(i + vec3(0,1,1));
  float n111 = hash13(i + vec3(1,1,1));
  return mix(mix(mix(n000,n100,f.x),mix(n010,n110,f.x),f.y),
             mix(mix(n001,n101,f.x),mix(n011,n111,f.x),f.y), f.z);
}

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, pow(h, 0.62));

  // horizon glow, warmer and stronger near the sun
  float sunDot = max(dot(d, uSunDir), 0.0);
  col += uHorizon * pow(1.0 - h, 5.0) * 0.25 * (1.0 - uNight);
  col += uSunColor * pow(sunDot, 6.0) * 0.18;
  col += uSunColor * pow(sunDot, 60.0) * 0.5;

  // sun disc
  float disc = smoothstep(0.99955, 0.99985, sunDot);
  col += uSunColor * disc * 14.0;
  col += uSunColor * smoothstep(0.9985, 0.9996, sunDot) * 1.4;

  // moon
  float md = max(dot(d, uMoonDir), 0.0);
  col += vec3(0.86, 0.90, 1.0) * (smoothstep(0.99955, 0.99985, md) * 2.6 + pow(md, 300.0) * 0.4) * uNight;

  // stars
  if (uNight > 0.02 && d.y > -0.05) {
    vec3 sp = d * 340.0;
    float s = pow(hash13(floor(sp)), 78.0);
    float tw = 0.65 + 0.35 * sin(uTime * 2.0 + hash13(floor(sp) + 7.0) * 40.0);
    col += vec3(0.9, 0.95, 1.0) * s * 3.2 * uNight * tw * smoothstep(-0.02, 0.22, d.y);
    vec3 sp2 = d * 120.0;
    col += vec3(1.0, 0.95, 0.85) * pow(hash13(floor(sp2) + 3.0), 150.0) * 2.0 * uNight;
  }

  // high cirrus haze layer for depth
  vec3 cp = d * 6.0;
  float cirrus = vnoise(cp * 3.0 + vec3(uTime * 0.004, 0.0, 0.0)) * vnoise(cp * 9.0 - vec3(uTime * 0.007, 0.0, 0.0));
  float band = smoothstep(0.02, 0.5, d.y);
  col = mix(col, mix(uHorizon, uSunColor, 0.35), cirrus * band * 0.55 * uCloudCover);

  gl_FragColor = vec4(col, 1.0);
}`;

/* ------------------------------------------------------------------ */
/*  Ocean shader                                                       */
/* ------------------------------------------------------------------ */
const WATER_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const WATER_FRAG = /* glsl */ `
precision highp float;
varying vec3 vWorld;
uniform float uTime, uRegion, uFogDensity;
uniform vec3 uCam, uSunDir, uSunColor, uDeep, uShallow, uZenith, uHorizon, uFogColor;
uniform sampler2D uMask;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i), b = hash12(i + vec2(1,0));
  float c = hash12(i + vec2(0,1)), d = hash12(i + vec2(1,1));
  return mix(mix(a,b,f.x), mix(c,d,f.x), f.y);
}

void main() {
  vec2 p = vWorld.xz;
  vec3 V = normalize(uCam - vWorld);
  float dist = length(uCam - vWorld);

  // ---- procedural wave normals (sum of travelling ripples) ----
  float det = 1.0 / (1.0 + dist * 0.00035);
  vec3 n = vec3(0.0, 1.0, 0.0);
  n.x += 0.055 * cos(dot(p, vec2(0.82, 0.57)) * 0.00075 + uTime * 0.55);
  n.z += 0.055 * cos(dot(p, vec2(-0.35, 0.94)) * 0.00092 + uTime * 0.43);
  n.x += 0.030 * det * cos(dot(p, vec2(0.30, -0.95)) * 0.0037 + uTime * 1.35);
  n.z += 0.030 * det * cos(dot(p, vec2(0.96, 0.28)) * 0.0049 + uTime * 1.15);
  n.x += 0.020 * det * cos(dot(p, vec2(-0.9, -0.44)) * 0.012 + uTime * 2.2);
  n.z += 0.020 * det * cos(dot(p, vec2(0.62, -0.78)) * 0.015 + uTime * 2.6);
  float chop = vnoise(p * 0.0022 + vec2(uTime * 0.06, uTime * 0.04)) - 0.5;
  n.x += chop * 0.09 * det;
  n.z += (vnoise(p * 0.0019 - vec2(uTime * 0.05, uTime * 0.03)) - 0.5) * 0.09 * det;
  n = normalize(n);

  // ---- shore mask ----
  vec2 uv = (p + uRegion * 0.5) / uRegion;
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  float m = texture2D(uMask, clamp(uv, 0.001, 0.999)).r * inside;
  float shallowF = smoothstep(0.30, 0.56, m);

  // ---- base colour ----
  vec3 base = mix(uDeep, uShallow, shallowF);
  base *= 0.85 + 0.35 * vnoise(p * 0.0009 + uTime * 0.01);

  // ---- reflection ----
  float fres = pow(1.0 - max(dot(V, n), 0.0), 4.0);
  vec3 sky = mix(uHorizon, uZenith, clamp(reflect(-V, n).y * 2.2, 0.0, 1.0));
  vec3 col = mix(base, sky, clamp(fres * 1.5, 0.0, 0.88));

  // ---- sun glitter ----
  vec3 H = normalize(uSunDir + V);
  float ndh = max(dot(n, H), 0.0);
  col += uSunColor * (pow(ndh, 260.0) * 3.2 + pow(ndh, 22.0) * 0.16);

  // ---- foam along the shore ----
  float band = 1.0 - smoothstep(0.0, 0.055, abs(m - 0.5));
  float fn = vnoise(p * 0.0075 + vec2(uTime * 0.32, -uTime * 0.2));
  float foam = band * smoothstep(0.35, 0.85, fn * (0.6 + 0.6 * band));
  foam += band * 0.25 * smoothstep(0.55, 0.95, vnoise(p * 0.02 - uTime * 0.5));
  col = mix(col, vec3(0.94, 0.97, 1.0) * (0.55 + 0.45 * max(uSunDir.y, 0.0)), clamp(foam, 0.0, 0.85));

  // ---- aerial perspective ----
  float f = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
  col = mix(col, uFogColor, clamp(f, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);
}`;

/* ------------------------------------------------------------------ */
/*  World                                                              */
/* ------------------------------------------------------------------ */
export class World {
  constructor(scene, loc, proj) {
    this.scene = scene;
    this.loc = loc;
    this.proj = proj;
    this.R = loc.region;
    this.N = 768;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.time = 0;
    this.clouds = [];
    this.disposables = [];
  }

  async build(onProgress = () => {}) {
    const { R, N } = this;
    const proj = this.proj;
    const loc = this.loc;

    onProgress(0.05, 'Loading satellite coastline data…');
    const polys = await loadLandPolygons();
    await new Promise((r) => setTimeout(r, 20));

    onProgress(0.22, 'Rasterising coastlines from orbit…');
    const maskSize = 2048;
    this.maskCanvas = rasterizeMask(polys, proj, R, maskSize);
    const blurCanvas = blurredCopy(this.maskCanvas, 1024, 7);
    await new Promise((r) => setTimeout(r, 16));

    onProgress(0.34, 'Sculpting terrain…');
    const maskImg = this.maskCanvas.getContext('2d').getImageData(0, 0, maskSize, maskSize).data;
    const blurImg = blurCanvas.getContext('2d').getImageData(0, 0, 1024, 1024).data;

    const sampleMask = (x, z) => {
      const u = clamp((x + R / 2) / R, 0, 0.999999) * maskSize;
      const v = clamp((z + R / 2) / R, 0, 0.999999) * maskSize;
      const ix = u | 0, iz = v | 0;
      return maskImg[(iz * maskSize + ix) * 4] / 255;
    };
    const sampleBlur = (x, z) => {
      const u = clamp((x + R / 2) / R, 0, 0.999999) * 1024;
      const v = clamp((z + R / 2) / R, 0, 0.999999) * 1024;
      const fx = u % 1, fz = v % 1;
      const ix = u | 0, iz = v | 0;
      const i0 = (iz * 1024 + ix) * 4;
      const i1 = (iz * 1024 + Math.min(1023, ix + 1)) * 4;
      const i2 = (Math.min(1023, iz + 1) * 1024 + ix) * 4;
      const i3 = (Math.min(1023, iz + 1) * 1024 + Math.min(1023, ix + 1)) * 4;
      const a = blurImg[i0] * (1 - fx) + blurImg[i1] * fx;
      const b = blurImg[i2] * (1 - fx) + blurImg[i3] * fx;
      return (a * (1 - fz) + b * fz) / 255;
    };

    // Local-space modifiers (mountains, mesas, city flats, airfield plateau)
    const mods = (loc.modifiers || []).map((m) => {
      const p = proj.toLocal(m.lat, m.lon);
      return { ...m, px: p.x, pz: p.z };
    });
    // The runway needs a graded, flat airfield pad carved out of the terrain.
    if (loc.airport) {
      const ap = proj.toLocal(loc.airport.lat, loc.airport.lon);
      mods.unshift({
        type: 'airfield',
        px: ap.x, pz: ap.z,
        radius: 3400 + loc.airport.length * 0.6,
        level: loc.airport.elev,
      });
    }

    const seed = [...loc.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) | 0;
    const n2 = createNoise2D(mulberry32(seed));
    const fbm = (x, z, oct, lac = 2.05, gain = 0.5) => {
      let s = 0, a = 1, f = 1, norm = 0;
      for (let i = 0; i < oct; i++) {
        s += n2(x * f, z * f) * a;
        norm += a; a *= gain; f *= lac;
      }
      return s / norm;
    };

    const amp = loc.mountainAmp ?? 0.55;
    const half = R / 2;

    const G = N + 1;
    const heights = new Float32Array(G * G);

    for (let iz = 0; iz < G; iz++) {
      const z = -half + (iz / N) * R;
      for (let ix = 0; ix < G; ix++) {
        const x = -half + (ix / N) * R;
        const b = sampleBlur(x, z);
        const landness = smoothstep(0.44, 0.56, b);

        // sea floor: gentle shelf, then a drop
        let h = -8 - 55 * Math.pow(clamp(1 - b, 0, 1), 1.4);

        if (landness > 0.0005) {
          const inland = smoothstep(0.5, 0.9, b);
          const hills = fbm(x / 9500, z / 9500, 4);
          const detail = fbm(x / 2400, z / 2400, 3);
          const ridgeN = fbm(x / 19000, z / 19000, 3);
          const ridge = 1 - Math.abs(ridgeN) * 2;
          let hh = 5 + inland * inland * (65 + 120 * hills) + inland * 32 * detail;
          hh += inland * inland * inland * Math.max(0, ridge) * 430 * amp;
          hh += 3 * detail;
          h = lerp(h, Math.max(hh, 1.2), landness);
        }

        // modifiers
        for (let k = 0; k < mods.length; k++) {
          const m = mods[k];
          const dx = x - m.px, dz = z - m.pz;
          const d = Math.sqrt(dx * dx + dz * dz);
          if (d > m.radius) continue;
          const t = d / m.radius;
          if (m.type === 'airfield') {
            // flat pad inside 72% of the radius, smooth grading outward
            const w = smoothstep(1.0, 0.72, t);
            h = lerp(h, m.level, w);
            continue;
          }
          const onLand = smoothstep(0.35, 0.62, b);
          if (onLand <= 0.001) continue;
          if (m.type === 'bump') {
            const w = Math.pow(1 - t, 1.35) * onLand;
            h = Math.max(h, m.h * w + (m.h > 60 ? -20 * (1 - w) : 0));
          } else if (m.type === 'plateau') {
            const w = smoothstep(1.0, 0.78, t) * onLand;
            const top = m.h * (0.92 + 0.08 * fbm(x / 1800, z / 1800, 2));
            h = lerp(h, Math.max(h, top), w);
          } else if (m.type === 'flatten') {
            const w = smoothstep(1.0, 0.45, t) * onLand * 0.9;
            h = lerp(h, m.level, w);
          }
        }

        // fade to open ocean at the region border so the seam is invisible
        const edge = Math.min(smoothstep(half, half - 14000, Math.abs(x)), smoothstep(half, half - 14000, Math.abs(z)));
        if (edge < 1) h = h * edge - 30 * (1 - edge);

        heights[iz * G + ix] = h;
      }
      if (iz % 96 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    this.heights = heights;
    this.G = G;
    if (loc.airport) {
      const ap = proj.toLocal(loc.airport.lat, loc.airport.lon);
      const padRadius = 3400 + loc.airport.length * 0.6;
      this.airfield = { x: ap.x, z: ap.z, padRadius, level: loc.airport.elev };
    }

    onProgress(0.6, 'Building mesh…');
    await this.buildTerrain();
    onProgress(0.78, 'Painting ocean & sky…');
    this.buildWater(blurCanvas);
    this.buildSky();
    this.buildClouds(seed);
    this.airport = new Airport(this).build(loc);
    onProgress(0.9, 'Lighting the world…');
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.position.set(0.4, 1, 0.3);
    this.group.add(this.sun);
    this.group.add(this.sun.target);
    this.ambient = new THREE.HemisphereLight(0xbbddff, 0x14202c, 0.6);
    this.group.add(this.ambient);
    this.fog = new THREE.FogExp2(0xbcd7ea, 0.0000105);
    this.scene.fog = this.fog;
    return this;
  }

  /* ---------------------------------------------------------------- */
  buildTerrain() {
    const { N, R, G, heights } = this;
    const half = R / 2;
    const count = G * G;
    const pos = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    const colors = new Float32Array(count * 3);

    for (let iz = 0; iz < G; iz++) {
      const z = -half + (iz / N) * R;
      for (let ix = 0; ix < G; ix++) {
        const x = -half + (ix / N) * R;
        const i = iz * G + ix;
        pos[i * 3] = x;
        pos[i * 3 + 1] = heights[i];
        pos[i * 3 + 2] = z;
        uv[i * 2] = ix / N;
        uv[i * 2 + 1] = iz / N;
      }
    }

    const indices = new Uint32Array(N * N * 6);
    let p = 0;
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const a = iz * G + ix, b = a + 1, c = a + G, d = c + 1;
        indices[p++] = a; indices[p++] = c; indices[p++] = b;
        indices[p++] = b; indices[p++] = c; indices[p++] = d;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeVertexNormals();

    const normals = geo.attributes.normal.array;
    const cSand = new THREE.Color(0xd9c9a3);
    const cGrass = new THREE.Color(0x6f8a45);
    const cForest = new THREE.Color(0x38552f);
    const cRock = new THREE.Color(0x6e6659);
    const cSnow = new THREE.Color(0xf2f6fb);
    const cSeabed = new THREE.Color(0x1d3a44);
    const cAirfieldGrass = new THREE.Color(0x5f7a3c);
    const cApron = new THREE.Color(0x8b8983);
    const tmp = new THREE.Color();
    const n2 = createNoise2D(mulberry32(1234567));
    const af = this.airfield;
    const airfieldWeight = (x, z) => {
      if (!af) return 0;
      const d = Math.hypot(x - af.x, z - af.z);
      return smoothstep(af.padRadius, af.padRadius * 0.66, d);
    };

    for (let i = 0; i < count; i++) {
      const h = heights[i];
      const ny = normals[i * 3 + 1];
      const slope = 1 - clamp(ny, 0, 1);
      const x = pos[i * 3], z = pos[i * 3 + 2];
      const v = n2(x / 3200, z / 3200) * 0.5 + 0.5;

      if (h < 1.5) {
        tmp.copy(cSeabed);
      } else if (airfieldWeight(x, z) > 0.35) {
        // graded airfield: mown grass blending toward apron concrete
        const w = airfieldWeight(x, z);
        tmp.copy(cAirfieldGrass).lerp(cApron, smoothstep(0.55, 0.95, w));
        tmp.multiplyScalar(0.92 + 0.16 * v);
      } else if (h < 12) {
        tmp.copy(cSand).lerp(cGrass, smoothstep(2, 12, h) * 0.6);
      } else {
        tmp.copy(cGrass).lerp(cForest, smoothstep(0.35, 0.7, v));
        tmp.lerp(cRock, smoothstep(0.22, 0.62, slope));
        tmp.lerp(cSnow, smoothstep(1250, 1750, h + v * 220));
      }
      const shade = 0.9 + 0.2 * v;
      colors[i * 3] = tmp.r * shade;
      colors[i * 3 + 1] = tmp.g * shade;
      colors[i * 3 + 2] = tmp.b * shade;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const detail = detailTexture();
    detail.repeat.set(96, 96);
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.93,
      metalness: 0.0,
      map: detail,
      bumpMap: detail,
      bumpScale: 14,
      dithering: true,
    });
    this.disposables.push(detail);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.name = 'terrain';
    this.group.add(mesh);
    this.terrain = mesh;
    this.geo = geo;
  }

  buildWater(blurCanvas) {
    const tex = new THREE.CanvasTexture(blurCanvas);
    tex.flipY = false;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;

    this.waterUniforms = {
      uTime: { value: 0 },
      uRegion: { value: this.R },
      uFogDensity: { value: 0.0000105 },
      uCam: { value: new THREE.Vector3() },
      uSunDir: { value: new THREE.Vector3(0.3, 0.6, 0.2) },
      uSunColor: { value: new THREE.Color(0xfff3dd) },
      uDeep: { value: new THREE.Color(0x0a2a55) },
      uShallow: { value: new THREE.Color(0x1e7f96) },
      uZenith: { value: new THREE.Color(0x2a6bcc) },
      uHorizon: { value: new THREE.Color(0xbdd8ee) },
      uFogColor: { value: new THREE.Color(0xb7d2e7) },
      uMask: { value: tex },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.waterUniforms,
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
    });
    const geo = new THREE.PlaneGeometry(230000, 230000, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const water = new THREE.Mesh(geo, mat);
    water.position.y = 0;
    water.frustumCulled = false;
    water.renderOrder = 1;
    water.name = 'ocean';
    this.group.add(water);
    this.water = water;
    this.maskTex = tex;
  }

  buildSky() {
    this.skyUniforms = {
      uZenith: { value: new THREE.Color(0x2a6bcc) },
      uHorizon: { value: new THREE.Color(0xbdd8ee) },
      uSunColor: { value: new THREE.Color(0xfff3dd) },
      uSunDir: { value: new THREE.Vector3(0.2, 0.8, 0.1) },
      uMoonDir: { value: new THREE.Vector3(-0.2, -0.3, 0.9) },
      uTime: { value: 0 },
      uNight: { value: 0 },
      uCloudCover: { value: 0.55 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(200000, 40, 24), mat);
    sky.frustumCulled = false;
    sky.renderOrder = -1000;
    this.group.add(sky);
    this.sky = sky;
  }

  buildClouds(seed) {
    const rnd = mulberry32(seed ^ 0x9e3779b9);
    const texes = [cloudTexture(seed + 11), cloudTexture(seed + 29), cloudTexture(seed + 47)];
    const R = this.R;
    const clusters = 26;
    for (let c = 0; c < clusters; c++) {
      const ang = rnd() * Math.PI * 2;
      const rad = Math.sqrt(rnd()) * R * 0.62;
      const cx = Math.cos(ang) * rad;
      const cz = Math.sin(ang) * rad;
      const cy = 1250 + rnd() * 2100;
      const puffs = 5 + Math.floor(rnd() * 6);
      const baseSize = 3500 + rnd() * 6500;
      for (let p = 0; p < puffs; p++) {
        const mat = new THREE.SpriteMaterial({
          map: texes[(c + p) % 3],
          transparent: true,
          depthWrite: false,
          opacity: 0.28 + rnd() * 0.34,
          color: 0xffffff,
          fog: false,
        });
        const s = new THREE.Sprite(mat);
        const spread = baseSize * 0.75;
        s.position.set(
          cx + (rnd() - 0.5) * spread,
          cy + (rnd() - 0.5) * baseSize * 0.28,
          cz + (rnd() - 0.5) * spread * 1.4
        );
        const sz = baseSize * (0.55 + rnd() * 0.8);
        s.scale.set(sz, sz * 0.52, 1);
        s.renderOrder = 5;
        s.userData.baseOpacity = mat.opacity;
        s.userData.drift = 4 + rnd() * 9;
        s.userData.phase = rnd() * 100;
        this.group.add(s);
        this.clouds.push(s);
      }
    }
  }

  /* ---------------------------------------------------------------- */
  updateSun(date, mode) {
    if (!this.skyUniforms) return { elevation: 20, azimuth: 180, night: 0 };
    const loc = this.loc;
    let el, az;
    if (mode === 'live') {
      const p = sunPosition(date, loc.lat, loc.lon);
      el = p.elevation; az = p.azimuth;
    } else {
      const real = sunPosition(date, loc.lat, loc.lon);
      if (mode === 'golden') { el = 5.5; az = real.azimuth; }
      else if (mode === 'noon') { el = Math.max(45, 88 - Math.abs(loc.lat)); az = 180; }
      else { el = -22; az = 25; }
    }
    const dir = sunDirection(el, az);
    const pal = paletteFor(el);
    const night = smoothstep(4, -10, el);

    this.skyUniforms.uZenith.value.copy(pal.zen);
    this.skyUniforms.uHorizon.value.copy(pal.hor);
    this.skyUniforms.uSunColor.value.copy(pal.sun);
    this.skyUniforms.uSunDir.value.copy(dir);
    this.skyUniforms.uNight.value = night;
    this.skyUniforms.uMoonDir.value.copy(dir).multiplyScalar(-0.85);
    this.skyUniforms.uMoonDir.value.y = Math.max(0.22, el > 0 ? 0.5 : 0.35);

    this.sun.position.copy(dir).multiplyScalar(50000);
    this.sun.color.copy(pal.light);
    this.sun.intensity = pal.li;
    this.ambient.color.copy(pal.amb);
    this.ambient.intensity = pal.ai;
    this.ambient.groundColor.setHex(0x1b2a33);

    this.fog.color.copy(pal.fog);
    this.fog.density = 0.0000105;
    this.scene.background = pal.fog.clone();

    const wu = this.waterUniforms;
    wu.uSunDir.value.copy(dir);
    wu.uSunColor.value.copy(pal.sun);
    wu.uDeep.value.copy(pal.water);
    wu.uShallow.value.copy(pal.shallow);
    wu.uZenith.value.copy(pal.zen);
    wu.uHorizon.value.copy(pal.hor);
    wu.uFogColor.value.copy(pal.fog);

    // clouds catch the sunlight
    this._cloudTint = (this._cloudTint || new THREE.Color()).copy(pal.light).lerp(WHITE, 0.25);
    for (const s of this.clouds) {
      s.material.color.copy(this._cloudTint);
      s.material.opacity = s.userData.baseOpacity * (1 - night * 0.45);
    }

    this.sunInfo = { elevation: el, azimuth: az, night };
    return this.sunInfo;
  }

  update(dt, camera) {
    if (!this.skyUniforms) return;
    this.time += dt;
    if (this.airport) this.airport.update(dt, this.time);
    this.skyUniforms.uTime.value = this.time;
    this.waterUniforms.uTime.value = this.time;
    this.waterUniforms.uCam.value.copy(camera.position);
    this.sky.position.copy(camera.position);
    this.sky.scale.setScalar(1);
    for (const s of this.clouds) {
      s.position.x += s.userData.drift * dt;
      if (s.position.x > this.R * 0.65) s.position.x -= this.R * 1.3;
      s.material.rotation = Math.sin(this.time * 0.02 + s.userData.phase) * 0.1;
    }
  }

  /* Bilinear height sample in world metres. */
  heightAt(x, z) {
    if (!this.heights) return 0;
    const { R, N, G, heights } = this;
    const gx = clamp((x + R / 2) / R, 0, 1) * N;
    const gz = clamp((z + R / 2) / R, 0, 1) * N;
    const ix = Math.min(N - 1, gx | 0);
    const iz = Math.min(N - 1, gz | 0);
    const fx = gx - ix, fz = gz - iz;
    const i0 = iz * G + ix;
    const h00 = heights[i0], h10 = heights[i0 + 1];
    const h01 = heights[i0 + G], h11 = heights[i0 + G + 1];
    return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
  }

  landnessAt(x, z) {
    const m = this.maskCanvas;
    const s = m.width;
    const u = clamp((x + this.R / 2) / this.R, 0, 0.9999) * s;
    const v = clamp((z + this.R / 2) / this.R, 0, 0.9999) * s;
    const d = m.getContext('2d').getImageData(u | 0, v | 0, 1, 1).data;
    return d[0] / 255;
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (m.map) m.map.dispose();
          m.dispose();
        }
      }
    });
    if (this.scene.fog) this.scene.fog = null;
  }
}
