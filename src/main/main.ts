import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, safeStorage, shell, type MenuItemConstructorOptions } from 'electron'
import { chmodSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import raycastScript from '../../raycast/add-bookmark.sh'
import { checkUrl } from '../shared/logic.ts'
import { AUTO_SYNC, type BookmarkInput, type MenuItem, type Push, type Rpc, type Status } from '../shared/types.ts'
import { GhError, ghPath, ghToken, GitHub } from './github.ts'
import { fetchTitle } from './net.ts'
import { parseData, Store, writeAtomic } from './store.ts'

// Tests point the app at a scratch folder and stand in for the file dialogs.
const TEST = !!process.env.BH_DATA
if (TEST) app.setPath('userData', process.env.BH_DATA!)
const DEV = !app.isPackaged && !TEST
const SCHEME = 'bookmarkhub'

if (!app.requestSingleInstanceLock()) app.exit(0)
let store: Store, win: BrowserWindow | null = null, settingsWin: BrowserWindow | null = null, ready = false, githubBusy = false
const pendingLinks: string[] = []

// ── Secrets ───────────────────────────────────────────────────────────
// Kept apart from the bookmarks file, which the Raycast extension reads.
const secretsFile = () => join(app.getPath('userData'), 'secrets.json')
function secrets(): Record<string, string> { try { return JSON.parse(readFileSync(secretsFile(), 'utf8')) } catch { return {} } }
function secret(k: string): string {
  const v = secrets()[k]
  if (!v) return ''
  if (v.startsWith('plain:')) return TEST ? v.slice(6) : ''
  try { return safeStorage.decryptString(Buffer.from(v, 'base64')) } catch { return '' }
}
function setSecret(k: string, v: string | null) {
  const all = secrets()
  if (!v) delete all[k]
  else if (TEST) all[k] = 'plain:' + v
  else if (!safeStorage.isEncryptionAvailable()) throw new Error('The keychain is unavailable, so the token cannot be stored safely')
  else all[k] = safeStorage.encryptString(v).toString('base64')
  writeAtomic(secretsFile(), JSON.stringify(all))
}

// ── Pushing to windows ────────────────────────────────────────────────
function send(p: Push) { for (const w of [win, settingsWin]) if (w && !w.isDestroyed()) w.webContents.send('push', p) }
/** The Glaze version's data file, newest first when there are several installs. */
function glazeFile(): string | null {
  if (process.env.BH_GLAZE_FILE) return existsSync(process.env.BH_GLAZE_FILE) ? process.env.BH_GLAZE_FILE : null
  const root = join(homedir(), 'Library/Application Support')
  try {
    return readdirSync(root).filter((d) => d.startsWith('app.glaze.macos.')).map((d) => join(root, d, 'bookmark-hub.json')).filter((f) => existsSync(f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] ?? null
  } catch { return null }
}
const status = (): Status => ({ gh: !!ghPath(), dataDir: app.getPath('userData'), glaze: glazeFile(), githubBusy })
const pushData = () => send({ t: 'data', data: store.data })
const pushStatus = () => send({ t: 'status', status: status() })
const toast = (text: string, bad = false) => send({ t: 'toast', text, bad })

// ── Sync file ─────────────────────────────────────────────────────────
/** Writes the library to the sync file. Throws when it cannot. */
function writeSyncFile() {
  const s = store.data.sync
  if (!s.filePath) throw new Error('Choose a sync file first')
  const text = store.snapshot()
  try { writeAtomic(s.filePath, text) }
  catch (e) { s.error = (e as Error).message; store.save(); throw new Error(`The sync file could not be written: ${s.error}`) }
  Object.assign(s, { lastSyncedAt: Date.now(), lastSyncedSize: Buffer.byteLength(text), error: null })
  store.save()
}
/** Every change goes to the sync file straight away, as in the Glaze version. */
function afterChange() {
  if (store.data.sync.enabled) { try { writeSyncFile() } catch { /* shown in the sidebar from sync.error */ } }
  pushData()
}
let autoTimer: NodeJS.Timeout | null = null
function scheduleAutoSync() {
  if (autoTimer) clearInterval(autoTimer)
  autoTimer = null
  const s = store.data.sync
  if (!s.enabled || !s.autoSyncMinutes) return
  autoTimer = setInterval(() => { try { writeSyncFile() } catch { /* shown in the sidebar */ } pushData() }, s.autoSyncMinutes * 60000)
}

// ── Adding ────────────────────────────────────────────────────────────
async function addBookmark(input: BookmarkInput) {
  const typed = (input.title ?? '').trim()
  // Check the link before spending seconds fetching it.
  const url = checkUrl(input.url)
  const title = typed || (await fetchTitle(url)) || ''
  return store.addBookmark({ url, title, categoryIds: input.categoryIds })
}
/** `bookmarkhub://add?url=…&title=…&category=A&category=B`, from Raycast, Alfred or a terminal. */
async function openLink(raw: string) {
  if (!ready) { pendingLinks.push(raw); return }
  let u: URL
  try { u = new URL(raw) } catch { return }
  if (u.protocol !== `${SCHEME}:`) return
  const action = (u.hostname || u.pathname.replace(/^\/+/, '')).toLowerCase()
  if (action !== 'add') return toast(`Bookmark Hub links can only add bookmarks, not “${action}”`, true)
  const url = u.searchParams.get('url')
  if (!url) return toast('That link had no url= in it', true)
  try {
    const categoryIds = [...new Set(u.searchParams.getAll('category').map((n) => n.trim()).filter(Boolean).map((n) => store.addCategory(n).id))]
    const b = await addBookmark({ url, title: u.searchParams.get('title') ?? '', categoryIds })
    show()
    send({ t: 'added', id: b.id })
    toast(`Added “${b.title}”`)
  } catch (e) { show(); toast((e as Error).message, true) }
}
app.on('open-url', (e, url) => { e.preventDefault(); openLink(url) })
app.on('second-instance', (_e, argv) => { const l = argv.find((a) => a.startsWith(`${SCHEME}://`)); if (l) openLink(l); else show() })

// ── GitHub ────────────────────────────────────────────────────────────
async function github(): Promise<GitHub> {
  const a = store.data.github.auth
  if (a === 'gh') return new GitHub(await ghToken())
  if (a === 'token') { const t = secret('ghToken'); if (t) return new GitHub(t) }
  throw new GhError('Connect to GitHub in Settings first')
}
const REPO = /^[\w.-]{1,100}$/
async function backup(): Promise<string> {
  if (githubBusy) throw new Error('A backup is already running')
  githubBusy = true; pushStatus()
  try {
    const g = store.data.github, gh = await github(), login = g.login ?? (await gh.login()), owner = g.owner ?? login
    await gh.write(owner, g.repo, store.snapshot(), `Bookmark Hub backup ${new Date().toISOString()}`)
    Object.assign(g, { login, lastBackupAt: Date.now(), lastBackupUrl: `https://github.com/${owner}/${g.repo}` })
    store.save(); pushData()
    return `${owner}/${g.repo}`
  } finally { githubBusy = false; pushStatus() }
}

// ── Glaze import ──────────────────────────────────────────────────────
function importGlaze() {
  const f = glazeFile()
  if (!f) throw new Error('No Glaze Bookmark Hub data was found on this Mac')
  const g = parseData(readFileSync(f, 'utf8')), d = store.data
  let summary
  // An empty library takes everything as it is, ids and dates included; otherwise only what is new is added.
  if (!d.bookmarks.length && !d.categories.length) { store.replaceLibrary(g); summary = { addedBookmarks: g.bookmarks.length, addedCategories: g.categories.length } }
  else summary = store.merge(g)
  let settings = false
  if (!d.sync.filePath && g.sync.filePath) { d.sync = { ...d.sync, enabled: g.sync.enabled, filePath: g.sync.filePath, autoSyncMinutes: g.sync.autoSyncMinutes }; settings = true }
  if (!d.github.auth && (g.github.repo !== d.github.repo || g.github.owner)) { d.github = { ...d.github, owner: g.github.owner, repo: g.github.repo }; settings = true }
  store.save()
  if (d.sync.enabled) { try { writeSyncFile() } catch { /* shown in the sidebar */ } }
  scheduleAutoSync(); pushData()
  return { ...summary, settings }
}

// ── Native menus ──────────────────────────────────────────────────────
function popup(items: MenuItem[], at: { x: number; y: number } | undefined, w: BrowserWindow) {
  // Native menus cannot be clicked by the tests, so they say what to pick beforehand.
  const g = globalThis as any
  if (TEST && g.bhPick !== undefined) { g.bhLastMenu = items; const p = g.bhPick; g.bhPick = undefined; return Promise.resolve<string | null>(p) }
  return new Promise<string | null>((res) => {
    let chosen: string | null = null
    const build = (xs: MenuItem[]): MenuItemConstructorOptions[] => xs.map((x) => (x === '-' ? { type: 'separator' } : { label: x.label, sublabel: x.sublabel, enabled: x.enabled !== false, ...(x.submenu ? { submenu: build(x.submenu) } : { click: () => { chosen = x.id ?? x.label } }) }))
    Menu.buildFromTemplate(build(items)).popup({ window: w, ...(at ? { x: Math.round(at.x), y: Math.round(at.y) } : {}), callback: () => setTimeout(() => res(chosen)) })
  })
}

// ── RPC ───────────────────────────────────────────────────────────────
const need = (cond: unknown, msg: string) => { if (!cond) throw new Error(msg) }
const handlers: { [K in keyof Rpc]: (this: { w: BrowserWindow }, ...a: Parameters<Rpc[K]>) => ReturnType<Rpc[K]> | Promise<ReturnType<Rpc[K]>> } = {
  load: () => ({ data: store.data, status: status() }),
  'bookmark.add': (i) => addBookmark(i),
  'bookmark.update': (id, p) => store.updateBookmark(id, p),
  'bookmark.delete': (id) => store.deleteBookmark(id),
  'bookmark.restore': (b, i) => store.restoreBookmark(b, i),
  'bookmark.open': async (url) => { need(/^https?:\/\//i.test(url), 'Only web links can be opened'); await shell.openExternal(url) },
  'category.add': (n) => store.addCategory(n),
  'category.rename': (id, n) => store.renameCategory(id, n),
  'category.merge': (s, t) => { store.mergeCategory(s, t) },
  'category.delete': (id) => store.deleteCategory(id),
  'sync.enable': async function () {
    const p = process.env.BH_SYNC_FILE ?? (await dialog.showSaveDialog(this.w, { title: 'Choose a sync file', message: 'Put it in iCloud Drive or Dropbox to reach your other Macs.', defaultPath: join(homedir(), 'Library/Mobile Documents/com~apple~CloudDocs/bookmark-hub-sync.json'), filters: [{ name: 'JSON', extensions: ['json'] }] })).filePath
    if (!p) return false
    Object.assign(store.data.sync, { enabled: true, filePath: p })
    writeSyncFile(); scheduleAutoSync(); pushData()
    return true
  },
  'sync.disable': () => { store.data.sync.enabled = false; store.data.sync.error = null; store.save(); scheduleAutoSync(); pushData() },
  'sync.now': () => { writeSyncFile(); pushData() },
  'sync.auto': (m) => { need((AUTO_SYNC as readonly number[]).includes(m), 'That interval is not one of the choices'); store.data.sync.autoSyncMinutes = m; store.save(); scheduleAutoSync(); pushData() },
  export: async function () {
    const name = `bookmarks-${new Date().toISOString().slice(0, 10)}.json`
    const p = process.env.BH_EXPORT_DIR ? join(process.env.BH_EXPORT_DIR, name) : (await dialog.showSaveDialog(this.w, { title: 'Export bookmarks', defaultPath: join(app.getPath('downloads'), name), filters: [{ name: 'JSON', extensions: ['json'] }] })).filePath
    if (!p) return null
    writeAtomic(p, store.snapshot())
    return p
  },
  import: async function () {
    const p = process.env.BH_IMPORT_FILE ?? (await dialog.showOpenDialog(this.w, { title: 'Import bookmarks', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] })).filePaths[0]
    if (!p) return null
    let raw: any
    try { raw = JSON.parse(readFileSync(p, 'utf8')) } catch { throw new Error('That file is not a Bookmark Hub backup') }
    need(raw && (Array.isArray(raw.bookmarks) || Array.isArray(raw.categories)), 'That file is not a Bookmark Hub backup')
    return store.merge(raw)
  },
  'glaze.import': () => importGlaze(),
  'gh.connect': async (how, token) => {
    const t = how === 'gh' ? await ghToken() : (token ?? '').trim()
    need(t, 'Paste a token first')
    const login = await new GitHub(t).login(), g = store.data.github
    if (how === 'token') setSecret('ghToken', t); else setSecret('ghToken', null)
    // Another account cannot see the old owner's repository, so start that part over.
    if (g.login && g.login !== login) Object.assign(g, { owner: null, lastBackupAt: null, lastBackupUrl: null })
    Object.assign(g, { auth: how, login })
    store.save(); pushData()
    return login
  },
  'gh.disconnect': () => { setSecret('ghToken', null); Object.assign(store.data.github, { auth: null, login: null }); store.save(); pushData() },
  'gh.owners': async () => (await github()).owners(),
  'gh.set': (x) => {
    const g = store.data.github
    if (x.repo !== undefined) {
      const r = x.repo.trim()
      need(REPO.test(r) && r !== '.' && r !== '..', 'Repository names can use letters, numbers, dots, dashes and underscores')
      if (r !== g.repo) Object.assign(g, { repo: r, lastBackupAt: null, lastBackupUrl: null })
    }
    if (x.owner !== undefined) {
      const o = x.owner && x.owner !== g.login ? x.owner : null
      need(o === null || /^[A-Za-z0-9-]{1,39}$/.test(o), 'That is not a GitHub account name')
      if (o !== g.owner) Object.assign(g, { owner: o, lastBackupAt: null, lastBackupUrl: null })
    }
    store.save(); pushData()
  },
  'gh.backup': () => backup(),
  'raycast.install': async function () {
    const p = process.env.BH_RAYCAST_DIR ? join(process.env.BH_RAYCAST_DIR, 'add-bookmark.sh') : (await dialog.showSaveDialog(this.w, { title: 'Save the Raycast script command', message: 'Choose a folder Raycast watches for script commands.', defaultPath: 'add-bookmark.sh', filters: [{ name: 'Shell script', extensions: ['sh'] }] })).filePath
    if (!p) return null
    writeAtomic(p, raycastScript)
    chmodSync(p, 0o755)
    return p
  },
  theme: (t) => { store.data.theme = t; nativeTheme.themeSource = t; store.save(); pushData() },
  copy: (text) => clipboard.writeText(text),
  menu: function (items, at) { return popup(items, at, this.w) },
  'settings.open': () => openSettings(),
  'settings.close': () => settingsWin?.close(),
  'data.reveal': async () => { await shell.openPath(app.getPath('userData')) },
}
ipcMain.handle('rpc', async (e, m: keyof Rpc, args: unknown[]) => {
  const w = BrowserWindow.fromWebContents(e.sender)
  if (!w || (w !== win && w !== settingsWin) || !handlers[m]) return { ok: false, error: 'Not allowed' }
  try { return { ok: true, value: await (handlers[m] as any).apply({ w }, args) } }
  catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) } }
})

