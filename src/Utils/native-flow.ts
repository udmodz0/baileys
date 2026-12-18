import { randomUUID } from 'crypto'

export const NATIVE_FLOW_NAMES = Object.freeze([
	'booking_confirmation',
	'order_details',
	'order_status',
	'payment_status',
	'payment_method',
	'payment_reminder',
	'message_with_link',
	'message_with_link_status',
	'quick_reply',
	'cta_call',
	'cta_url',
	'cta_catalog',
	'catalog_message',
	'payment_info',
	'cta_copy',
	'mixed',
	'galaxy_message',
	'cta_app',
	'call_permission_request',
	'payment_request',
	'api_signup',
	'inapp_signup',
	'form_message',
	'menu_options',
	'a2ui_reply_action',
	'address_message',
	'mpm',
	'single_select',
	'flow',
	'cta_open_webview',
	'cta_reminder',
	'cta_cancel_reminder',
	'send_location',
	'review_and_pay',
	'review_order',
	'transaction_details'
] as const)

const BUTTON_NAME_TO_FLOW: Record<string, string> = Object.freeze({
	review_and_pay: 'order_details',
	payment_info: 'payment_info',
	review_order: 'order_status',
	order_status: 'order_status',
	payment_status: 'payment_status',
	payment_method: 'payment_method',
	open_webview: 'message_with_link',
	cta_open_webview: 'message_with_link',
	message_with_link_status: 'message_with_link_status',
	cta_url: 'cta_url',
	cta_call: 'cta_call',
	quick_reply: 'quick_reply',
	catalog_message: 'catalog_message',
	catalog: 'catalog_message',
	cta_catalog: 'cta_catalog',
	cta_copy: 'cta_copy',
	galaxy_message: 'galaxy_message',
	flow: 'galaxy_message',
	payment_reminder: 'payment_reminder',
	booking_confirmation: 'booking_confirmation',
	call_permission_request: 'call_permission_request',
	payment_request: 'payment_request',
	api_signup: 'api_signup',
	inapp_signup: 'inapp_signup',
	cta_app: 'cta_app',
	form_message: 'form_message',
	address_message: 'address_message',
	address: 'address_message',
	mpm: 'mpm',
	single_select: 'menu_options',
	send_location: 'send_location',
	cta_reminder: 'cta_reminder',
	cta_cancel_reminder: 'cta_cancel_reminder',
	order_details: 'order_details',
	transaction_details: 'transaction_details',
	a2ui_reply_action: 'a2ui_reply_action'
})

export const WEB_SUPPORTED_INTERACTIVE_FLOWS = Object.freeze([
	'quick_reply',
	'cta_call',
	'cta_url',
	'cta_catalog',
	'catalog_message',
	'cta_copy',
	'galaxy_message',
	'order_status',
	'payment_reminder',
	'booking_confirmation',
	'payment_request',
	'api_signup',
	'inapp_signup',
	'cta_app',
	'form_message',
	'menu_options'
] as const)

export const NATIVE_FLOW_BUTTON_LIMIT = Object.freeze({
	quickReply: 10,
	other: 3
})

export const getNativeFlowNameByButtonName = (name: string) => BUTTON_NAME_TO_FLOW[name]

export const isWebSupportedButtonName = (name: string) => {
	const flow = getNativeFlowNameByButtonName(name)
	return flow !== undefined && (WEB_SUPPORTED_INTERACTIVE_FLOWS as readonly string[]).includes(flow)
}

export const checkNativeFlowButtons = (buttons: Array<string | { name?: string }>) => {
	const list = (Array.isArray(buttons) ? buttons : []).map(button =>
		typeof button === 'string' ? { name: button } : button
	)
	const problems: string[] = []

	if (!list.length) {
		return { ok: true, limit: NATIVE_FLOW_BUTTON_LIMIT.other, problems, unsupported: [] as string[] }
	}

	const firstIsQuickReply = list[0]?.name === 'quick_reply'
	const limit = firstIsQuickReply ? NATIVE_FLOW_BUTTON_LIMIT.quickReply : NATIVE_FLOW_BUTTON_LIMIT.other

	if (list.length > limit) {
		problems.push(
			`WhatsApp Web renders at most ${limit} buttons when the first one is ${firstIsQuickReply ? 'quick_reply' : 'not quick_reply'}, got ${list.length}`
		)
	}

	const unsupported = [...new Set(list.map(button => button?.name).filter((n): n is string => !!n && !isWebSupportedButtonName(n)))]
	for (const name of unsupported) {
		problems.push(`"${name}" is not a native flow WhatsApp Web or iOS can render, only Android shows it`)
	}

	const mixesKinds = list.slice(1).some(button => (button?.name === 'quick_reply') !== firstIsQuickReply)
	if (mixesKinds) {
		problems.push('quick_reply buttons cannot be mixed with other button types in one message')
	}

	return { ok: problems.length === 0, limit, problems, unsupported }
}

export const makeWhatsAppFlowButton = (flow: Record<string, any> = {}) => ({
	name: flow.nativeFlowName || 'galaxy_message',
	buttonParamsJson: JSON.stringify({
		name: flow.nativeFlowName || 'galaxy_message',
		flow_message_version: String(flow.flowMessageVersion ?? '3'),
		flow_token: String(flow.flowToken ?? randomUUID()),
		flow_id: String(flow.flowId ?? flow.flow_id ?? ''),
		flow_cta: String(flow.cta ?? 'Open'),
		flow_action: flow.action ?? 'navigate',
		...(flow.actionPayload ? { flow_action_payload: flow.actionPayload } : {}),
		...(flow.metadata ? { flow_metadata: flow.metadata } : {})
	})
})

