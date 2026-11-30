import * as THREE from 'three';
import { Stage, findSeat, SEATED_EYE, STANDING_EYE } from './scene.js';
import { connect } from './net.js';

const $ = (s) => document.querySelector(s);
const D2R = Math.PI / 180;
const ASPECTS = { '16:9': 16 / 9, '2.39:1': 2.39, '4:3': 4 / 3, '1:1': 1, '9:16': 9 / 16 };
const LENSES = [18, 24, 35, 50, 85];
const STABS = [['〰 Smoothing: off', 60], ['〰 Smoothing: light', 14], ['〰 Smoothing: medium', 6], ['〰 Smoothing: strong', 2.5]];
const TURNS = [['↔ Turn boost: off', 1], ['↔ Turn boost: 2×', 2], ['↔ Turn boost: 3×', 3], ['↔ Turn boost: 4×', 4], ['↔ Turn boost: 5×', 5]];
const SPEEDS = [['🚶 Walk speed: slow', 0.6], ['🚶 Walk speed: normal', 1.6], ['🏃 Walk speed: fast', 4.5]];

const canvas = $('#view');
const stage = new Stage(canvas, { pixelRatio: Math.min(devicePixelRatio, 2), shadowRes: 1024 });
let state = null;

// ---------- camera rig ----------
const pos = new THREE.Vector3(0, 1.6, 7);
const qSensor = new THREE.Quaternion();
const qOut = new THREE.Quaternion();
let haveSensor = false, yawOffset = 0, manualPitch = 0, focal = 35;
let stabI = 1, speedI = 1, turnI = 2;   // default 3×
// turn boost: a small turn of the phone pans the camera further (only left/right; tilt stays 1:1)
let turnAcc = 0, lastH = null;
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// DeviceOrientation (alpha/beta/gamma) -> camera quaternion (same math as three's old DeviceOrientationControls)
const euler = new THREE.Euler(), q0 = new THREE.Quaternion(), zee = new THREE.Vector3(0, 0, 1);
const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // look out the back of the device
function screenAngle() { return ((screen.orientation && screen.orientation.angle) ?? window.orientation ?? 0) * D2R; }
function onOrient(e) {
  if (e.alpha == null) return;
  euler.set(e.beta * D2R, e.alpha * D2R, -e.gamma * D2R, 'YXZ');
  qSensor.setFromEuler(euler).multiply(q1).multiply(q0.setFromAxisAngle(zee, -screenAngle()));
  const h = heading(qSensor); if (lastH != null) turnAcc += wrapA(h - lastH); lastH = h;
  if (!haveSensor) { haveSensor = true; recenter(); qOut.copy(currentTarget()); }
}
const yAxis = new THREE.Vector3(0, 1, 0);
function heading(q) { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q); return Math.atan2(-f.x, -f.z); }
function recenter() { yawOffset = haveSensor ? -heading(qSensor) : 0; manualPitch = 0; turnAcc = 0; }
function currentTarget() {
  if (haveSensor) return new THREE.Quaternion().setFromAxisAngle(yAxis, yawOffset + (TURNS[turnI][1] - 1) * turnAcc).multiply(qSensor);
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(manualPitch, yawOffset, 0, 'YXZ'));
}

