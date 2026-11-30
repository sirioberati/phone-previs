// Phone Previs — local server.
// Desktop:  http://localhost:8080          (localhost counts as a secure context)
// Phone:    https://<your-LAN-IP>:8443/phone (HTTPS is required for motion sensors on iOS)
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { teinRoute } from './tein.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.join(__dirname, 'public');
const HTTP_PORT = Number(process.env.PORT) || 8080;
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 8443;

const ips = Object.values(os.networkInterfaces())
  .flat()
  .filter((i) => i && i.family === 'IPv4' && !i.internal)
  .map((i) => i.address);

// ---- self-signed certificate (regenerated when the LAN IP changes) ----
const certDir = path.join(__dirname, '.cert');
const keyPath = path.join(certDir, 'key.pem');
const certPath = path.join(certDir, 'cert.pem');
const ipStamp = path.join(certDir, 'ips.txt');
fs.mkdirSync(certDir, { recursive: true });
const stamp = ips.join(',');
if (!fs.existsSync(certPath) || !fs.existsSync(ipStamp) || fs.readFileSync(ipStamp, 'utf8') !== stamp) {
  const san = ['DNS:localhost', 'IP:127.0.0.1', ...ips.map((i) => 'IP:' + i)].join(',');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', keyPath, '-out', certPath, '-days', '825',
    '-subj', '/CN=Phone Previs (local)', '-addext', `subjectAltName=${san}`,
  ], { stdio: 'ignore' });
  fs.writeFileSync(ipStamp, stamp);
}

// ---- static files ----
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.glb': 'model/gltf-binary',
  '.png': 'image/png', '.gif': 'image/gif', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};
const phoneUrls = ips.map((ip) => `https://${ip}:${HTTPS_PORT}/phone`);
const appHosts = ips.map((ip) => `${ip}:${HTTP_PORT}`); // the native iOS app connects over plain ws:// on the LAN

async function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  let p = decodeURIComponent(url.pathname);
  if (await teinRoute(req, res, p)) return;   // /api/tein/*: send a take to Seedance 2.5 / MAGIC-2
  if (p === '/info') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ phoneUrls, appHosts }));
  }
  if (p === '/') p = '/desktop.html';
  if (p === '/phone' || p === '/phone/') p = '/phone.html';
  const file = path.normalize(path.join(PUB, p));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  });
}

const httpServer = http.createServer(handler);
const httpsServer = https.createServer({ key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) }, handler);

// ---- websocket relay: phone <-> desktop ----
const wss = new WebSocketServer({ noServer: true });
for (const s of [httpServer, httpsServer]) {
  s.on('upgrade', (req, sock, head) => {
    if (new URL(req.url, 'http://x').pathname !== '/ws') return sock.destroy();
    wss.handleUpgrade(req, sock, head, (ws) => wss.emit('connection', ws));
  });
}

function peers() {
  const c = { phones: 0, desktops: 0 };
  for (const ws of wss.clients) { if (ws.role === 'phone') c.phones++; if (ws.role === 'desktop') c.desktops++; }
  const msg = JSON.stringify({ t: 'peers', ...c });
  for (const ws of wss.clients) if (ws.readyState === 1) ws.send(msg);
}

wss.on('connection', (ws) => {
  ws.role = null;
  ws.on('message', (buf) => {
    const raw = buf.toString();
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'hello') { ws.role = m.role; peers(); return; }
    const to = ws.role === 'phone' ? 'desktop' : 'phone';
    for (const c of wss.clients) if (c !== ws && c.role === to && c.readyState === 1) c.send(raw);
  });
  ws.on('close', peers);
});

httpServer.listen(HTTP_PORT, () => {
  httpsServer.listen(HTTPS_PORT, () => {
    console.log('\n  Phone Previs is running\n');
    console.log(`  Desktop (open on this computer):  http://localhost:${HTTP_PORT}`);
    for (const u of phoneUrls) console.log(`  Phone   (same Wi-Fi):             ${u}`);
    for (const h of appHosts) console.log(`  iOS app (server address):         ${h}`);
    console.log('\n  On the phone, accept the certificate warning once (Show Details → visit this website).\n');
  });
});