// ── Windows ───────────────────────────────────────────────────────────
const prefs = { preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false }
function guard(w: BrowserWindow) {
  // Links never open inside the app.
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' } })
  w.webContents.on('will-navigate', (e) => e.preventDefault())
}
function show() {
  if (!win || win.isDestroyed()) {
    win = new BrowserWindow({ width: 1080, height: 720, minWidth: 720, minHeight: 480, show: false, title: 'Bookmark Hub', titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 16 }, vibrancy: 'sidebar', visualEffectState: 'followWindow', backgroundColor: '#00000000', webPreferences: prefs })
    guard(win)
    win.on('close', (e) => { if (!quitting) { e.preventDefault(); win!.hide() } })
    win.once('ready-to-show', () => win!.show())
    win.loadFile(join(__dirname, 'index.html'))
    return
  }
  if (win.isMinimized()) win.restore()
  win.show(); win.focus()
}
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.show(); settingsWin.focus(); return }
  settingsWin = new BrowserWindow({ width: 560, height: 680, minWidth: 480, minHeight: 420, show: false, title: 'Settings', titleBarStyle: 'hiddenInset', fullscreenable: false, backgroundColor: '#00000000', vibrancy: 'window', webPreferences: prefs })
  guard(settingsWin)
  settingsWin.once('ready-to-show', () => settingsWin!.show())
  settingsWin.on('closed', () => { settingsWin = null })
  settingsWin.loadFile(join(__dirname, 'index.html'), { hash: 'settings' })
}
let quitting = false
app.on('before-quit', () => { quitting = true })
app.on('activate', () => show())
app.on('window-all-closed', () => { /* stays running, like other Mac apps */ })

