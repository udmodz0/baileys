class SerialQueue {
	private _tail: Promise<void> = Promise.resolve()

	run<T>(task: () => Promise<T> | T): Promise<T> {
		const result = this._tail.then(() => task())
		this._tail = result.then(
			() => undefined,
			() => undefined
		)
		return result
	}
}

export class Mutex {
	private _queue = new SerialQueue()
	private _lockedCount = 0

	isLocked(): boolean {
		return this._lockedCount > 0
	}

	async acquire(): Promise<() => void> {
		let releaseLock!: () => void
		const lockHeld = new Promise<void>(resolve => {
			releaseLock = resolve
		})
		let acquired!: () => void
		const acquiredPromise = new Promise<void>(resolve => {
			acquired = resolve
		})

		this._queue.run(async () => {
			this._lockedCount++
			acquired()
			await lockHeld
		})

		await acquiredPromise
		let released = false
		return () => {
			if (!released) {
				released = true
				this._lockedCount--
				releaseLock()
			}
		}
	}

	runExclusive<T>(task: () => Promise<T> | T): Promise<T> {
		return this._queue.run(async () => {
			this._lockedCount++
			try {
				return await task()
			} finally {
				this._lockedCount--
			}
		})
	}
}

export class PQueue {
	private _concurrency: number
	private _running = 0
	private _pending: Array<() => void> = []

	constructor(options: { concurrency?: number } = {}) {
		this._concurrency = Math.max(1, options.concurrency ?? 1)
	}

	async add<T>(task: () => Promise<T> | T): Promise<T> {
		if (this._running >= this._concurrency) {
			await new Promise<void>(resolve => this._pending.push(resolve))
		}
		this._running++
		try {
			return await task()
		} finally {
			this._running--
			const next = this._pending.shift()
			if (next) next()
		}
	}

	async onIdle(): Promise<void> {
		while (this._running > 0 || this._pending.length > 0) {
			await new Promise<void>(resolve => setTimeout(resolve, 10))
		}
	}
}

export const makeMutex = () => {
	const queue = new SerialQueue()
	return {
		mutex<T>(task: () => Promise<T> | T): Promise<T> {
			return queue.run(task)
		}
	}
}

export const makeKeyedMutex = () => {
	const lanes = new Map<string, { queue: SerialQueue; refCount: number }>()
	return {
		async mutex<T>(key: string, task: () => Promise<T> | T): Promise<T> {
			let entry = lanes.get(key)
			if (!entry) {
				entry = { queue: new SerialQueue(), refCount: 0 }
				lanes.set(key, entry)
			}
			entry.refCount++
			try {
				return await entry.queue.run(task)
			} finally {
				entry.refCount--
				if (entry.refCount === 0 && lanes.get(key) === entry) {
					lanes.delete(key)
				}
			}
		}
	}
}

export default PQueue
