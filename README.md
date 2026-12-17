# Tłumacz: offline English ⇄ Polish conversation translator

Open **https://luiszamora57-hash.github.io/tlumacz/** on your phone (on Wi‑Fi the first time), tap **Download models** and add it to your home screen. After that it works with no internet.

- Tap **English**, speak, tap again: the Polish translation appears in big text to show the other person.
- They tap **Polski**, speak, tap again: you see it in English.
- Tap any translation to show it full screen. You can also type.

Everything runs on the phone: Whisper (speech recognition; base for English, small for Polish), OPUS-MT pl→en and opus-mt-tc en→pl (translation) via transformers.js / ONNX Runtime Web.

`source/` holds the app source and build script; the repo root is the built app served by GitHub Pages.
