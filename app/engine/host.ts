// The two things the preload gives this page: the commands (same shape as inside the app) and the messages.
type Host = { emit(name: string, data?: unknown): void; on(f: (name: string, data: any) => void): void }
export const host = (window as unknown as { host: Host }).host
export const invoke = <T = any>(cmd: string, args: unknown = {}, options?: unknown): Promise<T> =>
  (window as any).__TAURI_INTERNALS__.invoke(cmd, args, options)