// ---------- network ----------
let recOn = false, recSince = 0;
let online = false;
const net = connect('phone', onMsg, (up) => {
  online = up;
  $('#dot').classList.toggle('live', up);
  $('#connTxt').textContent = up ? 'Connected to laptop' : 'Not connected';
  $('#banner').classList.toggle('show', !up);
  if (up) net.send({ t: 'need-state' });
});
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 1800); }
$('#help').onclick = () => $('#helpBox').classList.add('show');
$('#helpClose').onclick = () => $('#helpBox').classList.remove('show');
function onMsg(m) {
  if (m.t === 'state') { const aspectChanged = !state || state.aspect !== m.state.aspect; state = m.state; stage.setState(state); if (aspectChanged) layout(); renderCues(); }
  else if (m.t === 'rec') { recOn = m.on; recSince = m.since || Date.now(); $('#rec').classList.toggle('on', recOn); $('#recT').style.display = recOn ? 'block' : 'none'; }
  else if (m.t === 'peers') { if (m.desktops && !state) net.send({ t: 'need-state' }); }
  else if (m.t === 'lens') { focal = m.f; renderTop(); }
  else if (m.t === 'push') { push = { from: pos.clone(), to: new THREE.Vector3().fromArray(m.to), f0: focal, f1: m.f, t0: performance.now(), dur: m.dur }; glide = null; }
  else if (m.t === 'teleport') {
    if (m.glide) glide = { x: m.p[0], y: m.p[1], z: m.p[2] };
    else { pos.x = m.p[0]; pos.z = m.p[2]; if (m.recenter) pos.y = m.p[1]; }
    if (m.recenter) { recenter(); if (m.yaw != null) yawOffset += m.yaw; }   // aim the way the laptop camera looks
  }
}

// take a person's seat on this phone immediately (same result as the laptop's teleport, without the round trip)
function takeSeatHere(d) {
  const s = findSeat(state.items, d.x, d.z, 1.2);
  if (!s) return;
  glide = { x: s.x, y: s.y, z: s.z };
  recenter(); yawOffset += s.heading;
  focal = d.povFocal ?? 18; renderTop();
  seated = true; $('#sit').textContent = '🧍 Stand up';
}

// ---------- cue buttons: people waiting for "action" (e.g. walk over and sit) ----------
let cueKey = '';
function renderCues() {
  const held = state.items.filter((d) => d.type === 'person' && (d.takeSeat ? d.hideAt == null : d.hold));
  if (state.items.some((d) => d.looker) && !state.items.some((d) => d.takeSeat && d.hideAt == null)) held.push({ id: '__push', label: state.pushLabel || 'Push in' });
  const key = held.map((d) => d.id + (d.label || '')).join();
  if (key === cueKey) return;
  cueKey = key;
  const box = $('#cues'); box.innerHTML = '';
  for (const d of held) {
    const b = document.createElement('button');
    b.textContent = '▶ ' + (d.label || 'Go');
    b.onclick = () => {
      if (!online) return toast('Not connected to the laptop yet');
      if (d.takeSeat) takeSeatHere(d);   // move right away; the laptop confirms with the same move
      net.send({ t: 'go', id: d.id });
    };
    box.append(b);
  }
}

// ---------- joysticks ----------
function joystick(node, vertical = false) {
  const knob = node.querySelector('.knob'), v = { x: 0, y: 0 };
  let pid = null;
  const move = (e) => {
    const r = node.getBoundingClientRect();
    const R = (vertical ? r.height : r.width) / 2 - 20;
    let dx = vertical ? 0 : (e.clientX - (r.left + r.width / 2)) / R;
    let dy = (e.clientY - (r.top + r.height / 2)) / R;
    const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
    knob.style.transform = `translate(${dx * R}px, ${dy * R}px)`;
    const curve = (a) => (Math.abs(a) < 0.08 ? 0 : Math.sign(a) * ((Math.abs(a) - 0.08) / 0.92) ** 2);
    v.x = curve(dx); v.y = curve(-dy);
  };
  node.addEventListener('pointerdown', (e) => { e.preventDefault(); pid = e.pointerId; node.setPointerCapture(pid); move(e); });
  node.addEventListener('pointermove', (e) => { if (e.pointerId === pid) move(e); });
  const end = (e) => { if (e.pointerId !== pid) return; pid = null; v.x = v.y = 0; knob.style.transform = ''; };
  node.addEventListener('pointerup', end); node.addEventListener('pointercancel', end);
  return v;
}
const joyMove = joystick($('#joyL'));
const joyH = joystick($('#joyH'), true);
const joyZ = joystick($('#joyZ'), true); // zoom rocker: thumb up = zoom in
let zoomWas = 0;

