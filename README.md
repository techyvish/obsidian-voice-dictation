# Voice Dictation for Obsidian

Speak, and your words appear at the cursor as you talk.

Press a hotkey (or the mic icon), start speaking, and the text streams into the active note in real time. Press again to stop.

## How it works

Microphone audio is streamed over a WebSocket to OpenAI's realtime transcription model (`gpt-live-transcribe`). Each word is inserted at the cursor as soon as it comes back, typically well under a second behind your voice.

## Requirements

- An [OpenAI API key](https://platform.openai.com/api-keys) with billing enabled. Transcription is billed to your OpenAI account.
- Obsidian 1.4.0 or newer.

Developed and tested on macOS desktop. Other platforms, including mobile, are untested.

## Install

This plugin is not in the community plugin list yet.

**With BRAT:** install the [BRAT](https://github.com/TfTHacker/obsidian42-brat) plugin, then add `techyvish/obsidian-voice-dictation` as a beta plugin.

**Manually:**

1. Download `main.js` and `manifest.json` from the [latest release](https://github.com/techyvish/obsidian-voice-dictation/releases/latest).
2. Put both in `<your vault>/.obsidian/plugins/voice-dictation/`.
3. Restart Obsidian and enable **Voice Dictation** under Settings → Community plugins.

## Setup

1. Settings → Voice Dictation → paste your OpenAI API key.
2. Click into a note and press `Cmd/Ctrl+Shift+D`, or click the mic icon in the ribbon. You can change the hotkey under Settings → Hotkeys.
3. Allow microphone access when your system asks.

The status bar shows `● Recording · mic 20%` while it is listening. The number is the live microphone level; if it reads `mic silent`, Obsidian is not receiving audio, so check your system's microphone permission and input device.

## Privacy and security

- **Your audio is sent to OpenAI** for transcription while recording is on. Nothing is sent when recording is off.
- **Your API key is stored unencrypted** in `.obsidian/plugins/voice-dictation/data.json` inside your vault. If your vault is synced or shared, the key goes with it. Use a key with a spending limit.
- The plugin talks only to `api.openai.com`. It has no telemetry.

## Known limitations

- OpenAI only. Other transcription providers are not supported.
- Text is inserted wherever the cursor currently is, so moving the cursor mid-dictation moves where the words land.
- Very long uninterrupted sessions are untested.

## Development

```sh
npm install
npm run build   # type-check and bundle to main.js
npm run dev     # rebuild on change
```

Copy `main.js` and `manifest.json` into your vault's `.obsidian/plugins/voice-dictation/` folder, then toggle the plugin off and on.

## License

[MIT](LICENSE)
