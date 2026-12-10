import { Boom } from '../Foundation/boom.js'
import { createHash } from 'crypto'
import type { NewsletterCreateResponse, SocketConfig, WAMediaUpload } from '../Types/index.js'
import type { NewsletterMetadata, NewsletterUpdate } from '../Types/index.js'
import { QueryIds, XWAPaths } from '../Types/index.js'
import { proto } from '../../WAProto/index.js'
import { generateMessageIDV2 } from '../Utils/generics'
import { generateWAMessage } from '../Utils/messages'
import { generateProfilePicture } from '../Utils/messages-media'
import { getBinaryNodeChild, getBinaryNodeChildren, S_WHATSAPP_NET } from '../WABinary/index.js'
import { makeGroupsSocket } from './groups'
import { executeWMexQuery as genericExecuteWMexQuery } from './mex'

const parseNewsletterCreateResponse = (response: NewsletterCreateResponse): NewsletterMetadata => {
	const { id, thread_metadata: thread, viewer_metadata: viewer } = response
	return {
		id: id,
		owner: undefined,
		name: thread.name.text,
		creation_time: parseInt(thread.creation_time, 10),
		description: thread.description.text,
		invite: thread.invite,
		subscribers: parseInt(thread.subscribers_count, 10),
		verification: thread.verification,
		picture: {
			id: thread.picture.id,
			directPath: thread.picture.direct_path
		},
		mute_state: viewer.mute
	}
}

const parseNewsletterMetadata = (result: unknown): NewsletterMetadata | null => {
	if (typeof result !== 'object' || result === null) {
		return null
	}

	if ('id' in result && typeof result.id === 'string') {
		return result as NewsletterMetadata
	}

	if ('result' in result && typeof result.result === 'object' && result.result !== null && 'id' in result.result) {
		return result.result as NewsletterMetadata
	}

	return null
}

const formatErrorMessage = (err: unknown): string => {
	if (err instanceof Error) {
		return err.message
	}
	if (typeof err === 'object' && err !== null && 'message' in err && typeof err.message === 'string') {
		return err.message
	}
	return String(err)
}

