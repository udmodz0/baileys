import {
	type BinaryNode,
	getBinaryNodeChild,
	getBinaryNodeChildString,
	isHostedLidUser,
	isJidGroup,
	isLidUser,
	S_WHATSAPP_NET
} from '../WABinary/index.js'
import { extractMessageContent } from './messages'
import type { ILogger } from './logger'

export const SPAM_FLOWS = {
	ACCOUNT_INFO_REPORT: 'account_info_report',
	ACCOUNT_INFO_BLOCK: 'account_info_block',
	GROUP_INFO_REPORT: 'group_info_report',
	CONTACT_INFO_REPORT: 'contact_info_report',
	ONE_TO_ONE_SPAM_BANNER_REPORT: '1_1_spam_banner_report',
	MESSAGE_MENU: 'message_menu',
	OVERFLOW_MENU_REPORT: 'overflow_menu_report'
} as const

export const REPORT_REASON_CODES = {
	spam: 1,
	harassment: 2,
	impersonation: 3,
	scam: 4,
	other: 5
} as const

const toBuffer = (data: unknown): Buffer | null => {
	if (!data) return null
	if (Buffer.isBuffer(data)) return data
	if (data instanceof Uint8Array) return Buffer.from(data)
	if (typeof data === 'string') return Buffer.from(data, 'base64')
	return null
}

export const resolveReportJid = async (jid: string, lidMapping?: { getLIDForPN?: (jid: string) => Promise<string | null> }) => {
	if (!jid) throw new Error('resolveReportJid: jid required')
	if (isJidGroup(jid) || isLidUser(jid) || isHostedLidUser(jid)) return jid
	const lid = lidMapping?.getLIDForPN ? await lidMapping.getLIDForPN(jid) : null
	return lid ?? jid
}

export const resolveReportContext = async (
	jid: string,
	lidMapping?: { getLIDForPN?: (jid: string) => Promise<string | null> }
) => {
	if (!jid) throw new Error('resolveReportContext: jid required')
	if (isJidGroup(jid)) return { reportJid: jid, spamFlow: SPAM_FLOWS.GROUP_INFO_REPORT, isGroup: true }
	return {
		reportJid: await resolveReportJid(jid, lidMapping),
		spamFlow: SPAM_FLOWS.ACCOUNT_INFO_REPORT,
		isGroup: false
	}
}

export const normalizeReportingTag = (tag: unknown): Buffer | null => {
	const buf = toBuffer(tag)
	return buf?.length ? buf : null
}

export const extractMessageText = (msg: any): string => {
	if (!msg?.message) return ''
	const c = extractMessageContent(msg.message)
	if (!c) return ''
	return c.conversation ?? c.extendedTextMessage?.text ?? c.imageMessage?.caption ?? c.videoMessage?.caption ?? ''
}

export type SpamReportMessageInput = {
	stanzaId: string
	timestamp?: number | string
	pushName?: string
	messageType?: string
	fromJid: string
	text?: string | null
	reportingTag: unknown
}

export const buildSpamReportMessageNodes = (messages: SpamReportMessageInput[], logger?: ILogger): BinaryNode[] => {
	const ts = () => Math.floor(Date.now() / 1000)
	const nodes = (messages || []).slice(0, 5).reduce<BinaryNode[]>((acc, m) => {
		const reportingTag = normalizeReportingTag(m.reportingTag)
		if (!reportingTag) {
			logger?.warn?.({ stanzaId: m.stanzaId }, 'buildSpamReportMessageNodes: skipping — missing reportingTag')
			return acc
		}
		const t = String(m.timestamp || ts())
		acc.push({
			tag: 'message',
			attrs: {
				t,
				id: m.stanzaId,
				reported_push_name: m.pushName || '',
				type: m.messageType || 'text',
				from: m.fromJid
			},
			content: [
				{ tag: 'raw', attrs: { local_message_type: '0', v: '2' }, content: m.text != null ? String(m.text) : '' },
				{
					tag: 'reporting',
					attrs: {},
					content: [
						{
							tag: 'reporting_validation',
							attrs: {},
							content: [{ tag: 'reporting_tag', attrs: { id: m.stanzaId, ts_s: t }, content: reportingTag }]
						}
					]
				}
			]
		})
		return acc
	}, [])
	if (!nodes.length) {
		throw new Error('reportSpam: no valid messages with reportingTag found')
	}
	return nodes
}

export const buildSpamReportIq = (
	jid: string,
	messages: SpamReportMessageInput[],
	spamFlow: string = SPAM_FLOWS.ACCOUNT_INFO_REPORT,
	logger?: ILogger
): BinaryNode => {
	if (!messages?.length) {
		throw new Error('reportSpam: at least one message with reporting_tag required')
	}
	return {
		tag: 'iq',
		attrs: { type: 'set', xmlns: 'spam', to: S_WHATSAPP_NET },
		content: [
			{
				tag: 'spam_list',
				attrs: { jid, spam_flow: spamFlow },
				content: buildSpamReportMessageNodes(messages, logger)
			}
		]
	}
}

export const buildSimpleReportNode = (jid: string, messageKeys: Array<string | { id: string; fromMe?: boolean }>): BinaryNode => ({
	tag: 'report',
	attrs: { jid, type: 'spam' },
	content: (messageKeys || []).map(key => {
		const id = typeof key === 'string' ? key : key.id
		const fromMe = typeof key === 'string' ? false : key.fromMe
		return { tag: 'message', attrs: { id, ...(fromMe ? {} : { from: jid }) } }
	})
})

export const parseSpamReportResponse = (result?: BinaryNode): { success: boolean; reportId?: string; error?: string } => {
	if (!result) return { success: false, error: 'empty response' }
	if (result.attrs?.type === 'error') {
		const errNode = getBinaryNodeChild(result, 'error')
		const code = errNode?.attrs?.code
		const text = errNode?.content?.toString?.() || errNode?.attrs?.text
		return { success: false, error: `spam IQ error${code ? ` ${code}` : ''}${text ? `: ${text}` : ''}` }
	}
	const reportNode = getBinaryNodeChild(result, 'report')
	const reportId = reportNode?.attrs?.id || getBinaryNodeChildString(reportNode, 'id')
	if (reportId) return { success: true, reportId: String(reportId) }
	if (result.attrs?.type === 'result') return { success: true }
	return { success: false, error: 'unexpected spam IQ response' }
}

export const createFakeQuoted = (
	content: string | Record<string, any>,
	options: { remoteJid?: string; fromMe?: boolean; id?: string; participant?: string } = {}
) => {
	const text = typeof content === 'string' ? content : content?.text
	const message =
		typeof content === 'object' && !content?.text
			? content
			: { conversation: text || 'Fake quoted message' }
	return {
		key: {
			remoteJid: options.remoteJid || 'status@broadcast',
			fromMe: options.fromMe ?? false,
			id: options.id || 'FAKE_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
			participant: options.participant || (options.fromMe ? undefined : '0@s.whatsapp.net')
		},
		message
	}
}
