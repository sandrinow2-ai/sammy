// Airfields: paved runway with real markings, edge/centre lights, taxiway,
// apron, control tower, hangars and windsock. Placement uses real lat/lon and
// the runway's real magnetic heading and length.
import * as THREE from 'three';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/* Canvas textures ---------------------------------------------------- */
function markTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Asphalt with all runway markings baked in (origin at the threshold). */
function runwayTexture(length, width) {
  const pxPerM = 6;
  const W = clamp(Math.round(width * pxPerM), 128, 512);
  const H = clamp(Math.round(length * pxPerM), 1024, 8192);
  return markTexture(W, H, (ctx, w, h) => {
    // asphalt base with subtle grain
    ctx.fillStyle = '#2b2d31';
    ctx.fillRect(0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (Math.random() - 0.5) * 14;
      img.data[i] = clamp(img.data[i] + n, 0, 255);
      img.data[i + 1] = clamp(img.data[i + 1] + n, 0, 255);
      img.data[i + 2] = clamp(img.data[i + 2] + n, 0, 255);
    }
    ctx.putImageData(img, 0, 0);

    // darker tyre rubber in the touchdown zone
    for (const [from, to] of [[0.06, 0.22], [0.78, 0.94]]) {
      const g = ctx.createLinearGradient(0, h * from, 0, h * to);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, 'rgba(0,0,0,0.22)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(w * 0.18, h * from, w * 0.64, h * to - h * from);
    }

    ctx.fillStyle = '#e8e8e2';
    // centreline dashes
    const dash = 30 * pxPerM, gap = 20 * pxPerM, lw = Math.max(2, w * 0.022);
    for (let y = 60 * pxPerM; y < h - 60 * pxPerM; y += dash + gap) {
      ctx.fillRect(w / 2 - lw / 2, y, lw, Math.min(dash, h - 60 * pxPerM - y));
    }
    // threshold "piano keys"
    for (const end of [0, 1]) {
      const y0 = end === 0 ? 18 * pxPerM : h - 18 * pxPerM - 30 * pxPerM;
      const stripes = 8;
      const sw = (w * 0.62) / (stripes * 1.7);
      for (let i = 0; i < stripes; i++) {
        const x = w * 0.19 + i * sw * 1.7;
        ctx.fillRect(x, y0, sw, 30 * pxPerM);
      }
    }
    // touch-down zone bars
    for (const yc of [0.09, 0.13, 0.87, 0.91]) {
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          ctx.fillRect(w / 2 + sx * (w * 0.16 + i * w * 0.055), h * yc, w * 0.035, 22 * pxPerM);
        }
      }
    }
    // aiming point: big solid blocks
    for (const yc of [0.19, 0.81]) {
      for (const sx of [-1, 1]) {
        ctx.fillRect(w / 2 + sx * w * 0.15, h * yc, w * 0.075, 45 * pxPerM);
      }
    }
    // runway designator numbers (drawn as blocky glyphs, readable from the air)
    const drawDigit = (digit, x, y, size) => {
      const seg = {
        0: [1, 1, 1, 1, 1, 1, 0], 1: [0, 1, 1, 0, 0, 0, 0], 2: [1, 1, 0, 1, 1, 0, 1],
        3: [1, 1, 1, 1, 0, 0, 1], 4: [0, 1, 1, 0, 0, 1, 1], 5: [1, 0, 1, 1, 0, 1, 1],
        6: [1, 0, 1, 1, 1, 1, 1], 7: [1, 1, 1, 0, 0, 0, 0], 8: [1, 1, 1, 1, 1, 1, 1],
        9: [1, 1, 1, 1, 0, 1, 1],
      }[digit];
      const t = size * 0.18;
      const wSeg = size * 0.6;
      const R = [
        [x, y, wSeg, t], [x + wSeg - t, y, t, size / 2], [x, y + size / 2 - t / 2, wSeg, t],
        [x, y + size - t, wSeg, t], [x + wSeg - t, y + size / 2, t, size / 2],
        [x, y, t, size / 2], [x, y + size / 2, t, size / 2],
      ];
      seg.forEach((on, i) => { if (on) ctx.fillRect(R[i][0], R[i][1], R[i][2], R[i][3]); });
    };
    ctx.save();
    ctx.fillStyle = '#e8e8e2';
    drawDigit(2, w * 0.34, 52 * pxPerM, 42 * pxPerM);
    drawDigit(8, w * 0.56, 52 * pxPerM, 42 * pxPerM);
    ctx.restore();
  });
}

