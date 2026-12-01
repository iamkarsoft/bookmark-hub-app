import { useEffect, useMemo, useRef } from 'react'
import { isSameCategoryName, shortDateTime } from '../shared/logic.ts'
import type { Bookmark, Category, MenuItem } from '../shared/types.ts'
import { BookmarkDialog, CategoryDialog } from './Dialogs.tsx'
import { ask, backupNow, boot, call, copyLink, deleteBookmark, exportFile, fail, go, importFile, importGlaze, menu, menuHandlers, openBookmark, syncNow, toast, useStore } from './store.ts'
import { Ask, Favicon, Icon, Toast } from './ui.tsx'

export function App() {
  const ready = useStore((s) => s.ready), dialog = useStore((s) => s.dialog)
  useEffect(() => {
    Object.assign(menuHandlers, {
      add: () => useStore.setState({ dialog: { t: 'bookmark' } }),
      'new-category': () => useStore.setState({ dialog: { t: 'category' } }),
      find: () => { const s = document.getElementById('search') as HTMLInputElement | null; s?.focus(); s?.select() },
      sync: syncNow, github: backupNow, import: importFile, export: exportFile,
      'go:all': () => go('all'), 'go:uncategorized': () => go('uncategorized'),
    })
    boot()
  }, [])
  if (!ready) return null
  return <div className="app"><Sidebar /><main><List /></main>
    {dialog?.t === 'bookmark' && <BookmarkDialog key={dialog.id ?? 'new'} id={dialog.id} />}
    {dialog?.t === 'category' && <CategoryDialog id={dialog.id} />}
    <Ask /><Toast /></div>
}

/** Rename, Merge Into (similar names first) and Delete. */
async function categoryMenu(c: Category, cats: Category[], e: React.MouseEvent) {
  const others = cats.filter((x) => x.id !== c.id).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  const similar = others.filter((x) => isSameCategoryName(x.name, c.name)), rest = others.filter((x) => !isSameCategoryName(x.name, c.name))
  const merge: MenuItem[] = [...similar.map((x) => ({ id: 'merge:' + x.id, label: x.name, sublabel: 'Similar name' })), ...(similar.length && rest.length ? ['-' as const] : []), ...rest.map((x) => ({ id: 'merge:' + x.id, label: x.name }))]
  const a = await menu([{ id: 'rename', label: 'Rename…' }, ...(merge.length ? [{ label: 'Merge Into', submenu: merge }] : []), '-', { id: 'delete', label: 'Delete…' }], e)
  if (a === 'rename') useStore.setState({ dialog: { t: 'category', id: c.id } })
  else if (a?.startsWith('merge:')) {
    const t = cats.find((x) => x.id === a.slice(6))!
    // The new data can arrive before the call returns, so note the view first.
    const viewing = useStore.getState().view === c.id
    try { await call('category.merge', c.id, t.id); if (viewing) go(t.id); toast(`Merged “${c.name}” into “${t.name}”`) } catch (err) { fail(err) }
  } else if (a === 'delete') {
    const n = useStore.getState().data!.bookmarks.filter((b) => b.categoryIds.includes(c.id)).length
    if (!(await ask(`Delete “${c.name}”?`, n ? `Its ${n === 1 ? 'bookmark stays' : `${n} bookmarks stay`} in All Bookmarks.` : 'It has no bookmarks.', 'Delete'))) return
    try { await call('category.delete', c.id) } catch (err) { fail(err) }
  }
}

function Nav({ on, icon, label, count, onClick, onMenu }: { on: boolean; icon: string; label: string; count?: number; onClick(): void; onMenu?: (e: React.MouseEvent) => void }) {
  return <div className={`nav ${on ? 'on' : ''}`} role="button" tabIndex={0} aria-current={on ? 'page' : undefined} onClick={onClick} onKeyDown={(e) => { if (e.key === 'Enter') onClick() }} onContextMenu={onMenu && ((e) => { e.preventDefault(); onMenu(e) })}>
    <Icon n={icon} /><span className="label">{label}</span>
    {onMenu && <button className="tool small more" aria-label={`${label} actions`} onClick={(e) => { e.stopPropagation(); onMenu(e) }}><Icon n="more" s={14} /></button>}
    <small>{count ?? ''}</small></div>
}

