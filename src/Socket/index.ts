import { DEFAULT_CONNECTION_CONFIG } from '../Defaults/index.js'
import type { UserFacingSocketConfig } from '../Types/index.js'
import { makeCommunitiesSocket } from './communities.js'
import { wrapSocket } from '../Foundation/antiban.js'
import { createCommandEngine } from '../Foundation/command-engine.js'
import { applyPerformanceMode } from '../Foundation/performance.js'
import Voip, { VoipClient } from '../VoIP/index.js'

// export the last socket layer
const makeWASocket = (config: UserFacingSocketConfig): ReturnType<typeof makeCommunitiesSocket> => {
	const newConfig: any = {
		...DEFAULT_CONNECTION_CONFIG,
		...config
	}
	applyPerformanceMode(newConfig, config as any)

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

	let finalSock: any = sock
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
		finalSock = wrapped
	}

	let cmdEngine: any = null
	const getEngine = () => {
		if (!cmdEngine) {
			cmdEngine = createCommandEngine({
				cooldownCacheMax: newConfig._perfDefaults?.cooldownCacheMax,
				lazySweep: !!newConfig._perfDefaults?.lazySweep,
				...(newConfig.commandEngineOptions || {})
			})
			cmdEngine.attach(finalSock)
		}
		return cmdEngine
	}

	finalSock.useCommandEngine = (engine?: any) => {
		if (!engine) return getEngine()
		cmdEngine = engine
		engine.attach(finalSock)
		return finalSock
	}
	finalSock.cmd = (name: string, spec: any) => {
		getEngine().cmd(name, spec)
		return finalSock
	}
	finalSock.command = (name: string) => getEngine().command(name)
	finalSock.commands = (table: any, sharedMeta?: any) => {
		getEngine().commands(table, sharedMeta)
		return finalSock
	}
	finalSock.cases = (table: any, sharedMeta?: any) => {
		getEngine().cases(table, sharedMeta)
		return finalSock
	}
	finalSock.match = (pattern: any, spec: any) => {
		getEngine().match(pattern, spec)
		return finalSock
	}
	finalSock.onCommand = (fn: any) => {
		getEngine().onCommand(fn)
		return finalSock
	}
	finalSock.registerType = (name: string, adapter: any) => {
		getEngine().registerType(name, adapter)
		return finalSock
	}
	finalSock.createType = (name: string, adapter: any) => getEngine().createType(name, adapter)
	finalSock.extendContext = (ext: any) => {
		getEngine().extendContext(ext)
		return finalSock
	}
	finalSock.setCommandTheme = (theme: any) => {
		getEngine().setTheme(theme)
		return finalSock
	}
	finalSock.loadPlugins = (dir: string, opts?: any) => getEngine().loadPlugins(dir, opts)
	finalSock.reloadCommands = () => getEngine().reloadPlugins()

	return finalSock
}

export default makeWASocket

