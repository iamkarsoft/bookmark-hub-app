import { create } from 'zustand'
import { plural } from '../shared/logic.ts'
import type { Bookmark, MenuItem, Push, Rpc, Status, StoreData } from '../shared/types.ts'

declare global { interface Window { bh: { call(m: string, a: unknown[]): Promise<{ ok: true; value: any } | { ok: false; error: string }>; onPush(fn: (e: Push) => void): () => void } } }
export async function call<K extends keyof Rpc>(m: K, ...a: Parameters<Rpc[K]>): Promise<Awaited<ReturnType<Rpc[K]>>> {
  const r = await window.bh.call(m, a)
  if (!r.ok) throw new Error(r.error)
  return r.value
}

/** 'all', 'uncategorized' or a category id. */
export type View = string
export type Dialog = { t: 'bookmark'; id?: string } | { t: 'category'; id?: string }
interface State {
  ready: boolean
  data: StoreData | null
  status: Status | null
  view: View; query: string; catQuery: string; sortAsc: boolean
  dialog: Dialog | null
  toast: { text: string; n: number; bad?: boolean; undo?: () => void } | null
  ask: { title: string; body: string; confirm: string; done(ok: boolean): void } | null
  /** A bookmark that just arrived from Raycast or a link, shown briefly. */
  flash: string | null
}
export const useStore = create<State>(() => ({ ready: false, data: null, status: null, view: 'all', query: '', catQuery: '', sortAsc: true, dialog: null, toast: null, ask: null, flash: null }))
const { setState: set, getState: get } = useStore

let tn = 0
export const toast = (text: string, o: { bad?: boolean; undo?: () => void } = {}) => set({ toast: { text, n: ++tn, ...o } })
export const fail = (e: unknown) => toast(e instanceof Error ? e.message : String(e), { bad: true })
export const ask = (title: string, body: string, confirm: string) => new Promise<boolean>((res) => set({ ask: { title, body, confirm, done: (ok) => { set({ ask: null }); res(ok) } } }))
export const menu = (items: MenuItem[], e?: { clientX: number; clientY: number }) => call('menu', items, e ? { x: e.clientX, y: e.clientY } : undefined)

export const menuHandlers: Record<string, () => void> = {}
export function boot() {
  window.bh.onPush((e) => {
    if (e.t === 'data') set({ data: e.data })
    else if (e.t === 'status') set({ status: e.status })
    else if (e.t === 'toast') toast(e.text, { bad: e.bad })
    else if (e.t === 'added') { set({ view: 'all', query: '', flash: e.id }); setTimeout(() => { if (get().flash === e.id) set({ flash: null }) }, 2500) }
    else if (e.t === 'menu') menuHandlers[e.a]?.()
  })
  return call('load').then((r) => set({ data: r.data, status: r.status, ready: true }), fail)
}
export const go = (view: View) => set({ view })

// ── Actions shared by the sidebar, the list and the menus ─────────────
export const openBookmark = (b: Bookmark) => call('bookmark.open', b.url).catch(fail)
export async function deleteBookmark(b: Bookmark) {
  const index = get().data?.bookmarks.findIndex((x) => x.id === b.id) ?? 0
  try { await call('bookmark.delete', b.id); toast(`Deleted “${b.title}”`, { undo: () => call('bookmark.restore', b, index).catch(fail) }) } catch (e) { fail(e) }
}
export const copyLink = (b: Bookmark) => call('copy', b.url).then(() => toast('Link copied'), fail)
export async function syncNow() {
  const s = get().data?.sync
  try {
    if (s?.enabled) { await call('sync.now'); toast('Synced') }
    else if (await call('sync.enable')) toast('Syncing is on')
  } catch (e) { fail(e) }
}
export async function backupNow() {
  if (!get().data?.github.auth) { await call('settings.open'); return }
  try { toast(`Backed up to ${await call('gh.backup')}`) } catch (e) { fail(e) }
}
export const importFile = () => call('import').then((r) => { if (r) toast(r.addedBookmarks || r.addedCategories ? `Imported ${plural(r.addedBookmarks, 'bookmark')} and ${plural(r.addedCategories, 'category', 'categories')}` : 'Nothing new to import') }, fail)
export const exportFile = () => call('export').then((p) => { if (p) toast(`Saved ${p.split('/').pop()}`) }, fail)
export const importGlaze = () => call('glaze.import').then((r) => toast(`Imported ${plural(r.addedBookmarks, 'bookmark')} and ${plural(r.addedCategories, 'category', 'categories')} from Glaze${r.settings ? ', with your sync and GitHub settings' : ''}`), fail)