// ---------- drag to pan, pinch to zoom (on the image) ----------
const touches = new Map();
let pinch0 = null;
canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); pinch0 = null; });
canvas.addEventListener('pointermove', (e) => {
  const p = touches.get(e.pointerId); if (!p) return;
  if (touches.size === 1) {
    yawOffset -= (e.clientX - p.x) * 0.004;
    if (!haveSensor) manualPitch = THREE.MathUtils.clamp(manualPitch - (e.clientY - p.y) * 0.004, -1.5, 1.5);
  }
  p.x = e.clientX; p.y = e.clientY;
  if (touches.size === 2) {
    const [a, b] = [...touches.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch0) focal = THREE.MathUtils.clamp(pinch0.f * (d / pinch0.d), 12, 200);
    else pinch0 = { d, f: focal };
  }
});
const lift = (e) => { touches.delete(e.pointerId); pinch0 = null; renderTop(); };
canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
document.addEventListener('gesturestart', (e) => e.preventDefault());

// ---------- top bar ----------
function renderTop() {
  const L = $('#lenses'); L.innerHTML = '';
  for (const f of LENSES) {
    const b = document.createElement('button');
    b.className = 'pill' + (Math.abs(focal - f) < 0.5 ? ' on' : ''); b.textContent = f;
    b.onclick = () => { focal = f; renderTop(); };
    L.append(b);
  }
  $('#stab').textContent = STABS[stabI][0];
  $('#speed').textContent = SPEEDS[speedI][0];
  $('#turn').textContent = TURNS[turnI][0];
}
$('#stab').onclick = () => { stabI = (stabI + 1) % STABS.length; renderTop(); };
$('#turn').onclick = () => {
  yawOffset += (TURNS[turnI][1] - 1) * turnAcc; turnAcc = 0;   // keep the picture where it is when switching
  turnI = (turnI + 1) % TURNS.length; renderTop();
};
$('#speed').onclick = () => { speedI = (speedI + 1) % SPEEDS.length; renderTop(); };
$('#center').onclick = () => { recenter(); toast('Now facing the set'); };
// POV sit / stand: glide to the nearest chair at seated eye height, facing the way it faces
let seated = false, glide = null, push = null;
$('#sit').onclick = () => {
  // Sit takes blue's place when her seat is waiting: she vanishes and you are in her chair
  const pending = !seated && state?.items.find((d) => d.takeSeat && d.hideAt == null);
  if (pending) {
    if (!online) return toast('Not connected to the laptop yet');
    takeSeatHere(pending); net.send({ t: 'go', id: pending.id });
    toast(`You took ${pending.label?.match(/Take (\w+)'s/)?.[1] || 'their'}'s seat`);
    return;
  }
  seated = !seated;
  if (seated) {
    const s = findSeat(state?.items, pos.x, pos.z);
    glide = s ? { x: s.x, y: s.y, z: s.z } : { x: pos.x, y: SEATED_EYE, z: pos.z };
    if (s) yawOffset += s.heading - heading(qOut);
  } else glide = { x: pos.x, y: STANDING_EYE, z: pos.z };
  $('#sit').textContent = seated ? '🧍 Stand up' : '🪑 Sit down';
  toast(seated ? 'Sitting' : 'Standing');
  $('#sit').classList.toggle('on', seated);
};
$('#reset').onclick = () => {
  if (!online) return toast('Not connected to the laptop yet');
  seated = false; glide = null; push = null;
  $('#sit').textContent = '🪑 Sit down'; $('#sit').classList.remove('on');
  net.send({ t: 'reset' });
  toast('Scene reset to the start');
};
$('#rec').onclick = () => net.send({ t: 'rec', on: !recOn });

// ---------- layout: letterbox to the desktop's recording aspect ----------
function layout() {
  const W = innerWidth, H = innerHeight;
  const a = ASPECTS[state?.aspect] || W / H;
  let w = W, h = W / a; if (h > H) { h = H; w = H * a; }
  Object.assign(canvas.style, { width: w + 'px', height: h + 'px', left: (W - w) / 2 + 'px', top: (H - h) / 2 + 'px' });
  stage.setSize(Math.round(w), Math.round(h));
}
addEventListener('resize', layout);
screen.orientation?.addEventListener?.('change', () => setTimeout(layout, 100));

