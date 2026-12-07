export function md5(buffer: Uint8Array | Buffer): Uint8Array
export function hkdf(
	buffer: Uint8Array | Buffer,
	expandedLength: number,
	options?: { salt?: Uint8Array | Buffer; info?: string }
): Uint8Array
export function expandAppStateKeys(keyData: Uint8Array | Buffer): {
	indexKey: Uint8Array
	valueEncryptionKey: Uint8Array
	valueMacKey: Uint8Array
	snapshotMacKey: Uint8Array
	patchMacKey: Uint8Array
}
export class LTHashAntiTampering {
	subtractThenAdd(base: Uint8Array, subtract: Uint8Array[], add: Uint8Array[]): Uint8Array
}
