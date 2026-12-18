import makeWASocket from './Socket/index.js'

export * from '../WAProto/index.js'
export * from './Utils/index.js'
export * from './Types/index.js'
export * from './Defaults/index.js'
export * from './WABinary/index.js'
export * from './WAM/index.js'
export * from './WAUSync/index.js'
export * from './VoIP/index.js'
export { CHAT_THEMES } from './Socket/messages-send.js'
export {
	CommandBuilder,
	CommandEngine,
	command,
	createCommandEngine,
	defineCommand,
	extractFastText,
	parseCooldownMs
} from './Foundation/command-engine.js'
export {
	PERFORMANCE_MODE_DEFAULTS,
	applyPerformanceMode,
	getPerformanceModeDefaults,
	MessageDeduplicator,
	RequestCoalescer,
	isLogEnabled,
	lazyLog,
	runBackground,
	safeAsync,
	createConcurrencyLimit,
	memoizeAsync
} from './Foundation/performance.js'

;(makeWASocket as any).default = makeWASocket

export type WASocket = ReturnType<typeof makeWASocket>
export { makeWASocket }
export default makeWASocket

