export function parseCooldownMs(value: string | number): number
export function extractFastText(message: any): string
export class CommandBuilder {
	constructor(name: string, engine?: CommandEngine | null)
	[key: string]: any
}
export const command: (name: string, engine?: CommandEngine | null) => CommandBuilder
export function defineCommand(nameOrSpec: string | Record<string, any>, specOrFn?: any): any
export class CommandEngine {
	constructor(options?: Record<string, any>)
	attach(sock: any): this
	cmd(name: string, spec: any): this
	command(name: string): CommandBuilder
	commands(table: Record<string, any>, sharedMeta?: Record<string, any>): this
	cases(table: Record<string, any>, sharedMeta?: Record<string, any>): this
	match(pattern: RegExp | string, spec: any): this
	onCommand(fn: (ctx: any) => any): this
	registerType(name: string, adapter: any): this
	createType(name: string, adapter: any): any
	extendContext(ext: Record<string, any> | ((ctx: any) => any)): this
	setTheme(theme: any): this
	loadPlugins(dir: string, opts?: Record<string, any>): Promise<any>
	reloadPlugins(): Promise<any>
}
export const createCommandEngine: (options?: Record<string, any>) => CommandEngine
