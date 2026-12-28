// Stand-in: the website talks to its server itself; here every call request goes through Rust, which adds the
// token and seals and opens the signals. Same names as the website's api.ts.
export class ApiError extends Error {
  constructor(public status: number, public code: string) { super(code) }
}

export async function api(method: string, path: string, body?: unknown, _signal?: AbortSignal, _keepalive?: boolean): Promise<any> {
  const { invoke } = await import('@tauri-apps/api/core')
  try {
    return await invoke('call_api', { method, path, body: body ?? null })
  } catch (e) {
    const [, status, code] = /^(\d{3}):(.*)$/.exec(String(e)) ?? [null, '0', String(e)]
    throw new ApiError(Number(status), code)
  }
}
