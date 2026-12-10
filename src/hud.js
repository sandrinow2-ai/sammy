// Instrumentation: ADI, heading tape, throttle, minimap, live flight data.
import { sunPosition } from './world.js';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const pad2 = (n) => String(n).padStart(2, '0');
const pad3 = (n) => String(Math.round(n)).padStart(3, '0');

export class HUD {
  constructor() {
    this.el = {
      hud: document.getElementById('hud'),
      loc: document.getElementById('hLoc'),
      localTime: document.getElementById('hLocalTime'),
      utc: document.getElementById('hUtc'),
      sun: document.getElementById('hSun'),
      res: document.getElementById('hRes'),
      fps: document.getElementById('hFps'),
      tri: document.getElementById('hTri'),
      spd: document.getElementById('hSpd'),
      spd2: document.getElementById('hSpd2'),
      alt: document.getElementById('hAlt'),
      alt2: document.getElementById('hAlt2'),
      vs: document.getElementById('vs'),
      hdgTxt: document.getElementById('hHdgTxt'),
      thrFill: document.getElementById('thrfill'),
      boostFill: document.getElementById('boostfill'),
      thrVal: document.getElementById('thrval'),
      mapCoord: document.getElementById('mapcoord'),
      warn: document.getElementById('warn'),
      assist: document.getElementById('assistTag'),
      crash: document.getElementById('crashflash'),
      landHint: document.getElementById('landhint'),
      gearLamp: document.getElementById('gearLamp'),
      flapLamp: document.getElementById('flapLamp'),
    };
    this.adi = document.getElementById('adi');
    this.adiCtx = this.adi.getContext('2d');
    this.tape = document.getElementById('headingtape');
    this.tapeCtx = this.tape.getContext('2d');
    this.map = document.getElementById('minimap');
    this.mapCtx = this.map.getContext('2d');
    this.bigMap = null;
    // cache of the map backdrop
    this.mapBack = document.createElement('canvas');
    this.mapBack.width = this.map.width;
    this.mapBack.height = this.map.height;
    const mctx = this.mapBack.getContext('2d');
    mctx.fillStyle = '#04131f';
    mctx.fillRect(0, 0, this.map.width, this.map.height);
    this.timeAcc = 0;
    this.fpsAcc = 0;
    this.fpsFrames = 0;
    this.fpsValue = 0;
  }

  show(v) {
    this.el.hud.classList.toggle('on', v);
  }

  setupWorld(world, loc) {
    this.world = world;
    this.loc = loc;
    this.el.loc.textContent = `${loc.name.toUpperCase()}`;
    this.drawMapBackdrop();
    this.buildBigMap();
  }

  drawMapBackdrop() {
    const { world, loc } = this;
    const ctx = this.mapBack.getContext('2d');
    const S = this.mapBack.width;
    ctx.clearRect(0, 0, S, S);

    // sea
    const g = ctx.createLinearGradient(0, 0, 0, S);
    g.addColorStop(0, '#08243f');
    g.addColorStop(1, '#041524');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);

    // land from the exact mask used by the terrain, recoloured sea / land
    const src = world.maskCanvas;
    if (src) {
      const tmp = document.createElement('canvas');
      tmp.width = tmp.height = 1024;
      const tctx = tmp.getContext('2d');
      tctx.fillStyle = '#000';
      tctx.fillRect(0, 0, 1024, 1024);
      tctx.drawImage(src, 0, 0, 1024, 1024);
      const img = tctx.getImageData(0, 0, 1024, 1024);
      for (let i = 0; i < img.data.length; i += 4) {
        const l = img.data[i] / 255;
        img.data[i] = 6 + l * 44;
        img.data[i + 1] = 26 + l * 42;
        img.data[i + 2] = 44 + l * 8;
        img.data[i + 3] = 255;
      }
      tctx.putImageData(img, 0, 0);
      ctx.drawImage(tmp, 0, 0, S, S);
    }

