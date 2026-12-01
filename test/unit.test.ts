import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { checkUrl, cleanBookmark, findCategoryByName, isSameCategoryName, mergeInto, normalizeUrl } from '../src/shared/logic.ts'
import { decodeEntities, titleFromHtml } from '../src/main/net.ts'
import { parseData, Store } from '../src/main/store.ts'

const scratch = () => mkdtempSync(join(tmpdir(), 'bh-unit-'))

test('links get https when typed without a scheme', () => {
  assert.equal(normalizeUrl(' example.com/a '), 'https://example.com/a')
  assert.equal(normalizeUrl('http://x.org'), 'http://x.org')
  assert.equal(checkUrl('mdn.dev'), 'https://mdn.dev')
  assert.throws(() => checkUrl('   '), /Enter a link/)
  assert.throws(() => checkUrl('not a link at all'), /is not a link/)
})

test('category names match ignoring case, spacing and simple plurals', () => {
  assert.ok(isSameCategoryName('Roadmap', ' roadmaps '))
  assert.ok(isSameCategoryName('box', 'Boxes'))
  assert.ok(isSameCategoryName('story', 'Stories'))
  assert.ok(isSameCategoryName('Read  Later', 'read later'))
  assert.ok(!isSameCategoryName('art', 'arts and crafts'))
  const cats = [{ id: '1', name: 'Readings', createdAt: 0 }, { id: '2', name: 'reading', createdAt: 0 }]
  assert.equal(findCategoryByName(cats, 'Reading')?.id, '2', 'an exact match wins')
  assert.equal(findCategoryByName(cats, 'reader'), undefined)
})

test('early bookmarks with a single categoryId are read', () => {
  assert.deepEqual(cleanBookmark({ id: 'a', url: 'https://a.com', categoryId: 'c1', title: 'A', createdAt: 1, updatedAt: 2 }), { id: 'a', url: 'https://a.com', title: 'A', categoryIds: ['c1'], createdAt: 1, updatedAt: 2 })
  assert.equal(cleanBookmark({ url: 'x' }), null)
})

test('import adds only what is new and maps categories by name', () => {
  const lib = { bookmarks: [{ id: 'b1', url: 'https://a.com', title: 'A', categoryIds: ['mine'], createdAt: 1, updatedAt: 1 }], categories: [{ id: 'mine', name: 'Roadmaps', createdAt: 1 }] }
  const r = mergeInto(lib, {
    categories: [{ id: 'theirs', name: 'roadmap' }, { id: 'new', name: 'Ideas' }, { name: '' }],
    bookmarks: [{ url: 'https://a.com', title: 'dupe' }, { url: 'b.com', categoryIds: ['theirs', 'new', 'gone'] }, { url: 'b.com' }, { title: 'no url' }],
  })
  assert.equal(r.addedCategories, 1)
  assert.equal(r.addedBookmarks, 1)
  const b = r.bookmarks[0], ideas = r.categories.find((c) => c.name === 'Ideas')!
  assert.equal(b.url, 'https://b.com')
  assert.equal(b.title, 'b.com', 'a missing title falls back to the site name')
  assert.deepEqual(b.categoryIds, ['mine', ideas.id])
  assert.equal(lib.bookmarks.length, 1, 'the input library is left alone')
})

test('page titles are read and decoded', () => {
  assert.equal(titleFromHtml('<html><head><title>\n  Tom &amp; Jerry &#8211; &#x1F600;  </title>'), 'Tom & Jerry – 😀')
  assert.equal(titleFromHtml('<title></title><meta property="og:title" content="From OG">'), 'From OG')
  assert.equal(titleFromHtml('<p>nothing</p>'), null)
  assert.equal(decodeEntities('&bogus; &#0;'), '&bogus; &#0;')
})

