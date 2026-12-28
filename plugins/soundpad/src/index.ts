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

function
