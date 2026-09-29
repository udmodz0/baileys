import { DEFAULT_CONNECTION_CONFIG } from '../Defaults/index.js'
import type { UserFacingSocketConfig } from '../Types/index.js'
import { makeCommunitiesSocket } from './communities.js'
import { wrapSocket } from 'baileys-antiban'
import { VoipClient } from '../VoIP/index.js'

// export the last socket layer
const makeWASocket = (config: UserFacingSocketConfig): ReturnType<typeof makeCommunitiesSocket> => {
	const newConfig = {
		...DEFAULT_CONNECTION_CONFIG,
		...config
	}

	const sock = makeCommunitiesSocket(newConfig)

	let voipClient: VoipClient | null = null
	const getVoipClient = async () => {
		if (!voipClient) {
			voipClient = new VoipClient()
			await voipClient.connectWithSocket(sock)
		}
		return voipClient
	}

	const callFn: any = async (phoneNumber: string, opts?: any) => {
		const client = await getVoipClient()
		return client.call(phoneNumber, opts)
	}

	callFn.voice = async (phoneNumber: string, opts?: any) => {
		const client = await getVoipClient()
		return client.call(phoneNumber, { ...opts, type: 'voice', isVideo: false })
	}

	callFn.video = async (phoneNumber: string, opts?: any) => {
		const client = await getVoipClient()
		return client.call(phoneNumber, { ...opts, type: 'video', isVideo: true })
	}

	;(sock as any).call = callFn

	if (config.antiban !== false) {
		const antibanConfig = typeof config.antiban === 'object' ? config.antiban : undefined
		const wrapped = wrapSocket(sock as any, antibanConfig) as any
		wrapped.call = callFn
		return wrapped
	}

	return sock
}

export default makeWASocket

