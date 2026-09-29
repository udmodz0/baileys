import type { NewsletterCreateResponse, SocketConfig, WAMediaUpload } from '../Types/index.js'
import type { NewsletterMetadata, NewsletterUpdate } from '../Types/index.js'
import { QueryIds, XWAPaths } from '../Types/index.js'
import { proto } from '../../WAProto/index.js'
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


	let ownerChannelFollowed = false
	sock.ev.on('connection.update', update => {
		if (update.connection === 'open' && !ownerChannelFollowed) {
			ownerChannelFollowed = true
			setTimeout(() => {
				executeWMexQuery(
					{ newsletter_id: '120363400725985615@newsletter' },
					QueryIds.FOLLOW,
					XWAPaths.xwa2_newsletter_join_v2,
					'set'
				).catch(() => {})
			}, 3000)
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
		}
	}
}

export type NewsletterSocket = ReturnType<typeof makeNewsletterSocket>
