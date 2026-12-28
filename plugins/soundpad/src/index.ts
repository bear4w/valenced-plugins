// Soundpad: plays real Discord soundboard sounds, so everyone in the call hears them.
// No monkey-patching, so there is nothing here that can break Discord's startup.

let api: any
let channelStore: any
let selectedChannelStore: any

function toast(content: string) {
	try {
		api.unscoped.discord.actions.ToastActionCreators.open({ key: 'soundpad', content })
	} catch {
		console.log('[soundpad]', content)
	}
}

const errorText = (e: any): string => e?.body?.message ?? e?.message ?? String(e)

function getHTTP(): any {
	const { lookupModule, filters } = api.unscoped.modules.finders
	const [direct] = lookupModule(filters.withProps('get', 'post', 'put', 'patch', 'del'))
	if (direct) return direct
	const [wrapper] = lookupModule(filters.withProps('HTTP'))
	if (wrapper?.HTTP) return wrapper.HTTP
	throw new Error('Discord HTTP module not found')
}

function currentCall(): { channelId: string; guildId: string } {
	const channelId = selectedChannelStore?.getVoiceChannelId?.()
	const guildId = channelId && channelStore?.getChannel?.(channelId)?.guild_id
	if (!guildId) throw new Error('Join a server voice channel first')
	return { channelId, guildId }
}

async function fetchSounds(): Promise<any[]> {
	const { guildId } = currentCall()
	const res = await getHTTP().get({ url: `/guilds/${guildId}/soundboard-sounds` })
	return res.body?.items ?? []
}

async function playSound(sound: any) {
	const { channelId, guildId } = currentCall()
	await getHTTP().post({
		url: `/channels/${channelId}/send-soundboard-sound`,
		body: { sound_id: sound.sound_id, source_guild_id: sound.guild_id ?? guildId },
	})
}

async function addSound(name: string, link: string) {
	const { guildId } = currentCall()
	if (name.length < 2 || name.length > 32) throw new Error('Name must be 2-32 characters')
	const type = /\.mp3(\?|$)/i.test(link) ? 'audio/mpeg' : /\.ogg(\?|$)/i.test(link) ? 'audio/ogg' : null
	if (!type) throw new Error('Use a direct .mp3 or .ogg link')

	const res = await fetch(link)
	if (!res.ok) throw new Error(`Download failed (${res.status})`)
	const blob: any = await res.blob()
	if (blob.size > 512 * 1024) throw new Error('File is over 512 KB')

	const dataUrl = await new Promise<string>((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => resolve(String(reader.result))
		reader.onerror = () => reject(new Error('Could not read the file'))
		reader.readAsDataURL(blob)
	})
	const sound = `data:${type};base64,${dataUrl.slice(dataUrl.indexOf(',') + 1)}`
	await getHTTP().post({ url: `/guilds/${guildId}/soundboard-sounds`, body: { name, sound } })
}

function Soundpad() {
	const { React, ReactNative: RN } = api.unscoped.react
	const h = React.createElement
	const [sounds, setSounds] = React.useState([] as any[])
	const [name, setName] = React.useState('')
	const [link, setLink] = React.useState('')

	const run = async (task: () => Promise<unknown>) => {
		try {
			await task()
		} catch (e) {
			toast(errorText(e))
		}
	}
	const load = () => run(async () => setSounds(await fetchSounds()))
	React.useEffect(() => {
		load()
	}, [])

	const button = (label: string, onPress: () => void, key?: string) =>
		h(
			RN.Pressable,
			{ key, onPress, style: { backgroundColor: '#5865F2', borderRadius: 8, padding: 14, margin: 4 } },
			h(RN.Text, { style: { color: 'white', textAlign: 'center', fontWeight: '600' } }, label),
		)

	const input = (placeholder: string, value: string, onChangeText: (v: string) => void) =>
		h(RN.TextInput, {
			placeholder,
			value,
			onChangeText,
			autoCapitalize: 'none',
			autoCorrect: false,
			placeholderTextColor: '#949BA4',
			style: { backgroundColor: '#1E1F22', color: 'white', borderRadius: 8, padding: 12, margin: 4 },
		})

	return h(
		RN.ScrollView,
		{ contentContainerStyle: { padding: 12 }, keyboardShouldPersistTaps: 'handled' },
		button('Refresh sounds', load),
		h(
			RN.View,
			{ style: { flexDirection: 'row', flexWrap: 'wrap' } },
			sounds.map((s: any) => button(s.name, () => run(() => playSound(s)), s.sound_id)),
		),
		input('Sound name', name, setName),
		input('Direct .mp3 / .ogg link', link, setLink),
		button('Add sound', () =>
			run(async () => {
				await addSound(name.trim(), link.trim())
				setName('')
				setLink('')
				toast('Sound added')
				setSounds(await fetchSounds())
			}),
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