function Sidebar() {
  const { data, status, view, catQuery, sortAsc } = useStore(), d = data!
  const counts = useMemo(() => { const m: Record<string, number> = {}; for (const b of d.bookmarks) for (const id of b.categoryIds) m[id] = (m[id] ?? 0) + 1; return m }, [d.bookmarks])
  const loose = d.bookmarks.filter((b) => !b.categoryIds.length).length
  const cats = useMemo(() => {
    const q = catQuery.trim().toLowerCase(), s = [...d.categories].sort((a, b) => (sortAsc ? 1 : -1) * a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    return q ? s.filter((c) => c.name.toLowerCase().includes(q)) : s
  }, [d.categories, catQuery, sortAsc])
  const s = d.sync, g = d.github
  return <nav className="side"><div className="drag" />
    <label className="field small"><Icon n="search" s={13} /><input placeholder="Search categories" value={catQuery} onChange={(e) => useStore.setState({ catQuery: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') useStore.setState({ catQuery: '' }) }} /></label>
    <div className="scroll">
      <Nav on={view === 'all'} icon="bookmark" label="All Bookmarks" count={d.bookmarks.length} onClick={() => go('all')} />
      {loose > 0 && <Nav on={view === 'uncategorized'} icon="inbox" label="Uncategorized" count={loose} onClick={() => go('uncategorized')} />}
      <h4>Categories<span>
        <button className="tool small" aria-label={sortAsc ? 'Sort Z to A' : 'Sort A to Z'} title={sortAsc ? 'Sort Z to A' : 'Sort A to Z'} onClick={() => useStore.setState({ sortAsc: !sortAsc })}><Icon n={sortAsc ? 'az' : 'za'} s={13} /></button>
        <button className="tool small" aria-label="New category" title="New category" onClick={() => useStore.setState({ dialog: { t: 'category' } })}><Icon n="plus" s={13} /></button></span></h4>
      {cats.map((c) => <Nav key={c.id} on={view === c.id} icon="folder" label={c.name} count={counts[c.id] ?? 0} onClick={() => go(c.id)} onMenu={(e) => categoryMenu(c, d.categories, e)} />)}
      {!d.categories.length && <p className="hint">Group bookmarks by topic. A bookmark can be in several.</p>}
      {!!d.categories.length && !cats.length && <p className="hint">No category matches.</p>}
    </div>
    <div className="foot">
      <button className="nav" onClick={syncNow}><Icon n="sync" /><span className="two"><span>{s.enabled ? 'Sync Now' : 'Turn On Sync…'}</span>
        {s.enabled && <small className={s.error ? 'warn' : ''}>{s.error ? 'Sync file problem' : s.lastSyncedAt ? `Synced ${shortDateTime(s.lastSyncedAt)}` : 'Not synced yet'}</small>}</span></button>
      <button className="nav" onClick={backupNow} disabled={status?.githubBusy}><span className={status?.githubBusy ? 'spin' : ''}><Icon n="upload" /></span><span className="two"><span>{g.auth ? 'Back Up to GitHub' : 'Back Up to GitHub…'}</span>
        {g.auth && <small>{g.lastBackupAt ? `Backed up ${shortDateTime(g.lastBackupAt)}` : 'Not backed up yet'}</small>}</span></button>
    </div>
  </nav>
}

function bookmarkMenu(b: Bookmark, e: React.MouseEvent) {
  menu([{ id: 'open', label: 'Open in Browser' }, { id: 'copy', label: 'Copy Link' }, { id: 'edit', label: 'Edit…' }, '-', { id: 'delete', label: 'Delete' }], e).then((a) => {
    if (a === 'open') openBookmark(b)
    else if (a === 'copy') copyLink(b)
    else if (a === 'edit') useStore.setState({ dialog: { t: 'bookmark', id: b.id } })
    else if (a === 'delete') deleteBookmark(b)
  }, fail)
}

function List() {
  const { data, status, view, query, flash } = useStore(), d = data!
  const names = useMemo(() => new Map(d.categories.map((c) => [c.id, c.name])), [d.categories])
  const shown = useMemo(() => {
    const scoped = view === 'all' ? d.bookmarks : view === 'uncategorized' ? d.bookmarks.filter((b) => !b.categoryIds.length) : d.bookmarks.filter((b) => b.categoryIds.includes(view))
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return scoped
    return scoped.filter((b) => { const hay = `${b.title} ${b.url} ${b.categoryIds.map((id) => names.get(id) ?? '').join(' ')}`.toLowerCase(); return words.every((w) => hay.includes(w)) })
  }, [d.bookmarks, view, query, names])
  // A category deleted elsewhere falls back to All Bookmarks.
  useEffect(() => { if (view !== 'all' && view !== 'uncategorized' && !names.has(view)) go('all') }, [view, names])
  const title = view === 'all' ? 'All Bookmarks' : view === 'uncategorized' ? 'Uncategorized' : names.get(view) ?? 'All Bookmarks'
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (flash) listRef.current?.querySelector(`[data-id="${flash}"]`)?.scrollIntoView({ block: 'nearest' }) }, [flash, shown])
  const emptyLib = !d.bookmarks.length && !d.categories.length

  return <div className="list">
    <header className="bar">
      <div className="title"><h1>{title}</h1><small>{shown.length} {shown.length === 1 ? 'bookmark' : 'bookmarks'}</small></div>
      <label className="field search"><Icon n="search" s={14} /><input id="search" placeholder="Search" value={query} onChange={(e) => useStore.setState({ query: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') { useStore.setState({ query: '' }); e.currentTarget.blur() } }} />
        {query && <button className="tool small" aria-label="Clear search" onClick={() => useStore.setState({ query: '' })}><Icon n="x" s={12} /></button>}</label>
      <button className="tool" aria-label="Add bookmark" title="Add bookmark (⌘N)" onClick={() => useStore.setState({ dialog: { t: 'bookmark' } })}><Icon n="plus" s={18} /></button>
      <button className="tool" aria-label="Settings" title="Settings (⌘,)" onClick={() => call('settings.open')}><Icon n="gear" s={17} /></button>
    </header>
    <div className="scroll" ref={listRef}>
      {shown.map((b) => <div key={b.id} data-id={b.id} className={`row ${flash === b.id ? 'flash' : ''}`} onClick={() => openBookmark(b)} onContextMenu={(e) => { e.preventDefault(); bookmarkMenu(b, e) }} title={b.url}>
        <Favicon url={b.url} />
        <div className="text"><div className="t">{b.title}</div><div className="u">{b.url}</div></div>
        <div className="chips">{b.categoryIds.map((id) => names.get(id)).filter(Boolean).map((n) => <span key={n} className="chip">{n}</span>)}</div>
        <button className="tool small more" aria-label="Bookmark actions" onClick={(e) => { e.stopPropagation(); bookmarkMenu(b, e) }}><Icon n="more" /></button>
      </div>)}
      {!shown.length && <div className="empty">
        <Icon n="bookmark" s={30} />
        <p>{query.trim() ? 'No bookmarks match your search.' : emptyLib ? 'No bookmarks yet.' : 'No bookmarks here yet.'}</p>
        {!query.trim() && <div className="row"><button className="primary" onClick={() => useStore.setState({ dialog: { t: 'bookmark' } })}><Icon n="plus" s={14} />Add Bookmark</button>
          {emptyLib && status?.glaze && <button onClick={importGlaze}>Import from Glaze</button>}</div>}
      </div>}
    </div>
  </div>
}
