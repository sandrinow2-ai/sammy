import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

import { LOCATIONS, makeProjection, spawnState, hdgToDir } from './locations.js';
import { World } from './world.js';
import { Landmarks } from './landmarks.js';
import { Plane } from './plane.js';
import { HUD } from './hud.js';
import { AudioEngine } from './audio.js';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/* ---------- cinematic grade + vignette pass ---------- */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.42 },
    uSaturation: { value: 1.12 },
    uContrast: { value: 1.05 },
    uTint: { value: new THREE.Color(0xffffff) },
    uDamage: { value: 0 },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform float uVignette, uSaturation, uContrast, uDamage, uTime;
    uniform vec3 uTint;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb * uTint;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSaturation);
      col = (col - 0.5) * uContrast + 0.5;
      vec2 uv = vUv - 0.5;
      float v = 1.0 - dot(uv, uv) * uVignette * 2.2;
      col *= clamp(v, 0.0, 1.0);
      // subtle chromatic edges
      col.r += texture2D(tDiffuse, vUv + uv * 0.0012).r * 0.03;
      col.b += texture2D(tDiffuse, vUv - uv * 0.0012).b * 0.03;
      // damage flash
      col = mix(col, vec3(1.0, 0.32, 0.15), uDamage * 0.55);
      col = max(col, vec3(0.0));
      gl_FragColor = vec4(col, c.a);
    }`,
};

/* ------------------------------------------------------------------ */
class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
      logarithmicDepthBuffer: false,
    });
    this.renderer.setPixelRatio(1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = false;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9cc4e4);
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 1.5, 260000);
    this.camera.rotation.order = 'YXZ';

    this.plane = new Plane();
    this.scene.add(this.plane.root);
    this.hud = new HUD();
    this.audio = new AudioEngine();

    this.settings = {
      locId: LOCATIONS[0].id,
      timeMode: 'golden',
      quality: 'auto',
      fx: 'high',
    };
    this.keys = new Set();
    this.input = { pitch: 0, roll: 0, yaw: 0, throttleUp: false, throttleDown: false, boost: false };
    this.camMode = 0;
    this.camModes = ['chase', 'cockpit', 'wing', 'cinematic'];
    this.state = 'menu'; // menu | loading | flying | paused
    this.timeScale = 1;
    this.world = null;
    this.landmarks = null;
    this.resLabel = '—';
    this.triLabel = '';
    this.frameCount = 0;
    this.camPos = new THREE.Vector3(0, 1000, 0);
    this.camLook = new THREE.Vector3();
    this.damage = 0;
    this.deathTimer = 0;

    this.setupComposer();
    this.setupResize();
    this.buildMenu();
    this.bindKeys();
    this.clock = new THREE.Clock();
    this.renderer.setAnimationLoop((t) => this.loop(t));
  }

  /* ------------------------- rendering setup ---------------------- */
  setupComposer() {
    const size = this.currentSize();
    const rt = new THREE.WebGLRenderTarget(size.w, size.h, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    const bw = Math.max(1, Math.floor(size.w / 4));
    const bh = Math.max(1, Math.floor(size.h / 4));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(bw, bh), 0.52, 0.68, 0.82);
    this.composer.addPass(this.bloom);

    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);

    // tone mapping + sRGB first, then anti-alias the final LDR image
    this.output = new OutputPass();
    this.composer.addPass(this.output);

    this.smaa = new SMAAPass();
    this.composer.addPass(this.smaa);
  }

  currentSize() {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    let h;
    if (this.settings.quality === '4k') h = 2160;
    else if (this.settings.quality === '1440') h = 1440;
    else if (this.settings.quality === '1080') h = 1080;
    else h = clamp(window.innerHeight * Math.min(window.devicePixelRatio || 1, 2), 720, 2160);
    let w = Math.round(h * aspect);
    if (w > 3840) { w = 3840; h = Math.round(w / aspect); }
    return { w, h };
  }

  applyResolution() {
    const { w, h } = this.currentSize();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(1);
    this.composer.setSize(w, h);
    if (this.bloom) this.bloom.setSize(Math.floor(w / 2), Math.floor(h / 2));
    if (this.smaa) this.smaa.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const px = (h / 1080);
    this.resLabel = `${w} × ${h}`;
    if (w >= 3800) this.resLabel += ' · 4K ULTRA';
    this.canvas.style.imageRendering = 'auto';
  }

  setupResize() {
    const onResize = () => {
      if (this.state === 'flying' || this.state === 'paused') this.applyResolution();
      else {
        // menu backdrop uses the same pipeline; keep it modest
        this.renderer.setSize(window.innerWidth, window.innerHeight, false);
        this.composer.setSize(window.innerWidth, window.innerHeight);
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
      }
    };
    window.addEventListener('resize', onResize);
    this.applyResolution();
  }

  setEffects() {
    const on = this.settings.fx === 'high';
    this.bloom.enabled = on;
    this.smaa.enabled = on;
  }

  /* ------------------------------ menu ---------------------------- */
  buildMenu() {
    const wrap = document.getElementById('loccards');
    wrap.innerHTML = '';
    for (const loc of LOCATIONS) {
      const card = document.createElement('div');
      card.className = 'loccard' + (loc.id === this.settings.locId ? ' sel' : '');
      card.dataset.id = loc.id;
      card.innerHTML = `
        <div class="flag">${loc.flag}</div>
        <div class="country">${loc.country}</div>
        <h3>${loc.name}</h3>
        <div class="blurb">${loc.blurb}</div>
        <div class="coords">${Math.abs(loc.lat).toFixed(2)}°${loc.lat >= 0 ? 'N' : 'S'} ${Math.abs(loc.lon).toFixed(2)}°${loc.lon >= 0 ? 'E' : 'W'} · ${loc.region / 1000} km</div>
      `;
      card.addEventListener('click', () => {
        this.settings.locId = loc.id;
        for (const c of wrap.children) c.classList.toggle('sel', c.dataset.id === loc.id);
        this.audio.resume();
        this.audio.blip(640, 0.07);
      });
      wrap.appendChild(card);
    }

    const segs = [
      ['segTime', 'timeMode'],
      ['segQual', 'quality'],
      ['segFx', 'fx'],
    ];
    for (const [id, key] of segs) {
      const seg = document.getElementById(id);
      for (const b of seg.querySelectorAll('button')) {
        b.classList.toggle('on', b.dataset.v === this.settings[key]);
        b.addEventListener('click', () => {
          this.settings[key] = b.dataset.v;
          for (const x of seg.querySelectorAll('button')) x.classList.toggle('on', x === b);
          this.audio.resume();
          this.audio.blip(720, 0.06);
        });
      }
    }

    document.getElementById('flybtn').addEventListener('click', () => {
      this.audio.resume();
      this.start();
    });
    document.getElementById('btnResume').addEventListener('click', () => this.resume());
    document.getElementById('btnRespawn').addEventListener('click', () => { this.resume(); this.respawn(); });
    document.getElementById('btnTime').addEventListener('click', () => this.cycleTime());
    document.getElementById('btnQuit').addEventListener('click', () => this.quitToMenu());
  }

  /* ------------------------------ input --------------------------- */
  bindKeys() {
    window.addEventListener('keydown', (e) => {
      const k = e.key;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Tab'].includes(k)) e.preventDefault();
      if (e.repeat) { this.keys.add(k.toLowerCase()); return; }
      this.keys.add(k.toLowerCase());

      if (this.state === 'flying') {
        switch (k.toLowerCase()) {
          case 'c': this.camMode = (this.camMode + 1) % this.camModes.length; this.audio.blip(880, 0.05); break;
          case 't': this.cycleTime(); break;
          case 'r': this.respawn(); break;
          case 'g':
            this.plane.gearTarget = this.plane.gearTarget > 0.5 ? 0 : 1;
            this.plane.gearAuto = false;
            this.audio.blip(this.plane.gearTarget > 0.5 ? 520 : 380, 0.14);
            break;
          case 'm': this.hud.toggleBigMap(); break;
          case 'v': this.audio.setEnabled(!this.audio.enabled); break;
          case 'l':
            this.plane.assist = !this.plane.assist;
            this.hud.setAssist(this.plane.assist);
            this.audio.blip(this.plane.assist ? 700 : 400, 0.08);
            break;
          case 'escape': this.pause(); break;
          case '+': case '=': this.cycleQuality(1); break;
          case '-': case '_': this.cycleQuality(-1); break;
          default: break;
        }
      } else if (this.state === 'paused') {
        if (k.toLowerCase() === 'escape') this.resume();
      } else if (this.state === 'menu' && k === 'Enter') {
        this.start();
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());
  }

  cycleQuality(dir) {
    const order = ['auto', '1080', '1440', '4k'];
    let i = order.indexOf(this.settings.quality);
    i = (i + dir + order.length) % order.length;
    this.settings.quality = order[i];
    this.applyResolution();
    this.audio.blip(600, 0.06);
  }

  readInput() {
    const k = this.keys;
    const i = this.input;
    i.pitch = (k.has('arrowup') || k.has('i') ? 1 : 0) - (k.has('arrowdown') || k.has('k') ? 1 : 0);
    i.roll = (k.has('arrowright') || k.has('d') ? 1 : 0) - (k.has('arrowleft') || k.has('a') ? 1 : 0);
    i.yaw = (k.has('e') ? 1 : 0) - (k.has('q') ? 1 : 0);
    i.throttleUp = k.has('w');
    i.throttleDown = k.has('s');
    i.boost = k.has('shift');
    // Space is the wheel brake on the ground and speed brake in the air
    i.brake = k.has(' ') || k.has('b');
    return i;
  }

  /* ------------------------------ flow ---------------------------- */
  async start() {
    const loc = LOCATIONS.find((l) => l.id === this.settings.locId) || LOCATIONS[0];
    this.state = 'loading';
    document.getElementById('menu').classList.add('hidden');
    document.getElementById('pause').classList.add('hidden');
    const load = document.getElementById('loading');
    load.classList.remove('hidden');
    document.getElementById('loadloc').textContent = `${loc.flag}  ${loc.name.toUpperCase()}`;
    const bar = document.getElementById('loadbar');
    const msg = document.getElementById('loadmsg');
    const setProgress = (p, m) => {
      bar.style.width = `${Math.round(p * 100)}%`;
      if (m) msg.textContent = m;
    };
    setProgress(0.02, 'Awakening graphics pipeline…');
    await new Promise((r) => setTimeout(r, 60));

    if (this.world) { this.world.dispose(); this.world = null; this.landmarks = null; }
    this.scene.clear();
    this.scene.add(this.plane.root);

    const proj = makeProjection(loc);
    const world = new World(this.scene, loc, proj);
    this.world = world;
    this.loc = loc;
    try {
      await world.build((p, m) => setProgress(0.02 + p * 0.85, m));
    } catch (err) {
      console.error(err);
      setProgress(0.9, 'Terrain failed — using fallback');
    }
    setProgress(0.9, 'Placing landmarks at real coordinates…');
    await new Promise((r) => setTimeout(r, 40));
    this.landmarks = new Landmarks(world).build(loc);

    setProgress(0.97, 'Aligning avionics…');
    this.applyResolution();
    this.setEffects();
    try {
      this.hud.setupWorld(world, loc);
      this.hud.setAssist(this.plane.assist);
    } catch (err) {
      console.error('HUD setup failed', err);
    }
    this.respawn();
    this.hud.show(true);

    // warm up shaders before revealing the scene
    this.updateCamera(0.016, true);
    this.renderer.compile(this.scene, this.camera);
    await new Promise((r) => setTimeout(r, 80));
    setProgress(1, 'Cleared for takeoff');
    await new Promise((r) => setTimeout(r, 260));
    load.classList.add('hidden');
    this.state = 'flying';
    this.audio.setEnabled(true);
    this.audio.resume();
    this.audio.blip(880, 0.1);
  }

  respawn() {
    const loc = this.loc;
    // Start a take-off roll from the threshold of the real runway.
    const ap = this.world.airport;
    const th = ap.thresholdPosition(true);
    this.plane.reset({ hdg: th.hdg });
    this.plane.placeAt(th.x, th.y, th.z);
    this.plane.state.yaw = th.hdg * D2R;
    this.plane.state.speed = 0;
    this.plane.state.throttle = 0;
    this.plane.onGround = true;
    this.plane.brake = true;
    this.plane.crashed = false;
    this.deathTimer = 0;
    this.damage = 0;
    this.takeoffHint = performance.now() + 1400;
    this.camPos.copy(this.plane.state.pos);
    this.camPos.y += 12;
    window.setTimeout(() => { this.camPos.copy(this.plane.state.pos); }, 0);
    this.updateCamera(0.016, true);
    this.hud.setAssist(this.plane.assist);
  }

  crash() {
    if (this.plane.crashed) return;
    this.plane.crashed = true;
    this.audio.crash();
    this.hud.flashCrash();
    this.deathTimer = 0;
    this.deathAt = performance.now();
  }

  pause() {
    if (this.state !== 'flying') return;
    this.state = 'paused';
    document.getElementById('pause').classList.remove('hidden');
  }

  resume() {
    if (this.state !== 'paused') return;
    document.getElementById('pause').classList.add('hidden');
    this.state = 'flying';
    this.clock.getDelta();
  }

  quitToMenu() {
    this.state = 'menu';
    document.getElementById('pause').classList.add('hidden');
    document.getElementById('menu').classList.remove('hidden');
    this.hud.show(false);
    if (this.hud.bigMapOpen) this.hud.toggleBigMap();
    this.audio.setEnabled(false);
    // fresh menu backdrop
    if (this.world) { this.world.dispose(); this.world = null; }
    this.scene.clear();
    this.scene.add(this.plane.root);
    this.scene.background = new THREE.Color(0x0a1220);
  }

  cycleTime() {
    const order = ['golden', 'live', 'noon', 'night'];
    const i = order.indexOf(this.settings.timeMode);
    this.settings.timeMode = order[(i + 1) % order.length];
    this.audio.blip(760, 0.06);
  }

  /* --------------------------- camera ---------------------------- */
  updateCamera(dt, snap = false) {
    const plane = this.plane;
    const st = plane.state;
    const cam = this.camera;
    const mode = this.camModes[this.camMode];
    const speed = st.speed;
    const t = performance.now() * 0.001;

    const fwd = new THREE.Vector3(Math.sin(st.yaw), 0, -Math.cos(st.yaw));
    const right = new THREE.Vector3(Math.cos(st.yaw), 0, Math.sin(st.yaw));

    let targetPos = new THREE.Vector3();
    let lookAt = new THREE.Vector3();

    if (mode === 'chase') {
      const back = 26 + speed * 0.035;
      const up = 7.2 + st.pitch * 3;
      targetPos.copy(st.pos)
        .addScaledVector(fwd, -back)
        .addScaledVector(right, -Math.sin(st.roll) * 3)
        .add(new THREE.Vector3(0, up, 0));
      lookAt.copy(st.pos).addScaledVector(fwd, 60).add(new THREE.Vector3(0, 3, 0));
      // on the ground the jet sits lower, so drop the camera to keep it framed
      if (plane.onGround) targetPos.y = Math.max(st.pos.y + 4.5, targetPos.y - 2.5);
    } else if (mode === 'cockpit') {
      const offset = new THREE.Vector3(0, 2.35, 3.4);
      const rot = new THREE.Euler(st.pitch, -st.yaw, -st.roll, 'YXZ');
      offset.applyEuler(rot);
      targetPos.copy(st.pos).add(offset);
      const dir = new THREE.Vector3(
        Math.sin(st.yaw) * Math.cos(st.pitch),
        Math.sin(st.pitch),
        -Math.cos(st.yaw) * Math.cos(st.pitch)
      );
      lookAt.copy(targetPos).addScaledVector(dir, 200);
      lookAt.x += Math.sin(st.roll) * 40;
    } else if (mode === 'wing') {
      const offset = new THREE.Vector3(-17, 4.2, -3);
      const rot = new THREE.Euler(st.pitch, -st.yaw, -st.roll, 'YXZ');
      offset.applyEuler(rot);
      targetPos.copy(st.pos).add(offset);
      lookAt.copy(st.pos).addScaledVector(fwd, 20);
    } else {
      // cinematic: slow orbit ahead of the jet
      const ang = t * 0.12;
      const dist = 46 + Math.sin(t * 0.21) * 10;
      targetPos.copy(st.pos)
        .addScaledVector(fwd, dist * 0.6)
        .add(new THREE.Vector3(Math.sin(ang) * dist * 0.7, 9 + Math.sin(t * 0.4) * 4, Math.cos(ang) * dist * 0.7));
      lookAt.copy(st.pos).add(new THREE.Vector3(0, 2, 0));
    }

    if (snap) {
      this.camPos.copy(targetPos);
    } else {
      const k = mode === 'cockpit' ? 1 : 1 - Math.exp(-dt * 7.5);
      this.camPos.lerp(targetPos, k);
    }

    // keep the camera out of the terrain
    if (this.world) {
      const gh = this.world.airport ? this.world.airport.surfaceAt(this.camPos.x, this.camPos.z) : this.world.heightAt(this.camPos.x, this.camPos.z);
      const floor = Math.max(gh, 0) + 2.2;
      if (this.camPos.y < floor) this.camPos.y = floor;
    }

    cam.position.copy(this.camPos);
    if (mode === 'cockpit') {
      cam.rotation.set(st.pitch, -st.yaw, -st.roll, 'YXZ');
    } else {
      cam.up.set(0, 1, 0);
      cam.lookAt(lookAt);
      const rollBlend = mode === 'chase' ? 0.28 : 0;
      if (rollBlend) {
        cam.rotateZ(-st.roll * rollBlend);
      }
      // speed shake
      const shake = clamp(speed / 3000, 0, 0.006);
      if (!snap) {
        cam.rotateX((Math.random() - 0.5) * shake);
        cam.rotateY((Math.random() - 0.5) * shake);
      }
    }
    // FOV breathing with speed
    const baseFov = mode === 'cockpit' ? 72 : 64;
    const targetFov = baseFov + clamp((speed - 170) / 12, -4, 16);
    cam.fov += (targetFov - cam.fov) * (snap ? 1 : Math.min(1, dt * 3));
    cam.updateProjectionMatrix();
  }

  /** Take-off / landing coaching messages. */
  updateFlightNotices(dt) {
    const p = this.plane;
    const hud = this.hud;
    let msg = '';
    let tone = 'info';
    if (p.crashed) {
      msg = p.crashReason === 'attitude' ? 'CRASHED — WINGS WERE NOT LEVEL'
        : p.crashReason === 'gear' ? 'CRASHED — LANDED WITH THE GEAR UP'
        : 'CRASHED — DESCENT RATE TOO HIGH';
      tone = 'bad';
      const el0 = hud.el.landHint;
      if (el0) { el0.textContent = msg; el0.className = 'landhint bad on'; }
      return;
    }
    if (p.onGround) {
      const spd = p.state.speed;
      if (p.state.throttle < 0.02 && spd < 1) msg = 'HOLD W FOR THRUST — RUNWAY CLEAR';
      else if (spd < 69) msg = `TAKE-OFF ROLL — ${Math.round(spd * 3.6)} km/h · PULL ↑ AT 250`;
      else if (spd < 82) msg = 'ROTATE NOW — HOLD ↑ TO LIFT THE NOSE';
      else msg = 'AIRBORNE · GEAR RETRACTS AUTOMATICALLY';
    } else if (p.landed && p.landingRoll < 900) {
      const rate = Math.abs(p.touchdownVs);
      msg = rate < 2 ? 'PERFECT LANDING' : rate < 5 ? 'GREAT LANDING · SPACE TO BRAKE' : 'FIRM LANDING · BRAKE WITH SPACE';
      tone = rate < 5 ? 'good' : 'info';
    } else if (p.agl < 220 && p.state.speed < 200 && p.state.throttle < 0.5) {
      msg = 'LANDING — ALIGN WITH RUNWAY, SPACE FOR BRAKES AFTER TOUCHDOWN';
    }
    const el = hud.el.landHint;
    if (!el) return;
    if (el.textContent !== msg) el.textContent = msg;
    el.className = 'landhint ' + tone + (msg ? ' on' : '');
  }

  /* ---------------------------- loop ----------------------------- */
  loop() {
    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);

    if (this.world) {
      this.world.update(dt, this.camera);
      this.sunAcc = (this.sunAcc || 0) + dt;
      if (this.sunAcc > 0.25 || !this.world.sunInfo) {
        this.sunAcc = 0;
        const info = this.world.updateSun(new Date(), this.settings.timeMode);
        if (this.landmarks) this.landmarks.setNight(info.night);
        this.bloom.strength = 0.42 + info.night * 0.55;
        this.renderer.toneMappingExposure = 1.02 + info.night * 0.22 + (info.elevation < 8 && info.elevation > -4 ? 0.1 : 0);
      }
    }

    if (this.state === 'flying') {
      const input = this.readInput();
      const plane = this.plane;
      if (!plane.crashed) {
        plane.update(dt, this.world, input, this.camera);
        if (plane.crashed) this.crash();
        // sonic-boom-like buffeting / damage overlay
        const overG = clamp((plane.gForce - 6) / 4, 0, 1);
        this.damage = clamp(this.damage * 0.92 + overG * dt * 2, 0, 0.35);
      } else {
        this.deathTimer += dt;
        if (this.deathTimer > 1.9) this.respawn();
      }
      this.updateCamera(dt);
      this.updateFlightNotices(dt);
      this.hud.update(dt, {
        plane,
        world: this.world,
        loc: this.loc,
        mode: this.settings.timeMode,
        resLabel: this.resLabel,
        triLabel: `CAM ${this.camModes[this.camMode].toUpperCase()}`,
      });
      this.audio.update(plane, input.boost && plane.state.boost > 0.02 && !plane.crashed);
      this.grade.uniforms.uDamage.value = this.damage + (plane.crashed ? 0.55 : 0);
      this.grade.uniforms.uSaturation.value = 1.12;
    } else if (this.state === 'loading' || this.state === 'menu') {
      // slow showcase orbit for the menu backdrop
      if (!this.world) {
        const t = performance.now() * 0.00012;
        this.camera.position.set(Math.cos(t) * 6000, 3200 + Math.sin(t * 0.7) * 400, Math.sin(t) * 6000);
        this.camera.lookAt(0, 200, 0);
      }
    }
    this.grade.uniforms.uTime.value += dt;

    if (this.world) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this.frameCount++;
  }
}

window.addEventListener('DOMContentLoaded', () => {
  try {
    window.__game = new Game();
  } catch (e) {
    console.error(e);
    document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;bottom:0;left:0;color:#f88;z-index:999;font-size:12px;padding:12px;background:#000c">${e.message}\n${e.stack || ''}</pre>`);
  }
});