export const resolveNativeFlowButtons = (rawButtons: any) => {
	const buttons = Array.isArray(rawButtons) ? rawButtons : [rawButtons]
	return buttons.filter(Boolean).map(button => {
		if (button.name && button.buttonParamsJson !== undefined) {
			return button
		}
		const text = button.text ?? button.buttonText ?? button.display_text ?? ''
		const icon = button.icon?.toUpperCase()
		const withIcon = (obj: Record<string, any>) => (icon ? { ...obj, icon } : obj)

		if (button.sections) {
			return {
				name: 'single_select',
				buttonParamsJson: JSON.stringify(withIcon({ title: text || '📋 Select', sections: button.sections }))
			}
		}
		if (button.url && button.useWebview) {
			return {
				name: 'cta_open_webview',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || '🌐 Open', url: button.url }))
			}
		}
		if (button.url) {
			return {
				name: 'cta_url',
				buttonParamsJson: JSON.stringify(
					withIcon({
						display_text: text || '🌐 Visit',
						url: button.url,
						merchant_url: button.merchantUrl ?? button.url
					})
				)
			}
		}
		if (button.call) {
			return {
				name: 'cta_call',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || '📞 Call', phone_number: button.call }))
			}
		}
		if (button.copy) {
			return {
				name: 'cta_copy',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || '📋 Copy', copy_code: button.copy }))
			}
		}
		if (button.flow_id ?? button.flowId) {
			return {
				name: 'flow',
				buttonParamsJson: JSON.stringify(
					withIcon({
						display_text: text || 'Open Flow',
						flow_id: button.flow_id ?? button.flowId,
						flow_token: button.flow_token ?? button.flowToken ?? randomUUID(),
						...(button.flowAction ? { flow_action: button.flowAction } : {}),
						...(button.flowActionPayload ? { flow_action_payload: button.flowActionPayload } : {})
					})
				)
			}
		}
		if (button.flow && typeof button.flow === 'object') {
			return makeWhatsAppFlowButton(button.flow)
		}
		if (button.remind) {
			return {
				name: 'cta_reminder',
				buttonParamsJson: JSON.stringify(
					withIcon({ display_text: text || 'Remind', ...(typeof button.remind === 'object' ? button.remind : {}) })
				)
			}
		}
		if (button.cancelReminder) {
			return {
				name: 'cta_cancel_reminder',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Cancel Reminder' }))
			}
		}
		if (button.location) {
			return {
				name: 'send_location',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Send Location' }))
			}
		}
		if (button.address) {
			return {
				name: 'address_message',
				buttonParamsJson: JSON.stringify(
					withIcon({ display_text: text || 'Provide Address', ...(typeof button.address === 'object' ? button.address : {}) })
				)
			}
		}
		if (button.catalog) {
			return {
				name: 'catalog_message',
				buttonParamsJson: JSON.stringify(
					withIcon({ display_text: text || 'View Catalog', ...(typeof button.catalog === 'object' ? button.catalog : {}) })
				)
			}
		}
		if (button.ctaCatalog) {
			return {
				name: 'cta_catalog',
				buttonParamsJson: JSON.stringify(
					withIcon({ display_text: text || 'Open Catalog', ...(typeof button.ctaCatalog === 'object' ? button.ctaCatalog : {}) })
				)
			}
		}
		if (button.reviewAndPay) {
			return {
				name: 'review_and_pay',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Review & Pay', ...button.reviewAndPay }))
			}
		}
		if (button.reviewOrder) {
			return {
				name: 'review_order',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Review Order', ...button.reviewOrder }))
			}
		}
		if (button.orderDetails) {
			return {
				name: 'order_details',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Order Details', ...button.orderDetails }))
			}
		}
		if (button.paymentInfo) {
			return {
				name: 'payment_info',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Payment Info', ...button.paymentInfo }))
			}
		}
		if (button.paymentStatus) {
			return {
				name: 'payment_status',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Payment Status', ...button.paymentStatus }))
			}
		}
		if (button.paymentMethod) {
			return {
				name: 'payment_method',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Payment Method', ...button.paymentMethod }))
			}
		}
		if (button.paymentReminder) {
			return {
				name: 'payment_reminder',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Payment Reminder', ...button.paymentReminder }))
			}
		}
		if (button.paymentRequest) {
			return {
				name: 'payment_request',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Request Payment', ...button.paymentRequest }))
			}
		}
		if (button.transactionDetails) {
			return {
				name: 'transaction_details',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Transaction Details', ...button.transactionDetails }))
			}
		}
		if (button.app) {
			return {
				name: 'cta_app',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Open App', ...button.app }))
			}
		}
		if (button.form) {
			return {
				name: 'form_message',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Open Form', ...button.form }))
			}
		}
		if (button.mpm) {
			return {
				name: 'mpm',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Products', ...button.mpm }))
			}
		}
		if (button.bookingConfirmation) {
			return {
				name: 'booking_confirmation',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Confirm Booking', ...button.bookingConfirmation }))
			}
		}
		if (button.callPermissionRequest) {
			return {
				name: 'call_permission_request',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Allow Calls', ...button.callPermissionRequest }))
			}
		}
		if (button.apiSignup) {
			return {
				name: 'api_signup',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Sign Up', ...button.apiSignup }))
			}
		}
		if (button.inappSignup) {
			return {
				name: 'inapp_signup',
				buttonParamsJson: JSON.stringify(withIcon({ display_text: text || 'Sign Up', ...button.inappSignup }))
			}
		}
		return {
			name: 'quick_reply',
			buttonParamsJson: JSON.stringify(
				withIcon({
					display_text: text || '👉🏻 Click',
					id: button.id ?? text ?? 'btn'
				})
			)
		}
	})
}
