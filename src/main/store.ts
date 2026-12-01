import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { checkUrl, cleanBookmark, cleanCategory, deriveTitle, findCategoryByName, isSameCategoryName, mergeInto, snapshot, uid } from '../shared/logic.ts'
import type { Bookmark, BookmarkInput, Category, StoreData } from '../shared/types.ts'

export const FILE = 'bookmark-hub.json'
const KEEP_BACKUPS = 14

export function defaults(): StoreData {
  return {
    bookmarks: [], categories: [], theme: 'system',
    sync: { enabled: false, filePath: null, lastSyncedAt: null, lastSyncedSize: null, autoSyncMinutes: 0, error: null },
    github: { auth: null, login: null, owner: null, repo: 'bookmark-hub-backup', lastBackupAt: null, lastBackupUrl: null },
  }
}

/** Writes through a temporary file, so a crash mid-write never leaves half a file. */
export function writeAtomic(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, text, 'utf8')
  renameSync(tmp, path)
}

/** Reads data from this app's file or the Glaze version's, which has the same shape. */
export function parseData(text: string): StoreData {
  const raw = JSON.parse(text), d = defaults()
  if (typeof raw !== 'object' || !raw) throw new Error('That file has no bookmarks in it')
  const bookmarks = (Array.isArray(raw.bookmarks) ? raw.bookmarks : []).map(cleanBookmark).filter((b: Bookmark | null): b is Bookmark => !!b)
  const categories = (Array.isArray(raw.categories) ? raw.categories : []).map(cleanCategory).filter((c: Category | null): c is Category => !!c)
  const known = new Set<string>(categories.map((c: Category) => c.id))
  for (const b of bookmarks) b.categoryIds = b.categoryIds.filter((id: string) => known.has(id))
  const s = raw.sync ?? {}, g = raw.github ?? {}
  return {
    bookmarks, categories, theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : 'system',
    sync: { ...d.sync, enabled: !!s.enabled && typeof s.filePath === 'string', filePath: typeof s.filePath === 'string' ? s.filePath : null, lastSyncedAt: num(s.lastSyncedAt), lastSyncedSize: num(s.lastSyncedSize), autoSyncMinutes: [5, 15, 30, 60].includes(s.autoSyncMinutes) ? s.autoSyncMinutes : 0 },
    github: { ...d.github, auth: g.auth === 'gh' || g.auth === 'token' ? g.auth : null, login: str(g.login), owner: str(g.owner), repo: typeof g.repo === 'string' && g.repo ? g.repo : d.github.repo, lastBackupAt: num(g.lastBackupAt), lastBackupUrl: str(g.lastBackupUrl) },
  }
}
const num = (v: unknown) => (typeof v === 'number' ? v : null), str = (v: unknown) => (typeof v === 'string' && v ? v : null)

export class Store {
  data: StoreData = defaults()
  readonly file: string
  private dir: string
  /** Called after every change to the library, so the sync file can follow. */
  onChange: () => void = () => {}

  constructor(dir: string) { this.dir = dir; this.file = join(dir, FILE) }

  load() {
    if (!existsSync(this.file)) return
    try { this.data = parseData(readFileSync(this.file, 'utf8')) }
    catch (e) {
      // Keep the unreadable file for a person to look at rather than writing over it.
      renameSync(this.file, `${this.file}.unreadable-${Date.now()}`)
      throw new Error(`The bookmarks file could not be read, so it was set aside: ${(e as Error).message}`)
    }
  }
  save() { writeAtomic(this.file, JSON.stringify(this.data, null, 2)) }
  /** Saves, then tells the sync file. Settings-only changes call `save` instead. */
  private commit() { this.save(); this.onChange() }

  /** One copy a day, the last two weeks kept. */
  backup() {
    if (!existsSync(this.file)) return
    const dir = join(this.dir, 'backups'), name = `bookmark-hub-${new Date().toISOString().slice(0, 10)}.json`
    mkdirSync(dir, { recursive: true })
    if (!existsSync(join(dir, name))) copyFileSync(this.file, join(dir, name))
    for (const old of readdirSync(dir).filter((f) => /^bookmark-hub-\d{4}-\d\d-\d\d\.json$/.test(f)).sort().slice(0, -KEEP_BACKUPS)) rmSync(join(dir, old))
  }

