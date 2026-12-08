import { NativeWebSocket as WebSocket } from './native-websocket.js'
import { DEFAULT_ORIGIN } from '../../Defaults/index.js'
import { AbstractSocketClient } from './types'

export class WebSocketClient extends AbstractSocketClient {
	protected socket: WebSocket | null = null

	get isOpen(): boolean {
		return this.socket?.readyState === WebSocket.OPEN
	}
	get isClosed(): boolean {
		return this.socket === null || this.socket?.readyState === WebSocket.CLOSED
	}
	get isClosing(): boolean {
		return this.socket === null || this.socket?.readyState === WebSocket.CLOSING
	}
	get isConnecting(): boolean {
		return this.socket?.readyState === WebSocket.CONNECTING
	}

	connect() {
		if (this.socket) {
			return
		}

		this.socket = new WebSocket(this.url, {
			origin: DEFAULT_ORIGIN,
			headers: { Origin: DEFAULT_ORIGIN, ...(this.config.options?.headers as Record<string, string>) },
			handshakeTimeout: this.config.connectTimeoutMs,
			timeout: this.config.connectTimeoutMs,
			agent: this.config.agent
		})

		const socket = this.socket
		socket.binaryType = 'arraybuffer'

		socket.onopen = () => this.emit('open')
		socket.onclose = (event: any) => this.emit('close', event?.code, event?.reason)
		socket.onerror = (event: any) => {
			const err = event?.error || new Error(event?.message || 'WebSocket error')
			if (this.listenerCount('error') > 0) {
				this.emit('error', err)
			}
		}
		socket.onmessage = (event: any) => {
			const data = event?.data
			this.emit('message', typeof data === 'string' ? data : Buffer.from(data))
		}
	}

	async close() {
		const socket = this.socket
		if (!socket) {
			return
		}

		if (socket.readyState === WebSocket.CLOSED) {
			this.socket = null
			return
		}

		const closePromise = new Promise<void>(resolve => {
			this.once('close', () => resolve())
		})

		socket.close()

		await closePromise

		this.socket = null
	}
	send(str: string | Uint8Array, cb?: (err?: Error) => void): boolean {
		if (!this.socket) {
			cb?.(new Error('WebSocket is not connected'))
			return false
		}
		try {
			this.socket.send(str)
			cb?.()
			return true
		} catch (err: any) {
			cb?.(err)
			return false
		}
	}
}
