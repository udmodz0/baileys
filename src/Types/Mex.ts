export enum XWAPaths {
	xwa2_newsletter_create = 'xwa2_newsletter_create',
	xwa2_newsletter_subscribers = 'xwa2_newsletter_subscribers',
	xwa2_newsletter_followers = 'xwa2_newsletter_followers',
	xwa2_newsletter_admin_insights = 'xwa2_newsletter_admin_insights',
	xwa2_newsletter_view = 'xwa2_newsletter_view',
	xwa2_newsletter_metadata = 'xwa2_newsletter',
	xwa2_newsletter_admin_count = 'xwa2_newsletter_admin',
	xwa2_newsletter_mute_v2 = 'xwa2_newsletter_mute_v2',
	xwa2_newsletter_unmute_v2 = 'xwa2_newsletter_unmute_v2',
	xwa2_newsletter_follow = 'xwa2_newsletter_follow',
	xwa2_newsletter_unfollow = 'xwa2_newsletter_unfollow',
	xwa2_newsletter_join_v2 = 'xwa2_newsletter_join_v2',
	xwa2_newsletter_leave_v2 = 'xwa2_newsletter_leave_v2',
	xwa2_newsletter_change_owner = 'xwa2_newsletter_change_owner',
	xwa2_newsletter_demote = 'xwa2_newsletter_demote',
	xwa2_newsletter_delete_v2 = 'xwa2_newsletter_delete_v2',
	xwa2_newsletter_subscribed = 'xwa2_newsletter_subscribed',
	xwa2_newsletter_promote = 'xwa2_newsletter_promote',
	xwa2_newsletter_admin_invite_create = 'xwa2_newsletter_admin_invite_create',
	xwa2_newsletter_admin_invite_revoke = 'xwa2_newsletter_admin_invite_revoke',
	xwa2_newsletter_admin_invite_accept = 'xwa2_newsletter_admin_invite_accept',
	xwa2_newsletter_pin_messages = 'xwa2_newsletter_pin_messages',
	xwa2_newsletter_unpin_messages = 'xwa2_newsletter_unpin_messages',
	xwa2_newsletters_reaction_sender_list = 'xwa2_newsletters_reaction_sender_list',
	xwa2_newsletters_directory_list = 'xwa2_newsletters_directory_list',
	xwa2_newsletters_directory_search = 'xwa2_newsletters_directory_search',
	xwa2_newsletters_directory_category_preview = 'xwa2_newsletters_directory_category_preview',
	xwa2_newsletters_recommended = 'xwa2_newsletters_recommended',
	xwa2_newsletters_similar = 'xwa2_newsletters_similar',
	xwa2_channels_reports = 'xwa2_channels_reports',
	xwa2_create_channel_report_appeal_v2 = 'xwa2_create_channel_report_appeal_v2',
	xwa2_fetch_account_reachout_timelock = 'xwa2_fetch_account_reachout_timelock',
	xwa2_message_capping_info = 'xwa2_message_capping_info'
}

export enum QueryIds {
	CREATE = '8823471724422422',
	UPDATE_METADATA = '24250201037901610',
	METADATA = '6563316087068696',
	PENDING_ADMIN_INVITES = '9783111038412085',
	FOLLOWERS = '27472091235714801',
	INSIGHTS = '9853618868050977',
	ADMIN_INFO = '26278439461859188',
	SUBSCRIBERS = '9783111038412085',
	SUBSCRIBED = '6388546374527196',
	FOLLOW = '24404358912487870',
	UNFOLLOW = '9767147403369991',
	MUTE = '29766401636284406',
	UNMUTE = '9864994326891137',
	ADMIN_COUNT = '7130823597031706',
	CHANGE_OWNER = '7341777602580933',
	DEMOTE = '6551828931592903',
	DELETE = '30062808666639665',
	PROMOTE = '9801384413216421',
	CREATE_ADMIN_INVITE = '9387141988078609',
	REVOKE_ADMIN_INVITE = '9656078347839416',
	ACCEPT_ADMIN_INVITE = '9580828702035549',
	CHANNEL_REPORTS = '35936238352686172',
	CREATE_REPORT_APPEAL = '27103316329328467',
	UPDATE_USER_SETTING = '31938993655691868',
	RECOMMENDED = '25806748772361516',
	SIMILAR = '26217043484590756',
	DIRECTORY_LIST = '26125047313831973',
	DIRECTORY_SEARCH = '26301059626252132',
	DIRECTORY_CATEGORIES = '35266481849605779',
	PIN_MESSAGES = 'PIN_MESSAGES',
	UNPIN_MESSAGES = 'UNPIN_MESSAGES',
	REACTION_SENDER_LIST = 'REACTION_SENDER_LIST',
	REACHOUT_TIMELOCK = '23983697327930364',
	MESSAGE_CAPPING_INFO = '24503548349331633'
}
export type NewsletterUpdate = {
	name?: string
	description?: string
	picture?: string
}
export interface NewsletterCreateResponse {
	id: string
	state: { type: string }
	thread_metadata: {
		creation_time: string
		description: { id: string; text: string; update_time: string }
		handle: string | null
		invite: string
		name: { id: string; text: string; update_time: string }
		picture: { direct_path: string; id: string; type: string }
		preview: { direct_path: string; id: string; type: string }
		subscribers_count: string
		verification: 'VERIFIED' | 'UNVERIFIED'
	}
	viewer_metadata: {
		mute: 'ON' | 'OFF'
		role: NewsletterViewRole
	}
}
export interface NewsletterCreateResponse {
	id: string
	state: { type: string }
	thread_metadata: {
		creation_time: string
		description: { id: string; text: string; update_time: string }
		handle: string | null
		invite: string
		name: { id: string; text: string; update_time: string }
		picture: { direct_path: string; id: string; type: string }
		preview: { direct_path: string; id: string; type: string }
		subscribers_count: string
		verification: 'VERIFIED' | 'UNVERIFIED'
	}
	viewer_metadata: {
		mute: 'ON' | 'OFF'
		role: NewsletterViewRole
	}
}
export type NewsletterViewRole = 'ADMIN' | 'GUEST' | 'OWNER' | 'SUBSCRIBER'
export interface NewsletterMetadata {
	id: string
	owner?: string
	name: string
	description?: string
	invite?: string
	creation_time?: number
	subscribers?: number
	picture?: {
		url?: string
		directPath?: string
		mediaKey?: string
		id?: string
	}
	verification?: 'VERIFIED' | 'UNVERIFIED'
	reaction_codes?: {
		code: string
		count: number
	}[]
	mute_state?: 'ON' | 'OFF'
	thread_metadata?: {
		creation_time?: number
		name?: string
		description?: string
	}
}
