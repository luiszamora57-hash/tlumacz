{
const $ = (id) => document.getElementById(id);
const feed = $('feed'), status = $('status');
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
let quality = store.get('quality', 'fast');
let ready = false, busy = false, nextId = 1;
const msgs = {};

// The service worker must control the page before anything loads: it stores the models
// for offline use, reassembles the large model files and adds the speed-up headers.
async function boot() {
  if (!('serviceWorker' in navigator)) { status.textContent = 'This browser cannot work offline. Use Chrome (Android) or Safari (iPhone).'; return false; }
  await navigator.serviceWorker.register('sw.js');
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller || !crossOriginIsolated) {
    if (!sessionStorage.getItem('reloaded')) { sessionStorage.setItem('reloaded', '1'); location.reload(); return false; }
    if (!navigator.serviceWorker.controller) { status.textContent = 'Please close and reopen the app.'; return false; }
  }
  return true;
}

let worker;
const files = {};

const onMsg = ({ data }) => {
  if (data.type === 'progress') {
    files[data.file + data.label] = [data.loaded, data.total];
    let l = 0, t = 0;
    for (const [a, b] of Object.values(files)) { l += a; t += b; }
    const pct = t ? Math.round((l / t) * 100) : 0;
    const txt = `${data.label}: ${(l / 1e6).toFixed(0)} / ${(t / 1e6).toFixed(0)} MB`;
    status.innerHTML = '';
    status.append(txt);
    const bar = document.createElement('div'); bar.className = 'bar';
    bar.innerHTML = `<i style="width:${pct}%"></i>`;
    status.append(bar);
    $('dl').replaceChildren(status.cloneNode(true));
  } else if (data.type === 'ready') {
    ready = true; store.set('prepared', quality);
    $('setup').close();
    if (!busy) status.textContent = 'Ready. Works offline.';
    setButtons();
  } else if (data.type === 'status') {
    status.textContent = data.text;
  } else if (data.type === 'heard') {
    fill(data.id, data.heard, null);
  } else if (data.type === 'result') {
    busy = false; setButtons();
    if (!data.heard) { drop(data.id); status.textContent = data.from === 'en' ? "Didn't catch that, try again." : 'Nie usłyszałem, spróbuj ponownie.'; return; }
    fill(data.id, data.heard, data.said);
    status.textContent = '';
    save();
  } else if (data.type === 'error') {
    busy = false; setButtons();
    if (data.id && msgs[data.id]) msgs[data.id].querySelector('.err').textContent = 'Error: ' + data.message;
    else status.textContent = 'Error: ' + data.message;
    $('go').disabled = false;
  }
};

function setButtons() {
  $('en').disabled = !ready || (busy && rec?.from !== 'en');
  $('pl').disabled = !ready || (busy && rec?.from !== 'pl');
}

// ---------- conversation feed ----------
function addMsg(from, id) {
  $('empty')?.remove();
  const d = document.createElement('div');
  d.className = 'msg ' + from;
  d.innerHTML = '<div class="heard"></div><div class="said"></div><div class="err"></div>';
  d.onclick = () => { const t = d.querySelector('.said').textContent; if (t) showBig(t); };
  feed.append(d);
  msgs[id] = d;
  feed.scrollTop = feed.scrollHeight;
  return d;
}
function fill(id, heard, said) {
  const d = msgs[id]; if (!d) return;
  d.querySelector('.heard').textContent = heard;
  if (said != null) d.querySelector('.said').textContent = said;
  d.dataset.heard = heard; d.dataset.said = said ?? '';
  feed.scrollTop = feed.scrollHeight;
}
function drop(id) { msgs[id]?.remove(); delete msgs[id]; }
function save() {
  const h = [...feed.querySelectorAll('.msg')].filter((d) => d.dataset.said)
    .slice(-50).map((d) => [d.classList.contains('pl') ? 'pl' : 'en', d.dataset.heard, d.dataset.said]);
  store.set('history', h);
}
for (const [from, heard, said] of store.get('history', [])) { const id = nextId++; addMsg(from, id); fill(id, heard, said); }
$('clear').onclick = () => { feed.querySelectorAll('.msg').forEach((m) => m.remove()); store.set('history', []); };

function showBig(t) { $('big').textContent = t; $('big').classList.add('on'); }
$('big').onclick = () => $('big').classList.remove('on');

