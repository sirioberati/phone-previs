// "Render with Tein" panel: send a recorded take to Seedance 2.5 or MAGIC-2 as a blockout.
// The server (tein.js) does the Tein calls; this page only keeps your key in localStorage.
const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const P = () => window.__previs;

const QUALITY = {
  'seedance-2-5': [['draft', 'Draft 480p · cheapest, finalize later'], ['720p', '720p'], ['1080p', '1080p']],
  'magi-2': [['720p', '720p · up to 15 s'], ['1080p', '1080p · up to 30 s']],
};
const maxSecs = (model, q) => (model === 'magi-2' && q !== '1080p' ? 15 : 30);

let envKey = false;
const key = () => localStorage.getItem('teinKey') || '';
const headers = (extra = {}) => ({ ...(key() ? { 'x-tein-key': key() } : {}), ...extra });
const status = (msg, bad) => { const s = $('#teinStatus'); s.textContent = msg; s.style.color = bad ? '#ff6b6b' : ''; };

async function api(path, opts = {}) {
  const r = await fetch('/api/tein/' + path, { ...opts, headers: headers(opts.headers) });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok || j.error) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

async function showKey() {
  $('#teinKey').value = '';
  $('#teinKey').placeholder = key() ? 'Key saved in this browser · paste to replace' : envKey ? 'Using TEIN_API_KEY from the server' : 'Tein API key';
  const note = $('#teinKeyNote');
  if (!key() && !envKey) { note.innerHTML = 'Get a key at <a href="https://tein.ai" target="_blank" rel="noopener">tein.ai</a> → Dashboard → API keys. It stays in this browser.'; return; }
  try { const b = await api('balance'); note.textContent = b.balance ? `Tein balance: $${b.balance}` : 'Key works.'; }
  catch (e) { note.textContent = e.message; }
}

function fillTakes() {
  const sel = $('#teinTake'), takes = P()?.takes || [];
  const was = sel.value;
  sel.innerHTML = '';
  if (!takes.length) sel.append(el('option', { value: '', textContent: 'Record a take first' }));
  for (const t of [...takes].reverse()) sel.append(el('option', { value: String(t.n), textContent: `Take ${t.n} · ${t.secs.toFixed(1)} s` }));
  if (takes.some((t) => String(t.n) === was)) sel.value = was;
  syncDur();
}
function fillQuality() {
  const m = $('#teinModel').value, q = $('#teinQuality');
  q.innerHTML = '';
  for (const [v, label] of QUALITY[m]) q.append(el('option', { value: v, textContent: label }));
  syncDur();
}
function syncDur() {
  const t = currentTake(), cap = maxSecs($('#teinModel').value, $('#teinQuality').value);
  const d = $('#teinDur');
  d.max = cap;
  if (t) d.value = Math.max(4, Math.min(cap, Math.round(t.secs)));
}
const currentTake = () => (P()?.takes || []).find((t) => String(t.n) === $('#teinTake').value);

// a starting prompt from the loaded demo's script, with a cast list to fill in
function scenePrompt() {
  const p = P(), d = p?.DEMOS?.[p.demoKey];
  const names = [...new Set((p?.state?.items || []).map((i) => i.name).filter(Boolean))];
  const lines = (d?.script || []).map((l) => `${Math.round(l.t)}s: ${l.text}`);
  return [
    '@video1 is a 3D previs blockout. Follow it exactly: the same camera path, framing and timing, and every character\'s position, pose and action. Replace the grey set and the colored mannequins with a real live-action film scene.',
    '',
    'SETTING: (the place, the era, the time of day, the light)',
    '',
    'CAST (mannequin color = character):',
    ...(names.length ? names.map((n) => `- ${n[0].toUpperCase() + n.slice(1)}: (who they are, age, clothes)`) : ['- (color): (who they are, age, clothes)']),
    '',
    'STORY:',
    ...(lines.length ? lines : ['0s: (what happens and what they say, and how)']),
    '',
    'LOOK: shot on 35mm film, handheld, shallow depth of field, natural light, realistic skin, fabric and props. No text or subtitles.',
  ].join('\n');
}

