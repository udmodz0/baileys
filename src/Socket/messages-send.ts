import NodeCache from '../Foundation/cache.js'
import { Boom } from '../Foundation/boom.js'
import { AIRich } from '../Utils/MessageBuilder.js'
import crypto, { randomBytes } from 'crypto'
import { proto } from '../../WAProto/index.js'
import { AssociationType } from '../Types/Message.js'
import { BIZ_BOT_SUPPORT_PAYLOAD, DEFAULT_CACHE_TTLS, WA_DEFAULT_EPHEMERAL } from '../Defaults/index.js'
import type {
	AnyMessageContent,
	MediaConnInfo,
	MessageReceiptType,
	MessageRelayOptions,
	MiscMessageGenerationOptions,
	SocketConfig,
	WAMessage,
	WAMessageKey
} from '../Types/index.js'
import {
	aggregateMessageKeysNotFromMe,
	assertMediaContent,
	assertMeId,
	bindWaitForEvent,
	decryptMediaRetryData,
	DEF_MEDIA_HOST,
	encodeNewsletterMessage,
	encodeSignedDeviceIdentity,
	encodeWAMessage,
	encryptMediaRetryRequest,
	extractDeviceJids,
	generateMessageIDV2,
	generateParticipantHashV2,
	generateWAMessage,
	generateWAMessageContent,
	generateWAMessageFromContent,
	hasValidAlbumMedia,
	getStatusCodeForMediaRetry,
	getUrlFromDirectPath,
	getWAUploadToServer,
	MessageRetryManager,
	normalizeMessageContent,
	shouldIncludeBizBinaryNode,
	parseAndInjectE2ESessions,
	unixTimestampSeconds
} from '../Utils/index.js'
import { getUrlInfo } from '../Utils/link-preview'
import { makeKeyedMutex, makeMutex } from '../Utils/make-mutex'
import { getMessageReportingToken, shouldIncludeReportingToken } from '../Utils/reporting-utils'
import {
	buildMergedTcTokenIndexWrite,
	isTcTokenExpired,
	resolveIssuanceJid,
	resolveTcTokenJid,
	shouldSendNewTcToken,
	storeTcTokensFromIqResult
} from '../Utils/tc-token-utils'
import {
	areJidsSameUser,
	type BinaryNode,
	type BinaryNodeAttributes,
	type FullJid,
	getBinaryNodeChild,
	getBinaryNodeChildren,
	getBizBinaryNode,
	isHostedLidUser,
	isHostedPnUser,
	isJidBot,
	isJidGroup,
	isJidMetaAI,
	isJidNewsletter,
	isLidUser,
	isPnUser,
	jidDecode,
	jidEncode,
	jidNormalizedUser,
	type JidWithDevice,
	PSA_WID,
	S_WHATSAPP_NET
} from '../WABinary/index.js'
import { USyncQuery, USyncUser } from '../WAUSync/index.js'
import { makeNewsletterSocket } from './newsletter'