// ---------- recording (raw audio, resampled to 16 kHz for the model) ----------
let rec = null;
async function start(from) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const chunks = [];
  proc.onaudioprocess = (e) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
  src.connect(proc); proc.connect(ctx.destination);
  rec = { from, stream, ctx, src, proc, chunks };
}
async function stop() {
  const r = rec; rec = null;
  r.proc.disconnect(); r.src.disconnect(); r.stream.getTracks().forEach((t) => t.stop());
  const len = r.chunks.reduce((a, c) => a + c.length, 0);
  const all = new Float32Array(len); let o = 0;
  for (const c of r.chunks) { all.set(c, o); o += c.length; }
  const rate = r.ctx.sampleRate; await r.ctx.close();
  if (len < rate * 0.4) return null; // under 0.4 s: ignore
  const out = Math.ceil((len * 16000) / rate);
  const off = new OfflineAudioContext(1, out, 16000);
  const buf = off.createBuffer(1, len, rate); buf.copyToChannel(all, 0);
  const s = off.createBufferSource(); s.buffer = buf; s.connect(off.destination); s.start();
  return (await off.startRendering()).getChannelData(0);
}

for (const from of ['en', 'pl']) {
  const b = $(from);
  const label = b.querySelector('small');
  const idle = label.textContent;
  b.onclick = async () => {
    if (!ready) return;
    if (rec?.from === from) {
      b.classList.remove('rec'); label.textContent = idle;
      const audio = await stop();
      if (!audio) { busy = false; setButtons(); return; }
      const id = nextId++; addMsg(from, id);
      worker.postMessage({ type: 'listen', id, from, audio, quality }, [audio.buffer]);
    } else if (!busy) {
      try {
        await start(from);
        busy = true; setButtons();
        b.classList.add('rec'); label.textContent = from === 'en' ? 'listening… tap to stop' : 'słucham… dotknij, aby zakończyć';
        status.textContent = '';
      } catch (e) {
        status.textContent = 'Microphone blocked: allow microphone access for this app in your phone settings.';
      }
    }
  };
}

// ---------- typed input: guess the language from Polish letters/words ----------
$('type').onsubmit = (e) => {
  e.preventDefault();
  const t = $('typed').value.trim();
  if (!t || !ready || busy) return;
  const pl = /[ąćęłńóśźż]/i.test(t) || /\b(jest|nie|tak|dzień|dobry|proszę|dziękuję|gdzie|czy|jak|się|to|na|w|z)\b/i.test(t);
  const from = pl ? 'pl' : 'en';
  const id = nextId++; addMsg(from, id); fill(id, t, null);
  busy = true; setButtons();
  worker.postMessage({ type: 'text', id, from, text: t });
  $('typed').value = '';
};

// ---------- setup ----------
fetch('models/MODELS.json').then((r) => r.json()).then((c) => {
  const mb = (q) => Math.round((q === 'accurate' ? 0 : c.asr.base.mb) + c.asr.small.mb + c.mt['en-pl'].mb + c.mt['pl-en'].mb);
  const upd = () => { $('size').textContent = mb($('accurate').checked ? 'accurate' : 'fast') + ' MB'; };
  $('accurate').checked = quality === 'accurate'; $('accurate').onchange = upd; upd();
}).catch(() => {});

function prepare() {
  quality = $('accurate').checked ? 'accurate' : 'fast';
  store.set('quality', quality);
  $('go').disabled = true;
  status.textContent = 'Loading…';
  worker.postMessage({ type: 'prepare', quality });
}
$('go').onclick = prepare;
$('settings').onclick = () => { ready = false; setButtons(); $('go').disabled = false; $('setup').showModal(); };
$('setup').addEventListener('cancel', (e) => { if (!store.get('prepared')) e.preventDefault(); else prepare(); });

boot().then((ok) => {
  if (!ok) return;
  worker = new Worker('worker.js', { type: 'module' });
  worker.onmessage = onMsg;
  if (store.get('prepared')) {
    // Already downloaded: usable right away while the models load from the phone in the background.
    ready = true; setButtons();
    status.textContent = 'Loading models from the phone… you can already tap a button.';
    worker.postMessage({ type: 'prepare', quality, quiet: true });
  } else $('setup').showModal();
});
}
