# Optional reviewed audio

No prerecorded voices are bundled yet. Without these files, CareRelay tries matching device voices and, for authorized configured pilot sessions, cloud TTS. Missing Tamil voices must be checked on the presentation device; text alone does not establish a zero-reading experience.

To add reviewed fixed audio, place MP3/WAV/OGG files here and create `manifest.json` mapping each exact spoken text to a local path, grouped by language:

```json
{
  "ta": { "பேச இதை அழுத்தவும்": "/audio/ta/tap-to-speak.mp3" },
  "en": { "Tap and speak": "/audio/en/tap-to-speak.mp3" }
}
```

Each key must equal the current wording passed to playback. Revised instructions no longer match old keys, preventing obsolete audio from being selected. Files must contain exactly that reviewed wording. Runtime playback speed is applied by the audio player. Arbitrary new patient transcripts need matching device speech or authorized dynamic TTS; fixed recordings cannot read them back.