export const makeMessagesSocket = (config: SocketConfig) => {
	const {
		logger,
		linkPreviewImageThumbnailWidth,
		generateHighQualityLinkPreview,
		options: httpRequestOptions,
		cachedGroupMetadata,
		enableRecentMessageCache,
		maxMsgRetryCount
	} = config

	let currentPatchMessageBeforeSending = config.patchMessageBeforeSending
	const patchMessageBeforeSending = (message: proto.IMessage, jids?: string[]) =>
		currentPatchMessageBeforeSending(message, jids!)
	const sock = makeNewsletterSocket(config)
	const {
		ev,
		authState,
		messageMutex,
		signalRepository,
		upsertMessage,
		query,
		fetchPrivacySettings,
		sendNode,
		groupMetadata,
		groupToggleEphemeral,
		registerSocketEndHandler
	} = sock

	const getLIDForPN = signalRepository.lidMapping.getLIDForPN.bind(signalRepository.lidMapping)

	const inFlightTcTokenIssuance = new Set<string>()

	const userDevicesCache =
		config.userDevicesCache ||
		new NodeCache<JidWithDevice[]>({
			stdTTL: DEFAULT_CACHE_TTLS.USER_DEVICES,
			useClones: false
		})
	const devicesMutex = makeMutex()

	const messageRetryManager = enableRecentMessageCache ? new MessageRetryManager(logger, maxMsgRetryCount) : null
	const encryptionMutex = makeKeyedMutex()

	let mediaConn: Promise<MediaConnInfo> | undefined
	let mediaHost: string = DEF_MEDIA_HOST
	const refreshMediaConn = async (forceGet = false): Promise<MediaConnInfo> => {
		const media = await mediaConn
		if (!media || forceGet || new Date().getTime() - media.fetchDate.getTime() > media.ttl * 1000) {
			mediaConn = (async () => {
				const result = await query({
					tag: 'iq',
					attrs: {
						type: 'set',
						xmlns: 'w:m',
						to: S_WHATSAPP_NET
					},
					content: [{ tag: 'media_conn', attrs: {} }]
				})
				const mediaConnNode = getBinaryNodeChild(result, 'media_conn')!
				const node: MediaConnInfo = {
					hosts: getBinaryNodeChildren(mediaConnNode, 'host').map(({ attrs }) => ({
						hostname: attrs.hostname!,
						maxContentLengthBytes: +attrs.maxContentLengthBytes!
					})),
					auth: mediaConnNode.attrs.auth!,
					ttl: +mediaConnNode.attrs.ttl!,
					fetchDate: new Date()
				}
				logger.debug('fetched media conn')
				if (node.hosts[0]) {
					mediaHost = node.hosts[0].hostname
				}

				return node
			})()
		}

		return mediaConn!
	}

	const sendReceipt = async (
		jid: string,
		participant: string | undefined,
		messageIds: string[],
		type: MessageReceiptType
	) => {
		if (!messageIds || messageIds.length === 0) {
			throw new Boom('missing ids in receipt')
		}

		const node: BinaryNode = {
			tag: 'receipt',
			attrs: {
				id: messageIds[0]!
			}
		}
		const isReadReceipt = type === 'read' || type === 'read-self'
		if (isReadReceipt) {
			node.attrs.t = unixTimestampSeconds().toString()
		}

		if (type === 'sender' && (isPnUser(jid) || isLidUser(jid))) {
			node.attrs.recipient = jid
			node.attrs.to = participant!
		} else {
			node.attrs.to = jid
			if (participant) {
				node.attrs.participant = participant
			}
		}

		if (type) {
			node.attrs.type = type
		}

		const remainingMessageIds = messageIds.slice(1)
		if (remainingMessageIds.length) {
			node.content = [
				{
					tag: 'list',
					attrs: {},
					content: remainingMessageIds.map(id => ({
						tag: 'item',
						attrs: { id }
					}))
				}
			]
		}

		logger.debug({ attrs: node.attrs, messageIds }, 'sending receipt for messages')
		await sendNode(node)
	}

	const sendReceipts = async (keys: WAMessageKey[], type: MessageReceiptType) => {
		const recps = aggregateMessageKeysNotFromMe(keys)
		for (const { jid, participant, messageIds } of recps) {
			await sendReceipt(jid, participant, messageIds, type)
		}
	}

	const readMessages = async (keys: WAMessageKey[]) => {
		const privacySettings = await fetchPrivacySettings()
		const readType = privacySettings.readreceipts === 'all' ? 'read' : 'read-self'
		await sendReceipts(keys, readType)
	}

	type DeviceWithJid = JidWithDevice & {
		jid: string
	}

	const getUSyncDevices = async (
		jids: string[],
		useCache: boolean,
		ignoreZeroDevices: boolean
	): Promise<DeviceWithJid[]> => {
		const deviceResults: DeviceWithJid[] = []

		if (!useCache) {
			logger.debug('not using cache for devices')
		}

		const toFetch: string[] = []

		const jidsWithUser = jids
			.map(jid => {
				const decoded = jidDecode(jid)
				const user = decoded?.user
				const device = decoded?.device
				const isExplicitDevice = typeof device === 'number' && device >= 0

				if (isExplicitDevice && user) {
					deviceResults.push({
						user,
						device,
						jid
					})
					return null
				}

				jid = jidNormalizedUser(jid)
				return { jid, user }
			})
			.filter(jid => jid !== null)

		let mgetDevices: undefined | Record<string, FullJid[] | undefined>

		if (useCache && userDevicesCache.mget) {
			const usersToFetch = jidsWithUser.map(j => j?.user).filter(Boolean) as string[]
			mgetDevices = await userDevicesCache.mget(usersToFetch)
		}

		for (const { jid, user } of jidsWithUser) {
			if (useCache) {
				const devices =
					mgetDevices?.[user!] ||
					(userDevicesCache.mget ? undefined : ((await userDevicesCache.get(user!)) as FullJid[]))
				if (devices) {
					const devicesWithJid = devices.map(d => ({
						...d,
						jid: jidEncode(d.user, d.server, d.device)
					}))
					deviceResults.push(...devicesWithJid)

					logger.trace({ user }, 'using cache for devices')
				} else {
					toFetch.push(jid)
				}
			} else {
				toFetch.push(jid)
			}
		}

		if (!toFetch.length) {
			return deviceResults
		}

		const requestedLidUsers = new Set<string>()
		for (const jid of toFetch) {
			if (isLidUser(jid) || isHostedLidUser(jid)) {
				const user = jidDecode(jid)?.user
				if (user) requestedLidUsers.add(user)
			}
		}

		const query = new USyncQuery().withContext('message').withDeviceProtocol().withLIDProtocol()

		for (const jid of toFetch) {
			query.withUser(new USyncUser().withId(jid))
		}

		const result = await sock.executeUSyncQuery(query)

		if (result) {
			const lidResults = result.list.filter(a => !!a.lid)
			if (lidResults.length > 0) {
				logger.trace('Storing LID maps from device call')
				await signalRepository.lidMapping.storeLIDPNMappings(lidResults.map(a => ({ lid: a.lid as string, pn: a.id })))

				try {
					const lids = lidResults.map(a => a.lid as string)
					if (lids.length) {
						await assertSessions(lids, true)
					}
				} catch (e) {
					logger.warn({ e, count: lidResults.length }, 'failed to assert sessions for newly mapped LIDs')
				}
			}

			const extracted = extractDeviceJids(
				result?.list,
				authState.creds.me!.id,
				authState.creds.me!.lid!,
				ignoreZeroDevices
			)
			const deviceMap: { [_: string]: FullJid[] } = {}

			for (const item of extracted) {
				deviceMap[item.user] = deviceMap[item.user] || []
				deviceMap[item.user]?.push(item)
			}

			for (const [user, userDevices] of Object.entries(deviceMap)) {
				const isLidUser = requestedLidUsers.has(user)

				for (const item of userDevices) {
					const finalJid = isLidUser
						? jidEncode(user, item.server, item.device)
						: jidEncode(item.user, item.server, item.device)

					deviceResults.push({
						...item,
						jid: finalJid
					})

					logger.debug(
						{
							user: item.user,
							device: item.device,
							finalJid,
							usedLid: isLidUser
						},
						'Processed device with LID priority'
					)
				}
			}

			await devicesMutex.mutex(async () => {
				if (userDevicesCache.mset) {
					await userDevicesCache.mset(Object.entries(deviceMap).map(([key, value]) => ({ key, value })))
				} else {
					for (const key in deviceMap) {
						if (deviceMap[key]) await userDevicesCache.set(key, deviceMap[key])
					}
				}
			})

			const userDeviceUpdates: { [userId: string]: string[] } = {}
			for (const [userId, devices] of Object.entries(deviceMap)) {
				if (devices && devices.length > 0) {
					userDeviceUpdates[userId] = devices.map(d => d.device?.toString() || '0')
				}
			}

			if (Object.keys(userDeviceUpdates).length > 0) {
				try {
					await authState.keys.set({ 'device-list': userDeviceUpdates })
					logger.debug(
						{ userCount: Object.keys(userDeviceUpdates).length },
						'stored user device lists for bulk migration'
					)
				} catch (error) {
					logger.warn({ error }, 'failed to store user device lists')
				}
			}
		}

		return deviceResults
	}

	const updateMemberLabel = (jid: string, memberLabel: string) => {
		return relayMessage(
			jid,
			{
				protocolMessage: {
					type: proto.Message.ProtocolMessage.Type.GROUP_MEMBER_LABEL_CHANGE,
					memberLabel: {
						label: memberLabel?.slice(0, 30),
						labelTimestamp: unixTimestampSeconds()
					}
				}
			},
			{
				additionalNodes: [
					{
						tag: 'meta',
						attrs: {
							tag_reason: 'user_update',
							appdata: 'member_tag'
						},
						content: undefined
					}
				]
			}
		)
	}

	const assertSessions = async (jids: string[], force?: boolean) => {
		let didFetchNewSession = false
		const uniqueJids = [...new Set(jids)]
		const jidsRequiringFetch: string[] = []

		logger.debug({ jids }, 'assertSessions call with jids')

		for (const jid of uniqueJids) {
			if (!force) {
				const sessionValidation = await signalRepository.validateSession(jid)
				if (sessionValidation.exists) {
					continue
				}
			}

			jidsRequiringFetch.push(jid)
		}

		if (jidsRequiringFetch.length) {
			const wireJids = [
				...jidsRequiringFetch.filter(jid => !!isLidUser(jid) || !!isHostedLidUser(jid)),
				...(
					(await signalRepository.lidMapping.getLIDsForPNs(
						jidsRequiringFetch.filter(jid => !!isPnUser(jid) || !!isHostedPnUser(jid))
					)) || []
				).map(a => a.lid)
			]

			logger.debug({ jidsRequiringFetch, wireJids }, 'fetching sessions')
			const result = await query({
				tag: 'iq',
				attrs: {
					xmlns: 'encrypt',
					type: 'get',
					to: S_WHATSAPP_NET
				},
				content: [
					{
						tag: 'key',
						attrs: {},
						content: wireJids.map(jid => {
							const attrs: { [key: string]: string } = { jid }
							if (force) attrs.reason = 'identity'
							return { tag: 'user', attrs }
						})
					}
				]
			})
			await parseAndInjectE2ESessions(result, signalRepository)
			didFetchNewSession = true
		}

		return didFetchNewSession
	}

	const sendPeerDataOperationMessage = async (
		pdoMessage: proto.Message.IPeerDataOperationRequestMessage
	): Promise<string> => {
		if (!authState.creds.me?.id) {
			throw new Boom('Not authenticated')
		}

		const protocolMessage: proto.IMessage = {
			protocolMessage: {
				peerDataOperationRequestMessage: pdoMessage,
				type: proto.Message.ProtocolMessage.Type.PEER_DATA_OPERATION_REQUEST_MESSAGE
			}
		}

		const meJid = jidNormalizedUser(authState.creds.me.id)

		const msgId = await relayMessage(meJid, protocolMessage, {
			additionalAttributes: {
				category: 'peer',
				push_priority: 'high_force'
			},
			additionalNodes: [
				{
					tag: 'meta',
					attrs: { appdata: 'default' }
				}
			]
		})

		return msgId
	}

	const createParticipantNodes = async (
		recipientJids: string[],
		message: proto.IMessage,
		extraAttrs?: BinaryNode['attrs'],
		dsmMessage?: proto.IMessage
	) => {
		if (!recipientJids.length) {
			return { nodes: [] as BinaryNode[], shouldIncludeDeviceIdentity: false }
		}

		const patched = await patchMessageBeforeSending(message, recipientJids)
		const patchedMessages = Array.isArray(patched)
			? patched
			: recipientJids.map(jid => ({ recipientJid: jid, message: patched }))

		let shouldIncludeDeviceIdentity = false
		const meId = authState.creds.me!.id
		const meLid = authState.creds.me?.lid
		const meLidUser = meLid ? jidDecode(meLid)?.user : null

		const encryptionPromises = (patchedMessages as any).map(
			async ({ recipientJid: jid, message: patchedMessage }: any) => {
				try {
					if (!jid) return null

					let msgToEncrypt = patchedMessage

					if (dsmMessage) {
						const { user: targetUser } = jidDecode(jid)!
						const { user: ownPnUser } = jidDecode(meId)!
						const ownLidUser = meLidUser

						const isOwnUser = targetUser === ownPnUser || (ownLidUser && targetUser === ownLidUser)
						const isExactSenderDevice = jid === meId || (meLid && jid === meLid)

						if (isOwnUser && !isExactSenderDevice) {
							msgToEncrypt = dsmMessage
							logger.debug({ jid, targetUser }, 'Using DSM for own device')
						}
					}

					const bytes = encodeWAMessage(msgToEncrypt)
					const mutexKey = jid

					const node = await encryptionMutex.mutex(mutexKey, async () => {
						const { type, ciphertext } = await signalRepository.encryptMessage({ jid, data: bytes })

						if (type === 'pkmsg') {
							shouldIncludeDeviceIdentity = true
						}

						return {
							tag: 'to',
							attrs: { jid },
							content: [
								{
									tag: 'enc',
									attrs: { v: '2', type, ...(extraAttrs || {}) },
									content: ciphertext
								}
							]
						}
					})

					return node
				} catch (err) {
					logger.error({ jid, err }, 'Failed to encrypt for recipient')
					return null
				}
			}
		)

		const nodes = (await Promise.all(encryptionPromises)).filter(node => node !== null) as BinaryNode[]

		if (recipientJids.length > 0 && nodes.length === 0) {
			throw new Boom('All encryptions failed', { statusCode: 500 })
		}

		return { nodes, shouldIncludeDeviceIdentity }
	}

	const relayMessage = async (
		jid: string,
		message: proto.IMessage,
		{
			messageId: msgId,
			participant,
			additionalAttributes,
			additionalNodes,
			useUserDevicesCache,
			useCachedGroupMetadata,
			statusJidList,
			addBizAttributes
		}: MessageRelayOptions & { addBizAttributes?: boolean }
	) => {
		const meId = assertMeId(authState.creds)
		const meLid = authState.creds.me?.lid
		const isRetryResend = Boolean(participant?.jid)
		let shouldIncludeDeviceIdentity = isRetryResend
		const statusJid = 'status@broadcast'

		const { user, server } = jidDecode(jid)!
		const isGroup = server === 'g.us'
		const isStatus = jid === statusJid
		const isLid = server === 'lid'
		const isNewsletter = server === 'newsletter'
		const isGroupOrStatus = isGroup || isStatus
		const finalJid = jid

		msgId = msgId || generateMessageIDV2(meId)
		useUserDevicesCache = useUserDevicesCache !== false
		useCachedGroupMetadata = useCachedGroupMetadata !== false && !isStatus

		const participants: BinaryNode[] = []
		const destinationJid = !isStatus ? finalJid : statusJid
		const binaryNodeContent: BinaryNode[] = []
		const devices: DeviceWithJid[] = []
		let reportingMessage: proto.IMessage | undefined

		const meMsg: proto.IMessage = {
			deviceSentMessage: {
				destinationJid,
				message
			},
			messageContextInfo: message.messageContextInfo
		}

		const extraAttrs: BinaryNodeAttributes = {}

		if (participant) {
			if (!isGroup && !isStatus) {
				additionalAttributes = { ...additionalAttributes, device_fanout: 'false' }
			}

			const { user, device } = jidDecode(participant.jid)!
			devices.push({
				user,
				device,
				jid: participant.jid
			})
		}

		await authState.keys.transaction(async () => {
			const innerMessage = normalizeMessageContent(message)
			const mediaType = getMediaType(innerMessage || message)
			if (mediaType) {
				extraAttrs['mediatype'] = mediaType
			}

			if (isNewsletter) {
				const patched = patchMessageBeforeSending ? await patchMessageBeforeSending(message, []) : message
				const bytes = encodeNewsletterMessage(patched as proto.IMessage)
				if (additionalNodes && additionalNodes.length > 0) {
					binaryNodeContent.push(...additionalNodes)
				}
				binaryNodeContent.push({
					tag: 'plaintext',
					attrs: extraAttrs,
					content: bytes
				})
				const stanza: BinaryNode = {
					tag: 'message',
					attrs: {
						to: jid,
						id: msgId,
						type: getMessageType(innerMessage || message),
						...(additionalAttributes || {})
					},
					content: binaryNodeContent
				}
				logger.debug({ msgId }, `sending newsletter message to ${jid}`)
				await sendNode(stanza)
				return
			}

			// Add meta node for certain message types
			const isNeedMetaAttrs = innerMessage?.pinInChatMessage || (innerMessage as any)?.keepInChatMessage || innerMessage?.reactionMessage
			const isGroupStatus = (message as any)?.groupStatusMessage || (message as any)?.groupStatusMessageV2
			const isPollUpdate = innerMessage?.pollUpdateMessage
			if (isNeedMetaAttrs || isGroupStatus || isPollUpdate) {
				const metaAttrs: Record<string, string> = {}
				if (isNeedMetaAttrs) {
					metaAttrs['content_type'] = 'add_on'
				}
				if (isPollUpdate && !isGroupStatus) {
					metaAttrs['polltype'] = 'vote'
				}
				if (isGroupStatus) {
					metaAttrs['is_group_status'] = 'true'
				}
				binaryNodeContent.push({
					tag: 'meta',
					attrs: metaAttrs,
					content: undefined
				})
			}

			if (
				isNeedMetaAttrs ||
				innerMessage?.protocolMessage?.memberLabel ||
				innerMessage?.protocolMessage?.editedMessage ||
				innerMessage?.protocolMessage?.mediaNotifyMessage
			) {
				extraAttrs['decrypt-fail'] = 'hide'
			}

			if (innerMessage?.interactiveResponseMessage?.nativeFlowResponseMessage) {
				extraAttrs['native_flow_name'] = innerMessage.interactiveResponseMessage.nativeFlowResponseMessage.name!
			}

			if (isGroupOrStatus && !isRetryResend) {
				const [groupData, senderKeyMap] = await Promise.all([
					(async () => {
						let groupData = useCachedGroupMetadata && cachedGroupMetadata ? await cachedGroupMetadata(jid) : undefined
						if (groupData && Array.isArray(groupData?.participants)) {
							logger.trace({ jid, participants: groupData.participants.length }, 'using cached group metadata')
						} else if (!isStatus) {
							groupData = await groupMetadata(jid)
						}

						return groupData
					})(),
					(async () => {
						if (!participant && !isStatus) {
							const result = await authState.keys.get('sender-key-memory', [jid])
							return result[jid] || {}
						}

						return {}
					})()
				])

				const participantsList = groupData ? groupData.participants.map(p => p.id) : []

				if (groupData?.ephemeralDuration && groupData.ephemeralDuration > 0) {
					additionalAttributes = {
						...additionalAttributes,
						expiration: groupData.ephemeralDuration.toString()
					}
				}

				if (isStatus && statusJidList) {
					participantsList.push(...statusJidList)
				}

				const additionalDevices = await getUSyncDevices(participantsList, !!useUserDevicesCache, false)
				devices.push(...additionalDevices)

				if (isGroup) {
					additionalAttributes = {
						...additionalAttributes,
						addressing_mode: groupData?.addressingMode || 'lid'
					}
				}

				const patched = await patchMessageBeforeSending(message, isGroup ? devices.map(d => d.jid) : undefined)
				if (Array.isArray(patched)) {
					// Per-jid patching: hybrid skmsg + per-recipient pkmsg
					logger.debug({ jid, devices: devices.length }, 'per-jid group patch: skmsg+pkmsg hybrid')

					const userMsgMap = new Map<string, proto.IMessage>()
					let fallbackPatchedMsg: proto.IMessage = message
					for (const { recipientJid, message: msg } of patched as any[]) {
						if (!msg) continue
						const decoded = jidDecode(recipientJid)
						if (decoded) userMsgMap.set(decoded.user, msg)
						else fallbackPatchedMsg = msg
					}
					if (!userMsgMap.size) fallbackPatchedMsg = (patched as any[]).find(p => p.message)?.message || message

					const groupAddressingMode = additionalAttributes?.['addressing_mode'] || groupData?.addressingMode || 'lid'
					const groupSenderIdentity = groupAddressingMode === 'lid' && meLid ? meLid : meId
					const { ciphertext, senderKeyDistributionMessage } = await signalRepository.encryptGroupMessage({
						group: destinationJid,
						data: encodeWAMessage(fallbackPatchedMsg),
						meId: groupSenderIdentity
					})
					reportingMessage = fallbackPatchedMsg

					const senderKeyRecipients: string[] = []
					for (const device of devices) {
						const deviceJid = device.jid
						if ((!senderKeyMap[deviceJid] || !!participant) &&
							!isHostedLidUser(deviceJid) && !isHostedPnUser(deviceJid) && device.device !== 99) {
							senderKeyRecipients.push(deviceJid)
							senderKeyMap[deviceJid] = true
						}
					}
					if (senderKeyRecipients.length) {
						const senderKeyMsg: proto.IMessage = { senderKeyDistributionMessage: { axolotlSenderKeyDistributionMessage: senderKeyDistributionMessage, groupId: destinationJid } }
						await assertSessions(senderKeyRecipients)
						const r = await createParticipantNodes(senderKeyRecipients, senderKeyMsg, extraAttrs)
						shouldIncludeDeviceIdentity = shouldIncludeDeviceIdentity || r.shouldIncludeDeviceIdentity
						participants.push(...r.nodes)
					}
					binaryNodeContent.push({ tag: 'enc', attrs: { v: '2', type: 'skmsg', ...extraAttrs }, content: ciphertext })
					await authState.keys.set({ 'sender-key-memory': { [jid]: senderKeyMap } })

					// Send per-recipient pkmsg for devices with custom patched messages
					const customDevices = devices
						.map(d => { const dec = jidDecode(d.jid); return dec && userMsgMap.has(dec.user) ? { recipientJid: d.jid, message: userMsgMap.get(dec.user)! } : null })
						.filter(Boolean) as { recipientJid: string; message: proto.IMessage }[]
					if (customDevices.length) {
						await assertSessions(customDevices.map(d => d.recipientJid))
						const r = await createParticipantNodes(customDevices.map(d => d.recipientJid), message, extraAttrs)
						shouldIncludeDeviceIdentity = shouldIncludeDeviceIdentity || r.shouldIncludeDeviceIdentity
						participants.push(...r.nodes)
					}
				} else {
					const bytes = encodeWAMessage(patched)
					reportingMessage = patched
					const groupAddressingMode = additionalAttributes?.['addressing_mode'] || groupData?.addressingMode || 'lid'
					const groupSenderIdentity = groupAddressingMode === 'lid' && meLid ? meLid : meId

					const { ciphertext, senderKeyDistributionMessage } = await signalRepository.encryptGroupMessage({
						group: destinationJid,
						data: bytes,
						meId: groupSenderIdentity
					})

					const senderKeyRecipients: string[] = []
					for (const device of devices) {
						const deviceJid = device.jid
						const hasKey = !!senderKeyMap[deviceJid]
						if (
							(!hasKey || !!participant) &&
							!isHostedLidUser(deviceJid) &&
							!isHostedPnUser(deviceJid) &&
							device.device !== 99
						) {
							senderKeyRecipients.push(deviceJid)
							senderKeyMap[deviceJid] = true
						}
					}

					if (senderKeyRecipients.length) {
						logger.debug({ senderKeyJids: senderKeyRecipients }, 'sending new sender key')

						const senderKeyMsg: proto.IMessage = {
							senderKeyDistributionMessage: {
								axolotlSenderKeyDistributionMessage: senderKeyDistributionMessage,
								groupId: destinationJid
							}
						}

						const senderKeySessionTargets = senderKeyRecipients
						await assertSessions(senderKeySessionTargets)

						const result = await createParticipantNodes(senderKeyRecipients, senderKeyMsg, extraAttrs)
						shouldIncludeDeviceIdentity = shouldIncludeDeviceIdentity || result.shouldIncludeDeviceIdentity

						participants.push(...result.nodes)
					}

					binaryNodeContent.push({
						tag: 'enc',
						attrs: { v: '2', type: 'skmsg', ...extraAttrs },
						content: ciphertext
					})

					await authState.keys.set({ 'sender-key-memory': { [jid]: senderKeyMap } })
				}
			} else {
				let ownId = meId
				if (isLid && meLid) {
					ownId = meLid
					logger.debug({ to: jid, ownId }, 'Using LID identity for @lid conversation')
				} else {
					logger.debug({ to: jid, ownId }, 'Using PN identity for @s.whatsapp.net conversation')
				}

				const { user: ownUser } = jidDecode(ownId)!
				if (!participant) {
					const patchedForReporting = await patchMessageBeforeSending(message, [jid])
					reportingMessage = Array.isArray(patchedForReporting)
						? patchedForReporting.find(item => item.recipientJid === jid) || patchedForReporting[0]
						: patchedForReporting
				}

				if (!isRetryResend) {
					const targetUserServer = isLid ? 'lid' : 's.whatsapp.net'
					devices.push({
						user,
						device: 0,
						jid: jidEncode(user, targetUserServer, 0)
					})

					if (user !== ownUser) {
						const ownUserServer = isLid ? 'lid' : 's.whatsapp.net'
						const ownUserForAddressing = isLid && meLid ? jidDecode(meLid)!.user : jidDecode(meId)!.user

						devices.push({
							user: ownUserForAddressing,
							device: 0,
							jid: jidEncode(ownUserForAddressing, ownUserServer, 0)
						})
					}

					if (additionalAttributes?.['category'] !== 'peer') {
						devices.length = 0

						const senderIdentity =
							isLid && meLid
								? jidEncode(jidDecode(meLid)?.user!, 'lid', undefined)
								: jidEncode(jidDecode(meId)?.user!, 's.whatsapp.net', undefined)

						const sessionDevices = await getUSyncDevices([senderIdentity, jid], true, false)
						devices.push(...sessionDevices)

						logger.debug(
							{
								deviceCount: devices.length,
								devices: devices.map(d => `${d.user}:${d.device}@${jidDecode(d.jid)?.server}`)
							},
							'Device enumeration complete with unified addressing'
						)
					}
				}

				const allRecipients: string[] = []
				const meRecipients: string[] = []
				const otherRecipients: string[] = []
				const { user: mePnUser } = jidDecode(meId)!
				const { user: meLidUser } = meLid ? jidDecode(meLid)! : { user: null }

				for (const { user, jid } of devices) {
					const isExactSenderDevice = jid === meId || (meLid && jid === meLid)
					if (isExactSenderDevice) {
						logger.debug({ jid, meId, meLid }, 'Skipping exact sender device (whatsmeow pattern)')
						continue
					}

					const isMe = user === mePnUser || user === meLidUser

					if (isMe) {
						meRecipients.push(jid)
					} else {
						otherRecipients.push(jid)
					}

					allRecipients.push(jid)
				}

				await assertSessions(allRecipients)

				const [
					{ nodes: meNodes, shouldIncludeDeviceIdentity: s1 },
					{ nodes: otherNodes, shouldIncludeDeviceIdentity: s2 }
				] = await Promise.all([
					createParticipantNodes(meRecipients, meMsg || message, extraAttrs),
					createParticipantNodes(otherRecipients, message, extraAttrs, meMsg)
				])
				participants.push(...meNodes)
				participants.push(...otherNodes)

				if (meRecipients.length > 0 || otherRecipients.length > 0) {
					extraAttrs['phash'] = generateParticipantHashV2([...meRecipients, ...otherRecipients])
				}

				shouldIncludeDeviceIdentity = shouldIncludeDeviceIdentity || s1 || s2
			}

			if (isRetryResend) {
				const isParticipantLid = isLidUser(participant!.jid)
				const isMe = areJidsSameUser(participant!.jid, isParticipantLid ? meLid : meId)

				let messageToSend = message
				if (isGroupOrStatus) {
					let groupSenderIdentity: string | undefined
					if (meLid && (await signalRepository.hasSenderKey({ group: destinationJid, meId: meLid }))) {
						groupSenderIdentity = meLid
					} else if (await signalRepository.hasSenderKey({ group: destinationJid, meId })) {
						groupSenderIdentity = meId
					}

					if (groupSenderIdentity) {
						try {
							const skdm = await signalRepository.getSenderKeyDistributionMessage({
								group: destinationJid,
								meId: groupSenderIdentity
							})
							messageToSend = {
								...message,
								senderKeyDistributionMessage: {
									groupId: destinationJid,
									axolotlSenderKeyDistributionMessage: skdm
								}
							}
						} catch (err) {
							logger.warn({ err, jid: destinationJid }, 'failed to build SKDM for retry, sending without it')
						}
					}
				}

				const encodedMessageToSend = isMe
					? encodeWAMessage({
							deviceSentMessage: {
								destinationJid,
								message: messageToSend
							}
						})
					: encodeWAMessage(messageToSend)

				const { type, ciphertext: encryptedContent } = await signalRepository.encryptMessage({
					data: encodedMessageToSend,
					jid: participant!.jid
				})

				binaryNodeContent.push({
					tag: 'enc',
					attrs: {
						v: '2',
						type,
						count: participant!.count.toString()
					},
					content: encryptedContent
				})
			}

			if (participants.length) {
				if (additionalAttributes?.['category'] === 'peer') {
					const peerNode = participants[0]?.content?.[0] as BinaryNode
					if (peerNode) {
						binaryNodeContent.push(peerNode)
					}
				} else {
					binaryNodeContent.push({
						tag: 'participants',
						attrs: {},
						content: participants
					})
				}
			}

			const stanza: BinaryNode = {
				tag: 'message',
				attrs: {
					id: msgId,
					to: destinationJid,
					type: getMessageType(innerMessage || message),
					...(additionalAttributes || {})
				},
				content: binaryNodeContent
			}

			if (participant) {
				if (isJidGroup(destinationJid)) {
					stanza.attrs.to = destinationJid
					stanza.attrs.participant = participant.jid
				} else if (areJidsSameUser(participant.jid, meId)) {
					stanza.attrs.to = participant.jid
					stanza.attrs.recipient = destinationJid
				} else {
					stanza.attrs.to = participant.jid
				}
			} else {
				stanza.attrs.to = destinationJid
			}

			if (shouldIncludeDeviceIdentity) {
				;(stanza.content as BinaryNode[]).push({
					tag: 'device-identity',
					attrs: {},
					content: encodeSignedDeviceIdentity(authState.creds.account!, true)
				})

				logger.debug({ jid }, 'adding device identity')
			}

			if (
				!isNewsletter &&
				!isRetryResend &&
				reportingMessage?.messageContextInfo?.messageSecret &&
				shouldIncludeReportingToken(reportingMessage)
			) {
				try {
					const encoded = encodeWAMessage(reportingMessage)
					const reportingKey: WAMessageKey = {
						id: msgId,
						fromMe: true,
						remoteJid: destinationJid,
						participant: participant?.jid
					}
					const reportingNode = await getMessageReportingToken(encoded, reportingMessage, reportingKey)
					if (reportingNode) {
						;(stanza.content as BinaryNode[]).push(reportingNode)
						logger.trace({ jid }, 'added reporting token to message')
					}
				} catch (error: any) {
					logger.warn({ jid, trace: error?.stack }, 'failed to attach reporting token')
				}
			}

			const isPeerMessage = additionalAttributes?.['category'] === 'peer'
			const is1on1Send = !isGroup && !isRetryResend && !isStatus && !isNewsletter && !isPeerMessage

			const tcTokenJid = is1on1Send ? await resolveTcTokenJid(destinationJid, getLIDForPN) : destinationJid
			const contactTcTokenData = is1on1Send ? await authState.keys.get('tctoken', [tcTokenJid]) : {}
			const existingTokenEntry = contactTcTokenData[tcTokenJid]
			let tcTokenBuffer = existingTokenEntry?.token

			if (tcTokenBuffer?.length && isTcTokenExpired(existingTokenEntry?.timestamp)) {
				logger.debug({ jid: destinationJid, timestamp: existingTokenEntry?.timestamp }, 'tctoken expired, clearing')
				tcTokenBuffer = undefined
				const cleared =
					existingTokenEntry?.senderTimestamp !== undefined
						? { token: Buffer.alloc(0), senderTimestamp: existingTokenEntry.senderTimestamp }
						: null
				try {
					await authState.keys.set({ tctoken: { [tcTokenJid]: cleared } })
				} catch (err: any) {
					logger.debug({ jid: destinationJid, err: err?.message }, 'failed to persist tctoken expiry cleanup')
				}
			}

			if (tcTokenBuffer?.length && sock.serverProps.privacyTokenOn1to1) {
				;(stanza.content as BinaryNode[]).push({
					tag: 'tctoken',
					attrs: {},
					content: tcTokenBuffer
				})
			}

			let alreadyHasBizNode = false
			if (additionalNodes && additionalNodes.length > 0) {
				;(stanza.content as BinaryNode[]).push(...additionalNodes)
				alreadyHasBizNode = !addBizAttributes && additionalNodes.some(node => node.tag === 'biz')
			}

			const bizContent = innerMessage || message
			if ((!alreadyHasBizNode && shouldIncludeBizBinaryNode(bizContent)) || addBizAttributes) {
				const bizNode = getBizBinaryNode(bizContent)
				;(stanza.content as BinaryNode[]).push(bizNode)
			}

			logger.debug({ msgId }, `sending message to ${participants.length} devices`)

			await sendNode(stanza)

			const isProtocolMsg = !!innerMessage?.protocolMessage
			const isBotOrPSA = destinationJid === PSA_WID || isJidBot(destinationJid) || isJidMetaAI(destinationJid)
			if (
				is1on1Send &&
				!isProtocolMsg &&
				!isBotOrPSA &&
				shouldSendNewTcToken(existingTokenEntry?.senderTimestamp) &&
				!inFlightTcTokenIssuance.has(tcTokenJid)
			) {
				inFlightTcTokenIssuance.add(tcTokenJid)
				const issueTimestamp = unixTimestampSeconds()
				const getPNForLID = signalRepository.lidMapping.getPNForLID.bind(signalRepository.lidMapping)
				resolveIssuanceJid(destinationJid, sock.serverProps.lidTrustedTokenIssueToLid, getLIDForPN, getPNForLID)
					.then(issueJid => issuePrivacyTokens([issueJid], issueTimestamp))
					.then(async result => {
						await storeTcTokensFromIqResult({
							result,
							fallbackJid: tcTokenJid,
							keys: authState.keys,
							getLIDForPN
						})

						const currentData = await authState.keys.get('tctoken', [tcTokenJid])
						const currentEntry = currentData[tcTokenJid]
						const indexWrite = await buildMergedTcTokenIndexWrite(authState.keys, [tcTokenJid])
						await authState.keys.set({
							tctoken: {
								[tcTokenJid]: {
									token: Buffer.alloc(0),
									...currentEntry,
									senderTimestamp: issueTimestamp
								},
								...indexWrite
							}
						})
					})
					.catch(err => {
						logger.debug({ jid: destinationJid, err: err?.message }, 'fire-and-forget tctoken issuance failed')
					})
					.finally(() => {
						inFlightTcTokenIssuance.delete(tcTokenJid)
					})
			}

			if (messageRetryManager && !participant) {
				messageRetryManager.addRecentMessage(destinationJid, msgId, message)
			}
		}, meId)

		return msgId
	}

	const getMessageType = (message: proto.IMessage) => {
		const normalizedMessage = normalizeMessageContent(message)
		if (!normalizedMessage) return 'text'

		// Interactive Meta HTML payloads must route through 'text' envelope stanzas on WhatsApp's wire
		if (normalizedMessage.botForwardedMessage || normalizedMessage.richResponseMessage) {
			return 'text'
		}

		if (normalizedMessage.reactionMessage || normalizedMessage.encReactionMessage) {
			return 'reaction'
		}

		if (
			normalizedMessage.pollCreationMessage ||
			normalizedMessage.pollCreationMessageV2 ||
			normalizedMessage.pollCreationMessageV3 ||
			normalizedMessage.pollUpdateMessage
		) {
			return 'poll'
		}

		if (normalizedMessage.eventMessage) {
			return 'event'
		}

		if (getMediaType(normalizedMessage) !== '') {
			return 'media'
		}

		return 'text'
	}

	const getMediaType = (message: proto.IMessage) => {
		const innerMsg = message?.botForwardedMessage?.message || message

		if (innerMsg.imageMessage) {
			return 'image'
		} else if (innerMsg.videoMessage) {
			return innerMsg.videoMessage.gifPlayback ? 'gif' : 'video'
		} else if (innerMsg.ptvMessage) {
			return 'ptv'
		} else if (innerMsg.audioMessage) {
			return innerMsg.audioMessage.ptt ? 'ptt' : 'audio'
		} else if (innerMsg.contactMessage) {
			return 'vcard'
		} else if (innerMsg.documentMessage) {
			return 'document'
		} else if (innerMsg.contactsArrayMessage) {
			return 'contact_array'
		} else if (innerMsg.liveLocationMessage) {
			return 'livelocation'
		} else if (innerMsg.stickerMessage) {
			return 'sticker'
		} else if (innerMsg.listMessage) {
			return 'list'
		} else if (innerMsg.listResponseMessage) {
			return 'list_response'
		} else if (innerMsg.buttonsResponseMessage) {
			return 'buttons_response'
		} else if (innerMsg.orderMessage) {
			return 'order'
		} else if (innerMsg.productMessage) {
			return 'product'
		} else if (innerMsg.interactiveMessage) {
			return 'interactive'
		} else if (innerMsg.interactiveResponseMessage) {
			return 'native_flow_response'
		} else if (innerMsg.richResponseMessage || message.botForwardedMessage) {
			return 'rich_response'
		} else if (innerMsg.commentMessage) {
			return 'comment'
		} else if (innerMsg.stickerPackMessage) {
			return 'sticker_pack'
		} else if (innerMsg.bcallMessage) {
			return 'bcall'
		} else if (innerMsg.lottieStickerMessage) {
			return 'lottie_sticker'
		} else if (innerMsg.groupInviteMessage) {
			return 'url'
		} else if (innerMsg.albumMessage) {
			return 'collection'
		}

		return ''
	}

	/**
	 * First-class HTML / Canvas Message Relaying Helper
	 */
	const sendHTML = async (
		jid: string,
		htmlPayload: string,
		options: { title?: string; trustedSources?: string[]; quoted?: WAMessage } = {}
	) => {
		const response_id = crypto.randomUUID()
		const title = options.title || 'THENUX Interactive'
		const trusted_sources = options.trustedSources || ['thenuxofc.store', 'nixel.dev']

		const htmlEnvelope = {
			messageContextInfo: {
				deviceListMetadata: {},
				deviceListMetadataVersion: 2,
				botMetadata: {
					messageDisclaimerText: '',
					botResponseId: crypto.randomUUID(),
					verificationMetadata: {
						proofs: [
							{
								version: 1,
								useCase: 1,
								signature: Buffer.from('TklYRUwuTWVzc2FnZUJ1aWxkZXJWNC43LVZlcmlmaWNhdGlvblNpZ25hdHVyZS5NZXRhZGF0YeN55YRyad2+ZA==', 'base64'),
								certificateChain: [
									Buffer.from('TklYRUwuTWVzc2FnZUJ1aWxkZXJWNC43LUNlcnRpZmljYXRlQ2hhaW4uTWV0YWRhdGEOvtJr968bbpKdZreOTwkk9aPN++XPE60RfuzNLkXXc7LE8BOkJOWRpo2oNXaRJ3uCNJ43HY3A+oetnvHSfcxWqmvvTSrBOI5V1NOD6RMsZ/st1XVPUx83AGps1l5jYBOYzqMNy6un2tToJ2Bt9bXRo29tWLZTu8m7TNY/hISwVpVc5tjSet5U7btPN+dMIx2UvykB1jcbWGsdklheeuz8RXSStNXzeaGvsf1lpZ/ugLE4b2BdmlRNKrY6zLE4qFtRYQoS7axOyQX+4QUyN2m9bfm7urQmn+QRSXJwMO7X5kAJJLbkVGJFt9Pm9VXPwQVrK2aaqiXlpusj+7DfDw00OULmYMmZDTqXM0nUVLxj13z0LhMQoQhhNG8utdUn4uKOFceliTZ/xiP+A54GnX9620641bqw3ctfh9NNXPsTEK8hAUD7FDqUhVntHmoEYYEHq8X1tHHZYP49/f2iezTiE8AUaoZo42/jIWQIKohOGNUib2hEqMkW8NsR8vPihvNuqPc0zKZcl6359YFQdjiiW8kCRD/rsDOr9v1eYLFZKYloFyzFqEgj+jcG/V47elOjShJ5CCPwatXwP6HIloVwtgygFsnOFmCg6Ojoivfoz8Nw1qxFwg5OU2cq/1WbWNELKnaFg4eUWCAIJ/3ZIJsEPkgemZxGhE+hdiNn9dkQYBJs1kx2BxdIkJmQ9vJSKkrMz6lTxZM3IJ9mhmKS6zYdU1ppeAao0/ayte997DQParb/AHLN79g0iW1ad0z8ir5jAl0q3a+UZPTSa4YiSqC2PZ/gfxG5wvL2mKmeKowG0RXjmEp5iNxrni+T/HRLZOoH7y0DQ24nMCPg', 'base64'),
									Buffer.from('TklYRUwuTWVzc2FnZUJ1aWxkZXJWNC43LUNlcnRpZmljYXRlQ2hhaW4uTWV0YWRhdGHsL0Ccm0ELINFZ2IaBhKaeWnVuh0o6nZLCioCn9xpSADzwIS5VCWO+1eVXT2atJOyf7FYlpB0/JA3Us+aQtekuIkHu/zBXijORZ4ClF4+sF3cSTNg6gY/+6iwLK/zs3bMg+GeJrcI65vXfs95Shxlb2Rd5GRT2/2yBmR6Zkf5QwMJuptUHWtM26WY7/xlkEKGFYDZVqOSylusiOzSALa815zC6dCiHoJNLBEKMlaZZQOk57/+OYoU5zzTaEgLhyvNFHSyAlyLQ3SGFtVHAaJZHSmmSPyJowCOB+92Gkk6SWVMsk6FbU8QJWFtlhzV/W/gZ7WzUlS/AKgN0th9/cq20ToFkW7X9c+rtYavufmuieqFhXgaMD8AGsoN9QC/HzNC9D1nydPfFYEUr9BHVy2nF5gM58Y59r2rT8p5LPARIkUp8g+5DLhyW0tdZFZ1305o4AHCayZnp5rjcU2Xi/c1Qf/djBGakmijlMs4aMzKJYD0c4Q8jdI7sNyd876K2wRD+L6KeD2QB3PtCS4P7BWAl5gh5CJ6ZBrwcaKXZqcSjEwm52MqVCgYZdapAaNYUy/QndttjLOG0wxxwuX1hIhMjPnIKZR1kwnqD5EqlHpilrnojRZvjVGN4zEKmilS8rNstt4HHs/D849W+Q6LRVWiWMs0cT2IugrX+Skxd8En7Gq52UEmuVBrSTpN+UpIu20NsVb9lsvuYh3XO441606tOEY2eKcZJdTtqrOTNqbbTk0zVn1yhbOCvmfctBNDhTwaC5QMi0P9wjU5XI9SBtkdQLizc5oqpoiHeqgb8+aJHVLcbgIJ/KLZKtRWFDfzRNM02Csx4etUUapVd2NA/L0oMs/O5T9sVj9FBJ7q99GWr3PVmxJb36mHZLXC4k1gGN9swE0LtzYsUdT5tUo9ri/hS3W/SM+F1p4Kh4QIgRcG3ciIHGN44bnDh3HDCz0fDnzKYw0bclMxZPctEyJ5gEOPF6OAkjD9dEaRGq/tEPf1k9Aub+v2dEjnfrYWAm4E5Zfhs2Xh0CT0k+SzhgKd0K/46ChJ20G5+blwpIvahvTVS68+aVIX6CwXs4tcVx6FnmVsMOOkIasfaqQLZYbNBkuLoZnQAq4j8yRekrQ==', 'base64')
								]
							}
						]
					}
				}
			},
			botForwardedMessage: {
				message: {
					richResponseMessage: {
						messageType: 1,
						submessages: [
							{
								messageType: 2,
								messageText: title
							}
						],
						unifiedResponse: {
							data: Buffer.from(
								JSON.stringify({
									response_id,
									sections: [
										{
											view_model: {
												primitive: {
													__typename: 'GenAIaeacdsnwHtmlPrimitive',
													payload: htmlPayload,
													trusted_sources
												},
												__typename: 'GenAISingleLayoutViewModel'
											}
										}
									]
								})
							)
						},
						contextInfo: {
							forwardingScore: 1,
							isForwarded: true,
							forwardedAiBotMessageInfo: {
								botJid: '867051314767696@bot'
							},
							forwardOrigin: 4
						}
					}
				}
			}
		}

		return await relayMessage(jid, htmlEnvelope, {})
	}

	const issuePrivacyTokens = async (jids: string[], timestamp?: number) => {
		const t = (timestamp ?? unixTimestampSeconds()).toString()
		const result = await query({
			tag: 'iq',
			attrs: {
				to: S_WHATSAPP_NET,
				type: 'set',
				xmlns: 'privacy'
			},
			content: [
				{
					tag: 'tokens',
					attrs: {},
					content: jids.map(jid => ({
						tag: 'token',
						attrs: {
							jid: jidNormalizedUser(jid),
							t,
							type: 'trusted_contact'
						}
					}))
				}
			]
		})

		return result
	}

	const waUploadToServer = getWAUploadToServer(config, refreshMediaConn)
	const waitForMsgMediaUpdate = bindWaitForEvent(ev, 'messages.media-update')

	registerSocketEndHandler(() => {
		if (!config.userDevicesCache && userDevicesCache.close) {
			userDevicesCache.close()
		}

		mediaConn = undefined
		if (messageRetryManager) {
			messageRetryManager.clear()
		}
	})

	return {
		...sock,
		userDevicesCache,
		devicesMutex,
		issuePrivacyTokens,
		assertSessions,
		relayMessage,
		sendReceipt,
		sendReceipts,
		readMessages,
		refreshMediaConn,
		getMediaHost: () => mediaHost,
		waUploadToServer,
		fetchPrivacySettings,
		sendPeerDataOperationMessage,
		createParticipantNodes,
		getUSyncDevices,
		messageRetryManager,
		updateMemberLabel,
		getPatchMessageBeforeSending: () => currentPatchMessageBeforeSending,
		setPatchMessageBeforeSending: (fn: typeof currentPatchMessageBeforeSending) => { currentPatchMessageBeforeSending = fn },
		sendHTML,
		aiRich: () => new AIRich(sock as any),
		airich: () => new AIRich(sock as any),
		sendRichMessage: (jid: string, data: any, quoted?: WAMessage, opts: any = {}) =>
			(sock as any).sendMessage(jid, { aiRich: data }, { ...(quoted ? { quoted } : {}), ...opts }),
		sendCodeBlock: (jid: string, code: string, quoted?: WAMessage, opts: any = {}) =>
			(sock as any).sendMessage(
				jid,
				{ aiRich: { code, language: opts.language ?? 'javascript', title: opts.title } },
				quoted ? { quoted } : {}
			),
		sendTable: (jid: string, title: string, headers: string[], rows: string[][], quoted?: WAMessage) =>
			(sock as any).sendMessage(jid, { aiRich: { title, table: [headers, ...rows] } }, quoted ? { quoted } : {}),
		sendList: (jid: string, title: string, items: string[][], quoted?: WAMessage) =>
			(sock as any).sendMessage(jid, { aiRich: { title, table: [['Key', 'Value'], ...items] } }, quoted ? { quoted } : {}),
		sendLink: (jid: string, text: string, links: string[], quoted?: WAMessage) =>
			(sock as any).sendMessage(
				jid,
				{ aiRich: { text, sources: links.map(url => ({ url, title: url })) } },
				quoted ? { quoted } : {}
			),
		sendBotPromptSuggestions: (jid: string, content: { text?: string; suggestions?: string[] } = {}, options: any = {}) => {
			const r = new AIRich(sock as any)
			if (content.text) r.addText(content.text)
			if (content.suggestions?.length) r.addSuggest(content.suggestions)
			return r.send(jid, options)
		},
		captureAiRich: (msg: any) => {
			const rich = msg?.botForwardedMessage?.message?.richResponseMessage ?? msg?.richResponseMessage
			if (!rich?.unifiedResponse?.data) return null
			return {
				submessages: rich.submessages ?? [],
				sections: JSON.parse(
					Buffer.isBuffer(rich.unifiedResponse.data)
						? rich.unifiedResponse.data.toString()
						: Buffer.from(rich.unifiedResponse.data, 'base64').toString()
				),
				contextInfo: rich.contextInfo ?? {},
				messageType: rich.messageType ?? 1
			}
		},
		async sendChannelStatus(jid: string, content: any, options?: any) {
			let innerMsg: any = {}
			if (typeof content === 'string') {
				innerMsg = { extendedTextMessage: { text: content } }
			} else if (content.text) {
				innerMsg = { extendedTextMessage: { text: content.text } }
			} else if (content.image || content.video || content.audio || content.document) {
				const waMsgContent = await generateWAMessageContent(content, {
					logger,
					userJid: authState.creds.me!.id,
					upload: waUploadToServer,
					mediaCache: config.mediaCache,
					options: config.options,
					...options
				})
				innerMsg = (waMsgContent as any).message || waMsgContent
			} else {
				innerMsg = { extendedTextMessage: { text: content.caption || content.text || JSON.stringify(content) } }
			}

			const msgKey = Object.keys(innerMsg).find(
				k => innerMsg[k] && typeof innerMsg[k] === 'object'
			)
			if (msgKey) {
				innerMsg[msgKey].contextInfo = innerMsg[msgKey].contextInfo || {}
				innerMsg[msgKey].contextInfo.isGroupStatus = true
				if (!innerMsg[msgKey].contextInfo.statusSourceType) {
					if (innerMsg.imageMessage) innerMsg[msgKey].contextInfo.statusSourceType = 0
					else if (innerMsg.videoMessage) innerMsg[msgKey].contextInfo.statusSourceType = 1
					else if (innerMsg.audioMessage) innerMsg[msgKey].contextInfo.statusSourceType = 3
					else if (innerMsg.extendedTextMessage || innerMsg.conversation) innerMsg[msgKey].contextInfo.statusSourceType = 4
				}
			}
			const finalMsg = {
				groupStatusMessageV2: {
					message: innerMsg
				}
			}
			return await this.sendMessage(jid, finalMsg as AnyMessageContent, options)
		},
		updateMediaMessage: async (message: WAMessage) => {
			const content = assertMediaContent(message.message)
			const mediaKey = content.mediaKey!
			const meId = authState.creds.me!.id
			const node = encryptMediaRetryRequest(message.key, mediaKey, meId)

			let error: Error | undefined = undefined
			await Promise.all([
				sendNode(node),
				waitForMsgMediaUpdate(async update => {
					const result = update.find(c => c.key.id === message.key.id)
					if (result) {
						if (result.error) {
							error = result.error
						} else {
							try {
								const media = decryptMediaRetryData(result.media!, mediaKey, result.key.id!)
								if (media.result !== proto.MediaRetryNotification.ResultType.SUCCESS) {
									const resultStr = proto.MediaRetryNotification.ResultType[media.result!]
									throw new Boom(`Media re-upload failed by device (${resultStr})`, {
										data: media,
										statusCode: getStatusCodeForMediaRetry(media.result!) || 404
									})
								}

								if (!media.directPath) {
									throw new Boom('Media re-upload returned no directPath', { data: media, statusCode: 502 })
								}

								content.directPath = media.directPath
								content.url = getUrlFromDirectPath(content.directPath, mediaHost)

								logger.debug({ directPath: media.directPath, key: result.key }, 'media update successful')
							} catch (err: any) {
								error = err
							}
						}

						return true
					}
				})
			])

			if (error) {
				throw error
			}

			ev.emit('messages.update', [{ key: message.key, update: { message: message.message } }])

			return message
		},
		sendMessage: async (jid: string | string[], content: AnyMessageContent, options: MiscMessageGenerationOptions = {}) => {
			const userJid = authState.creds.me!.id

			// Array-jid: broadcast status to multiple JIDs (groups + contacts)
			if (Array.isArray(jid)) {
				const { delayMs = 1500 } = options as any
				const allUsers = new Set<string>()
				const fullMsg = await generateWAMessage('status@broadcast', content as AnyMessageContent, {
					logger,
					userJid,
					upload: waUploadToServer,
					mediaCache: config.mediaCache,
					options: config.options,
					messageId: generateMessageIDV2(userJid),
					...options
				})
				for (const id of jid) {
					if (isJidGroup(id)) {
						try {
							const groupData = (cachedGroupMetadata ? await cachedGroupMetadata(id) : null) || await groupMetadata(id)
							for (const participant of groupData.participants) {
								if (allUsers.has(participant.id)) continue
								allUsers.add(participant.id)
							}
						} catch (error) {
							logger.error(`Error getting metadata group from ${id}: ${error}`)
						}
					} else if (!allUsers.has(id)) {
						allUsers.add(id)
					}
				}
				await relayMessage('status@broadcast', fullMsg.message!, {
					messageId: fullMsg.key.id!,
					statusJidList: Array.from(allUsers),
					additionalNodes: [
						{
							tag: 'meta',
							attrs: {},
							content: [
								{
									tag: 'mentioned_users',
									attrs: {},
									content: jid.map(id => ({ tag: 'to', attrs: { jid: id }, content: undefined }))
								}
							]
						}
					]
				})
				if (config.emitOwnEvents) {
					process.nextTick(async () => {
						await messageMutex.mutex(() => upsertMessage(fullMsg, 'append'))
					})
				}
				for (const id of jid) {
					const isGroup = isJidGroup(id)
					const sendType = isGroup ? 'groupStatusMentionMessage' : 'statusMentionMessage'
					const mentionMsg = generateWAMessageFromContent(id, {
						messageContextInfo: {
							messageSecret: randomBytes(32)
						},
						[sendType]: {
							message: {
								protocolMessage: {
									key: fullMsg.key,
									type: 25
								}
							}
						}
					} as any, { userJid })
					await relayMessage(id, mentionMsg.message!, {
						additionalNodes: [
							{
								tag: 'meta',
								attrs: isGroup ? { is_group_status_mention: 'true' } : { is_status_mention: 'true' },
								content: undefined
							}
						]
					})
					if (config.emitOwnEvents) {
						process.nextTick(async () => {
							await messageMutex.mutex(() => upsertMessage(mentionMsg, 'append'))
						})
					}
					await new Promise(r => setTimeout(r, delayMs))
				}
				return fullMsg
			}

			// Normalize airich / richResponse / AIRich / richMessage aliases to aiRich
			if (typeof content === 'object' && content && !('aiRich' in content)) {
				const rawAiRich =
					(content as any).airich ??
					(content as any).richResponse ??
					(content as any).AIRich ??
					(content as any).richMessage
				if (rawAiRich) {
					;(content as any).aiRich = rawAiRich
				}
			}

			// Direct sendHTML routing when { html: "..." } is passed to sendMessage
			if (typeof content === 'object' && content && 'html' in content && typeof (content as any).html === 'string') {
				return await sendHTML(jid as string, (content as any).html, {
					title: (content as any).title,
					trustedSources: (content as any).trustedSources,
					quoted: options.quoted
				})
			}

			if (isJidGroup(jid as string) && typeof content === 'object' && content) {
				if (
					('mentionAll' in content && content.mentionAll) ||
					(Array.isArray((content as any).mentions) && (content as any).mentions.includes('@all')) ||
					options.mentionAll
				) {
					try {
						const metadata = await groupMetadata(jid as string)
						;(content as any).mentions = metadata.participants.map(p => p.id)
					} catch (err) {
						logger.warn({ err, jid }, 'failed to fetch group metadata for mentionAll')
					}
				}
			}

			if (
				typeof content === 'object' &&
				'disappearingMessagesInChat' in content &&
				typeof content['disappearingMessagesInChat'] !== 'undefined' &&
				isJidGroup(jid as string)
			) {
				const { disappearingMessagesInChat } = content
				const value =
					typeof disappearingMessagesInChat === 'boolean'
						? disappearingMessagesInChat
							? WA_DEFAULT_EPHEMERAL
							: 0
						: disappearingMessagesInChat
				await groupToggleEphemeral(jid as string, value)
			} else {
				const fullMsg = await generateWAMessage(jid as string, content, {
					logger,
					userJid,
					getUrlInfo: text =>
						getUrlInfo(text, {
							thumbnailWidth: linkPreviewImageThumbnailWidth,
							fetchOpts: {
								timeout: 3_000,
								...(httpRequestOptions || {})
							},
							logger,
							uploadImage: generateHighQualityLinkPreview ? waUploadToServer : undefined
						}),
					getProfilePicUrl: sock.profilePictureUrl,
					getCallLink: sock.createCallLink,
					upload: waUploadToServer,
					mediaCache: config.mediaCache,
					options: config.options,
					messageId: generateMessageIDV2(sock.user?.id),
					...options
				})
				const isNewsletter = isJidNewsletter(jid as string)
				const isEventMsg = 'event' in content && !!content.event
				const isDeleteMsg = 'delete' in content && !!content.delete
				const isEditMsg = 'edit' in content && !!content.edit
				const isPinMsg = 'pin' in content && !!content.pin
				const isKeepMsg = 'keep' in content && !!(content as any).keep
				const isPollMessage = 'poll' in content && !!content.poll
				const isQuizMsg = 'poll' in content && !!(content.poll as any).pollType
				const isAiMsg = 'ai' in content && !!(content as any).ai
				const isNeedBizAttrs = 'secureMetaServiceLabel' in content && !!(content as any).secureMetaServiceLabel
				const additionalAttributes = (options as any).additionalAttributes || {}
				const additionalNodes = (options as any).additionalNodes || []

				if (isDeleteMsg || isKeepMsg) {
					const deleteKey = (content as any).delete
					if (isJidGroup(deleteKey?.remoteJid as string) && !deleteKey?.fromMe) {
						additionalAttributes.edit = '8'
					} else {
						additionalAttributes.edit = '7'
					}
				} else if (isEditMsg) {
					additionalAttributes.edit = isNewsletter ? '3' : '1'
				} else if (isPinMsg) {
					additionalAttributes.edit = '2'
				} else if (isPollMessage) {
					if (!isNewsletter && isQuizMsg) {
						throw new Boom('Quiz are only allowed for newsletter', { statusCode: 400 })
					}
					additionalNodes.push({
						tag: 'meta',
						attrs: {
							polltype: isQuizMsg ? 'quiz_creation' : 'creation',
							contenttype: isPollMessage && isNewsletter ? 'text' : undefined
						}
					} as BinaryNode)
				} else if (isEventMsg) {
					additionalNodes.push({
						tag: 'meta',
						attrs: {
							event_type: 'creation'
						}
					} as BinaryNode)
				} else if (isAiMsg) {
					if (!(isPnUser(jid as string) || isLidUser(jid as string))) {
						throw new Boom('AI icon on message are only allowed in private chat', { statusCode: 400 })
					}
					if ('messageContextInfo' in fullMsg.message! && !!fullMsg.message.messageContextInfo) {
						fullMsg.message.messageContextInfo.supportPayload = BIZ_BOT_SUPPORT_PAYLOAD
					}
					additionalNodes.push({
						tag: 'bot',
						attrs: {
							biz_bot: '1'
						}
					} as BinaryNode)
					delete (content as any).ai
				}

				await relayMessage(jid as string, fullMsg.message!, {
					messageId: fullMsg.key.id!,
					useCachedGroupMetadata: options.useCachedGroupMetadata,
					additionalAttributes,
					statusJidList: options.statusJidList,
					additionalNodes,
					addBizAttributes: isNeedBizAttrs
				})

				// Mark edited/deleted messages in retry manager
				if (messageRetryManager && (isDeleteMsg || isEditMsg)) {
					const targetKey = isDeleteMsg ? (content as any).delete : (content as any).edit
					if (targetKey?.id) {
						messageRetryManager.markRetrySuccess(targetKey.id)
					}
				}

				if (config.emitOwnEvents) {
					process.nextTick(async () => {
						await messageMutex.mutex(() => upsertMessage(fullMsg, 'append'))
					})
				}

				// aiRich: send a follow-up edit to provide rich media resolution
				if ('aiRich' in content && (content as any).aiRich && (options as any).bypassDownload !== false
					&& fullMsg.key?.id && fullMsg.message?.botForwardedMessage?.message?.richResponseMessage?.unifiedResponse) {
					try {
						const edit: any = {
							botForwardedMessage: {
								message: {
									protocolMessage: {
										key: { remoteJid: jid, fromMe: true, id: fullMsg.key.id },
										type: 14,
										editedMessage: fullMsg.message,
										timestampMs: Date.now()
									}
								}
							}
						}
						await relayMessage(jid as string, edit, {
							messageId: generateMessageIDV2(userJid),
							additionalAttributes: { edit: '1' },
							additionalNodes: (options as any).additionalNodes,
							useCachedGroupMetadata: options.useCachedGroupMetadata,
							statusJidList: options.statusJidList
						})
					} catch (error: any) {
						error.relayedKey = fullMsg.key
						throw error
					}
				}

				// Album send: relay each album item with parent key association
				if ('album' in content && Array.isArray((content as any).album)) {
					const { delayMs = 1500 } = options as any
					for (const albumMedia of (content as any).album) {
						const albumMsg = await generateWAMessage(jid as string, albumMedia, {
							logger,
							userJid,
							upload: waUploadToServer,
							mediaCache: config.mediaCache,
							options: config.options,
							...options,
							messageId: generateMessageIDV2(userJid)
						})
						if (!hasValidAlbumMedia(normalizeMessageContent(albumMsg.message))) {
							throw new Boom('Invalid message type for album', { statusCode: 400 })
						}
						if (albumMsg.message) {
							albumMsg.message.messageContextInfo ||= {}
							albumMsg.message.messageContextInfo!.messageAssociation = {
								parentMessageKey: fullMsg.key,
								associationType: AssociationType.MEDIA_ALBUM as any
							}
						}
						await relayMessage(jid as string, albumMsg.message!, {
							messageId: albumMsg.key.id!,
							useCachedGroupMetadata: options.useCachedGroupMetadata,
							addBizAttributes: isNeedBizAttrs,
							statusJidList: options.statusJidList,
							additionalAttributes,
							additionalNodes
						})
						if (config.emitOwnEvents) {
							process.nextTick(async () => {
								await messageMutex.mutex(() => upsertMessage(albumMsg, 'append'))
							})
						}
						await new Promise(r => setTimeout(r, delayMs))
					}
				}

				return fullMsg
			}
		},
		setChatTheme: async (
			jid: string,
			theme: string | { colorSchemeId?: string; solidColor?: any; theme?: string; id?: string },
			options: any = {}
		) => {
			const themeSetting =
				typeof theme === 'string'
					? { colorSchemeId: theme }
					: theme?.colorSchemeId || theme?.solidColor
						? theme
						: { colorSchemeId: theme?.theme || theme?.id || 'Default-Blue@Minimal' }
			return relayMessage(
				jid,
				{
					protocolMessage: {
						type: (proto.Message.ProtocolMessage.Type as any).CHAT_THEME_SETTING || 34,
						chatThemeSetting: {
							settingTimestampMs: Date.now(),
							...themeSetting
						}
					}
				} as any,
				{
					...options,
					additionalAttributes: {
						type: 'media',
						...(options?.additionalAttributes || {})
					}
				}
			)
		},
		setChatThemeColor: async (
			jid: string,
			colorOptions: { backgroundLightArgb?: number; backgroundDarkArgb?: number; isDoodleEnabled?: boolean } = {},
			options: any = {}
		) => {
			return relayMessage(
				jid,
				{
					protocolMessage: {
						type: (proto.Message.ProtocolMessage.Type as any).CHAT_THEME_SETTING || 34,
						chatThemeSetting: {
							settingTimestampMs: Date.now(),
							solidColor: {
								backgroundLightArgb: colorOptions.backgroundLightArgb ?? 0xffff0000,
								backgroundDarkArgb: colorOptions.backgroundDarkArgb ?? 0xffff0000,
								isDoodleEnabled: colorOptions.isDoodleEnabled ?? false
							}
						}
					}
				} as any,
				{
					...options,
					additionalAttributes: {
						type: 'media',
						...(options?.additionalAttributes || {})
					}
				}
			)
		}
	}
}

export const CHAT_THEMES = [
	'Default-Blue@Minimal',
	'Default-Blue@Tonal@Minimal',
	'Emerald@Minimal',
	'Emerald@Tonal@Minimal',
	'Pink@Minimal',
	'Red@Minimal',
	'Royal-Blue@Minimal',
	'Tyrian-Purple@Minimal',
	'WhatsApp-Green@Minimal'
] as const
