export const S_WHATSAPP_NET = '@s.whatsapp.net'
export const OFFICIAL_BIZ_JID = '16505361212@c.us'
export const SERVER_JID = 'server@c.us'
export const PSA_WID = '0@c.us'
export const STORIES_JID = 'status@broadcast'
export const META_AI_JID = '13135550002@c.us'

export type JidServer =
	| 'c.us'
	| 'g.us'
	| 'broadcast'
	| 's.whatsapp.net'
	| 'call'
	| 'lid'
	| 'newsletter'
	| 'bot'
	| 'hosted'
	| 'hosted.lid'

export enum WAJIDDomains {
	WHATSAPP = 0,
	LID = 1,
	HOSTED = 128,
	HOSTED_LID = 129
}

export type JidWithDevice = {
	user: string
	device?: number
}

export type FullJid = JidWithDevice & {
	server: JidServer
	domainType?: number
}

export const getServerFromDomainType = (initialServer: string, domainType?: WAJIDDomains): JidServer => {
	switch (domainType) {
		case WAJIDDomains.LID:
			return 'lid'
		case WAJIDDomains.HOSTED:
			return 'hosted'
		case WAJIDDomains.HOSTED_LID:
			return 'hosted.lid'
		case WAJIDDomains.WHATSAPP:
		default:
			return initialServer as JidServer
	}
}

export const jidEncode = (user: string | number | null, server: JidServer, device?: number, agent?: number) => {
	return `${user || ''}${!!agent ? `_${agent}` : ''}${!!device ? `:${device}` : ''}@${server}`
}

const MAX_CACHE_SIZE = 2000
const jidDecodeCache = new Map<string, FullJid | undefined>()

const setBoundedCache = <V>(cache: Map<string, V>, key: string, value: V, maxSize = MAX_CACHE_SIZE) => {
	if (cache.size >= maxSize && !cache.has(key)) {
		const firstKey = cache.keys().next().value
		if (firstKey !== undefined) {
			cache.delete(firstKey)
		}
	}
	cache.set(key, value)
}

export const jidDecode = (jid: string | undefined): FullJid | undefined => {
	if (typeof jid !== 'string') {
		return undefined
	}
	const cached = jidDecodeCache.get(jid)
	if (cached !== undefined) {
		jidDecodeCache.delete(jid)
		jidDecodeCache.set(jid, cached)
		return cached
	}

	const sepIdx = jid.indexOf('@')
	if (sepIdx < 0) {
		setBoundedCache(jidDecodeCache, jid, undefined)
		return undefined
	}

	const server = jid.slice(sepIdx + 1)
	const userCombined = jid.slice(0, sepIdx)

	const [userAgent, device] = userCombined.split(':')
	const [user, agent] = userAgent!.split('_')

	let domainType = WAJIDDomains.WHATSAPP
	if (server === 'lid') {
		domainType = WAJIDDomains.LID
	} else if (server === 'hosted') {
		domainType = WAJIDDomains.HOSTED
	} else if (server === 'hosted.lid') {
		domainType = WAJIDDomains.HOSTED_LID
	} else if (agent) {
		domainType = parseInt(agent)
	}

	const decoded = {
		server: server as JidServer,
		user: user!,
		domainType,
		device: device ? +device : undefined
	}
	setBoundedCache(jidDecodeCache, jid, decoded)
	return decoded
}

/** is the jid a user */
export const areJidsSameUser = (jid1: string | undefined, jid2: string | undefined) => {
	if (jid1 === jid2) {
		return true
	}
	return jidDecode(jid1)?.user === jidDecode(jid2)?.user
}
/** is the jid Meta AI */
export const isJidMetaAI = (jid: string | undefined) => jid?.endsWith('@bot')
/** is the jid a PN user */
export const isPnUser = (jid: string | undefined) => jid?.endsWith('@s.whatsapp.net')
/** is the jid a LID */
export const isLidUser = (jid: string | undefined) => jid?.endsWith('@lid') || jid?.endsWith('@hosted.lid')
/** is the jid a broadcast */
export const isJidBroadcast = (jid: string | undefined) => jid?.endsWith('@broadcast')
/** is the jid a group */
export const isJidGroup = (jid: string | undefined) => jid?.endsWith('@g.us')
/** is the jid the status broadcast */
export const isJidStatusBroadcast = (jid: string) => jid === 'status@broadcast'
/** is the jid a newsletter */
export const isJidNewsletter = (jid: string | undefined) => jid?.endsWith('@newsletter')
/** is the jid a hosted PN */
export const isHostedPnUser = (jid: string | undefined) => jid?.endsWith('@hosted')
/** is the jid a hosted LID */
export const isHostedLidUser = (jid: string | undefined) => jid?.endsWith('@hosted.lid')

const botRegexp = /^1313555\d{4}$|^131655500\d{2}$/

export const isJidBot = (jid: string | undefined) => jid && botRegexp.test(jid.split('@')[0]!) && jid.endsWith('@c.us')

const jidNormalizedUserCache = new Map<string, string>()

export const jidNormalizedUser = (jid: string | undefined) => {
	if (typeof jid !== 'string') {
		return ''
	}
	const cached = jidNormalizedUserCache.get(jid)
	if (cached !== undefined) {
		jidNormalizedUserCache.delete(jid)
		jidNormalizedUserCache.set(jid, cached)
		return cached
	}

	const result = jidDecode(jid)
	if (!result) {
		setBoundedCache(jidNormalizedUserCache, jid, '')
		return ''
	}

	const { user, server } = result
	const normalized = jidEncode(user, server === 'c.us' ? 's.whatsapp.net' : (server as JidServer))
	setBoundedCache(jidNormalizedUserCache, jid, normalized)
	return normalized
}

export const transferDevice = (fromJid: string, toJid: string) => {
	const fromDecoded = jidDecode(fromJid)
	const deviceId = fromDecoded?.device || 0
	const { server, user } = jidDecode(toJid)!
	return jidEncode(user, server, deviceId)
}
