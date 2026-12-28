// Accounts: which profile is an adult, a child or a guest, who is parent of which child, who is PC admin.
// The core decides and enforces (accounts.rs, familyx.rs); this only shows it. Private data of another adult is
// never loaded here: the core refuses it.
import { api, type AcctView } from './api'
import { app } from './state.svelte'

export const acct = $state({ admin: null as number | null, actor: null as number | null, list: [] as AcctView[] })

export async function loadAccounts() {
  try { const v = await api.accountsGet(); acct.admin = v.admin; acct.actor = v.actor; acct.list = v.list } catch {}
}

export const acctOf = (id: number | null | undefined) => acct.list.find(a => a.id === id)
export const roleOf = (id: number | null | undefined): 'adult' | 'child' | 'guest' => acctOf(id)?.role ?? 'adult'
export const isAdult = (id: number | null | undefined) => roleOf(id) === 'adult'
export const isChild = (id: number | null | undefined) => roleOf(id) === 'child'
/** The PC admin: Obsydyn settings, updates, extras. Until the roles are known (or with one adult) the person is admin. */
export const isAdmin = (id: number | null | undefined) => !acct.list.length || acct.admin === null || acct.admin === id
export const adults = () => app.profiles.filter(p => p.id !== null && isAdult(p.id))
export const children = () => app.profiles.filter(p => p.id !== null && isChild(p.id))
export const parentsOf = (id: number) => acctOf(id)?.parents ?? []
export const nameOf = (id: number) => app.profiles.find(p => p.id === id)?.name ?? ''
/** Is the signed-in profile allowed to manage this child (its parent, or the admin of a child without parents)? */
export const canManage = (child: number) => !!acctOf(child)?.mine
