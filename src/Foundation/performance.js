/**
 * @dnuzi/baileys – Performance Utilities
 *
 * Provides:
 *  - performanceModeDefaults   → cache & pipeline tunables per mode
 *  - MessageDeduplicator       → compact, bounded, TTL-based dedup
 *  - RequestCoalescer          → in-flight promise reuse (prevents N duplicate fetches)
 *  - lazyLogger                → zero-cost guard helper for expensive log args
 *  - applyPerformanceMode      → merges mode defaults into a config object
 */

// ─── Performance mode presets ────────────────────────────────────────────────

/** @type {Record<string, object>} */
export const PERFORMANCE_MODE_DEFAULTS = {
	/**
	 * balanced (default) — safe, backward-compatible.
	 * Identical to what Baileys has always done, just with caching on.
	 */
	balanced: {
		groupMetadataCacheTTL: 5 * 60 * 1000,      // 5 min
		groupMetadataCacheMax: 500,
		contactCacheTTL: 10 * 60 * 1000,            // 10 min
		contactCacheMax: 2000,
		dedupTTL: 30 * 1000,                         // 30 s
		dedupMax: 2000,
		coalescingEnabled: true,
		lazyLogging: true,
		signalCacheMax: 1000,
		signalCacheTTL: 5 * 60 * 1000
	},

	/**
	 * high — more aggressive caching & coalescing.
	 * Latency-focused; still bounded in RAM.
	 */
	high: {
		groupMetadataCacheTTL: 15 * 60 * 1000,     // 15 min
		groupMetadataCacheMax: 2000,
		contactCacheTTL: 30 * 60 * 1000,            // 30 min
		contactCacheMax: 10_000,
		dedupTTL: 60 * 1000,                         // 60 s
		dedupMax: 8000,
		coalescingEnabled: true,
		lazyLogging: true,
		signalCacheMax: 4096,
		signalCacheTTL: 10 * 60 * 1000
	},

	/**
	 * low-memory — smaller caches, more frequent eviction.
	 * Suitable for devices with limited RAM.
	 */
	'low-memory': {
		groupMetadataCacheTTL: 2 * 60 * 1000,       // 2 min
		groupMetadataCacheMax: 100,
		contactCacheTTL: 5 * 60 * 1000,
		contactCacheMax: 500,
		dedupTTL: 15 * 1000,
		dedupMax: 500,
		coalescingEnabled: true,
		lazyLogging: true,
		signalCacheMax: 256,
		signalCacheTTL: 2 * 60 * 1000
	},

	/**
	 * nano — ultra-minimal RAM, CPU & disk footprint for 1,000–10,000+ concurrent
	 * mini-bot sessions on 512MB–1GB RAM hosts. Disables background sweep timers,
	 * caps every per-socket cache tightly, and disables heavy history/init sync by default.
	 */
	nano: {
		groupMetadataCacheTTL: 60 * 1000,           // 60 s
		groupMetadataCacheMax: 24,
		contactCacheTTL: 2 * 60 * 1000,
		contactCacheMax: 48,
		dedupTTL: 10 * 1000,                        // 10 s
		dedupMax: 64,
		msgRetryCacheMax: 64,
		callOfferCacheMax: 32,
		userDevicesCacheMax: 64,
		placeholderResendCacheMax: 64,
		identityDebounceMax: 64,
		lidMappingCacheMax: 256,
		migratedSessionCacheMax: 256,
		signalCacheMax: 32,
		signalCacheTTL: 60 * 1000,
		cooldownCacheMax: 512,
		coalescingEnabled: true,
		lazyLogging: true,
		lazySweep: true,
		syncFullHistory: false,
		fireInitQueries: false,
		enableRecentMessageCache: false,
		markOnlineOnConnect: false,
		linkPreviewImageThumbnailWidth: 0
	}
}

/**
 * Returns the performance preset for a given mode, falling back to 'balanced'.
 * @param {'balanced'|'high'|'low-memory'|'nano'|string} mode
 * @returns {object}
 */
export function getPerformanceModeDefaults(mode) {
	return PERFORMANCE_MODE_DEFAULTS[mode] ?? PERFORMANCE_MODE_DEFAULTS.balanced
}

const SOCKET_FLAG_KEYS = [
	'syncFullHistory',
	'fireInitQueries',
	'enableRecentMessageCache',
	'markOnlineOnConnect',
	'linkPreviewImageThumbnailWidth'
]

/**
 * Merges performance-mode defaults into the config passed to makeWASocket.
 * Only fills in keys that are NOT already explicitly set by the caller.
 *
 * @param {object} config     - merged makeWASocket config
 * @param {object} [rawConfig] - original caller config before defaults
 * @returns {object}          - enriched config (same reference, mutated in place)
 */
