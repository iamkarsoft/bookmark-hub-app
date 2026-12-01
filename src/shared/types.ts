export interface Bookmark {
  id: string
  title: string
  url: string
  categoryIds: string[]
  createdAt: number
  updatedAt: number
}
export interface Category { id: string; name: string; createdAt: number }

export interface SyncState {
  enabled: boolean
  filePath: string | null
  lastSyncedAt: number | null
  lastSyncedSize: number | null
  /** Minutes between automatic syncs, or 0 for none. */
  autoSyncMinutes: number
  /** Set when the last write to the sync file failed. */
  error: string | null
}
export const AUTO_SYNC = [0, 5, 15, 30, 60] as const

export interface GithubState {
  /** How we sign in: the GitHub CLI's token, or a token kept in the keychain. */
  auth: 'gh' | 'token' | null
  login: string | null
  /** Account or organization the repository lives under; null means the signed-in account. */
  owner: string | null
  repo: string
  lastBackupAt: number | null
  lastBackupUrl: string | null
}
export type Theme = 'system' | 'light' | 'dark'

/** Everything the app saves. Secrets are kept separately, encrypted. */
export interface StoreData {
  bookmarks: Bookmark[]
  categories: Category[]
  sync: SyncState
  github: GithubState
  theme: Theme
}
export interface BookmarkInput { url: string; title?: string; categoryIds?: string[] }
export interface ImportSummary { addedBookmarks: number; addedCategories: number }

export interface Status {
  /** Whether the GitHub CLI is installed. */
  gh: boolean
  dataDir: string
  /** The Glaze version's data file, when one exists on this Mac. */
  glaze: string | null
  githubBusy: boolean
}

/** A native menu described from the renderer. The chosen item's id comes back. */
export type MenuItem = '-' | { id?: string; label: string; sublabel?: string; enabled?: boolean; danger?: boolean; submenu?: MenuItem[] }

export interface Rpc {
  load(): { data: StoreData; status: Status }
  'bookmark.add'(input: BookmarkInput): Bookmark
  'bookmark.update'(id: string, patch: BookmarkInput): Bookmark
  'bookmark.delete'(id: string): void
  /** Puts back a deleted bookmark where it was. */
  'bookmark.restore'(b: Bookmark, index: number): void
  'bookmark.open'(url: string): void
  'category.add'(name: string): Category
  'category.rename'(id: string, name: string): Category
  'category.merge'(sourceId: string, targetId: string): void
  'category.delete'(id: string): void
  'sync.enable'(): boolean
  'sync.disable'(): void
  'sync.now'(): void
  'sync.auto'(minutes: number): void
  export(): string | null
  import(): ImportSummary | null
  'glaze.import'(): ImportSummary & { settings: boolean }
  'gh.connect'(how: 'gh' | 'token', token?: string): string
  'gh.disconnect'(): void
  'gh.owners'(): string[]
  'gh.set'(x: { owner?: string | null; repo?: string }): void
  'gh.backup'(): string
  'raycast.install'(): string | null
  theme(t: Theme): void
  copy(text: string): void
  menu(items: MenuItem[], at?: { x: number; y: number }): string | null
  'settings.open'(): void
  'settings.close'(): void
  'data.reveal'(): void
}

export type Push =
  | { t: 'data'; data: StoreData }
  | { t: 'status'; status: Status }
  | { t: 'toast'; text: string; bad?: boolean }
  | { t: 'added'; id: string }
  | { t: 'menu'; a: string }
