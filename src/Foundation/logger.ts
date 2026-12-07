const LEVELS: Record<string, number> = {
	trace: 10,
	debug: 20,
	info: 30,
	warn: 40,
	error: 50,
	fatal: 60,
	silent: 100
}

function isEnabled(state: { level: string }, targetLevel: number): boolean {
	return targetLevel >= (LEVELS[state.level] ?? LEVELS.info!)
}

function serializeError(err: unknown) {
	if (!(err instanceof Error)) return err
	return { ...err, type: err.name, message: err.message, stack: err.stack }
}

export function createLogger(bindings: Record<string, any> = {}, level = 'info') {
	const state = { level }

	function write(levelName: string, args: any[]) {
		if ((LEVELS[levelName] ?? 30) < (LEVELS[state.level] ?? 30)) return

		let obj: Record<string, any> = {}
		let msg = ''
		if (args.length && typeof args[0] === 'object' && args[0] !== null) {
			obj = args[0]
			msg = args[1] ?? ''
		} else {
			msg = args[0] ?? ''
		}
		if (obj.err) obj = { ...obj, err: serializeError(obj.err) }

		const line = {
			level: LEVELS[levelName],
			time: Date.now(),
			...bindings,
			...obj,
			msg
		}

		const out = levelName === 'error' || levelName === 'fatal' ? process.stderr : process.stdout
		out.write(JSON.stringify(line) + '\n')
	}

	const logger: any = {
		get level() {
			return state.level
		},
		set level(v: string) {
			state.level = v
		},
		isLevelEnabled(levelName: string) {
			return isEnabled(state, LEVELS[levelName] ?? LEVELS.info!)
		},
		trace: (...a: any[]) => {
			if (isEnabled(state, 10)) write('trace', a)
		},
		debug: (...a: any[]) => {
			if (isEnabled(state, 20)) write('debug', a)
		},
		info: (...a: any[]) => {
			if (isEnabled(state, 30)) write('info', a)
		},
		warn: (...a: any[]) => {
			if (isEnabled(state, 40)) write('warn', a)
		},
		error: (...a: any[]) => {
			if (isEnabled(state, 50)) write('error', a)
		},
		fatal: (...a: any[]) => {
			if (isEnabled(state, 60)) write('fatal', a)
		},
		child(childBindings: Record<string, any> = {}) {
			return createLogger({ ...bindings, ...childBindings }, state.level)
		}
	}

	return logger
}

export default createLogger