export function applyPerformanceMode(config, rawConfig = null) {
	const mode = config.performanceMode ?? 'balanced'
	const defaults = getPerformanceModeDefaults(mode)
	config._perfMode = mode
	config._perfDefaults = defaults
	for (const key of SOCKET_FLAG_KEYS) {
		if (key in defaults && (!rawConfig || rawConfig[key] === undefined)) {
			config[key] = defaults[key]
		}
	}
	return config
}

// ─── MessageDeduplicator ─────────────────────────────────────────────────────

/**
 * Lightweight duplicate-message detector.
 *
 * Uses a fixed-size circular buffer keyed by a compact string derived from
 * (messageId, remoteJid). Entries expire after `ttlMs`. The buffer never
 * grows beyond `max` entries — oldest entries are evicted first.
 *
 * Overhead per message: one Map lookup + one string concat (~1–2 µs).
 */
export class MessageDeduplicator {
	/**
	 * @param {{ max?: number, ttlMs?: number }} opts
	 */
	constructor({ max = 2000, ttlMs = 30_000 } = {}) {
		this._max = max
		this._ttl = ttlMs
		/** @type {Map<string, number>} key → expiresAt */
		this._seen = new Map()
	}

	/**
	 * Builds the dedup key.  Kept deliberately minimal for speed.
	 * @param {string} id
	 * @param {string} remoteJid
	 * @param {string} [participant]
	 * @returns {string}
	 */
	static key(id, remoteJid, participant) {
		return participant ? `${id}\x00${remoteJid}\x00${participant}` : `${id}\x00${remoteJid}`
	}

	/**
	 * Returns true if this message is a duplicate (seen recently).
	 * If not a duplicate, registers it.
	 * @param {string} id
	 * @param {string} remoteJid
	 * @param {string} [participant]
	 * @returns {boolean}
	 */
	isDuplicate(id, remoteJid, participant) {
		const k = MessageDeduplicator.key(id, remoteJid, participant)
		const now = Date.now()
		const exp = this._seen.get(k)
		if (exp !== undefined && exp > now) return true

		// Evict oldest when at capacity
		if (this._seen.size >= this._max) {
			const oldest = this._seen.keys().next().value
			this._seen.delete(oldest)
		}
		this._seen.set(k, now + this._ttl)
		return false
	}

	/** Explicitly mark a message as seen (without checking first). */
	markSeen(id, remoteJid, participant) {
		const k = MessageDeduplicator.key(id, remoteJid, participant)
		if (this._seen.size >= this._max) {
			const oldest = this._seen.keys().next().value
			this._seen.delete(oldest)
		}
		this._seen.set(k, Date.now() + this._ttl)
	}

	/** Remove a message from the dedup cache (e.g. to allow legitimate re-delivery). */
	forget(id, remoteJid, participant) {
		this._seen.delete(MessageDeduplicator.key(id, remoteJid, participant))
	}

	/** Number of currently tracked entries. */
	get size() {
		return this._seen.size
	}

	/** Clear all tracked entries. */
	clear() {
		this._seen.clear()
	}
}

// ─── RequestCoalescer ────────────────────────────────────────────────────────

/**
 * Prevents duplicate concurrent async requests for the same key.
 *
 * If requests A, B, C all call `coalescer.get('group@g.us', fetchFn)` at the
 * same time, only ONE network call is made. A, B and C all resolve from the
 * same Promise. Results are NOT cached beyond the duration of the in-flight
 * request — use the `Cache` class for persistent caching.
 *
 * @example
 * const coalescer = new RequestCoalescer()
 * const meta = await coalescer.get(jid, () => groupQuery(jid))
 */
export class RequestCoalescer {
	constructor() {
		/** @type {Map<string, Promise<any>>} */
		this._inflight = new Map()
	}

	/**
	 * @template T
	 * @param {string} key       - unique string key for this request
	 * @param {() => Promise<T>} fn - factory that initiates the request
	 * @returns {Promise<T>}
	 */
	async get(key, fn) {
		const existing = this._inflight.get(key)
		if (existing) return existing

		const promise = fn().finally(() => {
			// Only delete if this promise is still registered
			// (another call may have replaced it)
			if (this._inflight.get(key) === promise) {
				this._inflight.delete(key)
			}
		})
		this._inflight.set(key, promise)
		return promise
	}

	/** Number of currently in-flight requests. */
	get size() {
		return this._inflight.size
	}

	/** Cancel / drop a tracked key (does NOT abort the in-flight request). */
	drop(key) {
		this._inflight.delete(key)
	}
}

// ─── Lazy logging helper ─────────────────────────────────────────────────────

const LEVEL_VALUES = { trace: 10, debug: 20, info: 30, warn: 40, error: 50, fatal: 60 }

