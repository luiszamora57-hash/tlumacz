// Runs speech recognition and translation off the main thread, fully offline.
import { pipeline, env } from '@huggingface/transformers';

const base = new URL('./', self.location).href;
env.allowRemoteModels = false;
env.allowLocalModels = true;
// Must be a path, not a full URL: the library only checks local files for paths
env.localModelPath = new URL('./models/', self.location).pathname;
env.useBrowserCache = false; // the service worker already caches every file
// Plain CPU build of ONNX Runtime, shipped with the app (works on every phone browser)
env.backends.onnx.wasm.wasmPaths = { mjs: base + 'ort/ort-wasm-simd-threaded.mjs', wasm: base + 'ort/ort-wasm-simd-threaded.wasm' };
env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;

// Model folders inside ./models/ (see models/MODELS.json written by the build)
let cfg = null;
const cache = {};

async function config() {
  if (!cfg) cfg = await (await fetch(base + 'models/MODELS.json')).json();
  return cfg;
}

function progress(label) {
  return (p) => {
    if (p.status === 'progress' && p.total) {
      self.postMessage({ type: 'progress', label, file: p.file, loaded: p.loaded, total: p.total });
    }
  };
}

// After the first download, progress tracking is skipped: it makes the library read every
// model file twice, which doubles start-up time.
let quiet = false;
async function get(task, name, label, opts = {}) {
  const key = task + name;
  if (!cache[key]) {
    cache[key] = pipeline(task, name, { device: 'wasm', ...(quiet ? {} : { progress_callback: progress(label) }), ...opts })
      .catch((e) => { delete cache[key]; throw e; });
  }
  return cache[key];
}

// Polish always uses the larger model (much better on Polish); English uses the small fast one
// unless "accurate" is chosen in Settings.
async function asr(lang, quality) {
  const c = await config();
  const m = lang === 'pl' || quality === 'accurate' ? c.asr.small : c.asr.base;
  return get('automatic-speech-recognition', m.dir, lang === 'pl' ? 'Polish speech' : 'English speech', { dtype: m.dtype });
}

async function mt(dir) {
  const c = await config();
  const m = c.mt[dir];
  return get('translation', m.dir, dir === 'en-pl' ? 'English → Polish' : 'Polish → English', { dtype: m.dtype });
}

async function translate(text, dir) {
  const c = await config();
  const m = c.mt[dir];
  const tr = await mt(dir);
  // Split into sentences so long speech doesn't get truncated
  const parts = text.match(/[^.!?…]+[.!?…]*/g)?.map((s) => s.trim()).filter(Boolean) || [text];
  const out = [];
  for (const s of parts) {
    const r = await tr((m.prefix || '') + s, { max_new_tokens: 256 });
    out.push(r[0].translation_text.trim());
  }
  return out.join(' ');
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'prepare') {
      quiet = !!data.quiet;
      // Most likely first use: you speak English. Load that path first.
      await asr('en', data.quality);
      await mt('en-pl');
      await asr('pl', data.quality);
      await mt('pl-en');
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'listen') {
      const from = data.from; // 'en' or 'pl'
      self.postMessage({ type: 'status', text: from === 'en' ? 'Recognising English…' : 'Rozpoznaję polski…' });
      const rec = await asr(from, data.quality);
      const r = await rec(data.audio, {
        language: from === 'en' ? 'english' : 'polish',
        task: 'transcribe',
        chunk_length_s: 30,
        stride_length_s: 5,
      });
      const heard = (r.text || '').trim();
      if (!heard) {
        self.postMessage({ type: 'result', id: data.id, from, heard: '', said: '' });
        return;
      }
      self.postMessage({ type: 'heard', id: data.id, from, heard });
      const said = await translate(heard, from === 'en' ? 'en-pl' : 'pl-en');
      self.postMessage({ type: 'result', id: data.id, from, heard, said });
    } else if (data.type === 'batch') {
      // Translate a list of phrases (used to pre-save the common-phrase voices)
      const out = [];
      for (const t of data.texts) out.push(await translate(t, data.from === 'en' ? 'en-pl' : 'pl-en'));
      self.postMessage({ type: 'batch', id: data.id, out });
    } else if (data.type === 'text') {
      const said = await translate(data.text, data.from === 'en' ? 'en-pl' : 'pl-en');
      self.postMessage({ type: 'result', id: data.id, from: data.from, heard: data.text, said });
    }
  } catch (e) {
    self.postMessage({ type: 'error', id: data.id, message: String(e?.message || e) });
  }
};
