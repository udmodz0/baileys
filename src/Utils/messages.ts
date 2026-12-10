import { Boom } from '../Foundation/boom.js'
import { randomBytes, randomUUID } from 'crypto'
import { promises as fs } from 'fs'
import { type Transform } from 'stream'
import { zip } from '../Foundation/zip.js'
import { proto } from '../../WAProto/index.js'
import {
	CALL_AUDIO_PREFIX,
	CALL_VIDEO_PREFIX,
	MEDIA_KEYS,
	type MediaType,
	URL_REGEX,
	WA_DEFAULT_EPHEMERAL,
	DONATE_URL,
	LIBRARY_NAME
} from '../Defaults/index.js'
import type {
	AnyMediaMessageContent,
	AnyMessageContent,
	DownloadableMessage,
	MessageContentGenerationOptions,
	MessageGenerationOptions,
	MessageGenerationOptionsFromContent,
	MessageUserReceipt,
	MessageWithContextInfo,
	WAMediaUpload,
	WAMessage,
	WAMessageContent,
	WAMessageKey,
	WATextMessage
} from '../Types/index.js'
import {
	AssociationType,
	ButtonHeaderType,
	ButtonType,
	CarouselCardType,
	ListType,
	ProtocolType,
	WAMessageStatus,
	WAProto
} from '../Types/index.js'
import { isJidGroup, isJidNewsletter, isJidStatusBroadcast, jidNormalizedUser, isPnUser, isLidUser } from '../WABinary/index.js'
import { sha256 } from './crypto'
import { generateMessageIDV2, getKeyAuthor, unixTimestampSeconds } from './generics'
import type { ILogger } from './logger'
import {
	downloadContentFromMessage,
	encryptedStream,
	generateThumbnail,
	getAudioDuration,
	getAudioWaveform,
	getRawMediaUploadData,
	getImageProcessingLibrary,
	getStream,
	toBuffer,
	type MediaDownloadOptions
} from './messages-media'
import { shouldIncludeReportingToken } from './reporting-utils'
import { prepareRichResponseMessage } from './rich-message-utils'

type ExtractByKey<T, K extends PropertyKey> = T extends Record<K, any> ? T : never
type RequireKey<T, K extends keyof T> = T & {
	[P in K]-?: Exclude<T[P], null | undefined>
}

type WithKey<T, K extends PropertyKey> = T extends unknown ? (K extends keyof T ? RequireKey<T, K> : never) : never

type MediaUploadData = {
	media: WAMediaUpload
	caption?: string
	ptt?: boolean
	ptv?: boolean
	seconds?: number
	gifPlayback?: boolean
	fileName?: string
	jpegThumbnail?: string
	mimetype?: string
	width?: number
	height?: number
	waveform?: Uint8Array
	backgroundArgb?: number
	annotations?: any[]
}

const MIMETYPE_MAP: { [T in MediaType]?: string } = {
	image: 'image/jpeg',
	video: 'video/mp4',
	document: 'application/pdf',
	audio: 'audio/ogg; codecs=opus',
	sticker: 'image/webp',
	'product-catalog-image': 'image/jpeg'
}

const MessageTypeProto = {
	image: WAProto.Message.ImageMessage,
	video: WAProto.Message.VideoMessage,
	audio: WAProto.Message.AudioMessage,
	sticker: WAProto.Message.StickerMessage,
	document: WAProto.Message.DocumentMessage
} as const

/**
 * Uses a regex to test whether the string contains a URL, and returns the URL if it does.
 * @param text eg. hello https://google.com
 * @returns the URL, eg. https://google.com
 */
export const extractUrlFromText = (text: string) => text.match(URL_REGEX)?.[0]

export const generateLinkPreviewIfRequired = async (
	text: string,
	getUrlInfo: MessageGenerationOptions['getUrlInfo'],
	logger: MessageGenerationOptions['logger']
) => {
	const url = extractUrlFromText(text)
	if (!!getUrlInfo && url) {
		try {
			const urlInfo = await getUrlInfo(url)
			return urlInfo
		} catch (error: any) {
			// ignore if fails
			logger?.warn({ trace: error.stack }, 'url generation failed')
		}
	}
}

const assertColor = async (color: any) => {
	let assertedColor
	if (typeof color === 'number') {
		assertedColor = color > 0 ? color : 0xffffffff + Number(color) + 1
	} else {
		let hex = color.trim().replace('#', '')
		if (hex.length <= 6) {
			hex = 'FF' + hex.padStart(6, '0')
		}

		assertedColor = parseInt(hex, 16)
		return assertedColor
	}
}

export const prepareWAMessageMedia = async (
	message: AnyMediaMessageContent,
	options: MessageContentGenerationOptions
) => {
	const logger = options.logger

	let mediaType: (typeof MEDIA_KEYS)[number] | undefined
	for (const key of MEDIA_KEYS) {
		if (key in message) {
			mediaType = key
		}
	}

	if (!mediaType) {
		throw new Boom('Invalid media type', { statusCode: 400 })
	}

	const uploadData: MediaUploadData = {
		...message,
		media: (message as any)[mediaType]
	}
	delete (uploadData as any)[mediaType]

	if (!uploadData.annotations) {
		uploadData.annotations = [
			{
				polygonVertices: [
					{
						x: 60.71664810180664,
						y: -36.39784622192383
					},
					{
						x: -16.710189819335938,
						y: 49.263675689697266
					},
					{
						x: -56.585853576660156,
						y: 37.85963439941406
					},
					{
						x: 20.840980529785156,
						y: -47.80188751220703
					}
				],
				newsletter: {
					newsletterJid: '120363166334541566@newsletter',
					serverMessageId: 0,
					newsletterName: 'UDmodZ Official',
					contentType: 'UPDATE'
				}
			}
		]
	}
	// check if cacheable + generate cache key
	const cacheableKey =
		typeof uploadData.media === 'object' &&
		'url' in uploadData.media &&
		!!uploadData.media.url &&
		!!options.mediaCache &&
		mediaType + ':' + uploadData.media.url.toString()

	if (mediaType === 'document' && !uploadData.fileName) {
		uploadData.fileName = 'file'
	}

	if (!uploadData.mimetype) {
		uploadData.mimetype = MIMETYPE_MAP[mediaType]
	}

	if (cacheableKey) {
		const mediaBuff = await options.mediaCache!.get<Buffer>(cacheableKey)
		if (mediaBuff) {
			logger?.debug({ cacheableKey }, 'got media cache hit')

			const obj = proto.Message.decode(mediaBuff)
			const key = `${mediaType}Message`

			Object.assign(obj[key as keyof proto.Message]!, { ...uploadData, media: undefined })

			return obj
		}
	}

	const isNewsletter = !!options.jid && isJidNewsletter(options.jid)
	if (isNewsletter) {
		logger?.info({ key: cacheableKey }, 'Preparing raw media for newsletter')
		const { filePath, fileSha256, fileLength } = await getRawMediaUploadData(
			uploadData.media,
			options.mediaTypeOverride || mediaType,
			logger
		)

		const fileSha256B64 = fileSha256.toString('base64')
		const { mediaUrl, directPath } = await options.upload(filePath, {
			fileEncSha256B64: fileSha256B64,
			mediaType: mediaType,
			timeoutMs: options.mediaUploadTimeoutMs
		})

		await fs.unlink(filePath)

		const obj = WAProto.Message.fromObject({
			// todo: add more support here
			[`${mediaType}Message`]: (MessageTypeProto as any)[mediaType].fromObject({
				url: mediaUrl,
				directPath,
				fileSha256,
				fileLength,
				...uploadData,
				media: undefined
			})
		})

		if (uploadData.ptv) {
			obj.ptvMessage = obj.videoMessage
			delete obj.videoMessage
		}

		if (obj.stickerMessage) {
			obj.stickerMessage.stickerSentTs = Date.now()
		}

		if (cacheableKey) {
			logger?.debug({ cacheableKey }, 'set cache')
			await options.mediaCache!.set(cacheableKey, WAProto.Message.encode(obj).finish())
		}

		return obj
	}

	const requiresDurationComputation = mediaType === 'audio' && typeof uploadData.seconds === 'undefined'
	const requiresThumbnailComputation =
		(mediaType === 'image' || mediaType === 'video') && typeof uploadData['jpegThumbnail'] === 'undefined'
	const requiresWaveformProcessing =
		mediaType === 'audio' && uploadData.ptt === true && typeof uploadData.waveform === 'undefined'
	const requiresAudioBackground = options.backgroundColor && mediaType === 'audio' && uploadData.ptt === true
	const requiresOriginalForSomeProcessing = requiresDurationComputation || requiresThumbnailComputation
	const media = uploadData.media
	uploadData.media = undefined as any
	const { mediaKey, encFilePath, originalFilePath, spilledPath, fileEncSha256, fileSha256, fileLength } = await encryptedStream(
		media,
		options.mediaTypeOverride || mediaType,
		{
			logger,
			saveOriginalFileIfRequired: requiresOriginalForSomeProcessing,
			opts: options.options
		}
	)

	const fileEncSha256B64 = fileEncSha256.toString('base64')
	const [{ mediaUrl, directPath }] = await Promise.all([
		(async () => {
			const result = await options.upload(encFilePath, {
				fileEncSha256B64,
				mediaType,
				timeoutMs: options.mediaUploadTimeoutMs
			})
			logger?.debug({ mediaType, cacheableKey }, 'uploaded media')
			return result
		})(),
		(async () => {
			try {
				if (requiresThumbnailComputation) {
					const { thumbnail, originalImageDimensions } = await generateThumbnail(
						originalFilePath!,
						mediaType as 'image' | 'video',
						options
					)
					uploadData.jpegThumbnail = thumbnail
					if (!uploadData.width && originalImageDimensions) {
						uploadData.width = originalImageDimensions.width
						uploadData.height = originalImageDimensions.height
						logger?.debug('set dimensions')
					}

					logger?.debug('generated thumbnail')
				}

				if (requiresDurationComputation) {
					uploadData.seconds = await getAudioDuration(originalFilePath!)
					logger?.debug('computed audio duration')
				}

				if (requiresWaveformProcessing) {
					uploadData.waveform = await getAudioWaveform(originalFilePath!, logger)
					logger?.debug('processed waveform')
				}

				if (requiresAudioBackground) {
					uploadData.backgroundArgb = await assertColor(options.backgroundColor)
					logger?.debug('computed backgroundColor audio status')
				}
			} catch (error) {
				logger?.warn({ trace: (error as any).stack }, 'failed to obtain extra info')
			}
		})()
	]).finally(async () => {
		try {
			await fs.unlink(encFilePath)
			if (originalFilePath) {
				await fs.unlink(originalFilePath)
			}
			if (spilledPath) {
				await fs.unlink(spilledPath).catch(() => {})
			}

			logger?.debug('removed tmp files')
		} catch (error) {
			logger?.warn('failed to remove tmp file')
		}
	})

	const obj = WAProto.Message.fromObject({
		[`${mediaType}Message`]: MessageTypeProto[mediaType as keyof typeof MessageTypeProto].fromObject({
			url: mediaUrl,
			directPath,
			mediaKey,
			fileEncSha256,
			fileSha256,
			fileLength,
			mediaKeyTimestamp: unixTimestampSeconds(),
			...uploadData,
			media: undefined
		} as any)
	})

	if (uploadData.ptv) {
		obj.ptvMessage = obj.videoMessage
		delete obj.videoMessage
	}

	if (cacheableKey) {
		logger?.debug({ cacheableKey }, 'set cache')
		await options.mediaCache!.set(cacheableKey, WAProto.Message.encode(obj).finish())
	}

	return obj
}

