// Stand-in: the few things of the website's state the call code reads. Device keys are not among them; a
// device's "pub" is its id here (Rust looks the real key up by that id).
export type Friend = { id: string; username: string; displayName: string; devices: { id: string; pub: string }[] }

export const app = $state({
  demo: false,
  user: null as { id: string; username: string; displayName: string } | null,
  deviceId: '',
  friends: [] as Friend[],
  calls: [] as { peer: string; at: number; missed: boolean }[],
})

export const myKey = () => ''
export const friendOf = (id: string) => app.friends.find(f => f.id === id)
export const nameOf = (id: string) => (id === app.user?.id ? app.user.displayName : friendOf(id)?.displayName) ?? ''

const handlers: ((m: any) => void)[] = []
export const onPush = (h: (m: any) => void) => { handlers.push(h) }
export const push = (m: unknown) => handlers.forEach(h => h(m))

let load: () => Promise<void> = async () => {}
export const onRefresh = (f: () => Promise<void>) => { load = f }
export const refreshFriends = () => load()
