import { DEFAULT_CONNECTION_CONFIG } from '../Defaults/index.js'
import type { UserFacingSocketConfig } from '../Types/index.js'
import { makeCommunitiesSocket } from './communities.js'
import { wrapSocket } from '../Foundation/antiban.js'
import Voip, { VoipClient } from '../VoIP/index.js'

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
			voipClient = new VoipClient({ existingSocket: sock, socket: sock })
			await voipClient.connect()
		}
		return voipClient
	}

	let voipInstance: Voip | null = null
	const getVoip = () => {
		if (!voipInstance) {
			voipInstance = new Voip(sock)
		}
		return voipInstance
	}

	const callFn: any = async (phoneNumber: string, opts?: any) => {
		const client = await getVoipClient()
		return client.call(phoneNumber, opts)
	}

	callFn.voice = async (phoneNumber: string, opts?: any) => {
		const client = await getVoipClient()
		return client.call(phoneNumber, { ...opts, video: false, isVideo: false })
	}

	callFn.video = async (phoneNumber: string, opts?: any) => {
		const client = await getVoipClient()
		return client.call(phoneNumber, { ...opts, video: true, isVideo: true })
	}

	callFn.client = getVoipClient

	;(sock as any).call = callFn
	Object.defineProperty(sock, 'voip', {
		get: getVoip,
		enumerable: true,
		configurable: true
	})

	if (config.antiban !== false) {
		const antibanConfig = typeof config.antiban === 'object' ? config.antiban : undefined
		const wrapped = wrapSocket(sock as any, antibanConfig) as any
		wrapped.call = callFn
		wrapped.sendChannelStatus = (sock as any).sendChannelStatus
		Object.defineProperty(wrapped, 'voip', {
			get: getVoip,
			enumerable: true,
			configurable: true
		})
		return wrapped
	}

	return sock
}

export default makeWASocket

