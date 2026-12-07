const STATUS_TEXT: Record<number, string> = {
	400: 'Bad Request',
	401: 'Unauthorized',
	403: 'Forbidden',
	404: 'Not Found',
	408: 'Request Time-out',
	409: 'Conflict',
	411: 'Length Required',
	428: 'Precondition Required',
	440: 'Login Timeout',
	500: 'Internal Server Error',
	501: 'Not Implemented',
	503: 'Service Unavailable',
	515: 'Stream Error Code'
}

export interface BoomOptions<Data = any> {
	statusCode?: number
	data?: Data
}

export class Boom<Data = any> extends Error {
	isBoom: boolean
	isServer: boolean
	data: Data
	output: {
		statusCode: number
		payload: {
			statusCode: number
			error: string
			message: string
		}
		headers: Record<string, string>
	}

	constructor(message?: string | Error, options: BoomOptions<Data> = {}) {
		const msg = message instanceof Error ? message.message : message
		const statusCode = options.statusCode || 500
		super(msg || STATUS_TEXT[statusCode] || 'Internal Server Error')
		this.name = 'Boom'
		Error.captureStackTrace?.(this, Boom)

		this.isBoom = true
		this.isServer = statusCode >= 500
		this.data = (options.data ?? null) as Data
		this.output = {
			statusCode,
			payload: {
				statusCode,
				error: STATUS_TEXT[statusCode] || 'Error',
				message: this.message
			},
			headers: {}
		}
	}
}

export const isBoom = (err: unknown): err is Boom => err instanceof Error && !!(err as Boom).isBoom
