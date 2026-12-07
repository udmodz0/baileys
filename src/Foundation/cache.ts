export interface CacheOptions<K = any, V = any> {
	ttl?: number
	stdTTL?: number
	max?: number
	useClones?: boolean
	deleteOnExpire?: boolean
	updateAgeOnGet?: boolean
	updateAgeOnHas?: boolean
	ttlAutopurge?: boolean
	lazySweep?: boolean
	dispose?: (value: V, key: K) => void
}

interface CacheEntry<V> {
	value: V
	expiresAt: number
}

export class Cache<K = any, V = any> {
	ttl: number
	max: number
	updateAgeOnGet: boolean
	dispose: (value: any, key: any) => void
	private _store: Map<any, CacheEntry<any>>
	private _sweeper?: ReturnType<typeof setInterval>

	constructor(options: CacheOptions<any, any> = {}) {
		this.ttl = options.ttl ?? (options.stdTTL ? options.stdTTL * 1000 : 0)
		this.max = options.max || Infinity
		this.updateAgeOnGet = !!options.updateAgeOnGet
		this.dispose = options.dispose || (() => {})
		this._store = new Map()

		if (this.ttl > 0 && !options.lazySweep) {
			let sweepInterval: number
			if (this.ttl <= 60_000) {
				sweepInterval = Math.max(this.ttl, 30_000)
			} else if (this.ttl <= 30 * 60_000) {
				sweepInterval = Math.max(60_000, Math.floor(this.ttl / 4))
			} else {
				sweepInterval = 10 * 60_000
			}
			this._sweeper = setInterval(() => this._sweep(), sweepInterval)
			this._sweeper.unref?.()
		}
	}

	private _isExpired(entry: CacheEntry<V>): boolean {
		return this.ttl > 0 && entry.expiresAt !== 0 && entry.expiresAt <= Date.now()
	}

	private _sweep() {
		if (this._store.size === 0) return
		const now = Date.now()
		for (const [key, entry] of this._store) {
			if (entry.expiresAt !== 0 && entry.expiresAt <= now) {
				this._store.delete(key)
				this.dispose(entry.value, key)
			}
		}
	}

	get<T = V>(key: K): T | undefined {
		const entry = this._store.get(key)
		if (!entry) return undefined
		if (this._isExpired(entry)) {
			this._store.delete(key)
			this.dispose(entry.value, key)
			return undefined
		}
		if (this.updateAgeOnGet && this.ttl > 0) {
			entry.expiresAt = Date.now() + this.ttl
			this._store.delete(key)
			this._store.set(key, entry)
		}
		return entry.value as unknown as T
	}

	set<T = V>(key: K, value: T, ttlSeconds?: number): boolean {
		if (this._store.has(key)) this._store.delete(key)
		const effectiveTtl = ttlSeconds !== undefined ? ttlSeconds * 1000 : this.ttl
		this._store.set(key, {
			value: value as unknown as V,
			expiresAt: effectiveTtl > 0 ? Date.now() + effectiveTtl : 0
		})
		while (this._store.size > this.max) {
			const oldestKey = this._store.keys().next().value!
			const oldest = this._store.get(oldestKey)!
			this._store.delete(oldestKey)
			this.dispose(oldest.value, oldestKey)
		}
		return true
	}

	has(key: K): boolean {
		const entry = this._store.get(key)
		if (!entry) return false
		if (this._isExpired(entry)) {
			this._store.delete(key)
			this.dispose(entry.value, key)
			return false
		}
		return true
	}

	delete(key: K): boolean {
		const entry = this._store.get(key)
		if (!entry) return false
		this._store.delete(key)
		this.dispose(entry.value, key)
		return true
	}

	del(key: K): boolean {
		return this.delete(key)
	}

	clear(): void {
		for (const [key, entry] of this._store) this.dispose(entry.value, key)
		this._store.clear()
	}

	flushAll(): void {
		this.clear()
	}

	close(): void {
		if (this._sweeper) {
			clearInterval(this._sweeper)
			this._sweeper = undefined
		}
	}

	mget<T = V>(keys: K[]): Record<string, T> {
		const result: Record<string, T> = {}
		for (const key of keys) {
			const value = this.get<T>(key)
			if (value !== undefined) result[String(key)] = value
		}
		return result
	}

	mset(data: Array<{ key: K; value: V }>): boolean {
		for (const item of data) this.set(item.key, item.value)
		return true
	}

	get size(): number {
		return this._store.size
	}
}

export class NodeCache<V = any> extends Cache<string, V> {
	constructor(options: CacheOptions<string, V> = {}) {
		super(options)
	}
}

export const LRUCache = Cache
export default NodeCache
