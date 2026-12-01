// Drives the real app on its own data, with a fake web and a fake GitHub: E2E_DIR=/some/empty/dir node test/e2e.mjs
// Set BH_BIN to the packaged app's binary to test a packaged build.
import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = process.env.E2E_DIR || mkdtempSync(join(tmpdir(), 'bh-e2e-')), bin = process.env.BH_BIN
mkdirSync(dir, { recursive: true })
console.log('working in', dir)

// ── Fake web pages and GitHub ──
const gh = { files: {}, repos: new Map([['tester/public-one', false]]), sha: 0 }
const json = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)) }
const srv = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname, m = req.method, body = await new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b)) })
  if (p.startsWith('/page/')) {
    const n = p.slice(6)
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(n === 'untitled' ? '<html><body>hi</body></html>' : `<html><head><title>Page ${n} &amp; more</title></head><body></body></html>`)
  }
  if (p.startsWith('/gh/')) {
    const g = p.slice(3)
    if (req.headers.authorization !== 'Bearer gh-test-token') return json(res, 401, { message: 'Bad credentials' })
    if (g === '/user') return json(res, 200, { login: 'tester' })
    if (g === '/user/orgs') return json(res, 200, [{ login: 'acme' }])
    if (g === '/user/repos' && m === 'POST') { const b = JSON.parse(body); gh.repos.set('tester/' + b.name, b.private); return json(res, 201, { name: b.name, private: b.private }) }
    const r = g.match(/^\/repos\/([^/]+)\/([^/]+)(\/contents\/(.+))?$/)
    if (r) {
      const full = `${r[1]}/${r[2]}`
      if (!gh.repos.has(full)) return json(res, 404, { message: 'Not Found' })
      if (!r[3]) return json(res, 200, { private: gh.repos.get(full), permissions: { push: true } })
      const f = gh.files[full + '/' + r[4]]
      if (m === 'GET') return f ? json(res, 200, { sha: f.sha }) : json(res, 404, { message: 'Not Found' })
      if (m === 'PUT') { const b = JSON.parse(body); if (f && b.sha !== f.sha) return json(res, 409, { message: 'sha mismatch' }); gh.files[full + '/' + r[4]] = { text: Buffer.from(b.content, 'base64').toString(), sha: 's' + ++gh.sha }; return json(res, 200, { content: { html_url: `https://github.com/${full}/blob/main/${r[4]}` } }) }
    }
    return json(res, 404, { message: 'Not Found' })
  }
  res.writeHead(404); res.end()
})
await new Promise((r) => srv.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${srv.address().port}`, page = (n) => `${base}/page/${n}`

// A fake gh CLI and a Glaze data file like the real one.
writeFileSync(dir + '/gh', '#!/bin/sh\necho gh-test-token\n'); chmodSync(dir + '/gh', 0o755)
const syncFile = dir + '/sync.json', importFile = dir + '/import.json', glazeFile = dir + '/glaze-bookmark-hub.json'
writeFileSync(glazeFile, JSON.stringify({
  bookmarks: [{ id: 'g1', title: 'Glaze One', url: 'https://glaze-one.example', categoryIds: ['gc1'], createdAt: 1000, updatedAt: 1000 }, { id: 'g2', title: 'Glaze Two', url: 'https://glaze-two.example', categoryId: 'gc2', createdAt: 900, updatedAt: 900 }],
  categories: [{ id: 'gc1', name: 'Roadmaps', createdAt: 1 }, { id: 'gc2', name: 'Inspiration', createdAt: 2 }],
  sync: { enabled: true, filePath: syncFile, lastSyncedAt: 1, lastSyncedSize: 1, autoSyncMinutes: 15 },
  github: { connected: true, login: 'tester', owner: null, repo: 'bookmarks-test', lastBackupAt: null, lastBackupUrl: null },
}))

const env = { ...process.env, BH_DATA: dir + '/ud', BH_GITHUB_API: base + '/gh', BH_GH: dir + '/gh', BH_GLAZE_FILE: glazeFile, BH_SYNC_FILE: syncFile, BH_EXPORT_DIR: dir, BH_IMPORT_FILE: importFile, BH_RAYCAST_DIR: dir }
const launch = () => _electron.launch({ ...(bin ? { executablePath: bin, args: [] } : { args: ['.'] }), colorScheme: null, env })
const findWin = async (a, hash) => { for (let i = 0; i < 80; i++) { const x = a.windows().find((y) => (hash ? y.url().endsWith('#' + hash) : y.url().endsWith('index.html'))); if (x) return x; await new Promise((r) => setTimeout(r, 100)) } throw new Error('no window ' + hash) }
let app = await launch(), w = await findWin(app)
const savedClip = await app.evaluate(({ clipboard }) => clipboard.readText())
const errs = [], watch = (x) => { x.on('pageerror', (e) => errs.push(String(e))); x.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()) }); x.setDefaultTimeout(8000) }
watch(w)
const step = (s) => console.log('•', s), shot = (x, n) => x.screenshot({ path: `${dir}/${n}.png` })
const rpc = async (m, ...a) => { const r = await w.evaluate(([m, a]) => window.bh.call(m, a), [m, a]); if (!r.ok) throw new Error(r.error); return r.value }
const data = async () => (await rpc('load')).data
const pick = (id) => app.evaluate((_, id) => { globalThis.bhPick = id }, id)
const row = (t) => w.locator('.list .row', { hasText: t }), nav = (t) => w.locator('.side .nav', { has: w.locator('.label', { hasText: new RegExp(`^${t}$`) }) })
const toastHas = (re) => w.locator('.toast', { hasText: re }).waitFor()
const opened = []
await app.evaluate(({ shell }) => { shell.openExternal = async (u) => { globalThis.bhOpened = [...(globalThis.bhOpened ?? []), u] } })

try {
  step('empty library offers the Glaze import, which keeps ids, dates and settings')
  await w.getByText('No bookmarks yet.').waitFor()
  await w.getByRole('button', { name: 'Import from Glaze' }).click()
  await toastHas(/Imported 2 bookmarks and 2 categories from Glaze, with your sync and GitHub settings/)
  let d = await data()
  assert.deepEqual(d.bookmarks.map((b) => [b.id, b.createdAt]), [['g1', 1000], ['g2', 900]])
  assert.deepEqual(d.bookmarks[1].categoryIds, ['gc2'], 'the single categoryId of early versions is read')
  assert.deepEqual([d.sync.enabled, d.sync.filePath, d.sync.autoSyncMinutes, d.github.repo, d.github.auth], [true, syncFile, 15, 'bookmarks-test', null])
  assert.equal(JSON.parse(readFileSync(syncFile, 'utf8')).bookmarks.length, 2, 'the sync file was written')
  await nav('Roadmaps').waitFor()

  step('add: the title comes from the page, categories picked, a new one made in place')
  await w.getByRole('button', { name: 'Add bookmark' }).first().click()
  const dlg = w.getByRole('dialog', { name: 'Add Bookmark' })
  await dlg.getByLabel('Link').fill(page('one'))
  await dlg.getByLabel('Roadmaps').check()
  await dlg.getByLabel('Find or add a category').fill('recipes')
  await dlg.getByRole('button', { name: 'New category “recipes”' }).click()
  await dlg.getByLabel('Find or add a category').fill('roadmap')
  assert.equal(await dlg.getByRole('button', { name: /New category/ }).count(), 0, 'a singular name finds the plural category')
  await dlg.getByRole('button', { name: 'Add', exact: true }).click()
  await toastHas(/Added “Page one & more”/)
  await row('Page one & more').waitFor()
  assert.deepEqual(await row('Page one & more').locator('.chip').allTextContents(), ['Roadmaps', 'recipes'])
  await w.getByRole('button', { name: 'Add bookmark' }).first().click()
  await w.getByRole('dialog', { name: 'Add Bookmark' }).getByLabel('Link').fill(page('untitled'))
  await w.getByRole('dialog', { name: 'Add Bookmark' }).getByRole('button', { name: 'Add', exact: true }).click()
  await w.locator('.list .row .t', { hasText: /^127\.0\.0\.1$/ }).waitFor()
  await w.getByRole('button', { name: 'Add bookmark' }).first().click()
  await w.getByRole('dialog', { name: 'Add Bookmark' }).getByLabel('Link').fill('not a link')
  await w.getByRole('dialog', { name: 'Add Bookmark' }).getByRole('button', { name: 'Add', exact: true }).click()
  await toastHas(/is not a link/)
  await w.keyboard.press('Escape')
  assert.equal(JSON.parse(readFileSync(syncFile, 'utf8')).bookmarks.length, 4, 'every change reaches the sync file')

  step('views, counts, search and category search')
  await nav('recipes').click()
  await w.locator('.bar h1', { hasText: 'recipes' }).waitFor()
  assert.equal(await w.locator('.list .row').count(), 1)
  await nav('All Bookmarks').click()
  assert.equal(await nav('All Bookmarks').locator('small').textContent(), '4')
  assert.equal(await nav('Uncategorized').locator('small').textContent(), '1')
  await w.fill('#search', 'glaze two')
  assert.equal(await w.locator('.list .row').count(), 1)
  await w.fill('#search', 'inspiration')
  assert.equal(await w.locator('.list .row').count(), 1, 'search covers category names too')
  await w.fill('#search', '')
  await w.getByPlaceholder('Search categories').fill('road')
  assert.deepEqual(await w.locator('.side .scroll .nav .label').allTextContents(), ['All Bookmarks', 'Uncategorized', 'Roadmaps'])
  await w.getByPlaceholder('Search categories').fill('')
  await w.getByRole('button', { name: 'Sort Z to A' }).click()
  assert.deepEqual((await w.locator('.side .scroll .nav .label').allTextContents()).slice(2), ['Roadmaps', 'recipes', 'Inspiration'])
  await w.getByRole('button', { name: 'Sort A to Z' }).click()

  step('click opens in the browser; the row menu copies, edits, deletes and undoes')
  await row('Glaze One').click()
  assert.deepEqual(await app.evaluate(() => globalThis.bhOpened), ['https://glaze-one.example'])
  await pick('copy'); await row('Glaze One').getByRole('button', { name: 'Bookmark actions' }).click()
  await toastHas(/Link copied/)
  assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), 'https://glaze-one.example')
  assert.deepEqual((await app.evaluate(() => globalThis.bhLastMenu)).map((x) => x.label ?? x), ['Open in Browser', 'Copy Link', 'Edit…', '-', 'Delete'])
  await pick('edit'); await row('Glaze One').click({ button: 'right' })
  const ed = w.getByRole('dialog', { name: 'Edit Bookmark' })
  await ed.getByLabel('Title').fill('Glaze One, renamed')
  await ed.getByLabel('Inspiration').check()
  await ed.getByRole('button', { name: 'Save' }).click()
  await row('Glaze One, renamed').waitFor()
  assert.deepEqual(await row('Glaze One, renamed').locator('.chip').allTextContents(), ['Roadmaps', 'Inspiration'])
  await pick('delete'); await row('Glaze Two').click({ button: 'right' })
  await toastHas(/Deleted “Glaze Two”/)
  await w.locator('.toast').getByRole('button', { name: 'Undo' }).click()
  await row('Glaze Two').waitFor()
  assert.equal((await data()).bookmarks.findIndex((b) => b.id === 'g2'), 3, 'undo puts it back where it was')

  step('categories: new, rename clash, merge (similar names first), delete')
  await w.getByRole('button', { name: 'New category' }).click()
  await w.getByRole('dialog', { name: 'New Category' }).getByLabel('Name').fill('Inspirations')
  await w.getByText('You already have “Inspiration”.').waitFor()
  await w.getByRole('dialog', { name: 'New Category' }).getByLabel('Name').fill('Roadmap ideas')
  await w.getByRole('dialog', { name: 'New Category' }).getByRole('button', { name: 'Create' }).click()
  await w.locator('.bar h1', { hasText: 'Roadmap ideas' }).waitFor()
  await pick('rename'); await nav('Roadmap ideas').click({ button: 'right' })
  await w.getByRole('dialog', { name: 'Rename Category' }).getByLabel('Name').fill('recipe')
  await w.getByRole('dialog', { name: 'Rename Category' }).getByRole('button', { name: 'Rename' }).click()
  await toastHas(/already a category called “recipes”/)
  await w.getByRole('dialog', { name: 'Rename Category' }).getByLabel('Name').fill('Roadmap')
  await w.getByRole('dialog', { name: 'Rename Category' }).getByRole('button', { name: 'Rename' }).click()
  await toastHas(/already a category called “Roadmaps”/)
  await w.getByRole('dialog', { name: 'Rename Category' }).getByRole('button', { name: 'Cancel' }).click()
  d = await data()
  const ideas = d.categories.find((c) => c.name === 'Roadmap ideas'), roadmaps = d.categories.find((c) => c.name === 'Roadmaps')
  await pick(null); await nav('Roadmap ideas').hover(); await nav('Roadmap ideas').getByRole('button', { name: 'Roadmap ideas actions' }).click()
  const merge = (await app.evaluate(() => globalThis.bhLastMenu)).find((x) => x.label === 'Merge Into')
  assert.deepEqual(merge.submenu.map((x) => x.label ?? x), ['Inspiration', 'recipes', 'Roadmaps'])
  await rpc('bookmark.update', 'g1', { categoryIds: [ideas.id, roadmaps.id] })
  await pick('merge:' + roadmaps.id); await nav('Roadmap ideas').click({ button: 'right' })
  await toastHas(/Merged “Roadmap ideas” into “Roadmaps”/)
  await w.locator('.bar h1', { hasText: 'Roadmaps' }).waitFor()
  assert.deepEqual((await data()).bookmarks.find((b) => b.id === 'g1').categoryIds, [roadmaps.id], 'merging does not repeat a category')
  await pick('delete'); await nav('Inspiration').click({ button: 'right' })
  await w.getByRole('dialog', { name: 'Delete “Inspiration”?' }).getByRole('button', { name: 'Delete' }).click()
  await nav('Inspiration').waitFor({ state: 'detached' })
  assert.equal((await data()).bookmarks.find((b) => b.id === 'g2').categoryIds.length, 0)

  step('bookmarkhub:// links add, reuse categories by name and show the new row')
  await app.evaluate((_, u) => globalThis.bhOpenLink(u), `bookmarkhub://add?url=${encodeURIComponent(page('two'))}&category=roadmap&category=Wish%20list`)
  await row('Page two & more').waitFor()
  assert.match(await row('Page two & more').getAttribute('class'), /flash/)
  assert.deepEqual(await row('Page two & more').locator('.chip').allTextContents(), ['Roadmaps', 'Wish list'])
  await app.evaluate((_, u) => globalThis.bhOpenLink(u), `bookmarkhub://add?url=https://custom.example&title=${encodeURIComponent('Given title')}`)
  await row('Given title').waitFor()
  await app.evaluate(() => globalThis.bhOpenLink('bookmarkhub://delete?url=x'))
  await toastHas(/only add bookmarks/)

  step('sync: Sync Now, the schedule, turning it off and on')
  writeFileSync(syncFile, '{}')
  await w.locator('.foot').getByRole('button', { name: /Sync Now/ }).click()
  await toastHas(/^Synced/)
  assert.equal(JSON.parse(readFileSync(syncFile, 'utf8')).bookmarks.length, (await data()).bookmarks.length)
  await rpc('settings.open')
  const sw = await findWin(app, 'settings'); watch(sw)
  await sw.getByText('Syncing to').waitFor()
  await sw.getByLabel('Sync automatically').selectOption('5')
  assert.equal((await data()).sync.autoSyncMinutes, 5)
  await sw.getByRole('button', { name: 'Turn Off' }).click()
  await sw.getByText('Not syncing').waitFor()
  await w.locator('.foot').getByRole('button', { name: 'Turn On Sync…' }).waitFor()
  await sw.getByRole('button', { name: 'Turn On…' }).click()
  await sw.getByText('Syncing to').waitFor()

  step('GitHub: connect through the CLI, choose the owner, back up, refuse public')
  await sw.getByRole('button', { name: 'Connect with GitHub CLI' }).click()
  await sw.getByText('@tester', { exact: true }).waitFor()
  await sw.locator('select', { has: sw.locator('option', { hasText: 'acme' }) }).waitFor()
  assert.equal(await sw.getByLabel('Repository').inputValue(), 'bookmarks-test', 'the repository name came from Glaze')
  await sw.getByRole('button', { name: 'Back Up Now' }).click()
  await sw.getByText(/Last backed up/).waitFor()
  const up = JSON.parse(gh.files['tester/bookmarks-test/bookmarks.json'].text)
  assert.equal(gh.repos.get('tester/bookmarks-test'), true, 'the repository was made private')
  assert.equal(up.version, 1); assert.equal(up.bookmarks.length, (await data()).bookmarks.length)
  await w.locator('.foot').getByRole('button', { name: /Back Up to GitHub/ }).click()
  await toastHas(/Backed up to tester\/bookmarks-test/)
  assert.equal(gh.files['tester/bookmarks-test/bookmarks.json'].sha, 's2', 'the second backup replaced the first')
  await sw.getByLabel('Repository').fill('public-one'); await sw.getByLabel('Repository').press('Enter')
  await sw.getByRole('button', { name: 'Back Up Now' }).click()
  await sw.locator('.toast', { hasText: 'public-one is public' }).waitFor()
  await sw.getByLabel('Repository').fill('bad name!'); await sw.getByLabel('Repository').press('Enter')
  await sw.locator('.toast', { hasText: 'letters, numbers' }).waitFor()
  assert.equal((await data()).github.repo, 'public-one')

  step('export, import, Raycast install, theme')
  await sw.getByRole('button', { name: 'Export…' }).click()
  await sw.locator('.toast', { hasText: /Saved bookmarks-\d{4}-\d\d-\d\d\.json/ }).waitFor()
  writeFileSync(importFile, JSON.stringify({ bookmarks: [{ url: 'https://glaze-one.example' }, { url: 'new-one.example', title: 'New One', categoryIds: ['x'] }], categories: [{ id: 'x', name: 'Wish lists' }] }))
  await sw.getByRole('button', { name: 'Import…' }).click()
  await sw.locator('.toast', { hasText: 'Imported 1 bookmark and 0 categories' }).waitFor()
  assert.deepEqual(await row('New One').locator('.chip').allTextContents(), ['Wish list'])
  await sw.getByRole('button', { name: 'Install…' }).click()
  await sw.locator('.toast', { hasText: 'Saved add-bookmark.sh' }).waitFor()
  assert.equal(statSync(dir + '/add-bookmark.sh').mode & 0o777, 0o755)
  assert.match(readFileSync(dir + '/add-bookmark.sh', 'utf8'), /open "bookmarkhub:\/\/add\?\$query"/)
  await sw.getByRole('radio', { name: 'Dark' }).click()
  assert.equal(await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource), 'dark')
  await sw.waitForFunction(() => matchMedia('(prefers-color-scheme: dark)').matches)
  await w.waitForFunction(() => getComputedStyle(document.querySelector('main')).backgroundColor === 'rgb(31, 31, 34)')
  await shot(w, 'main-dark')
  await shot(sw, 'settings-dark')
  await sw.getByRole('radio', { name: 'Auto' }).click()
  await sw.getByRole('button', { name: 'Disconnect' }).click()
  await sw.getByRole('button', { name: 'Connect with GitHub CLI' }).waitFor()
  await sw.getByRole('button', { name: 'Use a token instead' }).click()
  await sw.getByPlaceholder('github_pat_…').fill('gh-test-token')
  await sw.getByRole('button', { name: 'Connect', exact: true }).click()
  await sw.getByText('Signed in with a token, kept in your keychain').waitFor()
  await sw.locator('body').click({ position: { x: 5, y: 60 } })
  await Promise.all([sw.waitForEvent('close'), sw.keyboard.press('Escape').catch(() => {})])
  await shot(w, 'main')

  step('closing hides the window; everything is there after a restart')
  await w.evaluate(() => window.close())
  await new Promise((r) => setTimeout(r, 300))
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((x) => x.isVisible()).length), 0)
  await app.evaluate(({ clipboard }, t) => clipboard.writeText(t), savedClip)
  await app.close()
  app = await launch(); w = await findWin(app); watch(w)
  await row('Page two & more').waitFor()
  d = await data()
  assert.equal(d.github.auth, 'token')
  assert.ok(existsSync(dir + '/ud/backups'), 'a daily copy was made')
  assert.ok(!readFileSync(dir + '/ud/bookmark-hub.json', 'utf8').includes('gh-test-token'), 'the token is not in the bookmarks file')

  assert.deepEqual(errs, [], 'no errors in the windows')
  console.log('E2E OK')
} catch (e) {
  await shot(w, 'failure').catch(() => {})
  throw e
} finally {
  await app.evaluate(({ clipboard }, t) => clipboard.writeText(t), savedClip).catch(() => {})
  await app.close().catch(() => {})
  srv.close()
}
