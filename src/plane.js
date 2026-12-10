// Aircraft: procedural jet mesh + arcade flight model with assist.
import * as THREE from 'three';
import { hdgToDir } from './locations.js';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const wrap360 = (a) => ((a % 360) + 360) % 360;
const wrapPi = (a) => {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
};

function lerpAngle(a, b, t) {
  return a + wrapPi(b - a) * t;
}

export const THROTTLE_MIN = 0.0;
export const THROTTLE_MAX = 1.0;

export class Plane {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'jet';
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.thrustFlames = [];
    // The flight model uses three.js convention: the jet flies toward local -Z.
    // Geometry is authored with the nose at +Z, then flipped once here.
    this.model = new THREE.Group();
    this.model.rotation.y = Math.PI;
    this.body.add(this.model);
    this.buildMesh();

    this.state = {
      pos: new THREE.Vector3(0, 900, 0),
      yaw: 0,          // radians, compass-style: dir = (sin, 0, -cos)
      pitch: 0,        // radians, + = nose up
      roll: 0,         // radians, + = right wing down
      speed: 170,      // m/s
      throttle: 0.62,
      boost: 1,        // 0..1 charge
    };
    this.assist = true;
    this.controls = { pitch: 0, roll: 0, yaw: 0, throttleDelta: 0, boost: false };
    this.prevPos = this.state.pos.clone();
    this.velocity = new THREE.Vector3();
    this.altitude = 0;
    this.agl = 0;
    this.groundH = 0;
    this.gForce = 1;
    this.crashed = false;
    this.ambientLight = new THREE.Color(0x9fc4e8);
  }

  buildMesh() {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xe9edf2, roughness: 0.32, metalness: 0.85,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0x1b3f6e, roughness: 0.35, metalness: 0.7,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x2b3038, roughness: 0.5, metalness: 0.6,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x0d2438, roughness: 0.05, metalness: 0.95,
      envMapIntensity: 1.6,
    });
    this.bodyMats = [bodyMat, accentMat, darkMat];

    // Fuselage: lathe profile (sharp nose at +Z front)
    const profile = [
      [0.0, 11.0], [0.28, 9.6], [0.62, 7.4], [0.95, 5.0], [1.15, 2.4],
      [1.32, -0.6], [1.5, -4.0], [1.62, -7.2], [1.44, -9.4], [1.02, -10.6], [0.0, -11.0],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const fusGeo = new THREE.LatheGeometry(profile, 22);
    fusGeo.rotateX(Math.PI / 2); // lathe axis Y -> Z, nose at +Z
    const fus = new THREE.Mesh(fusGeo, bodyMat);
    fus.scale.set(1.0, 0.92, 1.0);
    this.model.add(fus);

    // Spine accent
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.35, 14), accentMat);
    spine.position.set(0, 1.28, -1.5);
    this.model.add(spine);

    // Wings: swept delta
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0.9, 6.0);
    wingShape.lineTo(9.6, -3.4);
    wingShape.lineTo(10.2, -6.6);
    wingShape.lineTo(1.2, -6.0);
    wingShape.lineTo(0.9, 6.0);
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.42, bevelEnabled: true, bevelSize: 0.16, bevelThickness: 0.16, bevelSegments: 1 });
    wingGeo.rotateX(Math.PI / 2); // shape XY -> XZ plane (y is thickness)
    for (const sx of [-1, 1]) {
      const w = new THREE.Mesh(wingGeo, bodyMat);
      w.scale.x = sx;
      w.position.set(0, -0.25, 0);
      w.rotation.z = sx * 0.045;
      this.model.add(w);
      // wingtip accent
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.7, 2.4), accentMat);
      tip.position.set(sx * 9.9, 0.05, -5.7);
      this.model.add(tip);
      // wingtip nav light
      const navMat = new THREE.MeshBasicMaterial({ color: sx > 0 ? 0xff3344 : 0x33ff55 });
      const nav = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 5), navMat);
      nav.position.set(sx * 10.1, 0.15, -5.9);
      this.model.add(nav);
    }

    // Horizontal stabilisers
    for (const sx of [-1, 1]) {
      const h = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.24, 2.0), bodyMat);
      h.position.set(sx * 2.5, 0.1, -9.4);
      h.rotation.y = sx * 0.34;
      this.model.add(h);
    }

    // Vertical tails (twin canted)
    for (const sx of [-1, 1]) {
      const tailShape = new THREE.Shape();
      tailShape.moveTo(0, 0);
      tailShape.lineTo(0.9, 4.6);
      tailShape.lineTo(2.4, 4.2);
      tailShape.lineTo(2.2, 0);
      tailShape.lineTo(0, 0);
      const tg = new THREE.ExtrudeGeometry(tailShape, { depth: 0.22, bevelEnabled: false });
      const tail = new THREE.Mesh(tg, accentMat);
      tail.position.set(sx * 1.2, 0.25, -8.6);
      tail.rotation.z = sx * -0.32;
      this.model.add(tail);
    }

    // Canopy
    const canopyGeo = new THREE.SphereGeometry(1.15, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
    canopyGeo.scale(1.0, 1.1, 2.1);
    const canopy = new THREE.Mesh(canopyGeo, glassMat);
    canopy.position.set(0, 1.0, 4.6);
    canopy.rotation.x = -0.12;
    this.model.add(canopy);

    // Intakes
    for (const sx of [-1, 1]) {
      const intake = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.0, 4.2), darkMat);
      intake.position.set(sx * 1.55, -0.55, 2.6);
      this.model.add(intake);
    }

    // Engines + flames
    for (const sx of [-1, 1]) {
      const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.72, 3.4, 12), darkMat);
      engine.rotation.x = Math.PI / 2;
      engine.position.set(sx * 1.35, -0.2, -8.2);
      this.model.add(engine);

      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.78, 0.6, 12, 1, true), new THREE.MeshStandardMaterial({
        color: 0x6e7480, roughness: 0.35, metalness: 0.9, side: THREE.DoubleSide,
      }));
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(sx * 1.35, -0.2, -9.9);
      this.model.add(nozzle);

      const flameGeo = new THREE.ConeGeometry(0.62, 5, 10, 1, true);
      flameGeo.rotateX(-Math.PI / 2); // cone tip +Y -> trails aft (-Z)
      const flameMat = new THREE.MeshBasicMaterial({
        color: 0x7fd8ff, transparent: true, opacity: 0.75,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(sx * 1.35, -0.2, -11.4);
      this.model.add(flame);

      const glowMat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.62, 10, 8), glowMat);
      glow.position.set(sx * 1.35, -0.2, -10.1);
      this.model.add(glow);

      this.thrustFlames.push({ flame, glow });
    }

    // Missile pylons for detail
    for (const sx of [-1, 1]) {
      const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 2.6, 8), darkMat);
      pylon.rotation.x = Math.PI / 2;
      pylon.position.set(sx * 5.4, -0.75, -1.8);
      this.model.add(pylon);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.7, 8), accentMat);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(sx * 5.4, -0.75, -0.15);
      this.model.add(tip);
    }

    this.root.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
  }

  reset(spawn) {
    const s = this.state;
    s.pos.set(0, 0, 0);
    // spawn offset from region centre using real geodetic spawn point
    const dir = hdgToDir(spawn.hdg);
    s.yaw = spawn.hdg * D2R;
    s.pitch = 0;
    s.roll = 0;
    s.speed = 165;
    s.throttle = 0.62;
    s.boost = 1;
    this.crashed = false;
    this.flightElev = 0;
    this.velocity.set(0, 0, 0);
    this.groundH = 0;
    this.spawn = spawn;
    this.spawnDir = dir;
    this.updateTransform();
  }

  placeAt(x, y, z) {
    this.state.pos.set(x, y, z);
    this.updateTransform();
    this.prevPos.copy(this.state.pos);
  }

  /** Set heading toward a target point (used to aim at the city centre). */
  aimAt(x, z) {
    const dx = x - this.state.pos.x;
    const dz = z - this.state.pos.z;
    this.state.yaw = Math.atan2(dx, -dz);
  }

  updateTransform() {
    const s = this.state;
    this.root.position.copy(s.pos);
    this.root.rotation.set(0, 0, 0);
    this.root.rotation.order = 'YXZ';
    this.root.rotation.y = -s.yaw;
    this.root.rotation.x = s.pitch;
    this.root.rotation.z = -s.roll;
  }

  /* ------------------------------------------------------------------ */
  update(dt, world, input, camera) {
    if (this.crashed) return;
    const s = this.state;
    this.prevPos.copy(s.pos);

    const c = this.controls;
    c.pitch = input.pitch;
    c.roll = input.roll;
    c.yaw = input.yaw;

    // ---- throttle ----
    if (input.throttleUp) s.throttle += dt * 0.55;
    if (input.throttleDown) s.throttle -= dt * 0.75;
    s.throttle = clamp(s.throttle, THROTTLE_MIN, THROTTLE_MAX);

    const boosting = input.boost && s.boost > 0.02 && s.throttle > 0.55;
    if (boosting) s.boost = clamp(s.boost - dt * 0.28, 0, 1);
    else s.boost = clamp(s.boost + dt * 0.16, 0, 1);

    // ---- target speed for the current throttle ----
    const baseSpeed = 62 + s.throttle * 200;
    const targetSpeed = boosting ? baseSpeed + 105 : baseSpeed;
    const accel = boosting ? 0.85 : 0.5;
    s.speed = lerp(s.speed, targetSpeed, 1 - Math.exp(-dt * accel));

    // ---- attitude control (arcade: rates, not forces) ----
    const rollRate = 2.0;
    const pitchRate = 0.95;
    const yawRate = 0.55;

    let rollInput = c.roll;
    // gentle auto-roll-level when assist is on and no roll input
    if (this.assist && Math.abs(rollInput) < 0.01) {
      rollInput = -s.roll * 0.9;
    }
    s.roll += rollInput * rollRate * dt;
    s.roll = clamp(s.roll, -1.28, 1.28);

    // pitch: with assist, ease toward level when no input and wings level
    let pitchInput = c.pitch;
    if (this.assist && Math.abs(pitchInput) < 0.01) {
      pitchInput = -s.pitch * 0.8;
    }
    // pitch authority reduced at extreme bank (coordinated feel)
    s.pitch += pitchInput * pitchRate * dt;
    s.pitch = clamp(s.pitch, -1.02, 1.02);

    // gravity cue: nose drop when slow and pitched up hard (stall-ish feel)
    const speedFactor = clamp(s.speed / 150, 0.35, 1.25);
    s.pitch -= (1 - speedFactor) * 0.55 * dt * Math.max(0, Math.sin(s.pitch));

    // ---- turn rate from bank (coordinated turn) ----
    const bankTurn = Math.sin(s.roll) * (1.55 / Math.max(0.55, speedFactor));
    s.yaw += (bankTurn + c.yaw * yawRate) * dt;
    s.yaw = wrap360(s.yaw / D2R) * D2R;

    // ---- flight path: the nose can point far more steeply than the jet climbs ----
    const elevTarget = clamp(s.pitch, -0.55, 0.55);
    this.flightElev = lerp(this.flightElev || 0, elevTarget, 1 - Math.exp(-dt * 2.4));
    const ce = Math.cos(this.flightElev), se = Math.sin(this.flightElev);
    this.velocity.set(
      Math.sin(s.yaw) * ce * s.speed,
      se * s.speed,
      -Math.cos(s.yaw) * ce * s.speed
    );
    // energy loss / sink when banked hard
    const sink = (1 - Math.cos(s.roll)) * 20;
    this.velocity.y = Math.max(this.velocity.y - sink * 0.6, -s.speed * 0.9);
    s.pos.addScaledVector(this.velocity, dt);

    // ---- terrain interaction ----
    const gh = world.heightAt(s.pos.x, s.pos.z);
    this.groundH = gh;
    this.altitude = s.pos.y;
    this.agl = s.pos.y - Math.max(gh, 0);

    const groundLimit = Math.max(gh, 0) + 2.4;
    if (s.pos.y < groundLimit) {
      s.pos.y = groundLimit;
      // soft bounce off terrain instead of instant death at shallow contact
      if (this.velocity.y < -24 || gh > 110) {
        this.crashed = true;
      } else {
        s.pitch = Math.max(s.pitch, 0.02);
        s.speed *= 0.985;
      }
    }

    // region soft boundary
    const lim = world.R * 0.47;
    const inX = Math.abs(s.pos.x), inZ = Math.abs(s.pos.z);
    if (inX > lim) { s.pos.x = Math.sign(s.pos.x) * lim; s.yaw = lerpAngle(s.yaw, Math.atan2(-s.pos.x, -s.pos.z), 0.08); }
    if (inZ > lim) { s.pos.z = Math.sign(s.pos.z) * lim; s.yaw = lerpAngle(s.yaw, Math.atan2(-s.pos.x, -s.pos.z), 0.08); }

    // ---- g-force for HUD/vfx ----
    const speedNow = this.velocity.length();
    const turnRate = Math.abs(bankTurn + c.yaw * yawRate);
    this.gForce = clamp(1 + turnRate * speedNow / 9.8, 0.2, 9);

    this.updateTransform();
    this.updateFX(dt, boosting, camera);
  }

  updateFX(dt, boosting, camera) {
    const s = this.state;
    const thr = s.throttle;
    for (const f of this.thrustFlames) {
      const len = 0.3 + thr * 1.1 + (boosting ? 1.35 : 0) + Math.sin(performance.now() * 0.03) * 0.07;
      f.flame.scale.set(0.9 + thr * 0.22, 0.9 + thr * 0.22, len);
      f.flame.material.opacity = 0.28 + thr * 0.5 + (boosting ? 0.25 : 0);
      f.flame.material.color.setHex(boosting ? 0xffa14a : thr > 0.8 ? 0x9ad9ff : 0x6fc8ff);
      f.glow.scale.setScalar(0.75 + thr * 0.5 + (boosting ? 0.5 : 0));
      f.glow.material.opacity = 0.35 + thr * 0.5;
      f.glow.material.color.setHex(boosting ? 0xffc070 : 0xcff0ff);
    }
    // gentle jet wobble for life
    const t = performance.now() * 0.001;
    this.body.position.y = Math.sin(t * 1.7) * 0.06 * (1 - thr * 0.4);
    this.body.rotation.z = Math.sin(t * 1.1) * 0.006;
  }
}
