// Tein bridge: send a recorded previs take to Seedance 2.5 or MAGIC-2 as a blockout.
//
// The laptop page posts the take here; this file talks to the Tein MCP endpoint
// (https://mcp.tein.ai/mcp, JSON-RPC over HTTP) with your Tein API key.
// The key comes from the TEIN_API_KEY environment variable, or from the page
// (it keeps it in this browser's localStorage and sends it as x-tein-key).
// Only requests from this computer are served: a phone on the Wi-Fi cannot spend your credits.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

const MCP_URL = process.env.TEIN_MCP_URL || 'https://mcp.tein.ai/mcp';
const MAX_UPLOAD = 100 * 1024 * 1024;

// models offered on the page; `build` turns the page's request into tool arguments
export const MODELS = {
  'seedance-2-5': {
    label: 'Seedance 2.5',
    max: 30,
    build: (o) => ({
      prompt: o.prompt,
      mode: 'multi_reference',
      videos: [o.videoUrl],
      reference_roles: { '@Video1': o.role || 'blockout_fine' },
      duration: o.duration,
      aspect_ratio: o.aspect || '16:9',
      generate_audio: o.audio !== false,
      ...(o.draft ? { draft: true, resolution: '480p' } : { resolution: o.resolution || '720p' }),
    }),
  },
  'magi-2': {
    label: 'MAGIC-2',
    max: 15, // 720p: reference videos up to 15 s in all
    build: (o) => ({
      prompt: o.prompt,
      mode: 'multi_reference',
      videos: [o.videoUrl],
      duration: o.duration,
      aspect_ratio: o.aspect || '16:9',
      generate_audio: o.audio !== false,
      resolution: o.resolution === '1080p' ? '1080p' : '720p',
    }),
  },
};

let rpcId = 0;
async function call(key, name, args) {
  const r = await fetch(MCP_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: args } }),
  });
  let raw = await r.text();
  if (r.status === 401 || r.status === 403) throw httpErr(401, 'Tein refused the API key. Check it in tein.ai → Dashboard → API keys.');
  if (!r.ok) throw httpErr(502, `Tein answered ${r.status}: ${raw.slice(0, 200)}`);
  if (/^(event|data):/m.test(raw)) raw = raw.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).pop() || '{}';
  const d = JSON.parse(raw);
  if (d.error) throw httpErr(502, d.error.message || 'Tein error');
  const text = (d.result?.content || []).map((c) => c.text || '').join('\n');
  if (d.result?.isError) throw httpErr(400, text || 'Tein refused the request');
  return text;
}

const httpErr = (status, message) => Object.assign(new Error(message), { status });
const pick = (re, s) => s.match(re)?.[1] ?? null;

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const parts = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > limit) { reject(httpErr(413, 'File too large (max 100 MB)')); req.destroy(); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

// browsers record WebM; Tein wants MP4. Convert with ffmpeg when it is installed.
function toMp4(buf) {
  return new Promise((resolve, reject) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'previs-'));
    const inp = path.join(dir, 'in.webm'), out = path.join(dir, 'out.mp4');
    fs.writeFileSync(inp, buf);
    execFile('ffmpeg', ['-v', 'error', '-y', '-i', inp, '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', out], (err) => {
      if (err) return reject(httpErr(400, 'This take is WebM and ffmpeg is not installed to convert it. Install ffmpeg (brew install ffmpeg) or record in Chrome/Safari, which record MP4.'));
      const data = fs.readFileSync(out); fs.rmSync(dir, { recursive: true, force: true }); resolve(data);
    });
  });
}

async function upload(key, buf, type) {
  let data = buf, filename = 'previs-take.mp4';
  if (!/mp4|quicktime/.test(type)) data = await toMp4(buf);
  const t1 = await call(key, 'upload_asset', { filename, byte_size: data.length, content_type: 'video/mp4' });
  const put = pick(/"(https:\/\/[^"]+)"/, t1);
  const uploadKey = pick(/(mcp-uploads\/[A-Za-z0-9/_.-]+)/, t1);
  if (!put || !uploadKey) throw httpErr(502, 'Tein did not return an upload link');
  const r = await fetch(put, { method: 'PUT', headers: { 'content-type': 'video/mp4' }, body: data });
  if (!r.ok) throw httpErr(502, `Upload to Tein storage failed (${r.status})`);
  const t2 = await call(key, 'upload_asset', { upload_key: uploadKey });
  const url = pick(/(https:\/\/media\.tein\.ai\/[^\s)]+)/, t2);
  if (!url) throw httpErr(502, 'Tein did not return the uploaded file link');
  return url;
}

function parseJob(text) {
  return {
    id: pick(/(gen_[a-f0-9]+)/, text),
    status: (pick(/\*\*Status:\*\*\s*([A-Za-z_ ]+)/, text) || '').trim().toLowerCase() || null,
    held: pick(/\*\*Held:\*\*\s*\$([\d.]+)/, text),
    cost: pick(/\*\*Cost:\*\*\s*\$([\d.]+)/, text),
    video: pick(/\*\*Video:\*\*\s*(https:\/\/\S+)/, text),
    text,
  };
}

const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };

// returns true when it handled the request
export async function teinRoute(req, res, p) {
  if (!p.startsWith('/api/tein/')) return false;
  try {
    if (!isLocal(req)) throw httpErr(403, 'Tein requests are only accepted from this computer');
    const key = (req.headers['x-tein-key'] || process.env.TEIN_API_KEY || '').trim();
    const route = p.slice('/api/tein/'.length);
    if (route === 'config') return json(res, 200, { hasEnvKey: !!process.env.TEIN_API_KEY, models: Object.fromEntries(Object.entries(MODELS).map(([k, m]) => [k, { label: m.label, max: m.max }])) }), true;
    if (!key) throw httpErr(401, 'Add your Tein API key first (tein.ai → Dashboard → API keys)');
    if (route === 'balance') {
      const t = await call(key, 'get_balance', {});
      return json(res, 200, { balance: pick(/\*\*Balance:\*\*\s*\$([\d.,]+)/, t), text: t }), true;
    }
    if (route === 'upload' && req.method === 'POST') {
      const buf = await readBody(req, MAX_UPLOAD);
      if (!buf.length) throw httpErr(400, 'Empty file');
      return json(res, 200, { url: await upload(key, buf, req.headers['content-type'] || '') }), true;
    }
    if (route === 'generate' && req.method === 'POST') {
      const o = JSON.parse((await readBody(req, 1e6)).toString() || '{}');
      const m = MODELS[o.model];
      if (!m) throw httpErr(400, 'Unknown model');
      if (!o.prompt?.trim()) throw httpErr(400, 'Write a prompt first');
      if (!o.videoUrl) throw httpErr(400, 'Upload the take first');
      o.duration = Math.max(4, Math.min(m.max, Math.round(o.duration || 5)));
      const job = parseJob(await call(key, o.model, m.build(o)));
      if (!job.id) throw httpErr(502, job.text.slice(0, 300) || 'Tein did not return a job id');
      return json(res, 200, job), true;
    }
    if (route === 'status') {
      const id = new URL(req.url, 'http://x').searchParams.get('id');
      if (!/^gen_[a-f0-9]+$/.test(id || '')) throw httpErr(400, 'Bad job id');
      return json(res, 200, parseJob(await call(key, 'get_generation_status', { request_id: id }))), true;
    }
    throw httpErr(404, 'Unknown Tein route');
  } catch (e) {
    json(res, e.status || 500, { error: e.message });
    return true;
  }
}
