// Writes samples/sample-room-scan.json: a fake RoomPlan scan in the same format the iOS app sends.
// Like a real scan, it is in ARKit world space: origin where the phone started, floor ~1.4 m below it.
import fs from 'node:fs';
const FLOOR = -1.42, OX = 0.8, OZ = -2.1, H = 2.6;
// yaw-only transform, column-major 4x4 (simd_float4x4 order)
const T = (x, y, z, yaw = 0) => { const c = Math.cos(yaw), s = Math.sin(yaw); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x + OX, y, z + OZ, 1]; };
const surf = (w, h, x, y, z, yaw, extra = {}) => ({ dimensions: [w, h, 0], transform: T(x, y, z, yaw), ...extra });
const W = 5.2, D = 4.1; // room width (x) and depth (z)
const scan = {
  format: 'previs-scan', version: 1, name: 'Sample living room', source: 'sample',
  walls: [
    surf(W, H, 0, FLOOR + H / 2, -D / 2, 0),            // back
    surf(W, H, 0, FLOOR + H / 2, D / 2, Math.PI),       // front
    surf(D, H, -W / 2, FLOOR + H / 2, 0, Math.PI / 2),  // left
    surf(D, H, W / 2, FLOOR + H / 2, 0, -Math.PI / 2),  // right
  ],
  doors: [surf(0.9, 2.05, 1.6, FLOOR + 1.025, D / 2, Math.PI, { category: 'door' })],
  windows: [surf(1.6, 1.2, -0.6, FLOOR + 1.5, -D / 2, 0, { category: 'window' }), surf(1.1, 1.2, W / 2, FLOOR + 1.5, -0.7, -Math.PI / 2, { category: 'window' })],
  openings: [surf(1.2, 2.2, -W / 2, FLOOR + 1.1, 1.0, Math.PI / 2, { category: 'opening' })],
  objects: [
    { category: 'sofa', dimensions: [2.2, 0.85, 0.95], transform: T(-0.3, FLOOR + 0.425, -1.45, 0) },
    { category: 'table', dimensions: [1.1, 0.45, 0.6], transform: T(-0.3, FLOOR + 0.225, -0.3, 0) },
    { category: 'chair', dimensions: [0.6, 0.9, 0.6], transform: T(1.4, FLOOR + 0.45, -0.4, -0.6) },
    { category: 'storage', dimensions: [1.8, 2.0, 0.45], transform: T(W / 2 - 0.25, FLOOR + 1.0, 1.0, -Math.PI / 2) },
    { category: 'television', dimensions: [1.4, 0.8, 0.08], transform: T(-0.3, FLOOR + 1.2, D / 2 - 0.1, Math.PI) },
    { category: 'table', dimensions: [1.4, 0.75, 0.8], transform: T(-1.6, FLOOR + 0.375, 1.2, 0.3) },
  ],
  floors: [{ dimensions: [W, D, 0], transform: [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, OX, FLOOR, OZ, 1], polygonCorners: [[-W / 2, -D / 2, 0], [W / 2, -D / 2, 0], [W / 2, D / 2, 0], [-W / 2, D / 2, 0]] }],
};
fs.mkdirSync(new URL('../public/samples/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL('../public/samples/sample-room-scan.json', import.meta.url), JSON.stringify(scan, null, 1));
console.log('wrote public/samples/sample-room-scan.json');
