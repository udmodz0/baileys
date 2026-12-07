export interface AntibanConfig {
	minDelayMs?: number
	maxDelayMs?: number
	maxPerMinute?: number
	enabled?: boolean
}

export function wrapSocket<T extends Record<string, any>>(sock: T, config: AntibanConfig = {}): T {
	if (config.enabled === false) {
		return sock
	}

	const minDelayMs = config.minDelayMs ?? 150
	const maxDelayMs = config.maxDelayMs ?? 450
	const maxPerMinute = config.maxPerMinute ?? 60
	const timestamps: number[] = []

	const originalSendMessage = sock.sendMessage?.bind(sock)
	if (!originalSendMessage) {
		return sock
	}

	let queue: Promise<void> = Promise.resolve()

	const scheduleSend = <R>(fn: () => Promise<R>): Promise<R> => {
		const task = queue.then(async () => {
			const now = Date.now()
			while (timestamps.length > 0 && now - timestamps[0]! > 60_000) {
				timestamps.shift()
			}

			if (timestamps.length >= maxPerMinute) {
				const waitMs = Math.max(50, 60_000 - (now - timestamps[0]!))
				await new Promise(resolve => setTimeout(resolve, waitMs))
			}

			const jitter = minDelayMs + Math.floor(Math.random() * Math.max(1, maxDelayMs - minDelayMs))
			if (jitter > 0) {
				await new Promise(resolve => setTimeout(resolve, jitter))
			}

			timestamps.push(Date.now())
			return fn()
		})

		queue = task.then(
			() => undefined,
			() => undefined
		)
		return task
	}

	return new Proxy(sock, {
		get(target, prop, receiver) {
			if (prop === 'sendMessage') {
				return (jid: string, content: any, options?: any) =>
					scheduleSend(() => originalSendMessage(jid, content, options))
			}
			return Reflect.get(target, prop, receiver)
		}
	})
}
