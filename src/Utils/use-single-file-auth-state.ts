import { existsSync, readFileSync, writeFileSync } from 'fs'
import { DEFAULT_CACHE_TTLS } from '../Defaults/index.js'
import { proto } from '../../WAProto/index.js'
import { initAuthCreds } from './auth-utils'
import { BufferJSON } from './generics'
import { LRUCache } from '../Foundation/cache.js'
import { Mutex } from '../Foundation/concurrency.js'
import type { AuthenticationCreds, AuthenticationState, SignalDataTypeMap } from '../Types/index.js'

const FLUSH_TIMEOUT_MS = 3000

export const useSingleFileAuthState = async (fileName: string): Promise<{ state: AuthenticationState; saveCreds: () => void }> => {
	const cache = new LRUCache<string, any>({
		max: 15000,
		ttl: 1000 * DEFAULT_CACHE_TTLS.SIGNAL_STORE,
		updateAgeOnGet: false,
		updateAgeOnHas: false,
		ttlAutopurge: true
	})

	const mutex = new Mutex()
	let fileData: Record<string, any> = {}
	let isLoaded = false
	let flushTimeout: NodeJS.Timeout | null = null

	const loadKey = async () => {
		return await mutex.runExclusive(async () => {
			if (isLoaded) return
			try {
				if (existsSync(fileName)) {
					const data = JSON.parse(readFileSync(fileName, 'utf-8'), BufferJSON.reviver)
					fileData = data || {}
					for (const [keyName, value] of Object.entries(fileData)) {
						cache.set(keyName, value)
					}
				}
			} catch {
				fileData = {}
			}
			isLoaded = true
		})
	}

	const flushKey = () => {
		if (flushTimeout) return
		flushTimeout = setTimeout(async () => {
			flushTimeout = null
			await mutex.runExclusive(async () => {
				try {
					const tempFile = fileName + '.temp'
					writeFileSync(tempFile, JSON.stringify(fileData, BufferJSON.replacer))
					const fsPromises = await import('fs/promises')
					await fsPromises.rename(tempFile, fileName)
				} catch {}
			})
		}, FLUSH_TIMEOUT_MS)
	}

	const writeKey = (keyName: string, value: any) => {
		cache.set(keyName, value)
		fileData[keyName] = value
		flushKey()
	}

	const removeKey = (keyName: string) => {
		cache.delete(keyName)
		delete fileData[keyName]
		flushKey()
	}

	if (!existsSync(fileName)) {
		writeFileSync(fileName, '{}')
	}

	await loadKey()
	const creds: AuthenticationCreds = fileData['creds'] || initAuthCreds()

	return {
		state: {
			creds,
			keys: {
				get: (type, ids) => {
					const data: Record<string, any> = {}
					for (const id of ids) {
						const keyName = type + id
						let value = cache.get(keyName)
						if (value === undefined && fileData[keyName] !== undefined) {
							value = fileData[keyName]
							cache.set(keyName, value)
						}
						if (type === 'app-state-sync-key' && value) {
							value = proto.Message.AppStateSyncKeyData.fromObject(value)
						}
						data[id] = value
					}
					return data
				},
				set: (data) => {
					for (const category in data) {
						for (const id in data[category as keyof SignalDataTypeMap]) {
							const keyName = category + id
							const value = data[category as keyof SignalDataTypeMap]![id]
							value ? writeKey(keyName, value) : removeKey(keyName)
						}
					}
				}
			}
		},
		saveCreds: () => writeKey('creds', creds)
	}
}
