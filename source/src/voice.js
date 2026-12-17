// Speaks translations. Polish phrases are made once by ElevenLabs (when online) and saved on the
// phone forever, so every phrase you have used before plays in the natural voice, even offline.
// Anything new while offline is spoken by the phone's own built-in voice.
window.Voice = (() => {
  const VCACHE = 'tlumacz-voice';
  const API = 'https://api.elevenlabs.io/v1';
  const get = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  const cfg = () => ({
    on: get('voiceOn', true),
    key: get('elKey', ''),
    voice: get('elVoice', ''),
    model: get('elModel', 'eleven_multilingual_v2'),
    english: get('elEnglish', false),
  });

  // Same phrase = same saved file, whatever the capitals, spacing or final punctuation.
  const norm = (t) => t.toLowerCase().replace(/\s+/g, ' ').replace(/[\s.!?…,;:"'„”]+$/g, '').trim();
  const keyUrl = (text, c) => new URL('voice/' + encodeURIComponent([c.voice, c.model, norm(text)].join('|')), location.href).href;

  // One audio output, unlocked by any tap (phones only allow sound after the person touches the screen).
  let out = null;
  function unlock() {
    if (!out) out = new (window.AudioContext || window.webkitAudioContext)();
    if (out.state === 'suspended') out.resume();
    if ('speechSynthesis' in window) speechSynthesis.getVoices();
  }
  let current = null;
  function stop() {
    try { current?.stop(); } catch {}
    current = null;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }
  async function playBytes(buf) {
    unlock();
    const audio = await out.decodeAudioData(buf.slice(0));
    stop();
    const s = out.createBufferSource();
    s.buffer = audio; s.connect(out.destination); s.start();
    current = s;
    return new Promise((r) => (s.onended = r));
  }

  function builtin(text, lang) {
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window)) return resolve('none');
      const want = lang === 'pl' ? 'pl' : 'en';
      const voices = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(want));
      if (!voices.length && lang === 'pl') return resolve('no-polish-voice');
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang === 'pl' ? 'pl-PL' : 'en-US';
      u.voice = voices.find((v) => v.localService) || voices[0] || null;
      u.rate = 0.95;
      u.onend = () => resolve('builtin');
      u.onerror = () => resolve('builtin');
      stop();
      speechSynthesis.speak(u);
    });
  }

  async function generate(text, c, timeoutMs = 12000) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(`${API}/text-to-speech/${encodeURIComponent(c.voice)}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'xi-api-key': c.key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({ text, model_id: c.model }),
        signal: ctl.signal,
      });
      if (!res.ok) {
        let msg = 'ElevenLabs error ' + res.status;
        try { const j = await res.json(); msg += ': ' + (j.detail?.message || j.detail?.status || JSON.stringify(j.detail || j)); } catch {}
        throw new Error(msg);
      }
      return await res.arrayBuffer();
    } finally { clearTimeout(timer); }
  }

  async function saved(text, c) {
    const cache = await caches.open(VCACHE);
    const hit = await cache.match(keyUrl(text, c));
    return hit ? hit.arrayBuffer() : null;
  }
  async function save(text, c, buf) {
    const cache = await caches.open(VCACHE);
    await cache.put(keyUrl(text, c), new Response(buf, { headers: { 'Content-Type': 'audio/mpeg', 'X-Text': encodeURIComponent(text) } }));
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  }

  // Get the ElevenLabs recording for a phrase: from the phone if saved, else make and save it.
  // Returns [bytes, 'saved' | 'new'] or null.
  async function fetchVoice(text, c, { allowNew = true } = {}) {
    const hit = await saved(text, c);
    if (hit) return [hit, 'saved'];
    if (!allowNew || !c.key || !c.voice || !navigator.onLine) return null;
    const buf = await generate(text, c);
    await save(text, c, buf);
    return [buf, 'new'];
  }

  // Speak a translation. lang = language of the text ('pl' or 'en').
  // Returns how it was spoken: 'saved', 'new', 'builtin', 'no-polish-voice', 'off', or an error message.
  async function speak(text, lang, { force = false } = {}) {
    const c = cfg();
    if (!c.on && !force) return 'off';
    const useEl = lang === 'pl' || c.english;
    if (useEl && c.voice) {
      try {
        const v = await fetchVoice(text, c);
        if (v) { await playBytes(v[0]); return v[1]; }
      } catch (e) {
        const how = await builtin(text, lang);
        return how + ' (' + (e.name === 'AbortError' ? 'ElevenLabs too slow, used phone voice' : e.message) + ')';
      }
    }
    return builtin(text, lang);
  }

  async function count() {
    try { return (await (await caches.open(VCACHE)).keys()).length; } catch { return 0; }
  }

  async function voices(key) {
    const res = await fetch(`${API}/voices`, { headers: { 'xi-api-key': key } });
    if (!res.ok) throw new Error('ElevenLabs said ' + res.status + (res.status === 401 ? ' (wrong API key?)' : ''));
    const j = await res.json();
    return (j.voices || []).map((v) => ({ id: v.voice_id, name: v.name, labels: v.labels || {} }));
  }

  return { cfg, get, set, speak, stop, unlock, count, voices, fetchVoice, saved, norm };
})();
