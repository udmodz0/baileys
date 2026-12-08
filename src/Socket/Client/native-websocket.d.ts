import { EventEmitter } from 'events'

export declare class NativeWebSocket extends EventEmitter {
	static CONNECTING: number
	static OPEN: number
	static CLOSING: number
	static CLOSED: number
	readyState: number
	binaryType: string
	onopen: ((event?: any) => void) | null
	onclose: ((event?: any) => void) | null
	onerror: ((event?: any) => void) | null
	onmessage: ((event?: any) => void) | null
	constructor(url: string | URL, options?: Record<string, any>)
	send(data: string | Uint8Array | Buffer, cb?: (err?: Error) => void): void
	ping(data?: Uint8Array | Buffer): void
	pong(data?: Uint8Array | Buffer): void
	close(code?: number, reason?: string): void
	terminate(): void
}

export default NativeWebSocket
