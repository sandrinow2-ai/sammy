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
    // ---- ground handling ----
    this.gearHeight = 3.7;     // origin -> wheel contact patch
    this.airTime = 0;          // seconds since lift-off
    this.gear = 1;             // 0 = retracted, 1 = down
    this.gearTarget = 1;
    this.onGround = true;
    this.gearDown = true;
    this.flaps = 1;            // 0..1, held on approach, retracted in the climb
    this.brake = false;
    this.wheelSpin = 0;
    this.groundPitch = 0;      // slight nose-up stance while rolling
    this.touchdownVs = 0;
    this.landingRoll = 0;      // metres rolled since touchdown
    this.landed = false;
    this.taxiLight = false;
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
      // trailing-edge flap panel (animated later)
      const flap = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.18, 1.5), accentMat);
      flap.geometry.translate(sx > 0 ? -1.7 : 1.7, 0, 0);
      flap.position.set(sx * (3.2 + 1.7), -0.24, -5.2);
      this.model.add(flap);
      if (sx > 0) this.flapR = flap; else this.flapL = flap;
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

    // ---- landing gear: nose strut + two main legs, retractable ----
    const gearMat = new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.4, metalness: 0.8 });
    const tyreMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.95 });
    this.gearParts = [];
    const addGear = (sx, sz, strutLen, wheelR, nw) => {
      const leg = new THREE.Group();
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, strutLen, 6), gearMat);
      strut.position.y = -strutLen / 2;
      leg.add(strut);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(wheelR, wheelR, nw, 10), tyreMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.y = -strutLen;
      leg.add(wheel);
      // hub
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 0.42, wheelR * 0.42, nw + 0.06, 8), gearMat);
      hub.rotation.z = Math.PI / 2;
      hub.position.y = -strutLen;
      leg.add(hub);
      leg.position.set(sx, -0.85, sz);
      this.model.add(leg);
      this.gearParts.push({ leg, wheel, hub, strutLen, baseY: -0.85 });
      return leg;
    };
    addGear(0, 5.6, 2.05, 0.42, 0.3);          // nose
    addGear(-1.75, -3.0, 2.25, 0.6, 0.42);     // left main
    addGear(1.75, -3.0, 2.25, 0.6, 0.42);      // right main
    // gear doors
    for (const sx of [-1, 1]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, 1.0), bodyMat);
      door.position.set(sx * 2.4, -0.75, -3.0);
      this.model.add(door);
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
    s.speed = 0;
    s.throttle = 0;
    s.boost = 1;
    this.onGround = true;
    this.gear = 1;
    this.gearTarget = 1;
    this.gearDown = true;
    this.flaps = 1;
    this.brake = true;
    this.touchdownVs = 0;
    this.landingRoll = 0;
    this.landed = false;
    this.wheelSpin = 0;
    this.crashed = false;
    this.flightElev = 0;
    this.bankTurn = 0;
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
    this.brake = !!input.brake;

    // ---- throttle ----
    if (input.throttleUp) s.throttle += dt * 0.45;
    if (input.throttleDown) s.throttle -= dt * 0.6;
    s.throttle = clamp(s.throttle, THROTTLE_MIN, THROTTLE_MAX);

    // ---- gear & flaps (automated, but they animate) ----
    this.updateConfig(dt, world);

    const boosting = input.boost && s.boost > 0.02 && s.throttle > 0.55 && !this.onGround;
    if (boosting) s.boost = clamp(s.boost - dt * 0.28, 0, 1);
    else s.boost = clamp(s.boost + dt * 0.16, 0, 1);

    // surfaces: paved runway/apron when it exists, otherwise the terrain height
    const surf = world.airport ? world.airport.surfaceAt(s.pos.x, s.pos.z) : Math.max(world.heightAt(s.pos.x, s.pos.z), 0);
    const onRunway = world.airport ? world.airport.onRunway(s.pos.x, s.pos.z, 12) : false;

    if (this.onGround) this.groundStep(dt, world, input, surf, onRunway);
    else this.airStep(dt, world, input, surf, onRunway, boosting);

    // ---- region soft boundary ----
    const lim = world.R * 0.47;
    if (Math.abs(s.pos.x) > lim) { s.pos.x = Math.sign(s.pos.x) * lim; }
    if (Math.abs(s.pos.z) > lim) { s.pos.z = Math.sign(s.pos.z) * lim; }

    // ---- g-force for HUD/vfx ----
    const speedNow = Math.max(this.velocity.length(), s.speed);
    const turnRate = Math.abs(this.bankTurn || 0);
    this.gForce = this.onGround ? 1 : clamp(1 + turnRate * speedNow / 9.8, 0.2, 9);

    this.updateTransform();
    this.updateFX(dt, boosting, camera);
  }

  /** Gear and flap scheduling: trailing-edge flaps for landing, retract in the climb. */
  updateConfig(dt, world) {
    const s = this.state;
    const agl = this.agl;
    if (this.onGround) {
      this.gearTarget = 1;
      this.flaps = 1;
    } else {
      if (agl > 90 && s.speed > 95) this.gearTarget = 0;
      if (agl < 420 && s.speed < 175) this.gearTarget = 1;
      // flaps: full when slow and low, clean when fast or high
      const wantFlaps = agl < 380 || s.speed < 110 ? 1 : 0;
      this.flaps = lerp(this.flaps, wantFlaps, 1 - Math.exp(-dt * 1.2));
      // going around: clean up and climb
      if (s.throttle > 0.9 && this.velocity.y > 6) {
        this.gearTarget = 0;
        this.flaps = lerp(this.flaps, 0, 1 - Math.exp(-dt * 1.5));
      }
    }
    this.gear = lerp(this.gear, this.gearTarget, 1 - Math.exp(-dt * 3.2));
    this.gearDown = this.gear > 0.6;
  }

  /* ------------------------------------------------------------------ */
  /*  On the ground: engine thrust, rolling friction, brakes, rotation   */
  /* ------------------------------------------------------------------ */
  groundStep(dt, world, input, surf, onRunway) {
    const s = this.state;

    // nose-wheel steering (works at taxi speed)
    const steer = (input.yaw || 0) * 0.55 + (input.roll || 0) * 0.32;
    const steerAuthority = clamp(1 - s.speed / 85, 0.12, 1);
    s.yaw += steer * 0.9 * steerAuthority * dt * (s.speed > 0.5 || s.throttle > 0.05 ? 1 : 0.25);

    // roll: sticks level you out on the ground
    s.roll = lerp(s.roll, (input.roll || 0) * 0.03, 1 - Math.exp(-dt * 6));

    // --- longitudinal: thrust vs drag, rolling resistance and brakes ---
    // take-off thrust: ~0.35 g at full dry power, so a 3.6 km runway is plenty
    const thrust = s.throttle * 6.0;
    const aeroDrag = 0.00040 * s.speed * s.speed;
    const rollingMu = onRunway ? 0.03 : 0.10;      // grass/soil is much draggier
    const rolling = rollingMu * 9.81;
    const braking = this.brake ? (onRunway ? 8.2 : 5.0) : 0;
    const accel = thrust - aeroDrag - rolling - braking * (s.speed > 0.2 ? 1 : 0);
    s.speed = Math.max(0, s.speed + accel * dt);
    // brakes hold the jet absolutely still once it has slowed to walking pace
    if (this.brake && s.speed < 1.4) s.speed = 0;

    // pitch: elevator authority grows with airspeed; the jet rests nose-up ~1.5°
    const elevatorAuthority = clamp(s.speed / 55, 0, 1);
    if (input.pitch > 0) {
      s.pitch += input.pitch * 0.42 * elevatorAuthority * dt * 2.2;
    } else if (input.pitch < 0) {
      s.pitch += input.pitch * 0.3 * elevatorAuthority * dt;
    } else {
      s.pitch = lerp(s.pitch, 0.026, 1 - Math.exp(-dt * 2.2));
    }
    // nose wheel cannot be lifted before flying speed
    s.pitch = clamp(s.pitch, 0, 0.19);
    this.flightElev = lerp(this.flightElev || 0, 0, 1 - Math.exp(-dt * 4));

    // --- move along the runway ---
    this.velocity.set(Math.sin(s.yaw) * s.speed, 0, -Math.cos(s.yaw) * s.speed);
    s.pos.x += this.velocity.x * dt;
    s.pos.z += this.velocity.z * dt;
    s.pos.y = surf + this.gearHeight;
    this.groundH = surf;
    this.altitude = s.pos.y;
    this.agl = 0;
    this.onGround = true;
    this.airTime = 0;
    this.justLifted = false;
    if (this.landed) this.landingRoll += s.speed * dt;
    this.wheelSpin += s.speed * dt / 0.5;

    // --- lift-off: rotate to ~8° and reach flying speed ---
    const rotateSpeed = 64 + (1 - this.flaps) * 12;
    if (s.speed > rotateSpeed && s.pitch > 0.10) {
      this.liftOff(surf);
    } else if (s.speed > 112 && s.pitch > 0.05) {
      // well past Vr with back pressure: the wing takes over
      this.liftOff(surf);
    }

    this.bankTurn = 0;
    this.touchdownVs = 0;
  }

  liftOff(surf) {
    const s = this.state;
    this.onGround = false;
    this.landingRoll = 0;
    s.pos.y = surf + this.gearHeight + 0.05;
    this.flightElev = Math.max(this.flightElev, this.pitch * 0.7);
    this.velocity.y = Math.max(this.velocity.y, 3);
    this.airTime = 0;
  }

  /* ------------------------------------------------------------------ */
  /*  Airborne: arcade flight model, lift and touchdown                  */
  /* ------------------------------------------------------------------ */
  airStep(dt, world, input, surf, onRunway, boosting) {
    const s = this.state;

    // ---- target speed for the current throttle ----
    const baseSpeed = 62 + s.throttle * 200;
    // speedbrake (Space) bleeds energy for the descent
    const brakeFactor = input.brake ? 0.62 : 1;
    const targetSpeed = (boosting ? baseSpeed + 105 : baseSpeed) * brakeFactor;
    const accel = boosting ? 0.85 : 0.5;
    s.speed = lerp(s.speed, targetSpeed, 1 - Math.exp(-dt * accel));

    // ---- attitude control (arcade: rates, not forces) ----
    const rollRate = 2.0;
    const pitchRate = 0.95;
    const yawRate = 0.55;

    let rollInput = input.roll;
    if (this.assist && Math.abs(rollInput) < 0.01) rollInput = -s.roll * 0.9;
    s.roll += rollInput * rollRate * dt;
    s.roll = clamp(s.roll, -1.28, 1.28);

    let pitchInput = input.pitch;
    if (this.assist && Math.abs(pitchInput) < 0.01) pitchInput = -s.pitch * 0.8;
    s.pitch += pitchInput * pitchRate * dt;
    s.pitch = clamp(s.pitch, -1.02, 1.02);

    const speedFactor = clamp(s.speed / 150, 0.35, 1.25);
    s.pitch -= (1 - speedFactor) * 0.55 * dt * Math.max(0, Math.sin(s.pitch));

    const bankTurn = Math.sin(s.roll) * (1.55 / Math.max(0.55, speedFactor));
    s.yaw += (bankTurn + input.yaw * yawRate) * dt;
    s.yaw = wrap360(s.yaw / D2R) * D2R;
    this.bankTurn = bankTurn + input.yaw * yawRate;

    // ---- flight path: the nose can point far more steeply than the jet climbs ----
    const elevTarget = clamp(s.pitch, -0.55, 0.55);
    this.flightElev = lerp(this.flightElev || 0, elevTarget, 1 - Math.exp(-dt * 2.4));
    const ce = Math.cos(this.flightElev), se = Math.sin(this.flightElev);
    this.velocity.set(
      Math.sin(s.yaw) * ce * s.speed,
      se * s.speed,
      -Math.cos(s.yaw) * ce * s.speed
    );
    const sink = (1 - Math.cos(s.roll)) * 20;
    this.velocity.y = Math.max(this.velocity.y - sink * 0.6, -s.speed * 0.9);

    // ---- gravity when the wing cannot carry the jet (slow + flaps) ----
    const stallSpeed = 52 * (1 - this.flaps * 0.22);
    if (s.speed < stallSpeed) {
      const deficit = 1 - s.speed / stallSpeed;
      this.velocity.y -= 9.81 * deficit * 2.2 * dt * 8;
    }

    s.pos.addScaledVector(this.velocity, dt);

    this.groundH = surf;
    this.altitude = s.pos.y;
    this.agl = s.pos.y - surf;

    // ---- contact ----
    this.airTime += dt;
    const clearance = this.gearHeight;
    if (s.pos.y < surf + clearance) {
      const verticalSpeed = this.velocity.y;
      s.pos.y = surf + clearance;
      // just after rotation the wheels graze the ground: let it fly away
      if (this.airTime < 0.7 || verticalSpeed > 0.5) {
        this.velocity.y = Math.max(this.velocity.y, 1.5);
        this.flightElev = Math.max(this.flightElev, 0.06);
        return;
      }
      if (this.gear < 0.25) {
        this.crashed = true;
        this.crashReason = 'gear';
        return;
      }
      const levelish = Math.abs(s.roll) < 0.42 && s.pitch > -0.19 && s.pitch < 0.35;
      const onPavement = onRunway || (world.airport && world.airport.onApron(s.pos.x, s.pos.z));
      const hardLimit = onPavement ? 9.5 : 5.0;   // m/s sink rate that breaks the jet
      if (verticalSpeed < -hardLimit || !levelish) {
        this.crashed = true;
        this.crashReason = !levelish ? 'attitude' : 'sink';
        return;
      }
      // ---- touchdown ----
      this.onGround = true;
      this.touchdownVs = verticalSpeed;
      this.landed = true;
      this.landingRoll = 0;
      s.pitch = clamp(s.pitch, 0, 0.08);
      s.roll *= 0.3;
      // contact friction: arrival speed stays, much of the vertical motion goes
      s.speed = Math.max(s.speed * 0.985, 42);
      this.flightElev = 0;
      this.velocity.y = 0;
      this.bankTurn = 0;
      this.wheelSpin = 0;
    }
  }

  updateFX(dt, boosting, camera) {
    const s = this.state;
    const thr = s.throttle;

    // ---- gear retract / extend ----
    if (this.gearParts) {
      const stow = 1 - this.gear;
      for (const gp of this.gearParts) {
        // fold forward/aft and tuck up into the fuselage
        gp.leg.rotation.x = stow * (gp.baseY < -1 ? -1.35 : 1.45);
        gp.leg.position.y = gp.baseY + stow * 1.9;
        gp.leg.position.z = (gp.baseY < -1 ? -3.0 : 5.6) + stow * (gp.baseY < -1 ? 0.5 : -0.9);
        gp.leg.visible = this.gear > 0.06;
        if (this.onGround) {
          gp.wheel.rotation.x = -this.wheelSpin;
          gp.hub.rotation.x = -this.wheelSpin;
        }
      }
    }

    // ---- flaps (trailing edge surfaces deflect with flap setting) ----
    if (this.flapL) {
      const a = this.flaps * 0.5;
      this.flapL.rotation.z = a;
      this.flapR.rotation.z = -a;
    }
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
