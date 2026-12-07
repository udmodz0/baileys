export type SignalStorage = any
export const crypto: any
export const curve: any
export const keyhelper: any
export class ProtocolAddress {
	constructor(id: string, deviceId: number)
	readonly id: string
	readonly deviceId: number
	toString(): string
	equals(other: ProtocolAddress): boolean
	static from(encodedAddress: string): ProtocolAddress
}
export class SessionRecord {
	serialize(): Uint8Array
	static deserialize(data: Uint8Array): SessionRecord
	haveOpenSession(): boolean
}
export class SessionBuilder {
	constructor(storage: any, remoteAddress: ProtocolAddress)
	initOutgoing(device: any): Promise<void>
}
export class SessionCipher {
	constructor(storage: any, remoteAddress: ProtocolAddress)
	encrypt(buffer: Uint8Array): Promise<{ type: number; body: Buffer; registrationId?: number }>
	decryptWhisperMessage(data: Uint8Array): Promise<Buffer>
	decryptPreKeyWhisperMessage(data: Uint8Array): Promise<Buffer>
}
export const PreKeyWhisperMessage: any