// ---- jobs (kept in localStorage so a reload keeps watching them) ----
const jobs = JSON.parse(localStorage.getItem('teinJobs') || '[]');
const saveJobs = () => localStorage.setItem('teinJobs', JSON.stringify(jobs.slice(0, 12)));
function renderJobs() {
  const box = $('#teinJobs'); box.innerHTML = '';
  for (const j of jobs) {
    const done = j.status === 'succeeded' || j.status === 'completed';
    const row = el('div', { className: 'tJob' },
      el('div', {}, el('b', { textContent: `${j.label} · take ${j.take}` }), ` · ${j.quality} · ${j.duration} s`),
      el('div', { className: 'small', textContent: done ? `Done${j.cost ? ` · $${j.cost}` : ''}` : j.status === 'failed' ? `Failed: ${j.error || ''}` : `Rendering… (${j.status || 'queued'})${j.held ? ` · $${j.held} held` : ''}` }));
    if (done && j.video) {
      row.append(el('video', { src: j.video, controls: true, playsInline: true }));
      row.append(el('div', {}, el('a', { href: j.video, target: '_blank', textContent: 'Open' }), el('a', { href: j.video, download: `tein-${j.id}.mp4`, textContent: 'Download' })));
    }
    box.append(row);
  }
}
async function poll() {
  let pending = false;
  for (const j of jobs) {
    if (['succeeded', 'completed', 'failed'].includes(j.status)) continue;
    pending = true;
    try {
      const s = await api('status?id=' + j.id);
      Object.assign(j, { status: s.status || j.status, video: s.video || j.video, cost: s.cost || j.cost });
      if (/fail|error|cancel|expire/.test(j.status)) j.status = 'failed';
    } catch (e) { j.error = e.message; }
  }
  saveJobs(); renderJobs();
  if (pending) setTimeout(poll, 8000);
}

async function send() {
  const t = currentTake();
  const model = $('#teinModel').value, quality = $('#teinQuality').value, prompt = $('#teinPrompt').value.trim();
  if (!t) return status('Record a take first (● Record above).', true);
  if (!key() && !envKey) return status('Add your Tein API key first.', true);
  if (!prompt) return status('Write a prompt, or press "Use scene script".', true);
  const cap = maxSecs(model, quality);
  if (t.secs > cap + 0.5) return status(`This take is ${t.secs.toFixed(1)} s; ${model === 'magi-2' ? 'MAGIC-2' : 'Seedance 2.5'} at this quality takes blockouts up to ${cap} s. Record a shorter take${model === 'magi-2' ? ' or pick 1080p' : ''}.`, true);
  const btn = $('#teinSend'); btn.disabled = true;
  try {
    status('Uploading the take to Tein…');
    const blob = await (await fetch(t.url)).blob();
    const up = await api('upload', { method: 'POST', body: blob, headers: { 'content-type': blob.type || 'video/mp4' } });
    status('Starting the render…');
    const body = { model, prompt, videoUrl: up.url, duration: +$('#teinDur').value, draft: quality === 'draft', resolution: quality === 'draft' ? '480p' : quality };
    const j = await api('generate', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
    jobs.unshift({ id: j.id, status: j.status || 'queued', held: j.held, label: model === 'magi-2' ? 'MAGIC-2' : 'Seedance 2.5', take: t.n, quality, duration: body.duration });
    saveJobs(); renderJobs();
    status(`Sent. Tein is rendering it${j.held ? ` ($${j.held} held until it finishes)` : ''}; it shows up below when done.`);
    poll();
  } catch (e) { status(e.message, true); }
  finally { btn.disabled = false; }
}

$('#teinKeySave').onclick = () => {
  const v = $('#teinKey').value.trim();
  if (v) localStorage.setItem('teinKey', v); else localStorage.removeItem('teinKey');
  showKey();
};
$('#teinModel').onchange = fillQuality;
$('#teinQuality').onchange = syncDur;
$('#teinTake').onchange = syncDur;
$('#teinFill').onclick = () => { $('#teinPrompt').value = scenePrompt(); };
$('#teinSend').onclick = send;
addEventListener('previs:takes', () => setTimeout(fillTakes));

(async () => {
  try { envKey = (await api('config')).hasEnvKey; } catch {}
  fillQuality(); fillTakes(); showKey(); renderJobs(); poll();
})();
