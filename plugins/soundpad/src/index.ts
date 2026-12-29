// Soundpad: saves sounds from your phone to a server soundboard and plays them in calls.
// No monkey-patching, so there is nothing here that can break Discord's startup.

import { pluginStoragePathFor } from '@valenced/json-storage'
import { existsSync, readFileSync, writeFileSync } from '@valenced/modules/native/fs'

// The server your sounds are saved on is remembered in this file.
const homeFile = () => pluginStoragePathFor('com.bear4w.soundpad', 'home.txt')

function loadHome(): string {
	try {
		return existsSync(homeFile()) ? readFileSync(homeFile()).trim() : ''
	} catch {
		return ''
	}
}

function saveHome(guildId: string) {
	try {
		writeFileSync(homeFile(), guildId)
	} catch (e) {
		console.log('[soundpad] could not remember the server', e)
	}
}

let api: any
let channelStore: any
let selectedChannelStore: any

const errorText = (e: any): string => e?.body?.message ?? e?.message ?? String(e)

function getHTTP(): any {
	const { lookupModule, filters } = api.unscoped.modules.finders
	const [found] = lookupModule(filters.withProps('HTTP', 'post'))
	if (!found?.HTTP) throw new Error('Discord HTTP module not found')
	return found.HTTP
}

function callChannelId(): string {
	const channelId = selectedChannelStore?.getVoiceChannelId?.()
	if (!channelId) throw new Error('Join a call first')
	return channelId
}

// The server of the call you are in, or '' for DM calls and no call.
function callGuildId(): string {
	const channelId = selectedChannelStore?.getVoiceChannelId?.()
	return (channelId && channelStore?.getChannel?.(channelId)?.guild_id) || ''
}

async function fetchSounds(guildId: string): Promise<any[]> {
	if (!guildId) return []
	const res = await getHTTP().get({ url: `/guilds/${guildId}/soundboard-sounds` })
	return res.body?.items ?? []
}

async function playSound(sound: any, guildId: string) {
	await getHTTP().post({
		url: `/channels/${callChannelId()}/send-soundboard-sound`,
		body: { sound_id: sound.sound_id, source_guild_id: guildId },
	})
}

async function pickFile(): Promise<{ uri: string; name: string } | null> {
	const RN = api.unscoped.react.ReactNative
	const find = (n: string) => RN.TurboModuleRegistry?.get?.(n) ?? RN.NativeModules?.[n]
	const picker = find('RNDocumentPicker') ?? find('NativeDocumentPicker')
	if (!picker?.pick) throw new Error('No file picker found on this Discord version')
	try {
		const result = await picker.pick({
			type: ['audio/mpeg', 'audio/ogg'],
			allowMultiSelection: false,
			allowVirtualFiles: false,
			mode: 'import',
			requestLongTermAccess: false,
		})
		const file = Array.isArray(result) ? result[0] : result
		return file?.uri ? { uri: file.fileCopyUri || file.uri, name: file.name || 'sound.mp3' } : null
	} catch (e: any) {
		if (/cancel/i.test(String(e?.code ?? e?.message))) return null
		throw e
	}
}

async function uploadFile(file: { uri: string; name: string }, guildId: string) {
	const blob: any = await (await fetch(file.uri)).blob()
	if (blob.size > 512 * 1024) throw new Error('File is over 512 KB. Trim it first.')

	const dataUrl = await new Promise<string>((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => resolve(String(reader.result))
		reader.onerror = () => reject(new Error('Could not read the file'))
		reader.readAsDataURL(blob)
	})
	const type = /\.ogg$/i.test(file.name) ? 'audio/ogg' : 'audio/mpeg'
	const sound = `data:${type};base64,${dataUrl.slice(dataUrl.indexOf(',') + 1)}`
	const name = file.name.replace(/\.[^.]+$/, '').slice(0, 32).padEnd(2, '_')
	await getHTTP().post({ url: `/guilds/${guildId}/soundboard-sounds`, body: { name, sound } })
}

function Soundpad() {
	const { React, ReactNative: RN } = api.unscoped.react
	const h = React.createElement
	const [home, setHome] = React.useState(loadHome)
	const [sounds, setSounds] = React.useState([] as any[])
	const [status, setStatus] = React.useState('')

	const run = async (task: () => Promise<unknown>) => {
		try {
			await task()
		} catch (e) {
			setStatus(errorText(e))
		}
	}
	const refresh = (guildId: string) => run(async () => setSounds(await fetchSounds(guildId)))
	React.useEffect(() => {
		refresh(home)
	}, [])

	const useThisServer = () =>
		run(async () => {
			const guildId = callGuildId()
			if (!guildId) throw new Error('Join a voice channel in the server you want to use')
			saveHome(guildId)
			setHome(guildId)
			setStatus('Sounds will be saved on this server')
			await refresh(guildId)
		})

	const addFromPhone = () =>
		run(async () => {
			const guildId = home || callGuildId()
			if (!guildId) throw new Error('First join a voice channel in a server where you can add sounds')
			const file = await pickFile()
			if (!file) return
			setStatus(`Uploading ${file.name}...`)
			await uploadFile(file, guildId)
			saveHome(guildId)
			setHome(guildId)
			setStatus('Saved')
			await refresh(guildId)
		})

	const button = (label: string, onPress: () => void, key?: string) =>
		h(
			RN.Pressable,
			{ key, onPress, style: { backgroundColor: '#5865F2', borderRadius: 8, padding: 14, margin: 4 } },
			h(RN.Text, { style: { color: 'white', textAlign: 'center', fontWeight: '600' } }, label),
		)

	return h(
		RN.ScrollView,
		{ contentContainerStyle: { padding: 12 } },
		button('Add sound from phone', addFromPhone),
		button('Save sounds on this server', useThisServer),
		button('Refresh', () => refresh(home)),
		status ? h(RN.Text, { style: { color: '#F0B232', padding: 8, textAlign: 'center' } }, status) : null,
		h(
			RN.View,
			{ style: { flexDirection: 'row', flexWrap: 'wrap' } },
			sounds.map((s: any) => button(s.name, () => run(() => playSound(s, home)), s.sound_id)),
		),
	)
}

export default plugin({
	start(pluginApi) {
		try {
			api = pluginApi
			const { getStore } = api.unscoped.discord.flux
			api.cleanup(
				getStore('ChannelStore', (s: any) => {
					channelStore = s
				}),
				getStore('SelectedChannelStore', (s: any) => {
					selectedChannelStore = s
				}),
			)
		} catch (e) {
			pluginApi.plugin.reportError(e)
		}
	},
	stop() {
		channelStore = selectedChannelStore = undefined
	},
	SettingsComponent: Soundpad,
})