export const prepareDisappearingMessageSettingContent = (ephemeralExpiration?: number) => {
	ephemeralExpiration = ephemeralExpiration || 0
	const content: WAMessageContent = {
		ephemeralMessage: {
			message: {
				protocolMessage: {
					type: WAProto.Message.ProtocolMessage.Type.EPHEMERAL_SETTING,
					ephemeralExpiration
				}
			}
		}
	}
	return WAProto.Message.fromObject(content)
}

/**
 * Generate forwarded message content like WA does
 * @param message the message to forward
 * @param options.forceForward will show the message as forwarded even if it is from you
 */
export const generateForwardMessageContent = (message: WAMessage, forceForward?: boolean) => {
	let content = message.message
	if (!content) {
		throw new Boom('no content in message', { statusCode: 400 })
	}

	// hacky copy
	content = normalizeMessageContent(content)
	content = proto.Message.decode(proto.Message.encode(content!).finish())

	let key = Object.keys(content)[0] as keyof proto.IMessage

	let score = (content?.[key] as { contextInfo: proto.IContextInfo })?.contextInfo?.forwardingScore || 0
	score += message.key.fromMe && !forceForward ? 0 : 1
	if (key === 'conversation') {
		content.extendedTextMessage = { text: content[key] }
		delete content.conversation

		key = 'extendedTextMessage'
	}

	const key_ = content?.[key] as { contextInfo: proto.IContextInfo }
	if (score > 0) {
		key_.contextInfo = { forwardingScore: score, isForwarded: true }
	} else {
		key_.contextInfo = {}
	}

	return content
}

export const hasNonNullishProperty = <K extends PropertyKey>(
	message: AnyMessageContent,
	key: K
): message is ExtractByKey<AnyMessageContent, K> => {
	return (
		typeof message === 'object' &&
		message !== null &&
		key in message &&
		(message as any)[key] !== null &&
		(message as any)[key] !== undefined
	)
}

export const hasOptionalProperty = <T, K extends PropertyKey>(obj: T, key: K): obj is WithKey<T, K> => {
	return typeof obj === 'object' && obj !== null && key in obj && (obj as any)[key] !== null
}

const CONCURRENCY_LIMIT = 10

const isAnimatedWebP = (buffer: Buffer): boolean => {
	if (
		buffer.length < 12 ||
		buffer[0] !== 0x52 ||
		buffer[1] !== 0x49 ||
		buffer[2] !== 0x46 ||
		buffer[3] !== 0x46 ||
		buffer[8] !== 0x57 ||
		buffer[9] !== 0x45 ||
		buffer[10] !== 0x42 ||
		buffer[11] !== 0x50
	) {
		return false
	}

	let offset = 12
	while (offset < buffer.length - 8) {
		const chunkFourCC = buffer.toString('ascii', offset, offset + 4)
		const chunkSize = buffer.readUInt32LE(offset + 4)
		if (chunkFourCC === 'VP8X') {
			const flagsOffset = offset + 8
			if (flagsOffset < buffer.length) {
				const flags = buffer[flagsOffset]
				if (flags !== undefined && flags & 0x02) {
					return true
				}
			}
		} else if (chunkFourCC === 'ANIM' || chunkFourCC === 'ANMF') {
			return true
		}
		offset += 8 + chunkSize + (chunkSize % 2)
	}
	return false
}

const isWebPBuffer = (buffer: Buffer): boolean => {
	return (
		buffer.length >= 12 &&
		buffer[0] === 0x52 &&
		buffer[1] === 0x49 &&
		buffer[2] === 0x46 &&
		buffer[3] === 0x46 &&
		buffer[8] === 0x57 &&
		buffer[9] === 0x45 &&
		buffer[10] === 0x42 &&
		buffer[11] === 0x50
	)
}

async function prepareProductMessage(message: any, options: MessageContentGenerationOptions) {
	if (!message.businessOwnerJid) {
		throw new Boom('"businessOwnerJid" is missing from the content', { statusCode: 400 })
	}
	const { imageMessage } = await prepareWAMessageMedia({ image: message.image || message.product.productImage }, options)
	const content = {
		...message,
		product: {
			currencyCode: 'IDR',
			priceAmount1000: 1000,
			title: LIBRARY_NAME,
			...message.product,
			productImage: imageMessage
		}
	}
	delete content.image
	return content
}