function numbersTexture(label) {
  return markTexture(256, 512, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#efefe9';
    ctx.font = '900 190px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, h / 2);
  });
}

export class Airport {
  constructor(world) {
    this.world = world;
    this.group = new THREE.Group();
    this.group.name = 'airport';
    world.group.add(this.group);
    this.lights = [];
    this.mats = [];
  }

  build(loc) {
    const ap = loc.airport;
    if (!ap) return null;
    const proj = this.world.proj;
    const c = proj.toLocal(ap.lat, ap.lon);
    const hdg = ap.hdg * D2R;
    // forward (heading) and right-hand vectors in local metres
    const fwd = { x: Math.sin(hdg), z: -Math.cos(hdg) };
    const right = { x: Math.cos(hdg), z: Math.sin(hdg) };
    const level = ap.elev;

    this.info = {
      ...ap,
      x: c.x, z: c.z, level,
      fwd, right,
      halfLength: ap.length / 2,
    };

    const g = new THREE.Group();
    g.position.set(c.x, level, c.z);
    // local -Z must map onto the runway heading vector
    g.rotation.y = Math.atan2(-fwd.x, -fwd.z);
    this.group.add(g);
    this.g = g;

    const L = ap.length, Wd = ap.width;

    // ---- asphalt slab (slightly proud of the graded pad) ----
    const tex = runwayTexture(L, Wd);
    const asphalt = new THREE.MeshStandardMaterial({
      map: tex, roughness: 0.72, metalness: 0.02,
    });
    this.mats.push(asphalt);
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(Wd, L), asphalt);
    strip.rotation.x = -Math.PI / 2;
    strip.position.y = 0.14;
    strip.receiveShadow = false;
    g.add(strip);

