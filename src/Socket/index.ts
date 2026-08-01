import { DEFAULT_CONNECTION_CONFIG } from '../Defaults'
import type { UserFacingSocketConfig } from '../Types'
import { makeCommunitiesSocket } from './communities'
import { wrapSocket } from 'baileys-antiban'

// export the last socket layer
const makeWASocket = (config: UserFacingSocketConfig): ReturnType<typeof makeCommunitiesSocket> => {
	const newConfig = {
		...DEFAULT_CONNECTION_CONFIG,
		...config
	}

	const sock = makeCommunitiesSocket(newConfig)

	if (config.antiban !== false) {
		const antibanConfig = typeof config.antiban === 'object' ? config.antiban : undefined
		return wrapSocket(sock as any, antibanConfig) as any
	}

	return sock
}

export default makeWASocket