function buildMenu() {
  const menu = (a: string) => () => { show(); win?.webContents.send('push', { t: 'menu', a } satisfies Push) }
  const t: MenuItemConstructorOptions[] = [
    { label: app.name, submenu: [{ role: 'about' }, { type: 'separator' }, { label: 'Settings…', accelerator: 'Command+,', click: () => openSettings() }, { type: 'separator' }, { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'File', submenu: [{ label: 'New Bookmark…', accelerator: 'Command+N', click: menu('add') }, { label: 'New Category…', accelerator: 'Shift+Command+N', click: menu('new-category') }, { type: 'separator' }, { label: 'Sync Now', accelerator: 'Shift+Command+S', click: menu('sync') }, { label: 'Back Up to GitHub', click: menu('github') }, { type: 'separator' }, { label: 'Import…', click: menu('import') }, { label: 'Export…', click: menu('export') }, { type: 'separator' }, { role: 'close' }] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }, { type: 'separator' }, { label: 'Find…', accelerator: 'Command+F', click: menu('find') }] },
    { label: 'View', submenu: [{ label: 'All Bookmarks', accelerator: 'Command+1', click: menu('go:all') }, { label: 'Uncategorized', accelerator: 'Command+2', click: menu('go:uncategorized') }, ...(DEV ? [{ type: 'separator' as const }, { role: 'reload' as const }, { role: 'toggleDevTools' as const }] : []), { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(t))
}

app.whenReady().then(() => {
  store = new Store(app.getPath('userData'))
  try { store.load() } catch (e) { dialog.showErrorBox('Bookmark Hub', (e as Error).message) }
  try { store.backup() } catch { /* a missed daily copy is not worth stopping for */ }
  store.onChange = afterChange
  nativeTheme.themeSource = store.data.theme
  if (!TEST && app.isPackaged) app.setAsDefaultProtocolClient(SCHEME)
  buildMenu()
  scheduleAutoSync()
  show()
  ready = true
  for (const l of pendingLinks.splice(0)) openLink(l)
  if (TEST) Object.assign(globalThis, { bhOpenLink: openLink })
})
