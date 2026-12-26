import { App, Editor, Notice, Plugin, PluginSettingTab, Setting } from "obsidian";

const MODEL = "gpt-live-transcribe";
const SECRETS_URL = "https://api.openai.com/v1/realtime/client_secrets";
const WS_URL = "wss://api.openai.com/v1/realtime?intent=transcription";
const RATE = 24000;

function toBase64(pcm: Int16Array): string {
	return btoa(String.fromCharCode(...new Uint8Array(pcm.buffer)));
}

export default class VoicePlugin extends Plugin {
	settings!: { apiKey: string };
	state: "idle" | "starting" | "recording" | "finishing" = "idle";
	status!: HTMLElement;
	stop: (() => void) | null = null;
	cleanup: (() => void) | null = null;

	async onload() {
		this.settings = Object.assign({ apiKey: "" }, await this.loadData());
		this.status = this.addStatusBarItem();
		this.addCommand({
			id: "toggle-dictation",
			name: "Toggle dictation",
			hotkeys: [{ modifiers: ["Mod", "Shift"], key: "d" }],
			callback: () => this.toggle(),
		});
		this.addRibbonIcon("mic", "Toggle dictation", () => this.toggle());
		this.addSettingTab(new VoiceSettingTab(this.app, this));
	}

	onunload() {
		this.cleanup?.();
	}

	async toggle() {
		if (this.state === "recording") return this.stop?.();
		if (this.state !== "idle") return;
		const editor = this.app.workspace.activeEditor?.editor;
		if (!editor) return void new Notice("Voice: open a note first");
		if (!this.settings.apiKey) return void new Notice("Voice: set an API key in settings");

		this.state = "starting";
		this.status.setText("Connecting…");
		try {
			await this.start(editor);
		} catch (e) {
			this.cleanup?.();
			new Notice(`Voice: ${(e as Error).message}`, 8000);
		}
	}

	async start(editor: Editor) {
		let stream: MediaStream | undefined;
		let ctx: AudioContext | undefined;
		let ws: WebSocket | undefined;
		let proc: ScriptProcessorNode | undefined;
		let timer = 0;
		this.cleanup = () => {
			window.clearTimeout(timer);
			stream?.getTracks().forEach((t) => t.stop());
			// Referencing proc here also keeps it from being garbage-collected mid-recording.
			proc?.disconnect();
			if (ctx && ctx.state !== "closed") ctx.close();
			if (ws) {
				ws.onclose = null;
				ws.close();
			}
			this.state = "idle";
			this.status.setText("");
			this.stop = this.cleanup = null;
		};

		stream = await navigator.mediaDevices.getUserMedia({ audio: true });

		// Short-lived secret: keeps the real key out of the WebSocket handshake,
		// and surfaces bad-key / quota errors as readable HTTP responses.
		const res = await fetch(SECRETS_URL, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${this.settings.apiKey}`,
				"Content-Type": "application/json",
				"OpenAI-Safety-Identifier": "obsidian-voice-dictation",
			},
			body: JSON.stringify({
				session: { type: "transcription", audio: { input: { transcription: { model: MODEL } } } },
			}),
		});
		if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
		const secret: string = (await res.json()).value;

		const sock = (ws = new WebSocket(WS_URL, ["realtime", `openai-insecure-api-key.${secret}`]));
		await new Promise<void>((ok, fail) => {
			sock.onopen = () => ok();
			sock.onerror = () => fail(new Error("could not connect to transcription service"));
		});
		sock.onerror = null;
		sock.onclose = (e) => {
			if (this.state === "recording") new Notice(`Voice: connection closed ${e.reason}`, 8000);
			this.cleanup?.();
		};
		sock.onmessage = (msg) => {
			const event = JSON.parse(msg.data);
			if (event.type === "conversation.item.input_audio_transcription.delta") {
				// Inserts at the cursor's current position and advances it.
				editor.replaceSelection(event.delta);
			} else if (event.type === "conversation.item.input_audio_transcription.completed") {
				if (this.state === "finishing") this.cleanup?.();
			} else if (event.type === "error" || event.type.endsWith(".failed")) {
				new Notice(`Voice: ${event.error?.message ?? event.type}`, 8000);
				this.cleanup?.();
			}
		};
		sock.send(
			JSON.stringify({
				type: "session.update",
				session: {
					type: "transcription",
					audio: {
						input: {
							format: { type: "audio/pcm", rate: RATE },
							transcription: { model: MODEL },
							turn_detection: null,
						},
					},
				},
			}),
		);

		// Mic -> 24 kHz mono PCM16 -> base64 chunks (~170 ms each).
		ctx = new AudioContext({ sampleRate: RATE });
		// Created after several awaits, so it can start suspended; no audio flows until resumed.
		await ctx.resume();
		const source = ctx.createMediaStreamSource(stream);
		proc = ctx.createScriptProcessor(4096, 1, 1);
		proc.onaudioprocess = (e) => {
			if (this.state !== "recording" || sock.readyState !== WebSocket.OPEN) return;
			const f = e.inputBuffer.getChannelData(0);
			const pcm = new Int16Array(f.length);
			let peak = 0;
			for (let i = 0; i < f.length; i++) {
				const v = Math.max(-1, Math.min(1, f[i]));
				peak = Math.max(peak, Math.abs(v));
				pcm[i] = v * 0x7fff;
			}
			// Live mic level, so a silent or dead microphone is visible at a glance.
			this.status.setText(peak ? `● Recording · mic ${Math.round(peak * 100)}%` : "● Recording · mic silent");
			sock.send(JSON.stringify({ type: "input_audio_buffer.append", audio: toBase64(pcm) }));
		};
		source.connect(proc);
		proc.connect(ctx.destination);

		this.stop = () => {
			this.state = "finishing";
			this.status.setText("Finishing…");
			stream?.getTracks().forEach((t) => t.stop());
			// Commit flushes the words still in flight; close once the final transcript lands.
			sock.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
			timer = window.setTimeout(() => this.cleanup?.(), 5000);
		};
		this.state = "recording";
		this.status.setText("● Recording · no audio yet");
	}
}

class VoiceSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: VoicePlugin) {
		super(app, plugin);
	}

	display() {
		this.containerEl.empty();
		new Setting(this.containerEl)
			.setName("OpenAI API key")
			.setDesc("Stored unencrypted in this plugin's data.json inside your vault.")
			.addText((t) => {
				t.inputEl.type = "password";
				t.setValue(this.plugin.settings.apiKey).onChange(async (v) => {
					this.plugin.settings.apiKey = v.trim();
					await this.plugin.saveData(this.plugin.settings);
				});
			});
	}
}
