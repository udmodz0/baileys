import { getRandomValues, randomUUID } from 'crypto'
import { DONATE_URL } from '../Defaults/index.js'
import { LANGUAGE_KEYWORDS } from '../WABinary/constants'
import { CodeHighlightType, RichSubMessageType } from '../Types/RichType'
import { proto } from '../../WAProto/index.js'

export const LEXER_REGEX = /(\/\/.*|\/\*[\s\S]*?\*\/|#.*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`[\s\S]*?`)|(\b[a-zA-Z_]\w*\b)(?=\s*\()|(\b[a-zA-Z_]\w*\b)|(\b\d+(?:\.\d+)?\b)|(\s+|[^\w\s]+)/g

const NOOP = new Set<string>([])

export const tokenizeCode = (code: string, language: string = 'javascript') => {
	const keywords = LANGUAGE_KEYWORDS[language] || NOOP
	const blocks: { highlightType: CodeHighlightType; codeContent: string | undefined }[] = []
	LEXER_REGEX.lastIndex = 0
	let match: RegExpExecArray | null
	while ((match = LEXER_REGEX.exec(code)) !== null) {
		if (match[1]) {
			blocks.push({ highlightType: CodeHighlightType.COMMENT, codeContent: match[1] })
		} else if (match[2]) {
			blocks.push({ highlightType: CodeHighlightType.STRING, codeContent: match[2] })
		} else if (match[3]) {
			blocks.push({
				highlightType: keywords.has(match[3]) ? CodeHighlightType.KEYWORD : CodeHighlightType.METHOD,
				codeContent: match[3],
			})
		} else if (match[4]) {
			blocks.push({
				highlightType: keywords.has(match[4]) ? CodeHighlightType.KEYWORD : CodeHighlightType.DEFAULT,
				codeContent: match[4],
			})
		} else if (match[5]) {
			blocks.push({ highlightType: CodeHighlightType.NUMBER, codeContent: match[5] })
		} else {
			blocks.push({ highlightType: CodeHighlightType.DEFAULT, codeContent: match[6] })
		}
	}
	return blocks
}

export const toUnified = (submessages: any[]) => ({
	response_id: randomUUID(),
	sections: submessages.map((submessage) => {
		switch (submessage.messageType) {
			case RichSubMessageType.CODE:
				const codeMetadata = submessage.codeMetadata
				return {
					view_model: {
						primitive: {
							language: codeMetadata.codeLanguage,
							code_blocks: codeMetadata.codeBlocks.map((block: any) => ({
								content: block.codeContent,
								type: CodeHighlightType[block.highlightType]
							})),
							__typename: 'GenAICodeUXPrimitive'
						},
						__typename: 'GenAISingleLayoutViewModel'
					}
				}
			case RichSubMessageType.TABLE:
				const tableMetadata = submessage.tableMetadata
				return {
					view_model: {
						primitive: {
							title: tableMetadata.title,
							rows: tableMetadata.rows.map((row: any) => ({
								is_header: row.isHeading,
								cells: row.items,
								markdown_cells: row.items.map((item: any) => ({ text: item }))
							})),
							__typename: 'GenATableUXPrimitive'
						},
						__typename: 'GenAISingleLayoutViewModel'
					}
				}
			case RichSubMessageType.TEXT:
				return {
					view_model: {
						primitive: {
							text: submessage.messageText,
							inline_entities: submessage.inlineEntities || [],
							__typename: 'GenAIMarkdownTextUXPrimitive'
						},
						__typename: 'GenAISingleLayoutViewModel'
					}
				}
		}
		return submessage
	})
})

export const prepareRichResponseMessage = (content: any) => {
	const {
		code,
		contentText,
		footerText,
		headerText,
		language,
		links,
		noHeading,
		richResponse,
		table,
		title
	} = content
	// Support aiDisclaimer as an alias for disclaimerText; also pick up ai:true text-only messages
	const disclaimerText = content.disclaimerText || content.aiDisclaimer
	const richText = contentText || (content.ai && content.text ? content.text : undefined)
	let submessages: any[] = []

	if (Array.isArray(richResponse)) {
		submessages = richResponse.map((submessage) => {
			if (submessage.text) {
				return {
					messageType: RichSubMessageType.TEXT,
					messageText: submessage.text,
					inlineEntities: submessage.inlineEntities
				}
			} else if (submessage.code) {
				return {
					messageType: RichSubMessageType.CODE,
					codeMetadata: {
						codeLanguage: submessage.language,
						codeBlocks: submessage.code
					}
				}
			} else if (submessage.table) {
				return {
					messageType: RichSubMessageType.TABLE,
					tableMetadata: {
						title: submessage.title,
						rows: submessage.table
					}
				}
			}
			return submessage
		})
	} else {
		if (headerText) {
			submessages.push({
				messageType: RichSubMessageType.TEXT,
				messageText: headerText
			})
		}
		if (richText) {
			submessages.push({
				messageType: RichSubMessageType.TEXT,
				messageText: richText
			})
		}
		if (code) {
			const lang = language || 'javascript'
			submessages.push({
				messageType: RichSubMessageType.CODE,
				codeMetadata: {
					codeLanguage: lang,
					codeBlocks: tokenizeCode(code, lang)
				}
			})
		} else if (links) {
			links.forEach((linkField: any, index: number) => {
				const prefix = 'SS_' + index
				const url = linkField.url || DONATE_URL
				const sources = linkField.sources?.map((sourceField: any) => ({
					source_type: 'THIRD_PARTY',
					source_display_name: sourceField.displayName || 'Donate',
					source_subtitle: sourceField.subtitle || 'Saweria',
					source_url: sourceField.url || url
				}))
				submessages.push({
					messageType: RichSubMessageType.TEXT,
					messageText: linkField.text + ` {{${prefix}}}¹{{/${prefix}}} `,
					inlineEntities: [{
						key: prefix,
						metadata: {
							reference_id: index + 1,
							reference_url: url,
							reference_title: linkField.title || 'For Donation via Saweria',
							reference_display_name: linkField.displayName || 'Donation',
							sources: sources || [],
							__typename: 'GenAISearchCitationItem'
						}
					}]
				})
			})
		} else if (table) {
			submessages.push({
				messageType: RichSubMessageType.TABLE,
				tableMetadata: {
					title,
					rows: table.map((items: any, idx: number) => ({
						isHeading: !noHeading && idx === 0,
						items
					}))
				}
			})
		}
		if (footerText) {
			submessages.push({
				messageType: RichSubMessageType.TEXT,
				messageText: footerText
			})
		}
	}

	const unified = toUnified(submessages)
	const richResponseMessage = proto.AIRichResponseMessage.fromObject({
		submessages: submessages.map((sub: any) => ({
			messageType: sub.messageType,
			...(sub.messageText !== undefined ? { messageText: sub.messageText } : {}),
			...(sub.codeMetadata ? { codeMetadata: sub.codeMetadata } : {}),
			...(sub.tableMetadata ? {
				tableMetadata: {
					title: sub.tableMetadata.title,
					rows: sub.tableMetadata.rows
				}
			} : {})
		})),
		messageType: proto.AIRichResponseMessageType.AI_RICH_RESPONSE_TYPE_STANDARD,
		unifiedResponse: {
			data: Buffer.from(JSON.stringify(unified), 'utf-8')
		},
		contextInfo: {
			isForwarded: true,
			forwardingScore: 1,
			forwardedAiBotMessageInfo: { botJid: '867051314767696@bot' },
			forwardOrigin: 4
		}
	})

	const message = wrapToBotForwardedMessage(richResponseMessage)
	const botMetadata = message.messageContextInfo.botMetadata as proto.IBotMetadata

	if (disclaimerText) {
		botMetadata.messageDisclaimerText = disclaimerText
	}
	botMetadata.botResponseId = unified.response_id

	return message
}

export const botMetadataSignature = () => {
	const signature = new Uint8Array(64)
	getRandomValues(signature)
	return signature
}

export const botMetadataCertificate = (length = 685) => {
	const certificate = new Uint8Array(length)
	certificate[0] = 48
	certificate[1] = 130
	getRandomValues(certificate.subarray(2))
	return certificate
}

export const wrapToBotForwardedMessage = (richResponseMessage: any) => ({
	messageContextInfo: {
		botMetadata: {
			verificationMetadata: {
				proofs: [
					{
						certificateChain: [
							botMetadataCertificate(),
							botMetadataCertificate(892)
						],
						version: 1,
						useCase: 1,
						signature: botMetadataSignature()
					}
				]
			}
		}
	},
	botForwardedMessage: {
		message: {
			richResponseMessage
		}
	}
})