  private validIds(ids: string[] | undefined) { return [...new Set(ids ?? [])].filter((id) => this.data.categories.some((c) => c.id === id)) }
  private find(id: string) { const b = this.data.bookmarks.find((x) => x.id === id); if (!b) throw new Error('That bookmark no longer exists'); return b }
  private cat(id: string) { const c = this.data.categories.find((x) => x.id === id); if (!c) throw new Error('That category no longer exists'); return c }

  /** `title` is the one to use; the caller fetches it from the page when none was typed. */
  addBookmark(input: BookmarkInput & { title: string }): Bookmark {
    const url = checkUrl(input.url), now = Date.now()
    const b: Bookmark = { id: uid(), url, title: input.title.trim() || deriveTitle(url), categoryIds: this.validIds(input.categoryIds), createdAt: now, updatedAt: now }
    this.data.bookmarks.unshift(b)
    this.commit()
    return b
  }
  updateBookmark(id: string, patch: BookmarkInput): Bookmark {
    const b = this.find(id)
    if (patch.url !== undefined) b.url = checkUrl(patch.url)
    if (patch.title !== undefined) b.title = patch.title.trim() || deriveTitle(b.url)
    if (patch.categoryIds !== undefined) b.categoryIds = this.validIds(patch.categoryIds)
    b.updatedAt = Date.now()
    this.commit()
    return b
  }
  deleteBookmark(id: string) { this.data.bookmarks = this.data.bookmarks.filter((b) => b.id !== id); this.commit() }
  restoreBookmark(raw: Bookmark, index: number) {
    const b = cleanBookmark(raw)
    if (!b || this.data.bookmarks.some((x) => x.id === b.id)) return
    b.categoryIds = this.validIds(b.categoryIds)
    this.data.bookmarks.splice(Math.max(0, Math.min(index, this.data.bookmarks.length)), 0, b)
    this.commit()
  }

  /** Returns the existing category when the name matches one, singular or plural. */
  addCategory(name: string): Category {
    const n = name.trim().replace(/\s+/g, ' ')
    if (!n) throw new Error('Enter a name')
    const found = findCategoryByName(this.data.categories, n)
    if (found) return found
    const c = { id: uid(), name: n, createdAt: Date.now() }
    this.data.categories.push(c)
    this.commit()
    return c
  }
  renameCategory(id: string, name: string): Category {
    const c = this.cat(id), n = name.trim().replace(/\s+/g, ' ')
    if (!n) throw new Error('Enter a name')
    const clash = this.data.categories.find((x) => x.id !== id && isSameCategoryName(x.name, n))
    if (clash) throw new Error(`There is already a category called “${clash.name}”`)
    c.name = n
    this.commit()
    return c
  }
  /** Moves every bookmark in the source into the target, then removes the source. */
  mergeCategory(sourceId: string, targetId: string) {
    const s = this.cat(sourceId), t = this.cat(targetId)
    if (s.id === t.id) throw new Error('A category cannot be merged into itself')
    for (const b of this.data.bookmarks) if (b.categoryIds.includes(s.id)) b.categoryIds = [...new Set(b.categoryIds.map((id) => (id === s.id ? t.id : id)))]
    this.data.categories = this.data.categories.filter((c) => c.id !== s.id)
    this.commit()
    return { source: s, target: t }
  }
  deleteCategory(id: string) {
    this.data.categories = this.data.categories.filter((c) => c.id !== id)
    for (const b of this.data.bookmarks) b.categoryIds = b.categoryIds.filter((x) => x !== id)
    this.commit()
  }

  merge(input: { bookmarks?: unknown; categories?: unknown }) {
    const r = mergeInto(this.data, input)
    this.data.bookmarks = r.bookmarks; this.data.categories = r.categories
    if (r.addedBookmarks || r.addedCategories) this.commit()
    return { addedBookmarks: r.addedBookmarks, addedCategories: r.addedCategories }
  }
  /** Takes the library as it is, keeping ids and dates. Only for an empty library. */
  replaceLibrary(from: StoreData) {
    this.data.bookmarks = from.bookmarks; this.data.categories = from.categories
    this.commit()
  }
  snapshot() { return snapshot(this.data) }
}
