import type { Bookmark, Category } from './types.ts'

export const uid = () => crypto.randomUUID()

/** Adds https:// when no scheme was typed. */
export function normalizeUrl(raw: string): string {
  const t = raw.trim()
  if (!t) return t
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`
}
/** Throws when the text cannot be a link. */
export function checkUrl(raw: string): string {
  const url = normalizeUrl(raw)
  if (!url) throw new Error('Enter a link')
  try { new URL(url) } catch { throw new Error(`“${raw.trim()}” is not a link`) }
  return url
}
export function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url }
}
/** The fallback title when a page gives none. */
export const deriveTitle = hostOf

const norm = (n: string) => n.trim().replace(/\s+/g, ' ').toLowerCase()
const pluralOf = (one: string, many: string) => many === one + 's' || many === one + 'es' || (one.endsWith('y') && many === one.slice(0, -1) + 'ies')
/** Same name ignoring case and spacing, or a simple singular and plural pair ("roadmap" and "roadmaps"). */
export function isSameCategoryName(a: string, b: string): boolean {
  const x = norm(a), y = norm(b)
  return x === y || pluralOf(x, y) || pluralOf(y, x)
}
/** An exact match wins over a singular or plural one. */
export function findCategoryByName(cats: Category[], name: string): Category | undefined {
  const n = norm(name)
  return cats.find((c) => norm(c.name) === n) ?? cats.find((c) => isSameCategoryName(c.name, name))
}

const isRecord = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null
/** Reads a bookmark from any version of the data, including the single `categoryId` of early versions. */
export function cleanBookmark(raw: unknown): Bookmark | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.url !== 'string') return null
  const ids = Array.isArray(raw.categoryIds) ? raw.categoryIds.filter((c: unknown): c is string => typeof c === 'string') : typeof raw.categoryId === 'string' ? [raw.categoryId] : []
  const now = Date.now()
  return { id: raw.id, title: typeof raw.title === 'string' ? raw.title : '', url: raw.url, categoryIds: [...new Set(ids)], createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now, updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : now }
}
export function cleanCategory(raw: unknown): Category | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string' || !raw.name.trim()) return null
  return { id: raw.id, name: raw.name.trim(), createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now() }
}

/**
 * Adds what `input` has that `lib` lacks. Bookmarks match by URL and categories by name
 * (singular and plural count as the same). Returns new arrays; `lib` is not changed.
 */
export function mergeInto(lib: { bookmarks: Bookmark[]; categories: Category[] }, input: { bookmarks?: unknown; categories?: unknown }) {
  const categories = [...lib.categories], bookmarks = [...lib.bookmarks], idMap = new Map<string, string>(), now = Date.now()
  let addedCategories = 0, addedBookmarks = 0
  for (const raw of Array.isArray(input.categories) ? input.categories : []) {
    if (!isRecord(raw) || typeof raw.name !== 'string' || !raw.name.trim()) continue
    let local = findCategoryByName(categories, raw.name)
    if (!local) { local = { id: uid(), name: raw.name.trim(), createdAt: now }; categories.push(local); addedCategories++ }
    if (typeof raw.id === 'string') idMap.set(raw.id, local.id)
  }
  const urls = new Set(bookmarks.map((b) => b.url)), fresh: Bookmark[] = []
  for (const raw of Array.isArray(input.bookmarks) ? input.bookmarks : []) {
    if (!isRecord(raw) || typeof raw.url !== 'string') continue
    const url = normalizeUrl(raw.url)
    if (!url || urls.has(url)) continue
    urls.add(url)
    const ids = Array.isArray(raw.categoryIds) ? raw.categoryIds : typeof raw.categoryId === 'string' ? [raw.categoryId] : []
    const categoryIds = [...new Set(ids.map((c: unknown) => (typeof c === 'string' ? idMap.get(c) : undefined)).filter((c: string | undefined): c is string => !!c))]
    const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : deriveTitle(url)
    fresh.push({ id: uid(), title, url, categoryIds, createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now, updatedAt: now })
    addedBookmarks++
  }
  return { bookmarks: [...fresh, ...bookmarks], categories, addedBookmarks, addedCategories }
}

/** The file format shared with the Glaze version: export, import, the sync file and GitHub. */
export function snapshot(lib: { bookmarks: Bookmark[]; categories: Category[] }) {
  return JSON.stringify({ version: 1, exportedAt: Date.now(), bookmarks: lib.bookmarks, categories: lib.categories }, null, 2)
}

export function formatBytes(n: number) { return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB` }
export function formatDateTime(t: number) {
  const d = new Date(t)
  return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} at ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
}
/** "today 14:05", "yesterday 09:12" or "3 Nov 14:05", short enough for the sidebar. */
export function shortDateTime(t: number) {
  const d = new Date(t), now = new Date(), time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), diff = Math.round((day(now) - day(d)) / 86400000)
  return diff === 0 ? `today ${time}` : diff === 1 ? `yesterday ${time}` : `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) })} ${time}`
}
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** What Alfred, a terminal or any script can run to add a bookmark. */
export const QUICK_ADD = 'open "bookmarkhub://add?url=https://example.com&title=Example&category=Reading"'
