import { initAuthCreds } from './auth-utils'

const MOBILE_REGISTRATION_ENDPOINT = 'https://v.whatsapp.net/v2'
const MOBILE_USERAGENT = 'WhatsApp/2.24.12.78 iOS/17.5.1 Device/Apple-iPhone_13'
const GRAPHQL_ENDPOINT = 'https://graph.whatsapp.com/graphql'
const GRAPHQL_ACCESS_TOKEN = 'WA|1015890928915437|3201f239340c1c8ec6262a6dad04200e'
const GRAPHQL_BAN_STATUS_DOC_ID = '25573756098908502'

export type CheckStatusResult = {
	number: string
	status: 'active' | 'banned' | 'blocked' | 'rate_limited' | 'error'
	isBanned: boolean
	isNeedOfficialWa: boolean
	banInfo: {
		banType: 'permanent' | 'temporary'
		violationType: string | null
		violationReason: string
		canAppeal: boolean
		appealToken: string
		banTime: number | null
		banDate: string | null
		appealStatus: string | null
		appealCreatedAt: string | null
	} | null
}

export async function getBanDetails(appealToken: string) {
	try {
		const res = await fetch(GRAPHQL_ENDPOINT, {
			method: 'POST',
			headers: {
				'User-Agent': MOBILE_USERAGENT,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({
				variables: JSON.stringify({ app_id: 'dev.app.id', request_token: appealToken }),
				access_token: GRAPHQL_ACCESS_TOKEN,
				doc_id: GRAPHQL_BAN_STATUS_DOC_ID,
				lang: 'en_GB',
				'Content-Type': 'application/json'
			})
		})
		const data = (await res.json().catch(() => ({}))) as any
		return data?.data?.whatsapp_support_ban_appeal_status || null
	} catch {
		return null
	}
}

export function registrationParams(params: Record<string, any>) {
	const e_regid = Buffer.alloc(4)
	e_regid.writeInt32BE(params.registrationId || 0)
	const e_skey_id = Buffer.alloc(3)
	e_skey_id.writeInt16BE(params.signedPreKey?.keyId || 1)
	const cc = String(params.phoneNumberCountryCode || '').replace('+', '').trim()
	const in_num = String(params.phoneNumberNationalNumber || '').replace(/[/\-\s)(]/g, '').trim()
	return {
		cc,
		in: in_num,
		Rc: '0',
		lg: 'en',
		lc: 'GB',
		mistyped: '6',
		authkey: Buffer.from(params.noiseKey.public).toString('base64url'),
		e_regid: e_regid.toString('base64url'),
		e_keytype: 'BQ',
		e_ident: Buffer.from(params.signedIdentityKey.public).toString('base64url'),
		e_skey_id: e_skey_id.toString('base64url'),
		e_skey_val: Buffer.from(params.signedPreKey.keyPair.public).toString('base64url'),
		e_skey_sig: Buffer.from(params.signedPreKey.signature).toString('base64url'),
		fdid: params.phoneId,
		network_ratio_type: '1',
		expid: params.deviceId,
		simnum: '1',
		hasav: '2'
	}
}

export async function mobileRegisterExists(params: Record<string, any>) {
	const p = registrationParams(params)
	const qs = Object.entries(p)
		.filter(([, v]) => v !== null && v !== undefined)
		.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
		.join('&')
	const url = `${MOBILE_REGISTRATION_ENDPOINT}/exist?${qs}`
	const res = await fetch(url, {
		headers: { 'User-Agent': MOBILE_USERAGENT }
	})
	const json = (await res.json().catch(() => ({}))) as any
	if (!res.ok || json.reason) throw json
	if (json.status && !['ok', 'sent'].includes(json.status)) throw json
	return json
}

async function parsePhoneNumberParts(formattedNumber: string) {
	try {
		const modName = 'libphonenumber-js'
		const libphone = (await import(modName)) as any
		const fn = libphone.parsePhoneNumberWithError || libphone.default?.parsePhoneNumberWithError
		if (typeof fn === 'function') {
			const parsed = fn(formattedNumber)
			return { countryCode: String(parsed.countryCallingCode), nationalNumber: String(parsed.nationalNumber) }
		}
	} catch {
		// Fallback without libphonenumber-js
	}

	const digits = formattedNumber.replace(/\D/g, '')
	const prefixes = [
		'1', '7', '20', '27', '30', '31', '32', '33', '34', '36', '39', '40', '41', '43', '44', '45', '46', '47', '48',
		'49', '51', '52', '53', '54', '55', '56', '57', '58', '60', '61', '62', '63', '64', '65', '66', '81', '82', '84',
		'86', '90', '91', '92', '93', '94', '95', '98', '212', '213', '216', '218', '220', '221', '234', '254', '351',
		'352', '353', '354', '358', '380', '880', '966', '971', '972', '973', '974', '977'
	]
	for (const p of prefixes.sort((a, b) => b.length - a.length)) {
		if (digits.startsWith(p)) {
			return { countryCode: p, nationalNumber: digits.slice(p.length) }
		}
	}
	return { countryCode: digits.slice(0, 2), nationalNumber: digits.slice(2) }
}

/**
 * Check the status of a WhatsApp phone number.
 * Detects whether the number is active, banned (with appeal details), blocked, or rate limited.
 */
export const checkStatusWA = async (phoneNumber: string): Promise<CheckStatusResult> => {
	if (!phoneNumber) throw new Error('Please provide a phone number')

	let num = String(phoneNumber).trim()
	if (num.includes('@')) num = num.split('@')[0]!
	if (num.includes(':')) num = num.split(':')[0]!
	if (!num.startsWith('+')) num = '+' + num

	const { countryCode, nationalNumber } = await parsePhoneNumberParts(num)
	const state = { creds: initAuthCreds() }

	const build = (
		status: CheckStatusResult['status'],
		isBanned: boolean,
		isNeedOfficialWa: boolean,
		banInfo: CheckStatusResult['banInfo'] = null
	): CheckStatusResult => ({
		number: num,
		status,
		isBanned,
		isNeedOfficialWa,
		banInfo
	})

	try {
		await mobileRegisterExists({
			...state.creds,
			phoneNumberCountryCode: countryCode,
			phoneNumberNationalNumber: nationalNumber
		})
		return build('active', false, false)
	} catch (err: any) {
		if (err?.appeal_token) {
			const banDetails = await getBanDetails(err.appeal_token)
			const appealStatus = banDetails?.status || null
			const banType = appealStatus === 'BANNED' ? 'permanent' : 'temporary'
			return build('banned', true, false, {
				banType,
				violationType: err.violation_type || null,
				violationReason: err.violation_type ? `Type ${err.violation_type}` : 'Unknown',
				canAppeal: banType !== 'permanent',
				appealToken: err.appeal_token,
				banTime: banDetails?.ban_time || null,
				banDate: banDetails?.ban_time ? new Date(banDetails.ban_time * 1000).toISOString() : null,
				appealStatus,
				appealCreatedAt: banDetails?.appeal_creation_time
					? new Date(banDetails.appeal_creation_time * 1000).toISOString()
					: null
			})
		}
		if (err?.custom_block_screen) return build('blocked', false, true)
		if (err?.reason === 'incorrect') return build('active', false, false)
		if (err?.reason === 'temporarily_unavailable') return build('rate_limited', false, false)
		return build('error', false, false)
	}
}