    // shoulders: darker packed dirt either side
    const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x5d6152, roughness: 0.95 });
    this.mats.push(shoulderMat);
    for (const sx of [-1, 1]) {
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(9, L + 30), shoulderMat);
      sh.rotation.x = -Math.PI / 2;
      sh.position.set(sx * (Wd / 2 + 4.5), 0.1, 0);
      g.add(sh);
    }

    // ---- runway designator numbers at both thresholds ----
    const label = String(Math.round(((ap.hdg % 360) + 360) % 360 / 10) || 36).padStart(2, '0');
    const numMatA = new THREE.MeshBasicMaterial({ map: numbersTexture(label), transparent: true });
    const numA = new THREE.Mesh(new THREE.PlaneGeometry(15, 30), numMatA);
    numA.rotation.x = -Math.PI / 2;
    numA.position.set(0, 0.17, -L / 2 + 70);
    g.add(numA);
    this.mats.push(numMatA);

    // ---- taxiway from the threshold to the apron ----
    const taxiMat = new THREE.MeshStandardMaterial({ color: 0x3a3d41, roughness: 0.8 });
    this.mats.push(taxiMat);
    const taxi = new THREE.Mesh(new THREE.PlaneGeometry(24, 300), taxiMat);
    taxi.rotation.x = -Math.PI / 2;
    taxi.position.set(-(Wd / 2 + 24), 0.12, -L / 2 + 150);
    g.add(taxi);
    const connector = new THREE.Mesh(new THREE.PlaneGeometry(90, 24), taxiMat);
    connector.rotation.x = -Math.PI / 2;
    connector.position.set(-(Wd / 2 + 58), 0.12, -L / 2 + 40);
    g.add(connector);
    // taxi centreline
    const taxiLineMat = new THREE.MeshBasicMaterial({ color: 0xe0c860 });
    const tline = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 290), taxiLineMat);
    tline.rotation.x = -Math.PI / 2;
    tline.position.set(-(Wd / 2 + 24), 0.16, -L / 2 + 150);
    g.add(tline);

    // ---- apron / ramp ----
    const apronMat = new THREE.MeshStandardMaterial({ color: 0x6f6d67, roughness: 0.85 });
    this.mats.push(apronMat);
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(220, 150), apronMat);
    apron.rotation.x = -Math.PI / 2;
    apron.position.set(-(Wd / 2 + 150), 0.11, -L / 2 + 120);
    g.add(apron);
    // apron parking lines
    for (let i = 0; i < 6; i++) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(1, 60), new THREE.MeshBasicMaterial({ color: 0xd8d2b8 }));
      pl.rotation.x = -Math.PI / 2;
      pl.position.set(-(Wd / 2 + 150) - 80 + i * 28, 0.15, -L / 2 + 100);
      g.add(pl);
    }

    // ---- runway edge lights (white, amber at the last 600 m) ----
    const edgeGeo = new THREE.SphereGeometry(0.75, 6, 4);
    const spacing = 60;
    const count = Math.floor(L / spacing) * 2;
    const whiteMat = new THREE.MeshBasicMaterial({ color: 0xdfe9ff });
    const amberMat = new THREE.MeshBasicMaterial({ color: 0xffc757 });
    const white = new THREE.InstancedMesh(edgeGeo, whiteMat, count);
    const amber = new THREE.InstancedMesh(edgeGeo, amberMat, count);
    const m4 = new THREE.Matrix4();
    let wi = 0, ai = 0;
    for (let z = -L / 2; z <= L / 2; z += spacing) {
      const nearEnd = Math.abs(z) > L / 2 - 600;
      for (const sx of [-1, 1]) {
        m4.makeTranslation(sx * (Wd / 2 + 5), 0.9, z);
        if (nearEnd) amber.setMatrixAt(ai++, m4); else white.setMatrixAt(wi++, m4);
      }
    }
    white.count = wi; amber.count = ai;
    white.instanceMatrix.needsUpdate = true;
    amber.instanceMatrix.needsUpdate = true;
    g.add(white); g.add(amber);
    this.lights.push(whiteMat, amberMat);

    // ---- threshold / approach lights ----
    const appMat = new THREE.MeshBasicMaterial({ color: 0x9be8ff });
    const appGeo = new THREE.SphereGeometry(1.1, 6, 4);
    const appLights = new THREE.InstancedMesh(appGeo, appMat, 24);
    let li = 0;
    for (let k = 1; k <= 12; k++) {
      for (const sx of [-1, 1]) {
        m4.makeTranslation(sx * 9, 0.9, -L / 2 - k * 30);
        appLights.setMatrixAt(li++, m4);
      }
    }
    appLights.instanceMatrix.needsUpdate = true;
    g.add(appLights);
    this.lights.push(appMat);

    // ---- PAPI (precision approach path indicators) ----
    for (let i = 0; i < 4; i++) {
      const papi = new THREE.Mesh(new THREE.BoxGeometry(3, 0.6, 1.2), new THREE.MeshBasicMaterial({ color: i < 2 ? 0xffffff : 0xff3b2f }));
      papi.position.set(-Wd / 2 - 12 + i * 4, 1, -L / 2 + 480);
      g.add(papi);
    }

    // ---- windsock ----
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 9, 6), new THREE.MeshStandardMaterial({ color: 0x9aa0a6 }));
    pole.position.set(Wd / 2 + 30, 4.5, -L / 2 + 120);
    g.add(pole);
    const sock = new THREE.Mesh(
      new THREE.ConeGeometry(1.3, 5, 8, 1, true),
      new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.9, side: THREE.DoubleSide })
    );
    sock.rotation.z = Math.PI / 2;
    sock.rotation.y = -0.4;
    sock.position.set(Wd / 2 + 33, 8, -L / 2 + 120);
    g.add(sock);
    this.windsock = sock;

    // ---- control tower ----
    this.tower(g, Wd / 2 + 120, -L / 2 + 240);
    // ---- hangars ----
    for (let i = 0; i < 3; i++) this.hangar(g, -(Wd / 2 + 250), -L / 2 + 60 + i * 90);
    // ---- terminal block ----
    const term = new THREE.Mesh(new THREE.BoxGeometry(60, 16, 120), new THREE.MeshStandardMaterial({ color: 0xb9b7ad, roughness: 0.85 }));
    term.position.set(-(Wd / 2 + 300), 8, -L / 2 + 150);
    g.add(term);
    const glassBand = new THREE.Mesh(new THREE.BoxGeometry(61, 6, 118), new THREE.MeshStandardMaterial({
      color: 0x2d4a5e, roughness: 0.15, metalness: 0.8,
    }));
    glassBand.position.set(-(Wd / 2 + 300), 9, -L / 2 + 150);
    g.add(glassBand);

    return this;
  }

  tower(g, x, z) {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.4, 42, 10), new THREE.MeshStandardMaterial({ color: 0xd6d2c6, roughness: 0.8 }));
    shaft.position.set(x, 21, z);
    g.add(shaft);
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 6.2, 8, 10), new THREE.MeshStandardMaterial({ color: 0x14384d, roughness: 0.1, metalness: 0.8 }));
    cab.position.set(x, 45, z);
    g.add(cab);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.2, 1.2, 10), new THREE.MeshStandardMaterial({ color: 0x8e8b84 }));
    roof.position.set(x, 49.4, z);
    g.add(roof);
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff3322 });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.9, 6, 4), beaconMat);
    beacon.position.set(x, 50.6, z);
    g.add(beacon);
    this.lights.push(beaconMat);
  }

  hangar(g, x, z) {
    const body = new THREE.Mesh(new THREE.BoxGeometry(52, 12, 34), new THREE.MeshStandardMaterial({ color: 0x8d949a, roughness: 0.7, metalness: 0.4 }));
    body.position.set(x, 6, z);
    g.add(body);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(17, 17, 52, 12, 1, false, 0, Math.PI), new THREE.MeshStandardMaterial({ color: 0x757c82, roughness: 0.75, metalness: 0.35 }));
    roof.rotation.z = Math.PI / 2;
    roof.position.set(x, 12, z);
    g.add(roof);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(34, 10), new THREE.MeshStandardMaterial({ color: 0x3c4247, roughness: 0.9 }));
    door.position.set(x + 26.1, 5, z);
    door.rotation.y = Math.PI / 2;
    g.add(door);
  }

  /** Distance along the runway from its start (0 = threshold) and lateral offset. */
  localCoords(x, z) {
    const i = this.info;
    const dx = x - i.x, dz = z - i.z;
    const along = dx * i.fwd.x + dz * i.fwd.z;   // + = toward the departure end
    const across = dx * i.right.x + dz * i.right.z;
    return { along, across };
  }

  /** True if (x,z) is on the paved runway surface. */
  onRunway(x, z, margin = 0) {
    const i = this.info;
    if (!i) return false;
    const { along, across } = this.localCoords(x, z);
    return Math.abs(along) <= i.length / 2 + margin && Math.abs(across) <= i.width / 2 + margin;
  }

  /** Is the point on the paved apron/taxiway (used for ground friction)? */
  onApron(x, z) {
    const i = this.info;
    if (!i) return false;
    const { along, across } = this.localCoords(x, z);
    const apronAlong = along > -i.length / 2 && along < -i.length / 2 + 220;
    const apronAcross = across > i.width / 2 - 10 && across < i.width / 2 + 290;
    return apronAlong && apronAcross;
  }

  /** Ground height of the paved surface at a point (or the terrain height). */
  surfaceAt(x, z) {
    const i = this.info;
    const th = this.world.heightAt(x, z);
    if (!i) return th;
    const { along, across } = this.localCoords(x, z);
    const onPad = Math.abs(along) < i.length / 2 + 40 && Math.abs(across) < i.width / 2 + 20;
    return onPad ? Math.max(th, i.level + 0.16) : th;
  }

  /** Threshold position for a departure in the given direction. */
  thresholdPosition(fromStart = true) {
    const i = this.info;
    const sign = fromStart ? -1 : 1;
    return {
      x: i.x + i.fwd.x * sign * (i.halfLength - 30),
      z: i.z + i.fwd.z * sign * (i.halfLength - 30),
      y: i.level + 3.8,
      hdg: fromStart ? i.hdg : (i.hdg + 180) % 360,
    };
  }

  setNight(night) {
    for (const m of this.lights) {
      if (m.color) m.color.multiplyScalar(2.0);
    }
    this.night = night;
  }

  update(dt, time) {
    // windsock wobble
    if (this.windsock) {
      this.windsock.rotation.y = -0.4 + Math.sin(time * 0.8) * 0.18;
      this.windsock.rotation.z = Math.PI / 2 + Math.sin(time * 1.7) * 0.05;
    }
  }
}
