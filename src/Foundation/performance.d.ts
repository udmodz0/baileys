export const PERFORMANCE_MODE_DEFAULTS: Record<string, any>
export function getPerformanceModeDefaults(mode?: string): Record<string, any>
export function applyPerformanceMode(config: Record<string, any>, rawConfig?: Record<string, any> | null): Record<string, any>
export class MessageDeduplicator {
	constructor(options?: Record<string, any>)
	has(key: string): boolean
	add(key: string): void
}
export class RequestCoalescer {
	run<T>(key: string, fn: () => Promise<T>): Promise<T>
}
export function isLogEnabled(logger: any, level: string): boolean
export function lazyLog(logger: any, level: string, fn: () => any): void
export function runBackground(fn: () => Promise<any>, onError?: (err: unknown) => void): void
export function safeAsync<T extends (...args: any[]) => Promise<any>>(fn: T, onError?: (err: unknown) => void): T
export function createConcurrencyLimit(limit?: number): <T>(fn: () => Promise<T>) => Promise<T>
export function memoizeAsync<T extends (...args: any[]) => Promise<any>>(fn: T, options?: { ttlMs?: number; max?: number }): T
