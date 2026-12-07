export function randomX25519(): { pubKey: Buffer; privKey: Buffer }
export function publicFromPrivate(privKey: Uint8Array): Buffer
export function sharedKey(pubKey: Uint8Array, privKey: Uint8Array): Buffer
export function sign(privKey: Uint8Array, msg: Uint8Array): Uint8Array
export function verify(pubKey: Uint8Array, msg: Uint8Array, sig: Uint8Array): boolean