    // graticule
    ctx.strokeStyle = 'rgba(120,200,255,0.13)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      const p = (i / 6) * S;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, S); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(S, p); ctx.stroke();
    }

    // border
    ctx.strokeStyle = 'rgba(79,210,255,0.5)';
    ctx.strokeRect(0.5, 0.5, S - 1, S - 1);
    ctx.fillStyle = 'rgba(4,10,18,0.92)';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(24, 0); ctx.lineTo(0, 24); ctx.fill();
    ctx.fillStyle = '#4fd2ff';
    ctx.font = 'bold 13px Segoe UI, sans-serif';
    ctx.fillText('N', 4, 16);
    this.mapScale = S;
  }

  buildBigMap() {
    if (this.bigMap) this.bigMap.remove();
    const wrap = document.createElement('div');
    wrap.id = 'bigmapwrap';
    wrap.style.cssText = `position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(2,6,12,.78);z-index:30;backdrop-filter:blur(3px)`;
    const box = document.createElement('div');
    box.style.cssText = 'position:relative;padding:14px;background:rgba(8,14,24,.9);border:1px solid rgba(79,210,255,.35);border-radius:14px;box-shadow:0 20px 70px rgba(0,0,0,.7)';
    const c = document.createElement('canvas');
    const size = Math.min(window.innerWidth, window.innerHeight) * 0.82;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.round(size * dpr);
    c.height = Math.round(size * dpr);
    c.style.width = size + 'px';
    c.style.height = size + 'px';
    c.style.display = 'block';
    c.style.borderRadius = '8px';
    box.appendChild(c);
    const lab = document.createElement('div');
    lab.textContent = 'M · CLOSE MAP';
    lab.style.cssText = 'position:absolute;bottom:20px;left:22px;font:600 11px Segoe UI,sans-serif;letter-spacing:.18em;color:#8fc6e8';
    box.appendChild(lab);
    wrap.appendChild(box);
    document.body.appendChild(wrap);
    this.bigMap = wrap;
    this.bigCanvas = c;
    this.bigDpr = dpr;
  }

  toggleBigMap() {
    if (!this.bigMap) return;
    const on = this.bigMap.style.display !== 'flex';
    this.bigMap.style.display = on ? 'flex' : 'none';
    this.bigMapOpen = on;
    if (on) this.drawBigMap();
  }

  drawBigMap() {
    if (!this.bigMapOpen) return;
    const c = this.bigCanvas;
    const ctx = c.getContext('2d');
    const S = c.width;
    ctx.drawImage(this.mapBack, 0, 0, S, S);
    this.drawMarkers(ctx, S, true);
    this.drawPlaneIcon(ctx, this.mapBack.width ? S : S, true);
  }

  drawMarkers(ctx, S, big) {
    const { world, loc } = this;
    ctx.save();
    for (const lm of loc.landmarks || []) {
      let lat = lm.lat, lon = lm.lon;
      if (lm.type === 'skyline' && lm.centers && lm.centers.length) { lat = lm.centers[0].lat; lon = lm.centers[0].lon; }
      if (lm.type === 'bridgeGG' || lm.type === 'bridgeCable' || lm.type === 'bridgeArch') {
        lat = (lm.a.lat + lm.b.lat) / 2; lon = (lm.a.lon + lm.b.lon) / 2;
      }
      if (lat === undefined) continue;
      const p = world.proj.toLocal(lat, lon);
      const u = (p.x + world.R / 2) / world.R;
      const v = (p.z + world.R / 2) / world.R;
      const x = u * S, y = v * S;
      const r = big ? 7 : 3.6;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,179,71,.9)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.8)';
      ctx.lineWidth = big ? 1.6 : 1;
      ctx.stroke();
      if (big) {
        ctx.fillStyle = 'rgba(255,255,255,.92)';
        ctx.font = '600 13px Segoe UI, sans-serif';
        ctx.fillText(lm.name || '', x + 12, y + 5);
      }
    }
    ctx.restore();
  }

  /** Runway strip + final-approach guide line on the map. */
  drawAirport(ctx, S) {
    const ap = this.world && this.world.airport;
    if (!ap || !ap.info) return;
    const i = ap.info;
    const big = S > 400;
    const toPx = (x, z) => [((x + this.world.R / 2) / this.world.R) * S, ((z + this.world.R / 2) / this.world.R) * S];

    // extended centreline out to 8 km before the threshold
    const th = ap.thresholdPosition(true);
    const back = 8000;
    const [tx, ty] = toPx(th.x, th.z);
    const [ex, ey] = toPx(th.x - i.fwd.x * back, th.z - i.fwd.z * back);
    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = 'rgba(140,255,190,0.55)';
    ctx.lineWidth = big ? 2 : 1.2;
    ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.setLineDash([]);

    // runway bar
    const [ax, ay] = toPx(i.x - i.fwd.x * i.halfLength, i.z - i.fwd.z * i.halfLength);
    const [bx, by] = toPx(i.x + i.fwd.x * i.halfLength, i.z + i.fwd.z * i.halfLength);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = big ? 5 : 3;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    ctx.strokeStyle = 'rgba(79,210,255,.85)';
    ctx.lineWidth = big ? 2 : 1;
    ctx.strokeRect(tx - 4, ty - 4, 8, 8);
    if (big) {
      ctx.fillStyle = '#eaffff';
      ctx.font = '700 12px Segoe UI, sans-serif';
      ctx.fillText(`${i.icao} RWY ${String(Math.round(i.hdg / 10) || 36).padStart(2, '0')}`, bx + 10, by + 4);
      ctx.fillText(`${Math.round(i.length)} m`, ax + 10, ay + 16);
    }
    ctx.restore();
  }

  drawPlaneIcon(ctx, S) {
    const { world, plane } = this;
    const px = plane.state.pos.x, pz = plane.state.pos.z;
    const u = (px + world.R / 2) / world.R;
    const v = (pz + world.R / 2) / world.R;
    const x = clamp(u, 0, 1) * S, y = clamp(v, 0, 1) * S;
    const hdg = plane.state.yaw / D2R;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(hdg * D2R);
    // view cone
    const grd = ctx.createLinearGradient(0, 0, 0, -S * 0.09);
    grd.addColorStop(0, 'rgba(79,210,255,.35)');
    grd.addColorStop(1, 'rgba(79,210,255,0)');
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-S * 0.045, -S * 0.1);
    ctx.lineTo(S * 0.045, -S * 0.1);
    ctx.closePath();
    ctx.fillStyle = grd;
    ctx.fill();
    // arrow
    const k = S / 216;
    ctx.beginPath();
    ctx.moveTo(0, -7 * k);
    ctx.lineTo(5 * k, 6 * k);
    ctx.lineTo(0, 3 * k);
    ctx.lineTo(-5 * k, 6 * k);
    ctx.closePath();
    ctx.fillStyle = '#4fd2ff';
    ctx.shadowColor = '#4fd2ff';
    ctx.shadowBlur = 10;
    ctx.fill();
    ctx.strokeStyle = '#eaffff';
    ctx.lineWidth = 1.2 * k;
    ctx.stroke();
    ctx.restore();
  }

  update(dt, ctx) {
    const { plane, world, loc, mode } = ctx;
    this.plane = plane;
    this.mode = mode;
    this.timeAcc += dt;
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc > 0.5) {
      this.fpsValue = this.fpsFrames / this.fpsAcc;
      this.fpsAcc = 0; this.fpsFrames = 0;
    }

    const st = plane.state;
    const hdg = ((st.yaw / D2R) % 360 + 360) % 360;
    const speedKmh = st.speed * 3.6;
    const altM = st.pos.y;
    const vs = plane.velocity.y;
    const geo = world.proj.toGeo(st.pos.x, st.pos.z);

    // numbers (10 Hz is plenty)
    if (this.timeAcc > 0.08) {
      this.timeAcc = 0;
      this.el.spd.textContent = Math.round(speedKmh);
      this.el.spd2.textContent = `${Math.round(st.speed * 1.94384)} kt · M ${(st.speed / 296).toFixed(2)}`;
      this.el.alt.textContent = Math.round(altM).toLocaleString('en-US');
      this.el.alt2.textContent = `${Math.round(altM * 3.28084).toLocaleString('en-US')} ft · AGL ${Math.max(0, Math.round(plane.agl))} m`;
      this.el.alt2.dataset.base = this.el.alt2.textContent;
      this.el.vs.textContent = `${vs >= 0 ? '+' : ''}${Math.round(vs)} m/s`;
      this.el.vs.className = 'sub ' + (vs >= 1 ? 'up' : vs <= -1 ? 'down' : '');
      this.el.hdgTxt.textContent = `${pad3(hdg)}°`;
      this.el.thrFill.style.height = `${Math.round(st.throttle * 100)}%`;
      this.el.boostFill.style.height = `${Math.round(st.boost * 100)}%`;
      this.el.thrVal.textContent = `${Math.round(st.throttle * 100)}%`;
      this.el.mapCoord.textContent = `${geo.lat.toFixed(4)}°${geo.lat >= 0 ? 'N' : 'S'}  ${Math.abs(geo.lon).toFixed(4)}°${geo.lon >= 0 ? 'E' : 'W'}`;
      this.el.fps.textContent = `${Math.round(this.fpsValue)} fps`;
      this.el.res.textContent = ctx.resLabel;
      this.el.tri.textContent = ctx.triLabel || '';
      if (this.el.alt2 && world.airport && !plane.onGround) {
        const ap = world.airport;
        const c = ap.localCoords(plane.state.pos.x, plane.state.pos.z);
        const th = -ap.info.halfLength;
        const dist = Math.hypot(c.along - th, c.across) / 1000;
        this.el.alt2.textContent = `${Math.round(altM * 3.28084).toLocaleString('en-US')} ft · RWY ${dist.toFixed(1)} km`;
      }
    }

    // clock (real live local time at destination)
    if (Math.floor(performance.now() / 500) !== this._clockTick) {
      this._clockTick = Math.floor(performance.now() / 500);
      const now = new Date();
      try {
        const f = new Intl.DateTimeFormat('en-GB', {
          timeZone: loc.tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
        });
        this.el.localTime.textContent = `${f.format(now)} local`;
      } catch {
        this.el.localTime.textContent = `${pad2(now.getUTCHours())}:${pad2(now.getUTCMinutes())} local`;
      }
      this.el.utc.textContent = `UTC ${pad2(now.getUTCHours())}:${pad2(now.getUTCMinutes())}`;
      const s = world.sunInfo || { elevation: 20, azimuth: 180 };
      this.el.sun.textContent = s.elevation > 0
        ? `☀ ${s.elevation.toFixed(1)}° up`
        : `☾ ${Math.abs(s.elevation).toFixed(1)}° down`;
    }

    // warnings
    let warn = '';
    if (!plane.crashed) {
      const agl = plane.agl;
      if (agl < 150 && st.pitch < 0.02) warn = 'PULL UP';
      else if (st.speed < 90) warn = 'LOW SPEED';
      else if (Math.abs(plane.gForce) > 7) warn = 'OVER G';
    }
    if (this.el.warn.textContent !== warn) {
      this.el.warn.textContent = warn;
      this.el.warn.classList.toggle('show', !!warn);
    }

    // gear / flap annunciators
    if (this.el.gearLamp) {
      const down = plane.gear > 0.6;
      this.el.gearLamp.className = down ? 'on' : '';
      this.el.gearLamp.textContent = down ? 'GEAR DOWN' : 'GEAR UP';
      const flapsOn = plane.flaps > 0.35;
      this.el.flapLamp.className = flapsOn ? 'on' : '';
      this.el.flapLamp.textContent = flapsOn ? 'FLAPS' : 'FLAPS UP';
    }

    this.drawADI(st);
    this.drawTape(hdg);
    this.drawMinimap();
  }

  drawADI(st) {
    const c = this.adi, ctx = this.adiCtx;
    const W = c.width, H = c.height;
    const cx = W / 2, cy = H / 2, R = W / 2 - 4;
    ctx.clearRect(0, 0, W, H);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    // sky / ground
    const pitchPx = st.pitch / D2R * 3.0;
    const rollRad = st.roll;
    const horizonY = cy + pitchPx;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-rollRad);
    const grad = ctx.createLinearGradient(0, horizonY - 260, 0, horizonY);
    grad.addColorStop(0, '#1d5ea8');
    grad.addColorStop(1, '#63a6e6');
    ctx.fillStyle = grad;
    ctx.fillRect(-R * 3, horizonY - R * 4, R * 6, R * 4);
    const g2 = ctx.createLinearGradient(0, horizonY, 0, horizonY + 260);
    g2.addColorStop(0, '#8a6a3e');
    g2.addColorStop(1, '#4a3620');
    ctx.fillStyle = g2;
    ctx.fillRect(-R * 3, horizonY, R * 6, R * 4);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-R * 3, horizonY);
    ctx.lineTo(R * 3, horizonY);
    ctx.stroke();

    // pitch ladder
    ctx.font = '11px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 1.6;
    for (let p = -40; p <= 40; p += 5) {
      if (p === 0) continue;
      const y = horizonY - p * 3.0;
      if (y < -20 || y > H + 20) continue;
      const half = p % 10 === 0 ? 34 : 17;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.moveTo(-half, y);
      ctx.lineTo(-12, y);
      ctx.moveTo(12, y);
      ctx.lineTo(half, y);
      ctx.stroke();
      if (p % 10 === 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.fillText(String(Math.abs(p)), half + 16, y + 4);
        ctx.fillText(String(Math.abs(p)), -half - 16, y + 4);
      }
    }
    ctx.restore();

    // centre aircraft symbol
    ctx.strokeStyle = '#ffcf5a';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(cx - 46, cy);
    ctx.lineTo(cx - 16, cy);
    ctx.moveTo(cx + 16, cy);
    ctx.lineTo(cx + 46, cy);
    ctx.moveTo(cx - 16, cy);
    ctx.lineTo(cx - 8, cy + 10);
    ctx.moveTo(cx + 16, cy);
    ctx.lineTo(cx + 8, cy + 10);
    ctx.stroke();
    ctx.fillStyle = '#ffcf5a';
    ctx.beginPath(); ctx.arc(cx, cy, 2.6, 0, 7); ctx.fill();

    ctx.restore();

    // bank scale
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = 'rgba(255,255,255,.75)';
    ctx.lineWidth = 2;
    for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
      const ang = (a - 90) * D2R;
      const len = a % 30 === 0 ? 11 : 6;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * (R - 2), Math.sin(ang) * (R - 2));
      ctx.lineTo(Math.cos(ang) * (R - 2 - len), Math.sin(ang) * (R - 2 - len));
      ctx.stroke();
    }
    // bank pointer
    const bp = (st.roll / D2R - 90) * D2R;
    ctx.fillStyle = '#ffcf5a';
    ctx.beginPath();
    const bx = Math.cos(bp) * (R - 12), by = Math.sin(bp) * (R - 12);
    ctx.arc(bx, by, 5, 0, 7);
    ctx.fill();
    ctx.restore();

    // rim
    ctx.strokeStyle = 'rgba(79,210,255,.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    // speed / altitude reference boxes
    ctx.fillStyle = 'rgba(4,10,18,.7)';
    ctx.fillRect(cx - 30, cy - R - 2, 60, 16);
    ctx.fillStyle = '#bff0ff';
    ctx.font = '600 11px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${((st.yaw / D2R) % 360 + 360) % 360 | 0}°`, cx, cy - R + 10);
  }

  drawTape(hdg) {
    const c = this.tape, ctx = this.tapeCtx;
    const W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(4,10,18,.62)';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(79,210,255,.25)';
    ctx.strokeRect(0.5, 0.5, W - 1, H - 1);

    const ppd = 4.2;
    const cx = W / 2;
    ctx.textAlign = 'center';
    for (let d = -60; d <= 60; d += 5) {
      const deg = Math.round((hdg + d) / 5) * 5;
      const rel = ((deg - hdg + 540) % 360) - 180;
      if (Math.abs(rel) > 60) continue;
      const x = cx + rel * ppd;
      const major = deg % 10 === 0;
      ctx.strokeStyle = major ? 'rgba(255,255,255,.85)' : 'rgba(255,255,255,.35)';
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x, H - 2);
      ctx.lineTo(x, H - (major ? 14 : 8));
      ctx.stroke();
      if (deg % 30 === 0) {
        let label = String(((deg % 360) + 360) % 360 / 10).padStart(2, '0');
        // compass letters
        const n = ((deg % 360) + 360) % 360;
        if (n === 0) label = 'N';
        else if (n === 90) label = 'E';
        else if (n === 180) label = 'S';
        else if (n === 270) label = 'W';
        ctx.fillStyle = '#cfeaff';
        ctx.font = '600 13px Segoe UI, sans-serif';
        ctx.fillText(label, x, 17);
      }
    }
    // centre marker
    ctx.fillStyle = '#ffcf5a';
    ctx.beginPath();
    ctx.moveTo(cx, H - 3);
    ctx.lineTo(cx - 6, H - 14);
    ctx.lineTo(cx + 6, H - 14);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#04121e';
    ctx.font = '700 12px Segoe UI, sans-serif';
    ctx.fillText(String(Math.round(hdg) % 360).padStart(3, '0'), cx, H - 20);
  }

  drawMinimap() {
    const ctx = this.mapCtx;
    const S = this.map.width;
    ctx.clearRect(0, 0, S, S);
    ctx.drawImage(this.mapBack, 0, 0);
    this.drawAirport(ctx, S);
    // route marker to nearest landmark
    this.drawMarkers(ctx, S, false);
    this.drawPlaneIcon(ctx, S);
    if (this.bigMapOpen) this.drawBigMap();
  }

  flashCrash() {
    const el = this.el.crash;
    el.style.opacity = '0.9';
    setTimeout(() => { el.style.opacity = '0'; }, 140);
    setTimeout(() => { el.style.opacity = '0.6'; }, 280);
    setTimeout(() => { el.style.opacity = '0'; }, 420);
  }

  setAssist(on) {
    this.el.assist.classList.toggle('off', !on);
  }
}
