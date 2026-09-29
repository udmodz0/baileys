import { AIRich } from '../../Utils/MessageBuilder'

describe('AIRich HTML payload builder', () => {
	it('should add an HTML section that serializes into a GenAIaeacdsnwHtmlPrimitive payload', async () => {
		const rich = new AIRich({} as any)
			.setTitle('HTML test')
			.addHtml('<h1>Hello from Baileys</h1>', {
				id: 'html-node',
				trustedSources: ['udmodz.dev']
			})

		const built = await rich.build('1234567890@s.whatsapp.net', { includesSubmessages: false })
		const unifiedResponse = built.message?.botForwardedMessage?.message?.richResponseMessage?.unifiedResponse?.data
		expect(unifiedResponse).toBeTruthy()

		const parsed = JSON.parse(Buffer.from(unifiedResponse, 'base64').toString('utf8'))
		const htmlSection = parsed.sections.find((section: any) =>
			section?.view_model?.primitive?.__typename === 'GenAIaeacdsnwHtmlPrimitive'
		)

		expect(htmlSection).toBeTruthy()
		expect(htmlSection.view_model.primitive.payload).toBe('<h1>Hello from Baileys</h1>')
		expect(htmlSection.view_model.primitive.trusted_sources).toEqual(['udmodz.dev'])
	})
})
