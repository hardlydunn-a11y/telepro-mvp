# Lenspoke MVP

**Write it, read it, post it.** A mobile-first web app (installable PWA) for everyday professionals to read a script to camera and get a post-ready vertical video without editing.

## The loop

1. **Script**: paste a script from Claude, ChatGPT or Gemini, open a link with `?script=...`, or (Android, installed) share text from the Claude app to Telepro.
2. **Record**: front camera with an eye-line guide: a "look here" marker right under the lens and the script in a narrow band just below it. The script follows your voice (Web Speech API), or auto-scrolls at a set speed, or moves on tap.
3. **Auto-edit**: the take's audio (only the audio) is transcribed with word timings. Each script line is matched against the take; the **last clean read** of every line is kept, fluffs and retakes are dropped, long pauses trimmed. Every line shows as kept, "kept take 2", not heard, or cut by you.
4. **Coach the take**: after each take Telepro shows pace (words per minute against a 125–170 target), ums and uhs left in the video, eye contact with the lens (tracked on the phone with MediaPipe face landmarks while recording, with a live "eyes up here" nudge), and which lines are worth another go and why. Claude writes a short, warm coaching note from those numbers.
5. **Export**: a 1080×1920 video with captions burned in from the script's own words, plus an AI caption and hashtags. "Post it" opens the phone's share sheet (caption is copied to the clipboard first).

Video never leaves the phone: cutting and caption burn-in run in the browser.

## Run it

```bash
npm install
cp .env.example .env.local   # add the two keys
npm run dev                  # http://localhost:3000
npm test                     # edit-engine and voice-follow tests
```

Camera access needs HTTPS on a phone. Use the Vercel preview URL, or a tunnel, to test on a device.

## Deploy (Vercel)

1. Import this repo in Vercel (framework: Next.js, no settings to change).
2. Add environment variables `ANTHROPIC_API_KEY` and `OPENAI_API_KEY`.
3. Deploy, open the URL on a phone and "Add to Home Screen".

## Keys

| Variable | Used for |
| --- | --- |
| `ANTHROPIC_API_KEY` | Post caption and hashtags (`/api/caption`) and the coaching note (`/api/coach`), Claude Opus 5.5 |
| `OPENAI_API_KEY` | Transcription with word timings (`/api/transcribe`, whisper-1) |

## Code map

- `lib/align.ts`: the script-aware auto-edit (line matching, last clean take, pause trimming)
- `lib/captions.ts`: caption timing from the matched words
- `lib/coach.ts`: coaching numbers (pace, fillers, eye contact, lines to redo)
- `lib/gaze.ts`: on-device eye-line tracking (learns your own "looking at the lens" pose in the first 2.5 s)
- `lib/follow.ts`: voice-follow position tracking
- `lib/render.ts`: in-browser 9:16 render with burned-in captions (canvas + MediaRecorder, real time)
- `lib/audio.ts`: 16 kHz mono WAV extraction for transcription
- `components/*Step.tsx`: the four screens

## Known limits (trial build)

- Takes up to about 2 minutes (Vercel request size limit on the audio upload).
- Export runs in real time: a 40 s video takes about 40 s to build, and the app must stay open.
- Voice-follow uses the browser's speech recogniser. Some Android phones won't run it while the camera records. The app then switches to tap mode.
- Eye-contact thresholds are first guesses and need tuning on real phones.
- No accounts, storage, payments or scheduler yet.
