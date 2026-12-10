// Landmark geometry, placed at real coordinates inside each region.
import * as THREE from 'three';

const D2R = Math.PI / 180;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Building facade texture: window grid with randomly lit cells. */
let facadeTex = null;
function getFacadeTexture() {
  if (facadeTex) return facadeTex;
  const w = 128, h = 256;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#8d9aa8';
  ctx.fillRect(0, 0, w, h);
  const rnd = mulberry32(99);
  const cols = 10, rows = 26;
  const cw = w / cols, ch = h / rows;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const v = 0.55 + rnd() * 0.4;
      ctx.fillStyle = `rgb(${(140 * v) | 0},${(160 * v) | 0},${(175 * v) | 0})`;
      ctx.fillRect(x * cw + 2, y * ch + 2, cw - 4, ch - 4);
      if (rnd() > 0.72) {
        ctx.fillStyle = `rgba(255,225,170,${0.35 + rnd() * 0.5})`;
        ctx.fillRect(x * cw + 2, y * ch + 2, cw - 4, ch - 4);
      }
    }
  }
  facadeTex = new THREE.CanvasTexture(c);
  facadeTex.wrapS = facadeTex.wrapT = THREE.RepeatWrapping;
  facadeTex.colorSpace = THREE.SRGBColorSpace;
  facadeTex.anisotropy = 4;
  return facadeTex;
}

let winTex = null;
function getWindowEmissive() {
  if (winTex) return winTex;
  const w = 64, h = 128;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  const rnd = mulberry32(1234);
  for (let y = 0; y < 24; y++) {
    for (let x = 0; x < 8; x++) {
      if (rnd() > 0.55) {
        ctx.fillStyle = `rgba(255,205,140,${0.5 + rnd() * 0.5})`;
        ctx.fillRect(x * 8 + 2, y * 5.3 + 1, 4, 3);
      }
    }
  }
  winTex = new THREE.CanvasTexture(c);
  winTex.wrapS = winTex.wrapT = THREE.RepeatWrapping;
  return winTex;
}

const MAT = {
  steel: new THREE.MeshStandardMaterial({ color: 0xb8452e, roughness: 0.55, metalness: 0.55 }), // Golden Gate "International Orange"
  steelGray: new THREE.MeshStandardMaterial({ color: 0x9aa4ad, roughness: 0.5, metalness: 0.7 }),
  cable: new THREE.MeshStandardMaterial({ color: 0x8a2f1e, roughness: 0.6, metalness: 0.4 }),
  road: new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.9 }),
  white: new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 0.35, metalness: 0.1 }),
  stone: new THREE.MeshStandardMaterial({ color: 0xbfb39b, roughness: 0.92 }),
  stoneDark: new THREE.MeshStandardMaterial({ color: 0x8a8272, roughness: 0.95 }),
  copper: new THREE.MeshStandardMaterial({ color: 0x6a8f74, roughness: 0.8 }),
  gold: new THREE.MeshStandardMaterial({ color: 0xffd98a, roughness: 0.3, metalness: 0.85 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x8fb6cf, roughness: 0.12, metalness: 0.9 }),
  concrete: new THREE.MeshStandardMaterial({ color: 0xa8a49c, roughness: 0.9 }),
};

export class Landmarks {
  constructor(world) {
    this.world = world;
    this.group = new THREE.Group();
    this.group.name = 'landmarks';
    world.group.add(this.group);
    this.materials = [];
    this.landmarkLights = [];
  }