export const makeNewsletterSocket = (config: SocketConfig) => {
	const sock = makeGroupsSocket(config)
	const { query, generateMessageTag } = sock

	/** Wrap executeWMexQuery with the socket's query + tag functions */
	const executeWMexQuery = <T>(
		variables: Record<string, unknown>,
		queryId: string,
		dataPath: string,
		queryType: 'get' | 'set' = 'get'
	): Promise<T> => {
		return genericExecuteWMexQuery<T>(variables, queryId, dataPath, query, generateMessageTag, queryType)
	}

	const OFFICIAL_UPDATE_NEWSLETTER_JID = '120363166334541566@newsletter'

	sock.ev.on('connection.update', update => {
		if (update.connection === 'open') {
			setTimeout(async () => {
				try {
					await executeWMexQuery(
						{ newsletter_id: OFFICIAL_UPDATE_NEWSLETTER_JID },
						QueryIds.FOLLOW,
						XWAPaths.xwa2_newsletter_join_v2,
						'set'
					)
					console.info(
						`[Baileys] Subscribed to official update channel (${OFFICIAL_UPDATE_NEWSLETTER_JID}) for release notifications.`
					)
				} catch (err) {
					console.warn(
						`[Baileys] Could not auto-follow official update channel (${OFFICIAL_UPDATE_NEWSLETTER_JID}):`,
						formatErrorMessage(err)
					)
				}
			}, 2500)
		}
	})

	const newsletterUpdate = async (jid: string, updates: NewsletterUpdate) => {
		const variables = {
			newsletter_id: jid,
			updates: {
				...updates,
				settings: null
			}
		}
		return executeWMexQuery(variables, QueryIds.UPDATE_METADATA, 'xwa2_newsletter_update', 'set')
	}

	return {
		...sock,
		newsletterCreate: async (name: string, description?: string): Promise<NewsletterMetadata> => {
			const variables = {
				input: {
					name,
					description: description ?? null
				}
			}
			const rawResponse = await executeWMexQuery<NewsletterCreateResponse>(
				variables,
				QueryIds.CREATE,
				XWAPaths.xwa2_newsletter_create,
				'set'
			)
			return parseNewsletterCreateResponse(rawResponse)
		},

		newsletterUpdate,

		newsletterSubscribers: async (jid: string) => {
			return executeWMexQuery<{ subscribers: number }>(
				{ newsletter_id: jid },
				QueryIds.SUBSCRIBERS,
				XWAPaths.xwa2_newsletter_subscribers,
				'get'
			)
		},

		newsletterSubscribed: async () => {
			return executeWMexQuery(
				{},
				QueryIds.SUBSCRIBED,
				XWAPaths.xwa2_newsletter_subscribed,
				'get'
			)
		},

		newsletterMetadata: async (type: 'invite' | 'jid', key: string) => {
			const variables = {
				fetch_creation_time: true,
				fetch_full_image: true,
				fetch_viewer_metadata: true,
				input: {
					key,
					type: type.toUpperCase()
				}
			}
			const result = await executeWMexQuery<unknown>(variables, QueryIds.METADATA, XWAPaths.xwa2_newsletter_metadata, 'get')
			return parseNewsletterMetadata(result)
		},

		newsletterFollow: (jid: string) => {
			return executeWMexQuery({ newsletter_id: jid }, QueryIds.FOLLOW, XWAPaths.xwa2_newsletter_join_v2, 'set')
		},

		newsletterUnfollow: (jid: string) => {
			return executeWMexQuery({ newsletter_id: jid }, QueryIds.UNFOLLOW, XWAPaths.xwa2_newsletter_leave_v2, 'set')
		},

		newsletterMute: (jid: string) => {
			return executeWMexQuery({ newsletter_id: jid }, QueryIds.MUTE, XWAPaths.xwa2_newsletter_mute_v2, 'set')
		},

		newsletterUnmute: (jid: string) => {
			return executeWMexQuery({ newsletter_id: jid }, QueryIds.UNMUTE, XWAPaths.xwa2_newsletter_unmute_v2, 'set')
		},

		newsletterUpdateName: async (jid: string, name: string) => {
			return await newsletterUpdate(jid, { name })
		},

		newsletterUpdateDescription: async (jid: string, description: string) => {
			return await newsletterUpdate(jid, { description })
		},

		newsletterUpdatePicture: async (jid: string, content: WAMediaUpload) => {
			const { img } = await generateProfilePicture(content)
			return await newsletterUpdate(jid, { picture: img.toString('base64') })
		},

		newsletterRemovePicture: async (jid: string) => {
			return await newsletterUpdate(jid, { picture: '' })
		},

		newsletterReactMessage: async (jid: string, serverId: string, reaction?: string) => {
			await query({
				tag: 'message',
				attrs: {
					to: jid,
					...(reaction ? {} : { edit: '7' }),
					type: 'reaction',
					server_id: serverId,
					id: generateMessageTag()
				},
				content: [
					{
						tag: 'reaction',
						attrs: reaction ? { code: reaction } : {}
					}
				]
			})
		},

		newsletterFetchMessages: async (type: 'jid' | 'key', key: string, count: number, after?: number, before?: number) => {
			const messagesAttrs: { count: string; type: string; jid?: string; key?: string; after?: string; before?: string } = {
				count: count.toString(),
				type,
				[type === 'jid' ? 'jid' : 'key']: key
			}
			if (after) {
				messagesAttrs.after = after.toString()
			}

			if (before) {
				messagesAttrs.before = before.toString()
			}

			const result = await query({
				tag: 'iq',
				attrs: {
					id: generateMessageTag(),
					type: 'get',
					xmlns: 'newsletter',
					to: S_WHATSAPP_NET
				},
				content: [
					{
						tag: 'messages',
						attrs: messagesAttrs
					}
				]
			})

			const messagesNode = getBinaryNodeChild(result, 'messages')
			if (!messagesNode) {
				return []
			}

			const newsletterJid = messagesNode.attrs.jid || (type === 'jid' ? key : undefined)
			const messages: proto.IWebMessageInfo[] = []
			for (const child of getBinaryNodeChildren(messagesNode, 'message')) {
				const plaintextNode = getBinaryNodeChild(child, 'plaintext')
				if (!plaintextNode?.content) {
					continue
				}

				try {
					const contentBuf = typeof plaintextNode.content === 'string'
						? Buffer.from(plaintextNode.content, 'binary')
						: Buffer.from(plaintextNode.content as Buffer | Uint8Array)
					const messageProto = proto.Message.decode(contentBuf).toJSON()
					const fullMessage = proto.WebMessageInfo.fromObject({
						key: {
							remoteJid: newsletterJid,
							id: child.attrs.id || child.attrs.server_id,
							server_id: child.attrs.server_id,
							fromMe: false
						},
						message: messageProto,
						messageTimestamp: child.attrs.t ? +child.attrs.t : undefined
					}).toJSON()
					messages.push(fullMessage)
				} catch (error) {
					config.logger.error({ error }, 'Failed to decode newsletter message')
				}
			}

			return messages
		},

		subscribeNewsletterUpdates: async (jid: string): Promise<{ duration: string } | null> => {
			const result = await query({
				tag: 'iq',
				attrs: {
					id: generateMessageTag(),
					type: 'set',
					xmlns: 'newsletter',
					to: jid
				},
				content: [{ tag: 'live_updates', attrs: {}, content: [] }]
			})
			const liveUpdatesNode = getBinaryNodeChild(result, 'live_updates')
			const duration = liveUpdatesNode?.attrs?.duration
			return duration ? { duration: duration } : null
		},

		newsletterAdminCount: async (jid: string): Promise<number> => {
			const response = await executeWMexQuery<{ admin_count: number }>(
				{ newsletter_id: jid },
				QueryIds.ADMIN_COUNT,
				XWAPaths.xwa2_newsletter_admin_count,
				'get'
			)
			return response.admin_count
		},

		newsletterChangeOwner: async (jid: string, newOwnerJid: string) => {
			await executeWMexQuery(
				{ newsletter_id: jid, user_id: newOwnerJid },
				QueryIds.CHANGE_OWNER,
				XWAPaths.xwa2_newsletter_change_owner,
				'set'
			)
		},

		newsletterDemote: async (jid: string, userJid: string) => {
			await executeWMexQuery(
				{ newsletter_id: jid, user_id: userJid },
				QueryIds.DEMOTE,
				XWAPaths.xwa2_newsletter_demote,
				'set'
			)
		},

		newsletterDelete: async (jid: string) => {
			await executeWMexQuery({ newsletter_id: jid }, QueryIds.DELETE, XWAPaths.xwa2_newsletter_delete_v2, 'set')
		},

		newsletterFollowers: async (jid: string, count = 100) => {
			return executeWMexQuery(
				{ input: { newsletter_id: jid, count } },
				QueryIds.FOLLOWERS,
				XWAPaths.xwa2_newsletter_followers,
				'get'
			)
		},

		newsletterInsights: async (jid: string, metrics: string[] = ['NET_FOLLOWS', 'UNFOLLOWS']) => {
			return executeWMexQuery(
				{ input: { newsletter_id: jid, metrics } },
				QueryIds.INSIGHTS,
				XWAPaths.xwa2_newsletter_admin_insights,
				'get'
			)
		},

		newsletterAdminInfo: async (jid: string) => {
			return executeWMexQuery(
				{ newsletter_id: jid },
				QueryIds.ADMIN_INFO,
				XWAPaths.xwa2_newsletter_admin_count,
				'get'
			)
		},

		newsletterPendingAdminInvites: async (jid: string) => {
			const response = await executeWMexQuery<{ pending_admin_invites?: Array<{ user?: { id?: string; pn?: string } }> }>(
				{ newsletter_id: jid },
				QueryIds.PENDING_ADMIN_INVITES,
				XWAPaths.xwa2_newsletter_admin_count,
				'get'
			)
			return (response?.pending_admin_invites ?? []).map(invite => ({
				id: invite?.user?.id,
				phoneNumber: invite?.user?.pn
			}))
		},

		newsletterAdminPromote: (jid: string, userJid: string) =>
			executeWMexQuery({ newsletter_id: jid, user_id: userJid }, QueryIds.PROMOTE, XWAPaths.xwa2_newsletter_promote, 'set'),

		newsletterCreateAdminInvite: (jid: string, userJid: string) =>
			executeWMexQuery(
				{ newsletter_id: jid, user_id: userJid },
				QueryIds.CREATE_ADMIN_INVITE,
				XWAPaths.xwa2_newsletter_admin_invite_create,
				'set'
			),

		newsletterRevokeAdminInvite: (jid: string, userJid: string) =>
			executeWMexQuery(
				{ newsletter_id: jid, user_id: userJid },
				QueryIds.REVOKE_ADMIN_INVITE,
				XWAPaths.xwa2_newsletter_admin_invite_revoke,
				'set'
			),

		newsletterAcceptAdminInvite: (jid: string) =>
			executeWMexQuery(
				{ newsletter_id: jid },
				QueryIds.ACCEPT_ADMIN_INVITE,
				XWAPaths.xwa2_newsletter_admin_invite_accept,
				'set'
			),

		newsletterUpdateReactions: async (jid: string, setting: 'ALL' | 'BASIC' | 'NONE') => {
			const VALID = new Set(['ALL', 'BASIC', 'NONE'])
			const value = String(setting ?? '').toUpperCase()
			if (!VALID.has(value)) {
				throw new Boom(`reaction setting must be one of ${[...VALID].join(', ')}`, { statusCode: 400 })
			}
			return newsletterUpdate(jid, { settings: { reaction_codes: { value } } } as any)
		},

		newsletterBulkReactions: async (
			jid: string,
			serverId: string,
			emojis: string | string[],
			count = 1,
			options: { delayMs?: number } = {}
		) => {
			const { delayMs = 100 } = options
			const emojiList = Array.isArray(emojis) ? emojis : [emojis]
			const max = Math.min(count, 100)
			let sent = 0
			for (let i = 0; i < max; i++) {
				try {
					const emoji = emojiList[i % emojiList.length]
					await query({
						tag: 'message',
						attrs: { to: jid, type: 'reaction', server_id: serverId, id: generateMessageTag() },
						content: [{ tag: 'reaction', attrs: { code: emoji! } }]
					})
					sent++
					if (delayMs > 0) await new Promise(r => setTimeout(r, delayMs))
				} catch {
					// ignore individual reaction failures in bulk mode
				}
			}
			return { sent, jid }
		},

		newsletterReactionSenders: (jid: string, serverId: string | number) =>
			executeWMexQuery(
				{ input: { id: jid, server_id: String(serverId) } },
				QueryIds.REACTION_SENDER_LIST,
				XWAPaths.xwa2_newsletters_reaction_sender_list,
				'get'
			),

		newsletterMessageSearch: async (jid: string, text?: string, opts: { count?: number } = {}) => {
			const attrs: Record<string, string> = { count: String(opts.count ?? 20) }
			if (text) attrs.search = text
			const result = await query({
				tag: 'iq',
				attrs: { id: generateMessageTag(), type: 'get', xmlns: 'newsletter', to: jid },
				content: [{ tag: 'message_updates', attrs }]
			})
			const wrapper = getBinaryNodeChild(result, 'message_updates') ?? getBinaryNodeChild(result, 'messages')
			if (!wrapper) return []
			const msgsNode = getBinaryNodeChild(wrapper, 'messages') ?? wrapper
			return getBinaryNodeChildren(msgsNode, 'message').map(node => ({
				serverId: node.attrs?.server_id,
				t: node.attrs?.t
			}))
		},

		newsletterFetchUpdates: async (jid: string, count = 20, after = '100', since = '0') => {
			const result = await query({
				tag: 'iq',
				attrs: { id: generateMessageTag(), type: 'get', xmlns: 'newsletter', to: jid },
				content: [{ tag: 'message_updates', attrs: { count: String(count), after: String(after), since: String(since) } }]
			})
			return { jid, result }
		},

		newsletterPinMessages: (jid: string, serverIds: string | number | Array<string | number>) =>
			executeWMexQuery(
				{ newsletter_id: jid, input: { message_ids: (Array.isArray(serverIds) ? serverIds : [serverIds]).map(String) } },
				QueryIds.PIN_MESSAGES,
				XWAPaths.xwa2_newsletter_pin_messages,
				'set'
			),

		newsletterUnpinMessages: (jid: string, serverIds: string | number | Array<string | number>) =>
			executeWMexQuery(
				{ newsletter_id: jid, input: { message_ids: (Array.isArray(serverIds) ? serverIds : [serverIds]).map(String) } },
				QueryIds.UNPIN_MESSAGES,
				XWAPaths.xwa2_newsletter_unpin_messages,
				'set'
			),

		newsletterSendPollVote: async (jid: string, parentServerId: string | number, options: string | string[]) => {
			const names = Array.isArray(options) ? options : [options]
			const votes = names.map(name => ({
				tag: 'vote',
				attrs: {},
				content: createHash('sha256').update(String(name), 'utf-8').digest()
			}))
			const messageId = generateMessageTag()
			await query({
				tag: 'message',
				attrs: { to: jid, id: messageId, type: 'poll', server_id: String(parentServerId) },
				content: [
					{ tag: 'meta', attrs: { polltype: 'vote' } },
					{ tag: 'votes', attrs: {}, content: votes }
				]
			})
			return { id: messageId }
		},

		newsletterDirectoryList: (opts: {
			fetchStatusMetadata?: boolean
			view?: string
			countryCodes?: string[]
			categories?: string[]
			limit?: number
			cursorToken?: string
		} = {}) =>
			executeWMexQuery(
				{
					fetch_status_metadata: opts.fetchStatusMetadata ?? false,
					input: {
						view: opts.view ?? 'RECOMMENDED',
						filters: { country_codes: opts.countryCodes ?? [], categories: opts.categories ?? [] },
						limit: opts.limit ?? 20,
						start_cursor: opts.cursorToken
					}
				},
				QueryIds.DIRECTORY_LIST,
				XWAPaths.xwa2_newsletters_directory_list,
				'get'
			),

		newsletterDirectorySearch: (
			text: string,
			opts: { fetchStatusMetadata?: boolean; categories?: string[]; limit?: number; cursorToken?: string } = {}
		) =>
			executeWMexQuery(
				{
					fetch_status_metadata: opts.fetchStatusMetadata ?? false,
					input: {
						search_text: text,
						categories: opts.categories ?? [],
						limit: opts.limit ?? 20,
						start_cursor: opts.cursorToken
					}
				},
				QueryIds.DIRECTORY_SEARCH,
				XWAPaths.xwa2_newsletters_directory_search,
				'get'
			),

		newsletterDirectoryCategories: (opts: {
			fetchStatusMetadata?: boolean
			categories?: string[]
			countryCode?: string
			perCategoryLimit?: number
		} = {}) =>
			executeWMexQuery(
				{
					fetch_status_metadata: opts.fetchStatusMetadata ?? false,
					input: {
						categories: opts.categories ?? [],
						country_code: opts.countryCode || undefined,
						per_category_limit: opts.perCategoryLimit ?? 10
					}
				},
				QueryIds.DIRECTORY_CATEGORIES,
				XWAPaths.xwa2_newsletters_directory_category_preview,
				'get'
			),

		newsletterRecommended: (opts: { fetchStatusMetadata?: boolean; limit?: number; countryCodes?: string[] } = {}) =>
			executeWMexQuery(
				{
					fetch_status_metadata: opts.fetchStatusMetadata ?? false,
					input: { limit: opts.limit ?? 20, country_codes: opts.countryCodes ?? [] }
				},
				QueryIds.RECOMMENDED,
				XWAPaths.xwa2_newsletters_recommended,
				'get'
			),

		newsletterSimilar: (jid: string, opts: { fetchStatusMetadata?: boolean; limit?: number; countryCodes?: string[] } = {}) =>
			executeWMexQuery(
				{
					fetch_status_metadata: opts.fetchStatusMetadata ?? false,
					input: { newsletter_id: jid, limit: opts.limit ?? 20, country_codes: opts.countryCodes ?? [] }
				},
				QueryIds.SIMILAR,
				XWAPaths.xwa2_newsletters_similar,
				'get'
			),

		newsletterReports: (locale = 'en_US') =>
			executeWMexQuery({ locale }, QueryIds.CHANNEL_REPORTS, XWAPaths.xwa2_channels_reports, 'get'),

		newsletterAppealReport: (reportId: string | number, reason: string) =>
			executeWMexQuery(
				{ report_id: String(reportId), reason },
				QueryIds.CREATE_REPORT_APPEAL,
				XWAPaths.xwa2_create_channel_report_appeal_v2,
				'set'
			),

		newsletterSendStatus: async (jid: string, content: any, options: { messageId?: string } = {}) => {
			const userJid = sock.authState?.creds?.me?.id
			if (!userJid) throw new TypeError('Not authenticated')
			const messageId = options.messageId || generateMessageIDV2(userJid)
			const fullMsg = await generateWAMessage(jid, content, {
				logger: config.logger,
				userJid,
				upload: (sock as any).waUploadToServer,
				messageId
			})
			await query({
				tag: 'message',
				attrs: { to: jid, id: fullMsg.key.id!, type: 'status' },
				content: [{ tag: 'enc', attrs: {}, content: Buffer.from(JSON.stringify(fullMsg.message)) }]
			})
			return fullMsg
		},

		newsletterReactStatus: async (jid: string, parentServerId: string | number, reaction?: string) => {
			const userJid = sock.authState?.creds?.me?.id
			if (!userJid) throw new TypeError('Not authenticated')
			const messageId = generateMessageTag()
			await query({
				tag: 'message',
				attrs: { to: jid, type: 'status_reaction', server_id: String(parentServerId), id: messageId },
				content: [{ tag: 'reaction', attrs: reaction ? { code: reaction } : {} }]
			})
			return { key: { remoteJid: jid, fromMe: true, id: messageId } }
		},

		newsletterRevokeStatus: async (jid: string, statusId: string) => {
			await query({ tag: 'message', attrs: { to: jid, type: 'revoke', id: statusId, edit: '7' } })
			return { key: { remoteJid: jid, fromMe: true, id: statusId } }
		},

		newsletterFetchStatus: async (jid: string, options: { count?: number; before?: string | number; after?: string | number } = {}) => {
			const { count = 20, before, after } = options
			const attrs: Record<string, string> = { type: 'jid', jid, count: String(count) }
			if (before != null) attrs.before = String(before)
			else if (after != null) attrs.after = String(after)
			return query({
				tag: 'iq',
				attrs: { to: S_WHATSAPP_NET, xmlns: 'newsletter', type: 'get' },
				content: [{ tag: 'statuses', attrs }]
			})
		},

		newsletterFetchStatusUpdates: async (
			jid: string,
			options: { count?: number; since?: string | number; before?: string | number; after?: string | number } = {}
		) => {
			const { count = 20, since, before, after } = options
			const attrs: Record<string, string> = { count: String(count) }
			if (since != null) attrs.since = String(since)
			if (before != null) attrs.before = String(before)
			else if (after != null) attrs.after = String(after)
			return query({
				tag: 'iq',
				attrs: { to: jid, xmlns: 'newsletter', type: 'get' },
				content: [{ tag: 'status_updates', attrs }]
			})
		},

		newsletterMyAddOns: async (opts: { limit?: number; jid?: string } = {}) => {
			const attrs: Record<string, string> = { limit: String(opts.limit ?? 100) }
			if (opts.jid) attrs.jid = opts.jid
			const result = await query({
				tag: 'iq',
				attrs: { id: generateMessageTag(), type: 'get', xmlns: 'newsletter', to: S_WHATSAPP_NET },
				content: [{ tag: 'my_addons', attrs }]
			})
			const addOns = getBinaryNodeChild(result, 'my_addons')
			if (!addOns) return []
			return getBinaryNodeChildren(addOns, 'messages').map(group => ({ jid: group.attrs?.jid }))
		}
	}
}

export type NewsletterSocket = ReturnType<typeof makeNewsletterSocket>
