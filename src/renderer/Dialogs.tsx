import { useMemo, useState } from 'react'
import { findCategoryByName } from '../shared/logic.ts'
import { call, fail, toast, useStore } from './store.ts'
import { Icon, Modal } from './ui.tsx'

const close = () => useStore.setState({ dialog: null })

export function BookmarkDialog({ id }: { id?: string }) {
  const { data, view } = useStore(), d = data!, editing = id ? d.bookmarks.find((b) => b.id === id) : undefined
  const [url, setUrl] = useState(editing?.url ?? ''), [title, setTitle] = useState(editing?.title ?? '')
  const [ids, setIds] = useState<string[]>(editing?.categoryIds ?? (view !== 'all' && view !== 'uncategorized' ? [view] : []))
  const [filter, setFilter] = useState(''), [busy, setBusy] = useState<string | false>(false)
  const cats = useMemo(() => [...d.categories].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })), [d.categories])
  const q = filter.trim(), shown = q ? cats.filter((c) => c.name.toLowerCase().includes(q.toLowerCase())) : cats
  const exists = q ? findCategoryByName(d.categories, q) : undefined
  const toggle = (cid: string) => setIds((xs) => (xs.includes(cid) ? xs.filter((x) => x !== cid) : [...xs, cid]))
  /** Typing a name that matches a category ticks it; a new name makes the category. */
  async function addTyped() {
    if (!q) return
    try { const c = exists ?? (await call('category.add', q)); setIds((xs) => (xs.includes(c.id) ? xs : [...xs, c.id])); setFilter('') } catch (e) { fail(e) }
  }
  async function save() {
    setBusy(editing ? 'Saving…' : title.trim() ? 'Adding…' : 'Getting title…')
    try {
      if (editing) await call('bookmark.update', editing.id, { url, title, categoryIds: ids })
      else { const b = await call('bookmark.add', { url, title, categoryIds: ids }); toast(`Added “${b.title}”`) }
      close()
    } catch (e) { fail(e); setBusy(false) }
  }
  return <Modal title={editing ? 'Edit Bookmark' : 'Add Bookmark'} submit={editing ? 'Save' : 'Add'} busy={busy} disabled={!url.trim()} onClose={close} onSubmit={save} wide>
    <label className="stack">Link<input autoFocus type="text" inputMode="url" placeholder="https://example.com" value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} /></label>
    <label className="stack">Title<input placeholder={editing ? 'The site name when left blank' : 'Fetched from the page when left blank'} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
    <div className="stack"><span>Categories <span className="muted">{ids.length ? `· ${ids.length} chosen` : ''}</span></span>
      <div className="picker">
        <label className="field small"><Icon n="search" s={13} /><input aria-label="Find or add a category" placeholder="Find or add a category" value={filter} onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (shown.length === 1 && !exists) toggle(shown[0].id); else addTyped() } }} /></label>
        <div className="opts">
          {shown.map((c) => <label key={c.id} className="opt"><input type="checkbox" checked={ids.includes(c.id)} onChange={() => toggle(c.id)} />{c.name}</label>)}
          {q && !exists && <button type="button" className="opt add" onClick={addTyped}><Icon n="plus" s={13} />New category “{q}”</button>}
          {!cats.length && !q && <p className="muted pad">No categories yet. Type a name above to make one.</p>}
        </div>
      </div>
    </div>
  </Modal>
}

export function CategoryDialog({ id }: { id?: string }) {
  const d = useStore((s) => s.data)!, c = id ? d.categories.find((x) => x.id === id) : undefined
  const [name, setName] = useState(c?.name ?? ''), [busy, setBusy] = useState<string | false>(false)
  const similar = !c && name.trim() ? findCategoryByName(d.categories, name) : undefined
  async function save() {
    setBusy(c ? 'Renaming…' : 'Creating…')
    try {
      if (c) await call('category.rename', c.id, name)
      else { const x = await call('category.add', name); useStore.setState({ view: x.id }) }
      close()
    } catch (e) { fail(e); setBusy(false) }
  }
  return <Modal title={c ? 'Rename Category' : 'New Category'} submit={c ? 'Rename' : similar ? 'Open It' : 'Create'} busy={busy} disabled={!name.trim()} onClose={close} onSubmit={save}>
    <label className="stack">Name<input autoFocus placeholder="Reading list" value={name} onChange={(e) => setName(e.target.value)} /></label>
    {similar && <p className="muted">You already have “{similar.name}”.</p>}
  </Modal>
}