/**
 * Returns true when the logger would actually emit at `level`.
 * Use this guard before constructing expensive log arguments.
 *
 * @param {object} logger - Baileys logger (or any pino-compatible logger)
 * @param {'trace'|'debug'|'info'|'warn'|'error'|'fatal'} level
 * @returns {boolean}
 *
 * @example
 * if (isLogEnabled(logger, 'debug')) {
 *   logger.debug({ expensiveDump: computeDump() }, 'big object')
 * }
 */
export function isLogEnabled(logger, level) {
	try {
		const loggerLevel = logger?.level ?? 'info'
		const current = LEVEL_VALUES[loggerLevel] ?? LEVEL_VALUES.info
		const target = LEVEL_VALUES[level] ?? LEVEL_VALUES.debug
		return target >= current
	} catch {
		return false
	}
}

/**
 * Calls `fn` only if the logger is at or below `level`.
 * fn should return [obj, msg] or [msg] — the args passed to logger[level]().
 *
 * @param {object} logger
 * @param {'trace'|'debug'|'info'} level
 * @param {() => [object, string] | [string]} fn  - lazy arg factory
 */
export function lazyLog(logger, level, fn) {
	if (!isLogEnabled(logger, level)) return
	try {
		const args = fn()
		logger[level](...args)
	} catch { /* never crash because of logging */ }
}

// ─── Safe async executor ─────────────────────────────────────────────────────

/**
 * Runs `fn()` in the background (next microtask). Errors are caught and
 * forwarded to `onError` (or swallowed if no handler provided).
 *
 * Use this to move non-critical work off the critical event path.
 *
 * @param {() => Promise<void>} fn
 * @param {(err: Error) => void} [onError]
 */
export function runBackground(fn, onError) {
	Promise.resolve().then(fn).catch(err => {
		if (onError) {
			try { onError(err) } catch { /* ignore */ }
		}
	})
}

/**
 * Wraps an async function so that it never throws — errors are forwarded to
 * `onError` and the wrapper returns `undefined`.
 *
 * @template T
 * @param {(...args: any[]) => Promise<T>} fn
 * @param {(err: Error) => void} [onError]
 * @returns {(...args: any[]) => Promise<T | undefined>}
 */
export function safeAsync(fn, onError) {
	return async (...args) => {
		try {
			return await fn(...args)
		} catch (err) {
			if (onError) {
				try { onError(err) } catch { /* ignore */ }
			}
			return undefined
		}
	}
}

// ─── Concurrency limiter ─────────────────────────────────────────────────────

/**
 * Simple semaphore-style concurrency limiter.
 * Ensures at most `limit` async tasks run concurrently.
 *
 * @example
 * const limit = createConcurrencyLimit(4)
 * await Promise.all(items.map(item => limit(() => processItem(item))))
 */
export function createConcurrencyLimit(limit = 8) {
	let active = 0
	const queue = []

	function next() {
		if (queue.length === 0 || active >= limit) return
		active++
		const { fn, resolve, reject } = queue.shift()
		Promise.resolve().then(fn).then(
			v => { active--; resolve(v); next() },
			e => { active--; reject(e); next() }
		)
	}

	/**
	 * @template T
	 * @param {() => Promise<T>} fn
	 * @returns {Promise<T>}
	 */
	return function limited(fn) {
		return new Promise((resolve, reject) => {
			queue.push({ fn, resolve, reject })
			next()
		})
	}
}

// ─── Memoize with TTL ────────────────────────────────────────────────────────

/**
 * Creates a memoized version of `fn` with a TTL-based cache.
 * Combines RequestCoalescer (in-flight dedup) + Map cache (result reuse).
 *
 * @template T
 * @param {(key: string) => Promise<T>} fn
 * @param {{ ttlMs?: number, max?: number }} opts
 * @returns {(key: string) => Promise<T>}
 */
export function memoizeAsync(fn, { ttlMs = 60_000, max = 1000 } = {}) {
	/** @type {Map<string, { value: T, expiresAt: number }>} */
	const cache = new Map()
	const coalescer = new RequestCoalescer()

	return function memoized(key) {
		// Check cache first (synchronous, zero-cost on hit)
		const cached = cache.get(key)
		if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.value)

		// Coalesce in-flight requests for the same key
		return coalescer.get(key, async () => {
			// Double-check cache after acquiring (another call may have filled it)
			const fresh = cache.get(key)
			if (fresh && fresh.expiresAt > Date.now()) return fresh.value

			const value = await fn(key)

			// Evict LRU if at capacity
			if (cache.size >= max) {
				cache.delete(cache.keys().next().value)
			}
			cache.set(key, { value, expiresAt: Date.now() + ttlMs })
			return value
		})
	}
}