test('the store adds, renames, merges, deletes and restores', () => {
  const dir = scratch(), s = new Store(dir)
  let changes = 0
  s.onChange = () => changes++
  const reading = s.addCategory('  Reading  list ')
  assert.equal(reading.name, 'Reading list')
  assert.equal(s.addCategory('reading lists').id, reading.id, 'a plural reuses the category')
  const ideas = s.addCategory('Ideas')
  const b = s.addBookmark({ url: 'example.com', title: '', categoryIds: [reading.id, 'nope', reading.id] })
  assert.equal(b.title, 'example.com')
  assert.deepEqual(b.categoryIds, [reading.id])
  assert.throws(() => s.renameCategory(ideas.id, 'Reading lists'), /already a category called “Reading list”/)
  s.renameCategory(ideas.id, 'Thoughts')
  s.updateBookmark(b.id, { categoryIds: [reading.id, ideas.id] })
  s.mergeCategory(ideas.id, reading.id)
  assert.deepEqual(s.data.bookmarks[0].categoryIds, [reading.id], 'merging does not repeat a category')
  assert.equal(s.data.categories.length, 1)
  const two = s.addBookmark({ url: 'https://two.com', title: 'Two' })
  s.deleteBookmark(b.id)
  s.restoreBookmark(b, 1)
  assert.deepEqual(s.data.bookmarks.map((x) => x.id), [two.id, b.id], 'a restored bookmark goes back where it was')
  s.deleteCategory(reading.id)
  assert.deepEqual(s.data.bookmarks.find((x) => x.id === b.id)!.categoryIds, [])
  assert.ok(changes >= 9)
  const again = new Store(dir); again.load()
  assert.equal(again.data.bookmarks.length, 2, 'everything was saved')
  again.backup(); again.backup()
  assert.equal(readdirSync(join(dir, 'backups')).length, 1, 'one copy a day')
  rmSync(dir, { recursive: true })
})

test('an unreadable file is set aside, not written over', () => {
  const dir = scratch(), s = new Store(dir)
  writeFileSync(s.file, '{ broken')
  assert.throws(() => s.load(), /set aside/)
  assert.ok(readdirSync(dir).some((f) => f.includes('.unreadable-')))
  rmSync(dir, { recursive: true })
})

test('the Glaze data file is read with its settings', () => {
  const d = parseData(JSON.stringify({
    bookmarks: [{ id: 'b', url: 'https://x.com', title: 'X', categoryIds: ['c', 'missing'] }],
    categories: [{ id: 'c', name: 'Work', createdAt: 5 }],
    sync: { enabled: true, filePath: '/tmp/s.json', autoSyncMinutes: 15, lastSyncedAt: 9 },
    github: { connected: true, login: 'someone', owner: null, repo: 'bookmark-hub-backup' },
  }))
  assert.deepEqual(d.bookmarks[0].categoryIds, ['c'], 'links to missing categories are dropped')
  assert.deepEqual([d.sync.enabled, d.sync.filePath, d.sync.autoSyncMinutes], [true, '/tmp/s.json', 15])
  assert.equal(d.github.auth, null, 'the Glaze sign-in does not carry over')
})

test('the Raycast script command builds the right link', () => {
  const dir = scratch(), out = join(dir, 'opened')
  writeFileSync(join(dir, 'open'), `#!/bin/sh\nprintf '%s' "$1" > "${out}"\n`); chmodSync(join(dir, 'open'), 0o755)
  const run = (arg: string) => { execFileSync('/bin/bash', ['raycast/add-bookmark.sh', arg], { env: { ...process.env, PATH: `${dir}:/usr/bin:/bin` } }); return readFileSync(out, 'utf8') }
  assert.equal(run('example.com'), 'bookmarkhub://add?url=https%3A%2F%2Fexample.com')
  assert.equal(run('https://a.com/x?y=1 ~Reading ~Wish list | My Link'), 'bookmarkhub://add?url=https%3A%2F%2Fa.com%2Fx%3Fy%3D1&category=Reading&category=Wish%20list&title=My%20Link')
  assert.equal(run('a.com | Title first ~Ideas'), 'bookmarkhub://add?url=https%3A%2F%2Fa.com&category=Ideas&title=Title%20first')
  assert.ok(existsSync(out))
  rmSync(dir, { recursive: true })
})