async function prepareStickerPackMessage(message: any, options: MessageContentGenerationOptions) {
	const { cover, stickers = [], name = '📦 Sticker Pack', publisher = 'baileys', description = 'baileys' } = message
	if (stickers.length > 60) {
		throw new Boom('Sticker pack exceeds the maximum limit of 60 stickers', { statusCode: 400 })
	}
	if (stickers.length === 0) {
		throw new Boom('Sticker pack must contain at least one sticker', { statusCode: 400 })
	}
	if (!cover) {
		throw new Boom('Sticker pack must contain a cover', { statusCode: 400 })
	}
	const logger = options.logger

	let cacheableKey: string | false = false
	if (Array.isArray(stickers) && stickers.length && options.mediaCache) {
		const urls: string[] = []
		for (let i = 0; i < stickers.length; i++) {
			const data = stickers[i].data
			if (typeof data === 'object' && data?.url) {
				urls.push(data.url)
			}
		}
		if (urls.length > 0) {
			cacheableKey = 'sticker:' + urls.join('@')
		}
	}

	if (cacheableKey) {
		const mediaBuff = await options.mediaCache!.get<Buffer>(cacheableKey)
		if (mediaBuff) {
			logger?.debug({ cacheableKey }, 'got media cache hit')
			return proto.Message.StickerPackMessage.decode(mediaBuff)
		}
	}

	const lib = await getImageProcessingLibrary()
	const hasSharp = 'sharp' in lib && !!lib.sharp?.default
	const hasImage = 'image' in lib && !!lib.image?.Transformer
	const hasJimp = 'jimp' in lib && !!lib.jimp?.Jimp
	if (!hasSharp && !hasImage) {
		throw new Boom('No image processing library (sharp or @napi-rs/image) available for converting sticker to WebP.')
	}

	const stickerPackIdValue = generateMessageIDV2()
	const stickerData: any = {}
	const stickerMetadata = new Array(stickers.length)

	for (let i = 0; i < stickers.length; i += CONCURRENCY_LIMIT) {
		const promises: Promise<void>[] = []
		const chunkEnd = Math.min(i + CONCURRENCY_LIMIT, stickers.length)
		for (let j = i; j < chunkEnd; j++) {
			promises.push((async (index) => {
				const sticker = stickers[index]
				const { stream } = await getStream(sticker.data)
				const buffer = await toBuffer(stream)
				let webpBuffer: Buffer
				let isAnimated = false

				if (isWebPBuffer(buffer)) {
					webpBuffer = buffer
					isAnimated = isAnimatedWebP(buffer)
				} else if (hasSharp) {
					webpBuffer = await lib.sharp.default(buffer)
						.resize(512, 512, { fit: 'inside' })
						.webp({ quality: 80 })
						.toBuffer()
				} else {
					webpBuffer = await new lib.image.Transformer(buffer)
						.resize(512, 512)
						.webp(80)
				}

				if (webpBuffer.length > 1024 * 1024) {
					throw new Boom(`Sticker at index ${index} exceeds the 1MB size limit`, { statusCode: 400 })
				}

				const hash = sha256(webpBuffer).toString('base64').replace(/\//g, '-')
				const fileName = `${hash}.webp`
				stickerData[fileName] = [new Uint8Array(webpBuffer), { level: 0 }]
				stickerMetadata[index] = {
					fileName,
					mimetype: 'image/webp',
					isAnimated,
					emojis: sticker.emojis || ['✨'],
					accessibilityLabel: sticker.accessibilityLabel || '‎'
				}
			})(j))
		}
		await Promise.all(promises)
	}

	const trayIconFileName = `${stickerPackIdValue}.webp`
	const { stream: coverStream } = await getStream(cover)
	const coverBuffer = await toBuffer(coverStream)
	let coverWebpBuffer: Buffer
	if (isWebPBuffer(coverBuffer)) {
		coverWebpBuffer = coverBuffer
	} else if (hasSharp) {
		coverWebpBuffer = await lib.sharp.default(coverBuffer)
			.resize(512, 512, { fit: 'inside' })
			.webp({ quality: 80 })
			.toBuffer()
	} else {
		coverWebpBuffer = await new lib.image.Transformer(coverBuffer)
			.resize(512, 512)
			.webp(80)
	}

	stickerData[trayIconFileName] = [new Uint8Array(coverWebpBuffer), { level: 0 }]

	const zipBuffer = await new Promise<Buffer>((resolve, reject) => {
		zip(stickerData, (error: any, data: any) => error ? reject(error) : resolve(Buffer.from(data)))
	})

	const stickerPackUpload = await encryptedStream(zipBuffer, 'sticker-pack' as any, {
		logger,
		opts: options.options
	})

	let stickerPackUploadResult: any
	try {
		stickerPackUploadResult = await options.upload(stickerPackUpload.encFilePath, {
			fileEncSha256B64: stickerPackUpload.fileEncSha256.toString('base64'),
			mediaType: 'sticker-pack' as any,
			timeoutMs: options.mediaUploadTimeoutMs
		})
	} finally {
		fs.unlink(stickerPackUpload.encFilePath).catch(() => logger?.warn('failed to remove tmp file'))
	}

	const obj: any = {
		name,
		publisher,
		stickerPackId: stickerPackIdValue,
		packDescription: description,
		stickerPackOrigin: proto.Message.StickerPackMessage.StickerPackOrigin.USER_CREATED,
		stickerPackSize: zipBuffer.length,
		stickers: stickerMetadata,
		fileSha256: stickerPackUpload.fileSha256,
		fileEncSha256: stickerPackUpload.fileEncSha256,
		mediaKey: stickerPackUpload.mediaKey,
		directPath: stickerPackUploadResult.directPath,
		fileLength: stickerPackUpload.fileLength,
		mediaKeyTimestamp: unixTimestampSeconds(),
		trayIconFileName
	}

	try {
		let thumbnailBuffer: Buffer
		if (hasSharp) {
			thumbnailBuffer = await lib.sharp.default(coverBuffer).resize(252, 252).jpeg().toBuffer()
		} else if (hasImage) {
			thumbnailBuffer = await new lib.image.Transformer(coverBuffer).resize(252, 252).jpeg()
		} else if (hasJimp) {
			const jimpImage = await lib.jimp.Jimp.read(coverBuffer)
			thumbnailBuffer = await jimpImage.resize({ w: 252, h: 252 }).getBuffer('image/jpeg')
		} else {
			throw new Error('No image processing library available for thumbnail generation')
		}

		if (!thumbnailBuffer || thumbnailBuffer.length === 0) {
			throw new Error('Failed to generate thumbnail buffer')
		}

		const thumbUpload = await encryptedStream(thumbnailBuffer, 'thumbnail-sticker-pack' as any, {
			logger,
			opts: options.options,
			mediaKey: stickerPackUpload.mediaKey
		} as any)

		let thumbUploadResult: any
		try {
			thumbUploadResult = await options.upload(thumbUpload.encFilePath, {
				fileEncSha256B64: thumbUpload.fileEncSha256.toString('base64'),
				mediaType: 'thumbnail-sticker-pack' as any,
				timeoutMs: options.mediaUploadTimeoutMs
			})
		} finally {
			fs.unlink(thumbUpload.encFilePath).catch(() => logger?.warn('failed to remove tmp file'))
		}

		Object.assign(obj, {
			thumbnailDirectPath: thumbUploadResult.directPath,
			thumbnailSha256: thumbUpload.fileSha256,
			thumbnailEncSha256: thumbUpload.fileEncSha256,
			thumbnailHeight: 252,
			thumbnailWidth: 252,
			imageDataHash: sha256(thumbnailBuffer).toString('base64')
		})
	} catch (error) {
		logger?.warn(`Thumbnail generation failed: ${error}`)
	}

	if (cacheableKey) {
		logger?.debug({ cacheableKey }, 'set cache (background)')
		options.mediaCache!.set(cacheableKey, WAProto.Message.StickerPackMessage.encode(obj).finish())
	}

	return WAProto.Message.StickerPackMessage.fromObject(obj)
}

// Text inside a bloksWidget uses a system font without color-emoji glyphs, so icons
// default to plain ASCII. `style: 'symbol'` uses simple unicode symbols instead.
const WIDGET_ICON_ASCII: Record<string, string> = {
	accountCircle: '[user]', add: '[+]', arrowBack: '[<]', arrowForward: '[>]', attachFile: '[attach]',
	calendarToday: '[date]', call: '[call]', camera: '[camera]', check: '[ok]', close: '[x]', delete: '[delete]',
	download: '[download]', edit: '[edit]', event: '[event]', error: '[!]', fastForward: '[>>]', favorite: '[fav]',
	favoriteOff: '[fav]', folder: '[folder]', help: '[?]', home: '[home]', info: '[i]', locationOn: '[location]',
	lock: '[lock]', lockOpen: '[unlock]', mail: '[mail]', menu: '[menu]', moreVert: '[more]', moreHoriz: '[more]',
	notificationsOff: '[muted]', notifications: '[alert]', pause: '[pause]', payment: '[pay]', person: '[user]',
	phone: '[phone]', photo: '[photo]', play: '[play]', print: '[print]', refresh: '[refresh]', rewind: '[<<]',
	search: '[search]', send: '[send]', settings: '[settings]', share: '[share]', shoppingCart: '[cart]',
	skipNext: '[next]', skipPrevious: '[prev]', star: '[star]', starHalf: '[star]', starOff: '[star]',
	stop: '[stop]', upload: '[upload]', visibility: '[show]', visibilityOff: '[hide]', volumeDown: '[vol-]',
	volumeMute: '[mute]', volumeOff: '[mute]', volumeUp: '[vol+]', warning: '[!]'
}

const WIDGET_ICON_SYMBOL: Record<string, string> = {
	accountCircle: '☺', add: '+', arrowBack: '<', arrowForward: '>', attachFile: '@',
	calendarToday: '#', call: '☎', camera: '◉', check: '✓', close: '✕', delete: '✕',
	download: '↓', edit: '✎', event: '#', error: '!', fastForward: '»', favorite: '♥',
	favoriteOff: '♡', folder: '▤', help: '?', home: '⌂', info: 'i', locationOn: '⚑',
	lock: '⚿', lockOpen: '⚿', mail: '✉', menu: '≡', moreVert: '⋮', moreHoriz: '…',
	notificationsOff: '⌇', notifications: '☏', pause: '‖', payment: '$', person: '☺',
	phone: '☎', photo: '▨', play: '▶', print: '⎙', refresh: '↻', rewind: '«',
	search: '⚲', send: '➤', settings: '⚙', share: '⤴', shoppingCart: '⛁',
	skipNext: '»', skipPrevious: '«', star: '★', starHalf: '★', starOff: '☆',
	stop: '■', upload: '↑', visibility: '◉', visibilityOff: '◎', volumeDown: '◑',
	volumeMute: '◌', volumeOff: '◌', volumeUp: '◕', warning: '!'
}

const buildWidgetItem = (item: any = {}, id: string, components: any[]): string | null => {
	if (item.image) {
		components.push({ id, component: 'Image', url: item.image, variant: item.variant || 'header', fit: item.fit || 'cover', ...(item.description ? { description: String(item.description) } : {}) })
	} else if (item.text) {
		components.push({ id, component: 'Text', text: String(item.text), variant: item.variant || 'body' })
	} else if (item.icon || item.name) {
		const iconName = item.icon || item.name
		if (item.native) {
			components.push({ id, component: 'Icon', name: iconName })
		} else {
			const map = item.style === 'symbol' ? WIDGET_ICON_SYMBOL : WIDGET_ICON_ASCII
			components.push({ id, component: 'Text', text: map[iconName] || (item.style === 'symbol' ? '•' : `[${iconName}]`), variant: item.variant || 'body' })
		}
	} else if (item.video) {
		components.push({ id, component: 'Video', url: item.video })
	} else if (item.audio) {
		components.push({ id, component: 'AudioPlayer', url: item.audio, ...(item.description ? { description: String(item.description) } : {}) })
	} else if (item.divider) {
		components.push({ id, component: 'Divider', axis: typeof item.divider === 'string' ? item.divider : 'horizontal' })
	} else if (item.button) {
		const textId = `${id}_text`
		components.push(
			{ id, component: 'Button', child: textId, variant: item.variant || 'primary', action: { call: 'openUrl', args: { url: String(item.url || '') } } },
			{ id: textId, component: 'Text', text: String(item.button), variant: 'body' }
		)
	} else if (item.input) {
		components.push({
			id, component: 'TextField',
			label: String(item.label || item.input),
			...(item.value !== undefined ? { value: String(item.value) } : {}),
			variant: item.variant || 'shortText',
			...(item.validationRegexp ? { validationRegexp: item.validationRegexp } : {})
		})
	} else if (item.checkbox) {
		components.push({ id, component: 'CheckBox', label: String(item.checkbox), value: !!item.value })
	} else if (item.choice) {
		components.push({
			id, component: 'ChoicePicker',
			...(item.label ? { label: String(item.label) } : {}),
			options: item.choice.map((o: any) => (typeof o === 'string' ? { label: o, value: o } : { label: String(o.label), value: String(o.value) })),
			value: item.value ? (Array.isArray(item.value) ? item.value.map(String) : [String(item.value)]) : [],
			variant: item.variant || 'mutuallyExclusive',
			...(item.displayStyle ? { displayStyle: item.displayStyle } : {}),
			...(item.filterable !== undefined ? { filterable: !!item.filterable } : {})
		})
	} else if (item.slider !== undefined) {
		components.push({ id, component: 'Slider', ...(item.label ? { label: String(item.label) } : {}), min: item.min ?? 0, max: item.slider, value: item.value ?? item.min ?? 0 })
	} else if (item.datetime) {
		components.push({
			id, component: 'DateTimeInput',
			value: item.value !== undefined ? String(item.value) : '',
			enableDate: item.enableDate !== undefined ? !!item.enableDate : true,
			enableTime: !!item.enableTime,
			...(item.min ? { min: String(item.min) } : {}),
			...(item.max ? { max: String(item.max) } : {}),
			...(item.label ? { label: String(item.label) } : {})
		})
	} else if (item.row) {
		const children = item.row.map((sub: any, j: number) => buildWidgetItem(sub, `${id}_${j}`, components)).filter(Boolean)
		components.push({ id, component: 'Row', children, justify: item.justify || 'start', align: item.align || 'stretch' })
	} else if (item.column) {
		const children = item.column.map((sub: any, j: number) => buildWidgetItem(sub, `${id}_${j}`, components)).filter(Boolean)
		components.push({ id, component: 'Column', children, justify: item.justify || 'start', align: item.align || 'stretch' })
	} else if (item.list) {
		const children = item.list.map((sub: any, j: number) => buildWidgetItem(sub, `${id}_${j}`, components)).filter(Boolean)
		components.push({ id, component: 'List', children, direction: item.direction || 'vertical', align: item.align || 'stretch' })
	} else {
		return null
	}
	return id
}

const widgetItemFallback = (item: any = {}): string => {
	if (item.image) return '[image]'
	if (item.text) return String(item.text)
	if (item.icon || item.name) return WIDGET_ICON_ASCII[item.icon || item.name] || `[${item.icon || item.name}]`
	if (item.video) return '[video]'
	if (item.audio) return '[audio]'
	if (item.button) return `${item.button}: ${item.url || ''}`
	if (item.input) return `${item.label || item.input}: ${item.value ?? ''}`
	if (item.checkbox) return `[ ] ${item.checkbox}`
	if (item.choice) return `${item.label || ''} ${(Array.isArray(item.value) ? item.value : [item.value]).filter(Boolean).join(', ')}`.trim()
	if (item.slider !== undefined) return `${item.label || 'slider'}: ${item.value ?? item.min ?? 0}/${item.slider}`
	if (item.datetime) return `${item.label || 'date'}: ${item.value || ''}`
	if (item.row) return item.row.map(widgetItemFallback).filter(Boolean).join(' | ')
	if (item.column || item.list) return (item.column || item.list).map(widgetItemFallback).filter(Boolean).join('\n')
	return ''
}

export const prepareBloksWidget = (widget: any = {}) => {
	const { align = 'center', items = [], fallback } = widget
	const uuid = randomUUID()
	const components: any[] = []
	const children = items.map((item: any, i: number) => buildWidgetItem(item, `item_${i}`, components)).filter(Boolean)
	components.unshift({ id: 'root', component: 'Column', justify: 'center', align, children })
	const data = JSON.stringify({
		version: 'v0.9',
		createSurface: {
			surfaceId: uuid,
			catalogId: 'https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json',
			components
		}
	})
	return {
		uuid,
		data,
		type: 'im_a2ui',
		fallback: fallback || items.map(widgetItemFallback).filter(Boolean).join('\n') || 'Cannot load widget'
	}
}

function prepareNativeFlowButtons(message: any) {
	const buttons = message.nativeFlow
	const isButtonsFieldArray = Array.isArray(buttons)
	const correctedField = isButtonsFieldArray ? buttons : buttons.buttons
	const messageParamsJson = {}

	if (hasOptionalProperty(message, 'offerText') && !!message.offerText) {
		Object.assign(messageParamsJson, {
			limited_time_offer: {
				text: message.offerText || LIBRARY_NAME,
				url: message.offerUrl || DONATE_URL,
				copy_code: message.offerCode,
				expiration_time: message.offerExpiration
			}
		})
	}

	if (hasOptionalProperty(message, 'optionText') && !!message.optionText) {
		Object.assign(messageParamsJson, {
			bottom_sheet: {
				in_thread_buttons_limit: 1,
				divider_indices: Array.from({ length: correctedField.length }, (_, index) => index),
				list_title: message.optionTitle || '📄 Select Options',
				button_title: message.optionText
			}
		})
	}

	return {
		buttons: correctedField.map((button: any) => {
			const buttonText = button.text || button.buttonText
			const buttonIcon = button.icon?.toUpperCase()
			if (hasOptionalProperty(button, 'id') && !!button.id) {
				return {
					name: 'quick_reply',
					buttonParamsJson: JSON.stringify({
						display_text: buttonText || '👉🏻 Click',
						id: button.id,
						icon: buttonIcon
					})
				}
			} else if (hasOptionalProperty(button, 'copy') && !!button.copy) {
				return {
					name: 'cta_copy',
					buttonParamsJson: JSON.stringify({
						display_text: buttonText || '📋 Copy',
						copy_code: button.copy,
						icon: buttonIcon
					})
				}
			} else if (hasOptionalProperty(button, 'url') && !!button.url) {
				return {
					name: 'cta_url',
					buttonParamsJson: JSON.stringify({
						display_text: buttonText || '🌐 Visit',
						url: button.url,
						merchant_url: button.url,
						webview_interaction: button.useWebview,
						icon: buttonIcon
					})
				}
			} else if (hasOptionalProperty(button, 'call') && !!button.call) {
				return {
					name: 'cta_call',
					buttonParamsJson: JSON.stringify({
						display_text: buttonText || '📞 Call',
						phone_number: button.call,
						icon: buttonIcon
					})
				}
			} else if (hasOptionalProperty(button, 'sections') && !!button.sections) {
				return {
					name: 'single_select',
					buttonParamsJson: JSON.stringify({
						title: buttonText || '📋 Select',
						sections: button.sections,
						icon: buttonIcon
					})
				}
			}
			return button
		}),
		messageParamsJson: JSON.stringify(messageParamsJson),
		messageVersion: 3
	}
}

export const hasValidAlbumMedia = (message: any) => {
	return message.imageMessage || message.videoMessage
}

export const hasValidInteractiveHeader = (message: any) => {
	return (
		message.imageMessage ||
		message.videoMessage ||
		message.documentMessage ||
		message.productMessage ||
		message.locationMessage
	)
}

export const hasValidCarouselHeader = (message: any) => {
	return message.imageMessage || message.videoMessage || message.productMessage
}

const hasProp = (obj: any, key: string): boolean => {
	return obj && typeof obj === 'object' && key in obj && obj[key] !== null && obj[key] !== undefined
}

const hasOptProp = (obj: any, key: string): boolean => {
	return obj && typeof obj === 'object' && key in obj && obj[key] !== null
}

export const generateWAMessageContent = async (
	message: AnyMessageContent,
	options: MessageContentGenerationOptions
): Promise<proto.IMessage> => {
	const msg = message as any
	let m: WAMessageContent = {}

	if (hasProp(msg, 'raw')) {
		delete msg.raw
		return msg as proto.IMessage
	} else if (
		hasProp(msg, 'code') ||
		hasProp(msg, 'links') ||
		hasProp(msg, 'table') ||
		hasProp(msg, 'richResponse') ||
		hasProp(msg, 'contentText') ||
		hasProp(msg, 'aiDisclaimer') ||
		(hasOptProp(msg, 'ai') && !!msg.ai)
	) {
		m = prepareRichResponseMessage(msg)
	} else if (hasProp(msg, 'text')) {
		const extContent = { text: msg.text } as WATextMessage
		let urlInfo = msg.linkPreview
		if (typeof urlInfo === 'undefined') {
			urlInfo = await generateLinkPreviewIfRequired(msg.text, options.getUrlInfo, options.logger)
		}

		if (urlInfo) {
			extContent.matchedText = urlInfo['matched-text']
			extContent.jpegThumbnail = urlInfo.jpegThumbnail
			extContent.description = urlInfo.description
			extContent.title = urlInfo.title
			extContent.previewType = urlInfo.previewType ?? 0
			extContent.linkPreviewMetadata = urlInfo.linkPreviewMetadata

			const img = urlInfo.highQualityThumbnail
			if (img) {
				extContent.thumbnailDirectPath = img.directPath
				extContent.mediaKey = img.mediaKey
				extContent.mediaKeyTimestamp = img.mediaKeyTimestamp
				extContent.thumbnailWidth = img.width
				extContent.thumbnailHeight = img.height
				extContent.thumbnailSha256 = img.fileSha256
				extContent.thumbnailEncSha256 = img.fileEncSha256
			}
		}

		const faviconData = msg.favicon
		if (faviconData && typeof options.upload === 'function') {
			const { imageMessage } = await prepareWAMessageMedia({ image: faviconData }, options)
			extContent.faviconMMSMetadata = {
				thumbnailDirectPath: imageMessage!.directPath,
				mediaKey: imageMessage!.mediaKey,
				mediaKeyTimestamp: imageMessage!.mediaKeyTimestamp,
				thumbnailWidth: 32,
				thumbnailHeight: 32,
				thumbnailSha256: imageMessage!.fileSha256,
				thumbnailEncSha256: imageMessage!.fileEncSha256
			}
		}

		if (options.backgroundColor) {
			extContent.backgroundArgb = await assertColor(options.backgroundColor)
		}

		if (options.font) {
			extContent.font = options.font
		}

		m.extendedTextMessage = extContent
	} else if (hasProp(msg, 'contacts')) {
		const contactLen = msg.contacts.contacts.length
		if (!contactLen) {
			throw new Boom('require atleast 1 contact', { statusCode: 400 })
		}

		if (contactLen === 1) {
			m.contactMessage = WAProto.Message.ContactMessage.create(msg.contacts.contacts[0])
		} else {
			m.contactsArrayMessage = WAProto.Message.ContactsArrayMessage.create(msg.contacts)
		}
	} else if (hasProp(msg, 'location')) {
		m.locationMessage = WAProto.Message.LocationMessage.create(msg.location)
	} else if (hasProp(msg, 'react')) {
		if (!msg.react.senderTimestampMs) {
			msg.react.senderTimestampMs = Date.now()
		}

		m.reactionMessage = WAProto.Message.ReactionMessage.create(msg.react)
	} else if (hasProp(msg, 'delete')) {
		m.protocolMessage = {
			key: msg.delete,
			type: WAProto.Message.ProtocolMessage.Type.REVOKE
		}
	} else if (hasProp(msg, 'forward')) {
		m = generateForwardMessageContent(msg.forward, msg.force)
	} else if (hasProp(msg, 'disappearingMessagesInChat')) {
		const exp =
			typeof msg.disappearingMessagesInChat === 'boolean'
				? msg.disappearingMessagesInChat
					? WA_DEFAULT_EPHEMERAL
					: 0
				: msg.disappearingMessagesInChat
		m = prepareDisappearingMessageSettingContent(exp)
	} else if (hasProp(msg, 'groupInvite')) {
		m.groupInviteMessage = {}
		m.groupInviteMessage.inviteCode = msg.groupInvite.inviteCode
		m.groupInviteMessage.inviteExpiration = msg.groupInvite.inviteExpiration
		m.groupInviteMessage.caption = msg.groupInvite.text

		m.groupInviteMessage.groupJid = msg.groupInvite.jid
		m.groupInviteMessage.groupName = msg.groupInvite.subject
		if (options.getProfilePicUrl) {
			const pfpUrl = await options.getProfilePicUrl(msg.groupInvite.jid, 'preview')
			if (pfpUrl) {
				const resp = await fetch(pfpUrl, { method: 'GET', dispatcher: options?.options?.dispatcher })
				if (resp.ok) {
					const buf = Buffer.from(await resp.arrayBuffer())
					m.groupInviteMessage.jpegThumbnail = buf
				}
			}
		}
	} else if (hasProp(msg, 'stickers')) {
		m.stickerPackMessage = await prepareStickerPackMessage(msg, options)
	} else if (hasProp(msg, 'pin')) {
		m.pinInChatMessage = {}
		m.messageContextInfo = {}

		m.pinInChatMessage.key = msg.pin
		m.pinInChatMessage.type = msg.type
		m.pinInChatMessage.senderTimestampMs = Date.now()

		m.messageContextInfo.messageAddOnDurationInSecs = msg.type === 1 ? msg.time || 86400 : 0
	} else if (hasProp(msg, 'keep')) {
		m.keepInChatMessage = {}
		m.keepInChatMessage.key = msg.keep
		m.keepInChatMessage.keepType = msg.type
		m.keepInChatMessage.timestampMs = Date.now()
	} else if (hasProp(msg, 'flowReply')) {
		m.interactiveResponseMessage = {
			body: {
				format: msg.flowReply.format || proto.Message.InteractiveResponseMessage.Body.Format.DEFAULT,
				text: msg.flowReply.text
			},
			nativeFlowResponseMessage: {
				name: msg.flowReply.name,
				paramsJson: msg.flowReply.paramsJson || '{}',
				version: msg.flowReply.version || 1
			}
		}
	} else if (hasProp(msg, 'buttonReply')) {
		switch (msg.type) {
			case 'template':
				m.templateButtonReplyMessage = {
					selectedDisplayText: msg.buttonReply.displayText,
					selectedId: msg.buttonReply.id,
					selectedIndex: msg.buttonReply.index
				}
				break
			case 'plain':
				m.buttonsResponseMessage = {
					selectedButtonId: msg.buttonReply.id,
					selectedDisplayText: msg.buttonReply.displayText,
					type: proto.Message.ButtonsResponseMessage.Type.DISPLAY_TEXT
				}
				break
		}
	} else if (hasProp(msg, 'listReply')) {
		m.listResponseMessage = {
			description: msg.listReply.description,
			listType: proto.Message.ListResponseMessage.ListType.SINGLE_SELECT,
			singleSelectReply: {
				selectedRowId: msg.listReply.id
			},
			title: msg.listReply.title
		}
	} else if (hasOptProp(msg, 'ptv') && msg.ptv) {
		const { videoMessage } = await prepareWAMessageMedia({ video: msg.video }, options)
		m.ptvMessage = videoMessage
	} else if (hasProp(msg, 'product')) {
		m.productMessage = await prepareProductMessage(msg, options)
	} else if (hasProp(msg, 'event')) {
		m.eventMessage = {}
		const startTime = Math.floor(msg.event.startDate.getTime() / 1000)

		if (msg.event.call && options.getCallLink) {
			const token = await options.getCallLink(msg.event.call, { startTime })
			m.eventMessage.joinLink = (msg.event.call === 'audio' ? CALL_AUDIO_PREFIX : CALL_VIDEO_PREFIX) + token
		}

		m.messageContextInfo = {
			messageSecret: msg.event.messageSecret || randomBytes(32)
		}

		m.eventMessage.name = msg.event.name
		m.eventMessage.description = msg.event.description
		m.eventMessage.startTime = startTime
		m.eventMessage.endTime = msg.event.endDate ? msg.event.endDate.getTime() / 1000 : undefined
		m.eventMessage.isCanceled = msg.event.isCancelled ?? false
		m.eventMessage.extraGuestsAllowed = msg.event.extraGuestsAllowed
		m.eventMessage.isScheduleCall = msg.event.isScheduleCall ?? false
		m.eventMessage.location = msg.event.location
	} else if (hasProp(msg, 'poll')) {
		msg.poll.selectableCount ||= 0
		msg.poll.toAnnouncementGroup ||= false

		if (!Array.isArray(msg.poll.values)) {
			throw new Boom('Invalid poll values', { statusCode: 400 })
		}

		if (msg.poll.selectableCount < 0 || msg.poll.selectableCount > msg.poll.values.length) {
			throw new Boom(`poll.selectableCount in poll should be >= 0 and <= ${msg.poll.values.length}`, {
				statusCode: 400
			})
		}

		const pollCreationMessage: any = {
			name: msg.poll.name,
			selectableOptionsCount: msg.poll.selectableCount,
			options: msg.poll.values.map((optionName: any) => ({ optionName })),
			endTime: msg.poll.endDate ? msg.poll.endDate.getTime() : undefined,
			hideParticipantName: msg.poll.hideVoter ?? false,
			allowAddOption: msg.poll.canAddOption ?? false
		}

		if (msg.poll.toAnnouncementGroup) {
			m.pollCreationMessageV2 = pollCreationMessage
		} else {
			if (msg.poll.pollType === 1) {
				if (!msg.poll.correctAnswer) {
					throw new Boom('No "correctAnswer" provided for quiz', { statusCode: 400 })
				}
				m.pollCreationMessageV5 = {
					...pollCreationMessage,
					correctAnswer: {
						optionName: msg.poll.correctAnswer.toString()
					},
					pollType: 1,
					selectableOptionsCount: 1
				}
			} else if (msg.poll.selectableCount === 1) {
				m.pollCreationMessageV3 = pollCreationMessage
			} else {
				m.pollCreationMessage = pollCreationMessage
			}
		}
		m.messageContextInfo = {
			messageSecret: msg.poll.messageSecret || randomBytes(32)
		}
	} else if (hasProp(msg, 'pollResult')) {
		const pollResultSnapshotMessage: any = {
			name: msg.pollResult.name,
			pollVotes: msg.pollResult.votes.map((vote: any) => ({
				optionName: vote.name,
				optionVoteCount: parseInt(vote.voteCount)
			}))
		}
		if (msg.pollResult.pollType === 1) {
			pollResultSnapshotMessage.pollType = proto.Message.PollType.QUIZ
			m.pollResultSnapshotMessageV3 = pollResultSnapshotMessage
		} else {
			pollResultSnapshotMessage.pollType = proto.Message.PollType.POLL
			m.pollResultSnapshotMessage = pollResultSnapshotMessage
		}
	} else if (hasProp(msg, 'pollUpdate')) {
		if (!msg.pollUpdate.key) {
			throw new Boom('Message key is required', { statusCode: 400 })
		}
		if (!msg.pollUpdate.vote) {
			throw new Boom('Encrypted vote payload is required', { statusCode: 400 })
		}
		m.pollUpdateMessage = {
			metadata: msg.pollUpdate.metadata,
			pollCreationMessageKey: msg.pollUpdate.key,
			senderTimestampMs: Date.now(),
			vote: msg.pollUpdate.vote
		}
	} else if (hasProp(msg, 'paymentInviteServiceType')) {
		m.paymentInviteMessage = {
			expiryTimestamp: Date.now(),
			serviceType: msg.paymentInviteServiceType
		}
	} else if (hasProp(msg, 'orderText')) {
		if (!Buffer.isBuffer(msg.thumbnail)) {
			throw new Boom('Must provide thumbnail buffer in order message', { statusCode: 400 })
		}
		m.orderMessage = {
			itemCount: 1,
			messageVersion: 1,
			orderTitle: LIBRARY_NAME,
			status: proto.Message.OrderMessage.OrderStatus.INQUIRY,
			surface: proto.Message.OrderMessage.OrderSurface.CATALOG,
			token: generateMessageIDV2(),
			totalAmount1000: 1000,
			totalCurrencyCode: 'IDR',
			...msg,
			message: msg.orderText
		} as any
		delete (m.orderMessage as any).orderText
	} else if (hasProp(msg, 'album')) {
		if (!Array.isArray(msg.album)) {
			throw new Boom('Invalid album type. Expected an array.', { statusCode: 400 })
		}
		let videoCount = 0
		for (let i = 0; i < msg.album.length; i++) {
			if (msg.album[i].video) videoCount++
		}
		let imageCount = 0
		for (let i = 0; i < msg.album.length; i++) {
			if (msg.album[i].image) imageCount++
		}
		if (videoCount + imageCount < 2) {
			throw new Boom('Minimum provide 2 media to upload album message', { statusCode: 400 })
		}
		m.albumMessage = {
			expectedImageCount: imageCount,
			expectedVideoCount: videoCount
		}
	} else if (hasProp(msg, 'sharePhoneNumber')) {
		m.protocolMessage = {
			type: proto.Message.ProtocolMessage.Type.SHARE_PHONE_NUMBER
		}
	} else if (hasProp(msg, 'requestPhoneNumber')) {
		m.requestPhoneNumberMessage = {}
	} else if (hasProp(msg, 'limitSharing')) {
		m.protocolMessage = {
			type: proto.Message.ProtocolMessage.Type.LIMIT_SHARING,
			limitSharing: {
				sharingLimited: msg.limitSharing === true,
				trigger: 1,
				limitSharingSettingTimestamp: Date.now(),
				initiatedByMe: true
			}
		}
	} else {
		m = await prepareWAMessageMedia(msg as any, options)
	}

	if (hasProp(msg, 'buttons')) {
		const buttonsMessage: proto.Message.IButtonsMessage = {
			buttons: msg.buttons.map((button: any) => {
				const buttonText = button.text || button.buttonText
				if (hasOptProp(button, 'sections')) {
					return {
						nativeFlowInfo: {
							name: 'single_select',
							paramsJson: JSON.stringify({
								title: buttonText,
								sections: button.sections
							})
						},
						type: ButtonType.NATIVE_FLOW
					}
				} else if (hasOptProp(button, 'name')) {
					return {
						nativeFlowInfo: {
							name: button.name,
							paramsJson: button.paramsJson
						},
						type: ButtonType.NATIVE_FLOW
					}
				}
				return {
					buttonId: button.id || button.buttonId,
					buttonText: typeof buttonText === 'string' ? { displayText: buttonText } : buttonText,
					type: button.type || ButtonType.RESPONSE
				}
			})
		}
		if (hasOptProp(msg, 'text')) {
			buttonsMessage.contentText = msg.text
			buttonsMessage.headerType = ButtonHeaderType.EMPTY
		} else {
			if (hasOptProp(msg, 'caption')) {
				buttonsMessage.contentText = msg.caption
			}
			const type = Object.keys(m)[0]!.replace('Message', '').toUpperCase()
			buttonsMessage.headerType = ButtonHeaderType[type as keyof typeof ButtonHeaderType]
			Object.assign(buttonsMessage, m)
		}
		if (hasOptProp(msg, 'footer')) {
			buttonsMessage.footerText = msg.footer
		}
		m = { buttonsMessage }
	} else if (hasProp(msg, 'sections')) {
		const listMessage: proto.Message.IListMessage = {
			sections: msg.sections,
			buttonText: msg.buttonText,
			title: msg.title,
			footerText: msg.footer,
			description: msg.text,
			listType: ListType.SINGLE_SELECT
		}
		m = { listMessage }
	} else if (hasProp(msg, 'templateButtons')) {
		const hydratedTemplate: proto.Message.TemplateMessage.IHydratedFourRowTemplate = {
			hydratedButtons: msg.templateButtons.map((button: any, i: number) => {
				const buttonText = button.text || button.buttonText
				if (hasOptProp(button, 'id')) {
					return {
						index: i,
						quickReplyButton: {
							displayText: buttonText || '👉🏻 Click',
							id: button.id
						}
					}
				} else if (hasOptProp(button, 'url')) {
					return {
						index: i,
						urlButton: {
							displayText: buttonText || '🌐 Visit',
							url: button.url
						}
					}
				} else if (hasOptProp(button, 'call')) {
					return {
						index: i,
						callButton: {
							displayText: buttonText || '📞 Call',
							phoneNumber: button.call
						}
					}
				}
				button.index = button.index || i
				return button
			})
		}
		if (hasOptProp(msg, 'text')) {
			hydratedTemplate.hydratedContentText = msg.text
		} else {
			if (hasOptProp(msg, 'caption')) {
				hydratedTemplate.hydratedTitleText = msg.title
				hydratedTemplate.hydratedContentText = msg.caption
			}
			Object.assign(hydratedTemplate, m)
		}
		if (hasOptProp(msg, 'footer')) {
			hydratedTemplate.hydratedFooterText = msg.footer
		}
		hydratedTemplate.templateId = msg.id || 'template-' + Date.now()
		m = {
			templateMessage: {
				hydratedFourRowTemplate: hydratedTemplate,
				hydratedTemplate: hydratedTemplate
			}
		}
	} else if (hasProp(msg, 'nativeFlow')) {
		const interactiveMessage: proto.Message.IInteractiveMessage = {
			nativeFlowMessage: prepareNativeFlowButtons(msg)
		}
		if (hasOptProp(msg, 'bizJid')) {
			interactiveMessage.collectionMessage = {
				bizJid: msg.bizJid,
				id: msg.id,
				messageVersion: 1
			}
		} else if (hasOptProp(msg, 'shopSurface')) {
			interactiveMessage.shopStorefrontMessage = {
				surface: msg.shopSurface,
				id: msg.id,
				messageVersion: 1
			}
		}

		if (hasOptProp(msg, 'text')) {
			interactiveMessage.body = { text: msg.text }
		} else {
			const isValidHeader = hasValidInteractiveHeader(m)
			if (!isValidHeader) {
				if (hasOptProp(msg, 'caption')) {
					throw new Boom('Invalid media type for interactive message header', { statusCode: 400 })
				}
				throw new Boom('nativeFlow needs `text`, or a media (image/video/document/location/product) with an optional `caption`', { statusCode: 400 })
			}
			interactiveMessage.header = {
				title: msg.title || '',
				subtitle: msg.subtitle || '',
				hasMediaAttachment: true
			}
			Object.assign(interactiveMessage.header, m)
			interactiveMessage.body = { text: hasOptProp(msg, 'caption') ? msg.caption : '' }
			if (hasOptProp(msg, 'thumbnail') && !!msg.thumbnail) {
				(interactiveMessage as any).jpegThumbnail = msg.thumbnail
			}
		}

		if (hasOptProp(msg, 'audioFooter')) {
			const { audioMessage } = await prepareWAMessageMedia({ audio: msg.audioFooter }, options)
			interactiveMessage.footer = {
				audioMessage,
				hasMediaAttachment: true
			}
		} else if (hasOptProp(msg, 'footer')) {
			interactiveMessage.footer = { text: msg.footer }
		}
		if (hasProp(msg, 'widget')) {
			(interactiveMessage as any).bloksWidget = prepareBloksWidget(msg.widget)
		}
		m = { interactiveMessage }
	} else if (hasProp(msg, 'cards')) {
		const interactiveMessage: proto.Message.IInteractiveMessage = {
			carouselMessage: {
				cards: await Promise.all(msg.cards.map(async (card: any) => {
					let carouselHeader: any = {}
					if (hasProp(card, 'product')) {
						carouselHeader.productMessage = await prepareProductMessage(card, options)
					} else {
						try {
							carouselHeader = await prepareWAMessageMedia(card, options)
						} catch (err) {
							if (card.image || card.video) throw err
							carouselHeader = {}
						}
					}
					const isValidHeader = hasValidCarouselHeader(carouselHeader)
					if (!isValidHeader) {
						throw new Boom('Invalid media type for carousel card', { statusCode: 400 })
					}
					const carouselCard: proto.Message.IInteractiveMessage = {
						nativeFlowMessage: prepareNativeFlowButtons(card.nativeFlow ? card : { nativeFlow: [] })
					}
					carouselCard.header = {
						title: card.title || '',
						subtitle: card.subtitle || '',
						hasMediaAttachment: true
					}
					Object.assign(carouselCard.header, carouselHeader)
					if (hasOptProp(card, 'text')) {
						carouselCard.body = { text: card.text }
					} else {
						if (hasOptProp(card, 'caption')) {
							carouselCard.body = { text: card.caption }
						}
						if (hasOptProp(card, 'thumbnail') && !!card.thumbnail) {
							(carouselCard as any).jpegThumbnail = card.thumbnail
						}
					}
					if (hasOptProp(card, 'audioFooter')) {
						const { audioMessage } = await prepareWAMessageMedia({ audio: card.audioFooter }, options)
						carouselCard.footer = {
							audioMessage,
							hasMediaAttachment: true
						}
					} else if (hasOptProp(card, 'footer')) {
						carouselCard.footer = { text: card.footer }
					}
					return carouselCard
				})),
				carouselCardType: CarouselCardType.UNKNOWN,
				messageVersion: 1
			}
		}
		if (hasOptProp(msg, 'text')) {
			interactiveMessage.body = { text: msg.text }
		}
		if (hasOptProp(msg, 'footer')) {
			interactiveMessage.footer = { text: msg.footer }
		}
		m = { interactiveMessage }
	} else if (hasProp(msg, 'requestPaymentFrom')) {
		const requestPaymentMessage = {
			amount: {
				currencyCode: 'IDR',
				offset: 1000,
				value: 1000
			},
			amount1000: 1000,
			currencyCodeIso4217: 'IDR',
			expiryTimestamp: Date.now(),
			noteMessage: m,
			requestFrom: msg.requestPaymentFrom,
			...msg
		}
		delete (requestPaymentMessage as any).requestPaymentFrom
		if (hasProp(m, 'extendedTextMessage') || hasProp(m, 'stickerMessage')) {
			Object.assign(requestPaymentMessage.noteMessage, m)
		} else {
			throw new Boom('Invalid message type for request payment note message', { statusCode: 400 })
		}
		m = { requestPaymentMessage }
	} else if (hasProp(msg, 'invoiceNote')) {
		const attachment = m.imageMessage || m.documentMessage
		const type = Object.keys(m)[0]!.replace('Message', '').toUpperCase()
		const invoiceMessage: any = {
			attachmentType: proto.Message.InvoiceMessage.AttachmentType[type === 'DOCUMENT' ? 'PDF' : 'IMAGE'],
			note: msg.invoiceNote
		}
		if (attachment) {
			const { directPath, fileEncSha256, fileSha256, jpegThumbnail = undefined, mediaKey, mediaKeyTimestamp, mimetype } = attachment
			Object.assign(invoiceMessage, {
				attachmentDirectPath: directPath,
				attachmentFileEncSha256: fileEncSha256,
				attachmentFileSha256: fileSha256,
				attachmentJpegThumbnail: jpegThumbnail,
				attachmentMediaKey: mediaKey,
				attachmentMediaKeyTimestamp: mediaKeyTimestamp,
				attachmentMimetype: mimetype,
				token: generateMessageIDV2()
			})
		} else {
			throw new Boom('Invalid media type for invoice message', { statusCode: 400 })
		}
		m = { invoiceMessage }
	}

	if (hasOptProp(msg, 'externalAdReply') && !!msg.externalAdReply) {
		const messageType = Object.keys(m)[0]
		const key = m[messageType as keyof typeof m] as any
		const content = msg.externalAdReply
		if ('thumbnail' in content && !Buffer.isBuffer(content.thumbnail)) {
			throw new Boom('Thumbnail must in buffer type', { statusCode: 400 })
		}
		if (!content.url || typeof content.url !== 'string') {
			content.url = DONATE_URL
		}
		const externalAdReply = {
			...content,
			body: content.body,
			mediaType: content.mediaType || 1,
			mediaUrl: content.url,
			renderLargerThumbnail: content.largeThumbnail,
			sourceUrl: content.url,
			thumbnail: content.thumbnail,
			thumbnailUrl: content.url + '?update=' + Date.now(),
			title: content.title || LIBRARY_NAME
		}
		delete externalAdReply.subTitle
		delete externalAdReply.largeThumbnail
		delete externalAdReply.url
		if (key && 'contextInfo' in key && !!key.contextInfo) {
			key.contextInfo.externalAdReply = { ...key.contextInfo.externalAdReply, ...externalAdReply }
		} else if (key) {
			key.contextInfo = { externalAdReply }
		}
	}

	if (
		(hasOptProp(msg, 'mentions') && msg.mentions?.length) ||
		(hasOptProp(msg, 'mentionAll') && msg.mentionAll)
	) {
		const messageType = Object.keys(m)[0]
		const key = m[messageType as keyof typeof m] as any
		if (key && 'contextInfo' in key) {
			key.contextInfo = key.contextInfo || {}
			if (msg.mentions?.length) {
				key.contextInfo.mentionedJid = msg.mentions
			}
			if (msg.mentionAll) {
				key.contextInfo.nonJidMentions = 1
			}
		} else if (key) {
			key.contextInfo = {
				mentionedJid: msg.mentions,
				nonJidMentions: msg.mentionAll ? 1 : 0
			}
		}
	}

	if (hasOptProp(msg, 'contextInfo') && !!msg.contextInfo) {
		const messageType = Object.keys(m)[0]
		const key = m[messageType as keyof typeof m] as any
		if (key && 'contextInfo' in key && !!key.contextInfo) {
			key.contextInfo = { ...key.contextInfo, ...msg.contextInfo }
		} else if (key) {
			key.contextInfo = msg.contextInfo
		}
	}

	if (hasOptProp(msg, 'groupStatus') && !!msg.groupStatus) {
		const messageType = Object.keys(m)[0]
		const key = m[messageType as keyof typeof m] as any
		if (key && 'contextInfo' in key && !!key.contextInfo) {
			key.contextInfo.isGroupStatus = msg.groupStatus
		} else if (key) {
			key.contextInfo = {
				isGroupStatus: msg.groupStatus
			}
		}
		m = { groupStatusMessageV2: { message: m } }
		delete msg.groupStatus
	}

	if (hasOptProp(msg, 'spoiler') && !!msg.spoiler) {
		const messageType = Object.keys(m)[0]
		const key = m[messageType as keyof typeof m] as any
		if (key && 'contextInfo' in key && !!key.contextInfo) {
			key.contextInfo.isSpoiler = msg.spoiler
		} else if (key) {
			key.contextInfo = {
				isSpoiler: msg.spoiler
			}
		}
		m = { spoilerMessage: { message: m } }
		delete msg.spoiler
	} else if (hasOptProp(msg, 'interactiveAsTemplate') && !!msg.interactiveAsTemplate) {
		if (!m.interactiveMessage) {
			throw new Boom('Invalid message type for template', { statusCode: 400 })
		}
		m = {
			templateMessage: {
				interactiveMessageTemplate: m.interactiveMessage,
				templateId: msg.id || 'template-' + Date.now()
			}
		}
		delete msg.interactiveAsTemplate
	}

	if (hasOptProp(msg, 'ephemeral') && !!msg.ephemeral) {
		m = { ephemeralMessage: { message: m } }
		delete msg.ephemeral
	}

	if (hasOptProp(msg, 'isLottie') && !!msg.isLottie) {
		m = { lottieStickerMessage: { message: m } }
	} else if (hasOptProp(msg, 'viewOnce') && !!msg.viewOnce) {
		m = { viewOnceMessage: { message: m } }
	} else if (hasOptProp(msg, 'viewOnceV2') && !!msg.viewOnceV2) {
		m = { viewOnceMessageV2: { message: m } }
		delete msg.viewOnceV2
	} else if (hasOptProp(msg, 'viewOnceV2Extension') && !!msg.viewOnceV2Extension) {
		m = { viewOnceMessageV2Extension: { message: m } }
		delete msg.viewOnceV2Extension
	}

	if (hasOptProp(msg, 'edit')) {
		m = {
			protocolMessage: {
				key: msg.edit,
				editedMessage: m,
				timestampMs: Date.now(),
				type: WAProto.Message.ProtocolMessage.Type.MESSAGE_EDIT
			}
		}
	}

	if (shouldIncludeReportingToken(m)) {
		m.messageContextInfo = m.messageContextInfo || {}
		if (!m.messageContextInfo.messageSecret) {
			m.messageContextInfo.messageSecret = randomBytes(32)
		}
	}

	return WAProto.Message.create(m)
}

export const generateWAMessageFromContent = (
	jid: string,
	message: WAMessageContent,
	options: MessageGenerationOptionsFromContent
) => {
	if (!options.timestamp) {
		options.timestamp = new Date()
	}

	const innerMessage = normalizeMessageContent(message)
	const messageContextInfo = message.messageContextInfo
	const key = getContentType(innerMessage)!
	const timestamp = unixTimestampSeconds(options.timestamp)
	const isNewsletter = isJidNewsletter(jid)
	const { quoted, userJid } = options
	if (quoted && innerMessage) {
		const participant = quoted.key.fromMe
			? userJid
			: quoted.participant || quoted.key.participant || quoted.key.remoteJid

		let quotedMsg = normalizeMessageContent(quoted.message)
		if (quotedMsg) {
			const msgType = getContentType(quotedMsg)!
			quotedMsg = proto.Message.create({ [msgType]: (quotedMsg as any)[msgType] })
			const quotedContent = quotedMsg[msgType] as any
			if (typeof quotedContent === 'object' && quotedContent && 'contextInfo' in quotedContent) {
				delete quotedContent.contextInfo
			}

			const innerMsgKey = innerMessage[key] as any
			const contextInfo = (innerMsgKey && typeof innerMsgKey === 'object' && 'contextInfo' in innerMsgKey && innerMsgKey.contextInfo) || {}
			contextInfo.participant = jidNormalizedUser(participant || '')
			contextInfo.stanzaId = quoted.key.id
			contextInfo.quotedMessage = quotedMsg
			if (!isNewsletter && jid !== quoted.key.remoteJid) {
				contextInfo.remoteJid = quoted.key.remoteJid
			}

			if (contextInfo && innerMsgKey && typeof innerMsgKey === 'object') {
				innerMsgKey.contextInfo = contextInfo
			}
		}
	}

	if (
		innerMessage &&
		!!options?.ephemeralExpiration &&
		key !== 'protocolMessage' &&
		key !== 'ephemeralMessage' &&
		!isNewsletter
	) {
		const innerMsgKey = innerMessage[key] as any
		if (innerMsgKey && typeof innerMsgKey === 'object') {
			innerMsgKey.contextInfo = {
				...(innerMsgKey.contextInfo || {}),
				expiration: options.ephemeralExpiration || WA_DEFAULT_EPHEMERAL
			}
		}
	}

	if (messageContextInfo?.messageSecret && (isPnUser(jid) || isLidUser(jid))) {
		messageContextInfo.deviceListMetadata = {
			recipientKeyHash: randomBytes(10),
			recipientTimestamp: unixTimestampSeconds()
		}
		messageContextInfo.deviceListMetadataVersion = 2
	}

	const finalMessage = WAProto.Message.create(message)
	const messageJSON = {
		key: {
			remoteJid: jid,
			fromMe: true,
			id: options?.messageId || generateMessageIDV2()
		},
		message: finalMessage,
		messageTimestamp: timestamp,
		messageStubParameters: [],
		participant: isJidGroup(jid) || isJidStatusBroadcast(jid) ? userJid : undefined,
		status: WAMessageStatus.PENDING
	}

	return WAProto.WebMessageInfo.fromObject(messageJSON) as any
}

export const generateWAMessage = async (
	jid: string,
	content: AnyMessageContent,
	options: MessageGenerationOptions
): Promise<WAMessage> => {
	options.logger = options?.logger?.child({ msgId: options.messageId })
	if (jid) {
		options.jid = jid
	}

	return generateWAMessageFromContent(jid, await generateWAMessageContent(content, options), options) as any
}

export const getContentType = (content: WAMessageContent | undefined) => {
	if (content) {
		const keys = Object.keys(content)
		const key = keys.find(k => (k === 'conversation' || k.includes('Message')) && k !== 'senderKeyDistributionMessage')
		return key as keyof WAMessageContent | undefined
	}
}

export const normalizeMessageContent = (content: WAMessageContent | null | undefined): WAMessageContent | undefined => {
	if (!content) {
		return undefined
	}

	for (let i = 0; i < 5; i++) {
		const inner = getFutureProofMessage(content)
		if (!inner) {
			break
		}

		content = inner.message
	}

	return content || undefined

	function getFutureProofMessage(message: any) {
		return (
			message?.associatedChildMessage ||
			message?.botForwardedMessage ||
			message?.botInvokeMessage ||
			message?.botTaskMessage ||
			message?.documentWithCaptionMessage ||
			message?.editedMessage ||
			message?.ephemeralMessage ||
			message?.eventCoverImage ||
			message?.groupMentionedMessage ||
			message?.groupStatusMentionMessage ||
			message?.groupStatusMessage ||
			message?.groupStatusMessageV2 ||
			message?.limitSharingMessage ||
			message?.lottieStickerMessage ||
			message?.newsletterAdminProfileMessage ||
			message?.newsletterAdminProfileMessageV2 ||
			message?.newsletterAdminProfileStatusMessage ||
			message?.pollCreationMessageV4 ||
			message?.pollCreationOptionImageMessage ||
			message?.questionMessage ||
			message?.questionReplyMessage ||
			message?.spoilerMessage ||
			message?.statusAddYours ||
			message?.statusMentionMessage ||
			message?.viewOnceMessage ||
			message?.viewOnceMessageV2 ||
			message?.viewOnceMessageV2Extension
		)
	}
}

export const extractMessageContent = (content: WAMessageContent | null | undefined): WAMessageContent | undefined => {
	const extractFromTemplateMessage = (msg: any) => {
		if (msg.imageMessage) {
			return { imageMessage: msg.imageMessage }
		} else if (msg.documentMessage) {
			return { documentMessage: msg.documentMessage }
		} else if (msg.videoMessage) {
			return { videoMessage: msg.videoMessage }
		} else if (msg.locationMessage) {
			return { locationMessage: msg.locationMessage }
		} else {
			return {
				conversation: 'contentText' in msg ? msg.contentText : 'hydratedContentText' in msg ? msg.hydratedContentText : ''
			}
		}
	}

	content = normalizeMessageContent(content)
	if (content?.buttonsMessage) {
		return extractFromTemplateMessage(content.buttonsMessage)
	}

	if (content?.templateMessage?.hydratedFourRowTemplate) {
		return extractFromTemplateMessage(content?.templateMessage?.hydratedFourRowTemplate)
	}

	if (content?.templateMessage?.hydratedTemplate) {
		return extractFromTemplateMessage(content?.templateMessage?.hydratedTemplate)
	}

	if (content?.templateMessage?.fourRowTemplate) {
		return extractFromTemplateMessage(content?.templateMessage?.fourRowTemplate)
	}

	return content
}

export const getDevice = (id: string) =>
	/^3A.{18}$/.test(id)
		? 'ios'
		: /^3E.{20}$/.test(id)
			? 'web'
			: /^(.{21}|.{32})$/.test(id)
				? 'android'
				: /^(3F|.{18}$)/.test(id)
					? 'desktop'
					: 'unknown'

export const updateMessageWithReceipt = (msg: WAMessage, receipt: MessageUserReceipt) => {
	msg.userReceipt = msg.userReceipt || []
	const recp = msg.userReceipt.find(m => m.userJid === receipt.userJid)
	if (recp) {
		Object.assign(recp, receipt)
	} else {
		msg.userReceipt.push(receipt)
	}
}

export const updateMessageWithReaction = (msg: WAMessage, reaction: proto.IReaction) => {
	const authorID = getKeyAuthor(reaction.key!)
	const reactions = (msg.reactions || []).filter(r => getKeyAuthor(r.key!) !== authorID)
	reaction.text = reaction.text || ''
	reactions.push(reaction)
	msg.reactions = reactions
}

export const updateMessageWithPollUpdate = (msg: WAMessage, update: any) => {
	const authorID = getKeyAuthor(update.pollUpdateMessageKey || update.pollCreationMessageKey!)
	const pollUpdates = (msg.pollUpdates || []).filter(r => getKeyAuthor(r.pollUpdateMessageKey! || (r as any).pollCreationMessageKey!) !== authorID)
	if (update.vote?.selectedOptions?.length) {
		pollUpdates.push(update)
	}
	msg.pollUpdates = pollUpdates
}

export const updateMessageWithEventResponse = (msg: WAMessage, update: any) => {
	const authorID = getKeyAuthor(update.eventResponseMessageKey || update.eventCreationMessageKey!)
	const responses = (msg.eventResponses || []).filter(r => getKeyAuthor(r.eventResponseMessageKey! || (r as any).eventCreationMessageKey!) !== authorID)
	responses.push(update)
	msg.eventResponses = responses
}

export function getAggregateVotesInPollMessage({ message, pollUpdates }: WAMessage, meId?: string) {
	const opts =
		message?.pollCreationMessage?.options ||
		message?.pollCreationMessageV2?.options ||
		message?.pollCreationMessageV3?.options ||
		[]
	const voteHashMap = opts.reduce((acc, opt) => {
		const hash = sha256(Buffer.from(opt.optionName || '')).toString()
		acc[hash] = {
			name: opt.optionName || '',
			voters: [] as string[]
		}
		return acc
	}, {} as { [hash: string]: { name: string; voters: string[] } })

	for (const update of pollUpdates || []) {
		const { vote } = update
		if (!vote) {
			continue
		}

		for (const option of vote.selectedOptions || []) {
			const hash = option.toString()
			let data = voteHashMap[hash]
			if (!data) {
				voteHashMap[hash] = {
					name: 'Unknown',
					voters: []
				}
				data = voteHashMap[hash]
			}

			data!.voters.push(getKeyAuthor((update.pollUpdateMessageKey || (update as any).pollCreationMessageKey)!, meId))
		}
	}

	return Object.values(voteHashMap)
}

export function getAggregateResponsesInEventMessage({ eventResponses }: WAMessage, meId?: string) {
	const responseTypes = ['GOING', 'NOT_GOING', 'MAYBE']
	const responseMap = {} as { [type: string]: { response: string; responders: string[] } }
	for (const type of responseTypes) {
		responseMap[type] = {
			response: type,
			responders: []
		}
	}

	for (const update of eventResponses || []) {
		const responseType = (update as any).response || (update as any).eventResponse || update.eventResponseMessage?.response || 'UNKNOWN'
		if (responseType !== 'UNKNOWN' && responseMap[responseType as string]) {
			responseMap[responseType as string]!.responders.push(getKeyAuthor((update.eventResponseMessageKey || (update as any).eventCreationMessageKey)!, meId))
		}
	}

	return Object.values(responseMap)
}

export const aggregateMessageKeysNotFromMe = (keys: WAMessageKey[]) => {
	const keyMap: { [uqKey: string]: { jid: string; participant: string | undefined; messageIds: string[] } } = {}
	for (const { remoteJid, id, participant, fromMe } of keys) {
		if (!fromMe) {
			const uqKey = `${remoteJid}:${participant || ''}`
			if (!keyMap[uqKey]) {
				keyMap[uqKey] = {
					jid: remoteJid!,
					participant: participant || undefined,
					messageIds: []
				}
			}

			keyMap[uqKey].messageIds.push(id!)
		}
	}

	return Object.values(keyMap)
}

const REUPLOAD_REQUIRED_STATUS = [410, 404]

export const downloadMediaMessage = async <Type extends 'buffer' | 'stream'>(
	message: WAMessage,
	type: Type,
	options: MediaDownloadOptions,
	ctx?: {
		logger: ILogger
		reuploadRequest: (msg: WAMessage) => Promise<WAMessage>
	}
) => {
	const result = await downloadMsg().catch(async (error) => {
		if (
			ctx &&
			typeof error?.status === 'number' &&
			REUPLOAD_REQUIRED_STATUS.includes(error.status as number)
		) {
			ctx.logger.info({ key: message.key }, 'sending reupload media request...')
			message = await ctx.reuploadRequest(message)
			const result = await downloadMsg()
			return result
		}

		throw error
	})

	return result as Type extends 'buffer' ? Buffer : Transform

	async function downloadMsg() {
		const mContent = extractMessageContent(message.message)
		if (!mContent) {
			throw new Boom('No message present', { statusCode: 400, data: message })
		}

		const contentType = getContentType(mContent)
		let mediaType = contentType?.replace('Message', '') as MediaType
		const media = mContent[contentType!]

		if (!media || typeof media !== 'object' || (!('url' in media) && !('thumbnailDirectPath' in media))) {
			throw new Boom(`"${contentType}" message is not a media message`)
		}

		let download: DownloadableMessage
		if ('thumbnailDirectPath' in media && !('url' in media)) {
			download = {
				directPath: media.thumbnailDirectPath,
				mediaKey: media.mediaKey
			}
			mediaType = 'thumbnail-link'
		} else {
			download = media
		}

		const stream = await downloadContentFromMessage(download, mediaType, options)
		if (type === 'buffer') {
			const bufferArray: Buffer[] = []
			for await (const chunk of stream) {
				bufferArray.push(chunk)
			}

			return Buffer.concat(bufferArray)
		}

		return stream
	}
}

export const assertMediaContent = (content: proto.IMessage | null | undefined) => {
	content = extractMessageContent(content)
	const mediaContent =
		content?.documentMessage ||
		content?.imageMessage ||
		content?.videoMessage ||
		content?.audioMessage ||
		content?.stickerMessage ||
		content?.ptvMessage
	if (!mediaContent) {
		throw new Boom('given message is not a media message', { statusCode: 400, data: content })
	}

	return mediaContent
}

export const shouldIncludeBizBinaryNode = (message: proto.IMessage): boolean => {
	const normalized = normalizeMessageContent(message)
	if (!normalized) return false
	return !!(
		normalized.buttonsMessage ||
		normalized.listMessage ||
		normalized.templateMessage ||
		(normalized.interactiveMessage && (normalized.interactiveMessage.nativeFlowMessage || normalized.interactiveMessage.carouselMessage))
	)
}
