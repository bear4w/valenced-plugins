let api: any
let channelStore: any
let selectedChannelStore: any

const errorText = (e: any): string => e?.body?.message ?? e?.message ?? String(e)

function getNative(): any {
	const b: any = (globalThis as any).valencedNative
	const invoke = b?.invoke ?? b?.call
	if (typeof invoke !== 'function') throw new Error('Native bridge unavailable')
	return invoke
}

function currentCall(): { channelId: string; guildId: string } {
	const channelId = selectedChannelStore?.getVoiceChannelId?.()
	const guildId = channelId && channelStore?.getChannel?.(channelId)?.guild_id
	if (!guildId) throw new Error('Join a server voice channel first')
	return { channelId, guildId }
}

// --- Play into call (микрофон) ---
async function loadIntoCall(file: { name: string; base64: string; type: string }) {
	const invoke = getNative()
	await invoke('soundpad.mic.load', { name: file.name, base64: file.base64, type: file.type })
}
async function startIntoCall() {
	await getNative()('soundpad.mic.start', {})
}
async function stopIntoCall() {
	await getNative()('soundpad.mic.stop', {})
}
async function setMicVolume(vol: number) {
	await getNative()('soundpad.mic.setVolume', { volume: vol })
}

// --- Pick file from storage (тот же мост) ---
async function pickAudio(): Promise<{ name: string; type: string; base64: string }> {
	const res = await getNative()('soundpad.pickAudio', {})
	if (!res || res.cancelled) throw new Error('Cancelled')
	return { name: res.name, type: res.type, base64: res.base64 }
}

function Soundpad() {
	const { React, ReactNative: RN } = api.unscoped.react
	const h = React.createElement
	const [picked, setPicked] = React.useState<any>(null)
	const [volume, setVolume] = React.useState(1)
	const [status, setStatus] = React.useState('')
	const [playing, setPlaying] = React.useState(false)

	const run = async (task: () => Promise<unknown>) => {
		try { setStatus(''); await task() }
		catch (e) { setStatus(errorText(e)) }
	}

	const button = (label: string, onPress: () => void, key?: string, disabled?: boolean) =>
		h(RN.Pressable, {
			key, onPress, disabled,
			style: { backgroundColor: disabled ? '#3B3D44' : '#5865F2', borderRadius: 8, padding: 14, margin: 4, opacity: disabled ? 0.6 : 1 },
		}, h(RN.Text, { style: { color: 'white', textAlign: 'center', fontWeight: '600' } }, label))

	return h(RN.ScrollView, { contentContainerStyle: { padding: 12 } },
		status ? h(RN.Text, { style: { color: '#F0B232', padding: 8, textAlign: 'center' } }, status) : null,

		button('Pick audio from storage', () =>
			run(async () => {
				const f = await pickAudio()
				setPicked(f)
				await loadIntoCall(f)
				setStatus(`Loaded: ${f.name}`)
			})
		),

		picked ? h(RN.Text, { style: { color: '#949BA4', padding: 8, textAlign: 'center' } }, `Selected: ${picked.name}`) : null,

		h(RN.View, { style: { flexDirection: 'row', justifyContent: 'center' } },
			button(playing ? 'Stop into call' : 'Play into call', () =>
				run(async () => {
					if (!picked) throw new Error('Pick a file first')
					if (playing) { await stopIntoCall(); setPlaying(false); setStatus('Stopped') }
					else { await startIntoCall(); setPlaying(true); setStatus('Playing into mic') }
				}),
			undefined, !picked),
		),

		h(RN.Text, { style: { color: 'white', padding: 8, textAlign: 'center' } }, `Volume: ${Math.round(volume * 100)}%`),
		h(RN.Slider, {
			minimumValue: 0, maximumValue: 2, step: 0.05, value: volume,
			onValueChange: (v: number) => { setVolume(v); setMicVolume(v) },
		}),
	)
}

export default plugin({
	start(pluginApi) {
		try {
			api = pluginApi
			const { getStore } = api.unscoped.discord.flux
			api.cleanup(
				getStore('ChannelStore', (s: any) => { channelStore = s }),
				getStore('SelectedChannelStore', (s: any) => { selectedChannelStore = s }),
			)
		} catch (e) { pluginApi.plugin.reportError(e) }
	},
	stop() { channelStore = selectedChannelStore = undefined },
	SettingsComponent: Soundpad,
})