// ---------- start (iOS needs a tap to grant motion access) ----------
$('#go').onclick = async () => {
  if (!isSecureContext) { $('#startMsg').textContent = 'Open this page over https:// so the motion sensors work.'; }
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== 'granted') { $('#startMsg').textContent = 'Motion access was denied. In Safari, reload and allow it. You can still aim by dragging.'; }
    }
  } catch (e) { console.warn(e); }
  addEventListener('deviceorientation', onOrient);
  try { await navigator.wakeLock?.request('screen'); } catch {}
  $('#start').remove();
};

// ---------- loop ----------
let last = performance.now(), lastSend = 0, subWas = null;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  // rotation with stabilizer
  qOut.slerp(currentTarget(), 1 - Math.exp(-dt * STABS[stabI][1]));
  // translation relative to where the camera points
  const h = heading(qOut), sp = SPEEDS[speedI][1] * dt;
  pos.x += (-Math.sin(h) * joyMove.y + Math.cos(h) * joyMove.x) * sp;
  pos.z += (-Math.cos(h) * joyMove.y - Math.sin(h) * joyMove.x) * sp;
  pos.y = Math.max(0.05, pos.y + joyH.y * sp * 0.6);
  if (push) {
    const u = Math.min(1, (performance.now() - push.t0) / 1000 / push.dur), e = 1 - (1 - u) ** 4;
    pos.lerpVectors(push.from, push.to, e); focal = push.f0 + (push.f1 - push.f0) * e;
    if (u >= 1) { push = null; renderTop(); }
  }
  if (glide) { const g = 1 - Math.exp(-dt * 3.5); pos.x += (glide.x - pos.x) * g; pos.y += (glide.y - pos.y) * g; pos.z += (glide.z - pos.z) * g; if (Math.abs(glide.y - pos.y) + Math.abs(glide.x - pos.x) + Math.abs(glide.z - pos.z) < 0.01) glide = null; }
  // zoom rocker: rate control, further push = faster zoom
  if (joyZ.y) focal = THREE.MathUtils.clamp(focal * Math.exp(joyZ.y * 0.7 * dt), 12, 200);
  if (!joyZ.y && zoomWas) renderTop();
  zoomWas = joyZ.y;

  stage.camera.position.copy(pos); stage.camera.quaternion.copy(qOut); stage.setFocal(focal);
  if (state) { stage.update(); stage.render(); }

  if (now - lastSend > 16 && net.buffered < 32768) {
    lastSend = now;
    net.send({ t: 'pose', p: pos.toArray().map((v) => +v.toFixed(4)), q: qOut.toArray().map((v) => +v.toFixed(5)), f: +focal.toFixed(2) });
  }
  $('#hud').textContent = `${Math.round(focal)}mm lens · ${pos.y.toFixed(2)} m high${haveSensor ? '' : ' · drag to aim'}`;
  // script subtitle: the story line playing now
  if (state?.script?.length) { const t = stage.time(); let cur = '', ent = null; for (const l of state.script) if (t >= l.t) { cur = l.text; ent = l; } else break; if (cur !== subWas) { subWas = cur; $('#sub').innerHTML = ent ? `<div>${(ent.line || ent.text).replace(/</g, '&lt;')}</div>${ent.cam ? `<div style="font-size:12px;color:#9fe8df;margin-top:2px">🎥 ${ent.cam.replace(/</g, '&lt;')}</div>` : ''}` : ''; $('#sub').style.display = cur ? '' : 'none'; } }
  if (recOn) { const s = (Date.now() - recSince) / 1000; $('#recT').textContent = `● REC ${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; }
  requestAnimationFrame(frame);
}
renderTop(); layout();
requestAnimationFrame(frame);
