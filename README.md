# Tłumacz: offline English ⇄ Polish conversation translator

Open **https://luiszamora57-hash.github.io/tlumacz/** on your phone (on Wi‑Fi the first time), tap **Download models** and add it to your home screen. After that it works with no internet.

- Tap **English**, speak, tap again: the Polish translation appears in big text to show the other person.
- They tap **Polski**, speak, tap again: you see it in English.
- Tap any translation to show it full screen. You can also type.
- **Voice** (optional): add your ElevenLabs API key in the Voice screen. Each Polish phrase is generated once while online and saved on the phone, so it plays again offline in the same voice. New phrases while offline use the phone's built-in voice. "Save common phrases" pre-saves about 60 everyday phrases. The key is stored only on your phone.

Everything runs on the phone: Whisper (speech recognition; base for English, small for Polish), OPUS-MT pl→en and opus-mt-tc en→pl (translation) via transformers.js / ONNX Runtime Web.

`source/` holds the app source and build script; the repo root is the built app served by GitHub Pages.