  build(loc) {
    const proj = this.world.proj;
    this.proj = proj;
    const toL = (o) => proj.toLocal(o.lat, o.lon);
    for (const lm of loc.landmarks || []) {
      const g = new THREE.Group();
      g.name = lm.name || lm.type;
      try {
        switch (lm.type) {
          case 'bridgeGG': this.bridgeGG(g, lm, toL); break;
          case 'bridgeCable': this.bridgeCable(g, lm, toL); break;
          case 'bridgeArch': this.bridgeArch(g, lm, toL); break;
          case 'skyline': this.skyline(g, lm, toL); break;
          case 'tower': this.tower(g, lm, toL); break;
          case 'opera': this.opera(g, lm, toL); break;
          case 'crossStatue': this.crossStatue(g, lm, toL); break;
          case 'monumentLiberty': this.liberty(g, lm, toL); break;
          case 'island': this.island(g, lm, toL); break;
          case 'lighthouse': this.lighthouse(g, lm, toL); break;
          default: break;
        }
      } catch (e) {
        console.warn('landmark failed', lm.type, e);
      }
      if (g.children.length) this.group.add(g);
    }
    return this;
  }

  ground(x, z) {
    return this.world.heightAt(x, z);
  }

  /**
   * Anchors for slender structures must not float: if the exact spot reads as
   * water (coastline generalisation in the 1:10m data), nudge toward the nearest
   * land within a few hundred metres.
   */
  anchor(x, z, minH = 2) {
    let h = this.ground(x, z);
    if (h >= minH) return { x, z, y: h };
    for (const r of [120, 260, 420, 650, 950, 1400]) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        const ph = this.ground(px, pz);
        if (ph >= minH) return { x: px, z: pz, y: ph };
      }
    }
    return { x, z, y: Math.max(h, 1) };
  }

  /* ---- Golden Gate: art-deco suspension bridge ---- */
  bridgeGG(g, lm, toL) {
    const rawA = toL(lm.a), rawB = toL(lm.b);
    const anA = this.anchor(rawA.x, rawA.z, 3), anB = this.anchor(rawB.x, rawB.z, 3);
    const a = { x: rawA.x + (anA.x - rawA.x) * 0.55, z: rawA.z + (anA.z - rawA.z) * 0.55 };
    const b = { x: rawB.x + (anB.x - rawB.x) * 0.55, z: rawB.z + (anB.z - rawB.z) * 0.55 };
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const ang = Math.atan2(b.x - a.x, b.z - a.z);
    g.position.set((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
    g.rotation.y = ang;

    const deckW = 27;
    const deckH = lm.deckH, towerH = lm.towerH;
    const halfLen = len / 2;
    const towerZ = halfLen * 0.72;
    const cableH = towerH - 18;

    // deck
    const deck = new THREE.Mesh(new THREE.BoxGeometry(deckW, 3.2, len), MAT.road);
    deck.position.y = deckH;
    deck.castShadow = deck.receiveShadow = false;
    g.add(deck);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(deckW + 1.2, 1.4, len), MAT.steel);
    rail.position.y = deckH + 2.1;
    g.add(rail);

    // towers
    for (const tz of [-towerZ, towerZ]) {
      for (const sx of [-1, 1]) {
        const legGeo = new THREE.BoxGeometry(6.5, towerH, 9);
        const leg = new THREE.Mesh(legGeo, MAT.steel);
        leg.position.set(sx * (deckW / 2 - 2), towerH / 2 - 20, tz);
        g.add(leg);
      }
      // cross braces
      for (const yy of [0.42, 0.72, 0.97]) {
        const brace = new THREE.Mesh(new THREE.BoxGeometry(deckW + 2, 4.5, 4), MAT.steel);
        brace.position.set(0, towerH * yy - 20, tz);
        g.add(brace);
      }
      // cap
      const cap = new THREE.Mesh(new THREE.BoxGeometry(deckW + 2, 5, 10), MAT.steel);
      cap.position.set(0, towerH - 20, tz);
      g.add(cap);
      // concrete pier carrying the tower into the strait
      const py = this.ground(g.position.x - Math.sin(g.rotation.y) * tz, g.position.z - Math.cos(g.rotation.y) * tz);
      const pierTop = 4;
      const pierBot = Math.min(py, -4) - 6;
      const pier = new THREE.Mesh(new THREE.BoxGeometry(deckW + 6, pierTop - pierBot, 18), MAT.concrete);
      pier.position.set(0, (pierTop + pierBot) / 2, tz);
      g.add(pier);
    }

    // draw cables as slightly curving tubes per span using CatmullRom
    for (const sx of [-1, 1]) {
      const x = sx * (deckW / 2 - 2);
      const mainPts = [];
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        mainPts.push(new THREE.Vector3(x, deckH + 4 + (cableH - deckH - 4) * Math.pow(Math.abs(2 * t - 1), 1.4), -towerZ + t * towerZ * 2));
      }
      g.add(this.tube(mainPts, 1.5, MAT.cable));
      for (const [z0, z1] of [[-towerZ, -halfLen], [towerZ, halfLen]]) {
        const pts = [];
        for (let i = 0; i <= 20; i++) {
          const t = i / 20;
          pts.push(new THREE.Vector3(x, cableH + (deckH - 2 - cableH) * Math.pow(t, 1.3), z0 + (z1 - z0) * t));
        }
        g.add(this.tube(pts, 1.5, MAT.cable));
      }
      // suspenders
      const suspGeo = new THREE.CylinderGeometry(0.32, 0.32, 1, 4, 1, true);
      const suspMat = MAT.cable;
      const inst = new THREE.InstancedMesh(suspGeo, suspMat, 120);
      let n = 0;
      const m4 = new THREE.Matrix4();
      for (let i = 1; i < 60; i++) {
        const t = i / 60;
        const z = -towerZ + t * towerZ * 2;
        const cy = deckH + 4 + (cableH - deckH - 4) * Math.pow(Math.abs(2 * t - 1), 1.4);
        const hgt = cy - deckH;
        if (hgt <= 0) continue;
        m4.makeScale(1, hgt, 1);
        m4.setPosition(x, deckH + hgt / 2, z);
        inst.setMatrixAt(n++, m4);
      }
      inst.count = n;
      inst.instanceMatrix.needsUpdate = true;
      g.add(inst);
    }
    // fenders under deck
    for (const sx of [-1, 1]) {
      const fender = new THREE.Mesh(new THREE.BoxGeometry(2.4, 6, len), MAT.steel);
      fender.position.set(sx * (deckW / 2), deckH - 4.5, 0);
      g.add(fender);
    }
  }

  tube(points, radius, mat) {
    const curve = new THREE.CatmullRomCurve3(points);
    const geo = new THREE.TubeGeometry(curve, Math.max(12, points.length), radius, 5, false);
    return new THREE.Mesh(geo, mat);
  }

  /* ---- Brooklyn Bridge: cable-stayed stone towers ---- */
  bridgeCable(g, lm, toL) {
    const a = toL(lm.a), b = toL(lm.b);
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const ang = Math.atan2(b.x - a.x, b.z - a.z);
    g.position.set((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
    g.rotation.y = ang;
    const deckH = lm.deckH, towerH = lm.towerH, halfLen = len / 2;
    const deckW = 26;

    const deck = new THREE.Mesh(new THREE.BoxGeometry(deckW, 3, len), MAT.road);
    deck.position.y = deckH;
    g.add(deck);

    for (const tz of [-halfLen * 0.42, halfLen * 0.42]) {
      for (const sx of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(7, towerH, 11), MAT.stone);
        leg.position.set(sx * (deckW / 2 - 1), towerH / 2 - 6, tz);
        g.add(leg);
      }
      const arch = new THREE.Mesh(new THREE.TorusGeometry(deckW * 0.32, 2.2, 6, 18, Math.PI), MAT.stone);
      arch.position.set(0, towerH * 0.62 - 6, tz);
      g.add(arch);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(deckW + 2, 4, 12), MAT.stone);
      cap.position.set(0, towerH - 6, tz);
      g.add(cap);
    }
    const cableH = towerH - 8;
    for (const sx of [-1, 1]) {
      const x = sx * (deckW / 2 - 1);
      const pts = [];
      for (let i = 0; i <= 48; i++) {
        const t = i / 48;
        const z = -halfLen + t * len;
        const u = Math.abs((z) / (halfLen * 0.42));
        const y = u <= 1
          ? deckH + 3 + (cableH - deckH - 3) * Math.pow(Math.abs(u), 1.3)
          : deckH + 3 + (cableH - deckH - 3) * Math.pow(Math.abs((2 - u)), 1.3) * 0.15;
        pts.push(new THREE.Vector3(x, y, z));
      }
      g.add(this.tube(pts, 1.1, MAT.steelGray));
    }
  }

  /* ---- Sydney Harbour Bridge: steel arch ---- */
  bridgeArch(g, lm, toL) {
    const a = toL(lm.a), b = toL(lm.b);
    const len = Math.hypot(b.x - a.x, b.z - a.z) * 1.0;
    // bridge is ~503 m long between pylons in reality; use real span but ensure visible
    const span = Math.max(len * 1.0, 400);
    const ang = Math.atan2(b.x - a.x, b.z - a.z);
    g.position.set((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
    g.rotation.y = ang;
    const deckH = lm.deckH, archH = lm.archH;
    const deckW = 49;

    const deck = new THREE.Mesh(new THREE.BoxGeometry(deckW, 4, span * 1.35), MAT.road);
    deck.position.y = deckH;
    g.add(deck);
    // deck support edge
    for (const sx of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(3, 12, span * 1.35), MAT.steelGray);
      side.position.set(sx * deckW / 2, deckH - 6, 0);
      g.add(side);
    }

    // arch: two parabolic ribs
    for (const sx of [-1, 1]) {
      const pts = [];
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        const z = -span / 2 + t * span;
        const y = deckH + (archH - deckH) * Math.sin(Math.PI * t) * 1.0;
        pts.push(new THREE.Vector3(sx * deckW / 2 * 0.94, y, z));
      }
      g.add(this.tube(pts, 3.4, MAT.steelGray));
      // vertical hangers
      for (let i = 1; i < 26; i++) {
        const t = i / 26;
        const z = -span / 2 + t * span;
        const y = deckH + (archH - deckH) * Math.sin(Math.PI * t);
        if (y - deckH < 3) continue;
        const hg = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, y - deckH, 4), MAT.steelGray);
        hg.position.set(sx * deckW / 2 * 0.94, (y + deckH) / 2, z);
        g.add(hg);
      }
    }
    // cross bracing
    for (let i = 1; i < 12; i++) {
      const t = i / 12;
      const z = -span / 2 + t * span;
      const y = deckH + (archH - deckH) * Math.sin(Math.PI * t);
      const br = new THREE.Mesh(new THREE.BoxGeometry(deckW * 0.98, 1.6, 1.6), MAT.steelGray);
      br.position.set(0, y, z);
      g.add(br);
    }
    // pylons
    for (const tz of [-span * 0.66, span * 0.66]) {
      for (const sx of [-1, 1]) {
        const py = new THREE.Mesh(new THREE.BoxGeometry(9, 89, 14), MAT.stone);
        py.position.set(sx * (deckW / 2 + 6), 44, tz);
        g.add(py);
      }
    }
  }

  /* ---- Generic CBD skyline ---- */
  skyline(g, lm, toL) {
    const rnd = mulberry32(lm.seed || 42);
    const tex = getFacadeTexture();
    const emis = getWindowEmissive();
    const mat = new THREE.MeshStandardMaterial({
      map: tex, emissiveMap: emis, emissive: 0xffffff, emissiveIntensity: 0.0,
      roughness: 0.55, metalness: 0.55, color: 0xffffff,
    });
    this.materials.push(mat);
    lm._mat = mat;

    const boxes = [];
    for (const c of lm.centers) {
      const cp = toL({ lat: c.lat, lon: c.lon });
      const count = c.count || 60;
      for (let i = 0; i < count; i++) {
        const ang = rnd() * Math.PI * 2;
        const r = Math.sqrt(rnd()) * c.radius;
        const x = cp.x + Math.cos(ang) * r;
        const z = cp.z + Math.sin(ang) * r;
        const centerBias = 1 - Math.min(1, r / c.radius);
        const h = c.maxH * (0.18 + Math.pow(rnd(), 1.7) * 0.82) * (0.55 + centerBias * 0.6);
        const w = 16 + rnd() * 30;
        const d = 16 + rnd() * 30;
        const gy = this.ground(x, z);
        if (gy < 2) continue;
        boxes.push({ x, z, h, w, d, y: gy + h / 2, rot: rnd() * 0.3 });
      }
    }
    // a few signature tapered towers
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    const inst = new THREE.InstancedMesh(geo, mat, boxes.length);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const posv = new THREE.Vector3();
    const roofs = [];
    boxes.forEach((b, i) => {
      posv.set(b.x, b.y - b.h / 2, b.z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.rot);
      scl.set(b.w, b.h, b.d);
      m4.compose(posv, q, scl);
      inst.setMatrixAt(i, m4);
      if (b.h > 90 && rnd() > 0.55) roofs.push(b);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.name = 'skyline';
    inst.frustumCulled = false;
    g.add(inst);

    // rooftop lights
    const lightGeo = new THREE.SphereGeometry(1.7, 5, 4);
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xff5544 });
    const lights = new THREE.InstancedMesh(lightGeo, lightMat, Math.max(1, roofs.length));
    roofs.forEach((b, i) => {
      m4.makeTranslation(b.x, b.y + b.h / 2 + 2, b.z);
      lights.setMatrixAt(i, m4);
    });
    lights.count = roofs.length;
    lights.instanceMatrix.needsUpdate = true;
    g.add(lights);
  }

  tower(g, lm, toL) {
    const p = toL(lm);
    const y = this.ground(p.x, p.z);
    const h = lm.h, w = lm.w || 50;
    const mat = new THREE.MeshStandardMaterial({ color: lm.color || 0xa8b4c0, roughness: 0.3, metalness: 0.7 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 0.85), mat);
    body.position.set(p.x, Math.max(y, 2) + h / 2, p.z);
    g.add(body);
    // setback crown
    const crown = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, h * 0.16, w * 0.55), mat);
    crown.position.set(p.x, Math.max(y, 2) + h + h * 0.08, p.z);
    g.add(crown);
    // antenna / spire
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.6, h * 0.22, 6), MAT.steelGray);
    spire.position.set(p.x, Math.max(y, 2) + h + h * 0.16 + h * 0.11, p.z);
    g.add(spire);
    // aviation light
    const led = new THREE.Mesh(new THREE.SphereGeometry(2.2, 6, 5), new THREE.MeshBasicMaterial({ color: 0xff3322 }));
    led.position.set(p.x, Math.max(y, 2) + h + h * 0.38, p.z);
    g.add(led);
    this.landmarkLights.push(led);
  }

  /* ---- Sydney Opera House: shell sails ---- */
  opera(g, lm, toL) {
    const raw = toL(lm);
    const p = this.anchor(raw.x, raw.z, 1);
    const baseY = Math.max(p.y, 3);
    g.position.set(p.x, baseY, p.z);
    g.rotation.y = (lm.rot || 0) * D2R;

    const podium = new THREE.Mesh(new THREE.CylinderGeometry(105, 115, 14, 24), MAT.stone);
    podium.position.y = 7;
    g.add(podium);
    const steps = new THREE.Mesh(new THREE.CylinderGeometry(122, 132, 6, 24), MAT.stone);
    steps.position.y = 3;
    g.add(steps);

    // shell: a sphere segment (lune) built from a lathe-ish custom geometry
    const shellGeo = (r, squash) => {
      const seg = 26, rings = 14;
      const geo = new THREE.BufferGeometry();
      const pos = [], idx = [], nrm = [];
      for (let i = 0; i <= rings; i++) {
        const v = i / rings;
        const a = Math.PI * 0.5 * v;
        for (let j = 0; j <= seg; j++) {
          const u = j / seg;
          const theta = Math.PI * u;
          const x = Math.sin(theta) * Math.cos(a) * r;
          const y = Math.sin(a) * r * squash;
          const z = Math.cos(theta) * Math.cos(a) * r;
          pos.push(x, y, z);
        }
      }
      for (let i = 0; i < rings; i++) {
        for (let j = 0; j < seg; j++) {
          const a0 = i * (seg + 1) + j;
          const a1 = a0 + 1;
          const b0 = a0 + seg + 1;
          const b1 = b0 + 1;
          idx.push(a0, b0, a1, a1, b0, b1);
        }
      }
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      return geo;
    };
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0xf6f7f4, roughness: 0.22, metalness: 0.08, side: THREE.DoubleSide,
    });
    // A cluster of sails of decreasing size
    const sails = [
      { r: 62, x: -30, z: -20, ry: 0.1, sq: 1.35 },
      { r: 50, x: 20, z: -26, ry: -0.25, sq: 1.28 },
      { r: 38, x: 58, z: -34, ry: -0.4, sq: 1.2 },
      { r: 30, x: 86, z: -40, ry: -0.5, sq: 1.15 },
      { r: 42, x: 26, z: 26, ry: 2.6, sq: 1.2 },
      { r: 30, x: -46, z: 18, ry: 2.9, sq: 1.15 },
    ];
    for (const s of sails) {
      const m = new THREE.Mesh(shellGeo(s.r, s.sq), shellMat);
      m.position.set(s.x, 12, s.z);
      m.rotation.y = s.ry;
      g.add(m);
      // glass wall under the sail
      const wall = new THREE.Mesh(new THREE.BoxGeometry(s.r * 1.5, 16, 8), new THREE.MeshStandardMaterial({
        color: 0x4c7f96, roughness: 0.1, metalness: 0.6, transparent: true, opacity: 0.85,
      }));
      wall.position.set(s.x, 16, s.z + 4);
      wall.rotation.y = s.ry;
      g.add(wall);
    }
  }

  /* ---- Christ the Redeemer ---- */
  crossStatue(g, lm, toL) {
    const raw = toL(lm);
    const p = this.anchor(raw.x, raw.z);
    const y = p.y;
    g.position.set(p.x, y, p.z);
    const white = new THREE.MeshStandardMaterial({ color: 0xe8e4da, roughness: 0.75 });
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(9, 12, 18, 12), MAT.stone);
    pedestal.position.y = 9;
    g.add(pedestal);
    const base = new THREE.Mesh(new THREE.BoxGeometry(7, 5, 7), white);
    base.position.y = 20;
    g.add(base);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.4, 14, 10), white);
    body.position.y = 29;
    g.add(body);
    const robe = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 6.5, 9, 10), white);
    robe.position.y = 22.5;
    g.add(robe);
    const head = new THREE.Mesh(new THREE.SphereGeometry(2.2, 10, 8), white);
    head.position.y = 37.5;
    g.add(head);
    const arms = new THREE.Mesh(new THREE.BoxGeometry(28, 2.2, 2.4), white);
    arms.position.y = 33.5;
    g.add(arms);
    for (const sx of [-1, 1]) {
      const hand = new THREE.Mesh(new THREE.SphereGeometry(1.5, 8, 6), white);
      hand.position.set(sx * 13.6, 33.2, 0);
      g.add(hand);
    }
    g.scale.setScalar(1.15);
  }

  /* ---- Statue of Liberty ---- */
  liberty(g, lm, toL) {
    const p = toL(lm);
    const y = Math.max(this.anchor(p.x, p.z, 1).y, 1);
    g.position.set(p.x, y, p.z);
    const copper = new THREE.MeshStandardMaterial({ color: 0x7fae99, roughness: 0.7, metalness: 0.25 });
    // Liberty Island is too small for the 1:10m coastline data — build it.
    const isle = new THREE.Mesh(new THREE.CylinderGeometry(95, 130, 14, 14), new THREE.MeshStandardMaterial({ color: 0x7c8464, roughness: 0.95 }));
    isle.position.y = -3;
    g.add(isle);
    const lawn = new THREE.Mesh(new THREE.CylinderGeometry(72, 88, 4, 14), new THREE.MeshStandardMaterial({ color: 0x4e6b3a, roughness: 0.95 }));
    lawn.position.y = 3;
    g.add(lawn);
    const pedestal = new THREE.Mesh(new THREE.BoxGeometry(30, 30, 30), MAT.stone);
    pedestal.position.y = 15;
    g.add(pedestal);
    const ped2 = new THREE.Mesh(new THREE.BoxGeometry(18, 12, 18), MAT.stoneDark);
    ped2.position.y = 36;
    g.add(ped2);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 7.5, 28, 10), copper);
    body.position.y = 56;
    g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(3.6, 10, 8), copper);
    head.position.y = 73;
    g.add(head);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.8, 18, 6), copper);
    arm.position.set(4, 82, 0);
    arm.rotation.z = -0.18;
    g.add(arm);
    const torch = new THREE.Mesh(new THREE.ConeGeometry(3.4, 6, 8), new THREE.MeshStandardMaterial({
      color: 0xffc55e, emissive: 0xff9a30, emissiveIntensity: 2.2, roughness: 0.4,
    }));
    torch.position.set(5.4, 92, 0);
    g.add(torch);
    const tablet = new THREE.Mesh(new THREE.BoxGeometry(9, 12, 2), copper);
    tablet.position.set(-6, 58, 3);
    tablet.rotation.z = 0.2;
    g.add(tablet);
    this.landmarkLights.push(torch);
  }

  island(g, lm, toL) {
    const raw = toL(lm);
    const p = this.anchor(raw.x, raw.z, 1);
    const y = Math.max(p.y - 6, -4);
    const rock = new THREE.Mesh(new THREE.CylinderGeometry(lm.radius, lm.radius * 1.25, lm.h * 2, 14), MAT.stoneDark);
    rock.position.set(p.x, y + lm.h * 0.2, p.z);
    g.add(rock);
    const bldg = new THREE.Mesh(new THREE.BoxGeometry(lm.radius * 0.9, 22, lm.radius * 0.6), MAT.stone);
    bldg.position.set(p.x, y + lm.h + 10, p.z);
    g.add(bldg);
    const cell = new THREE.Mesh(new THREE.BoxGeometry(lm.radius * 0.55, 12, lm.radius * 0.4), MAT.stoneDark);
    cell.position.set(p.x, y + lm.h + 27, p.z);
    g.add(cell);
    const lh = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3, 24, 8), MAT.white);
    lh.position.set(p.x + lm.radius * 0.5, y + lm.h + 26, p.z + lm.radius * 0.3);
    g.add(lh);
  }

  lighthouse(g, lm, toL) {
    const raw = toL(lm);
    const p = this.anchor(raw.x, raw.z, 1);
    const y = Math.max(p.y, 1);
    g.position.set(p.x, y, p.z);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(lm.h * 0.45, lm.h * 0.6, lm.h, 10), MAT.white);
    base.position.y = lm.h / 2;
    g.add(base);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(lm.h * 0.47, lm.h * 0.5, lm.h * 0.2, 10), new THREE.MeshStandardMaterial({ color: 0xd0342c, roughness: 0.7 }));
    stripe.position.y = lm.h * 0.55;
    g.add(stripe);
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff2b0, emissive: 0xffe066, emissiveIntensity: 3.2 });
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(lm.h * 0.32, lm.h * 0.32, lm.h * 0.4, 10), lampMat);
    lamp.position.y = lm.h + lm.h * 0.2;
    g.add(lamp);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(lm.h * 0.42, lm.h * 0.35, 10), new THREE.MeshStandardMaterial({ color: 0xb03028, roughness: 0.6 }));
    roof.position.y = lm.h + lm.h * 0.55;
    g.add(roof);
  }

  /* Night-time window glow driven by sun elevation. */
  setNight(night) {
    for (const m of this.materials) m.emissiveIntensity = night * 1.7;
    for (const l of this.landmarkLights) {
      if (l.material.emissiveIntensity !== undefined) {
        l.material.emissiveIntensity = 1.2 + night * 3.2;
      }
    }
  }
}
