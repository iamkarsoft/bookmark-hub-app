import { useEffect, useRef, useState, type ReactNode } from 'react'
import { hostOf } from '../shared/logic.ts'
import { useStore } from './store.ts'

// Lucide shapes. "c:x,y,r" draws a circle; anything else is a path.
const ICONS: Record<string, string[]> = {
  bookmark: ['m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z'],
  inbox: ['M22 12h-6l-2 3h-4l-2-3H2', 'M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z'],
  folder: ['M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z'],
  plus: ['M5 12h14', 'M12 5v14'],
  search: ['c:11,11,8', 'm21 21-4.3-4.3'],
  gear: ['M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z', 'c:12,12,3'],
  sync: ['M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8', 'M21 3v5h-5', 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16', 'M8 16H3v5'],
  upload: ['M12 13v8', 'M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242', 'm8 17 4-4 4 4'],
  more: ['c:12,12,1', 'c:19,12,1', 'c:5,12,1'],
  globe: ['c:12,12,10', 'M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20', 'M2 12h20'],
  az: ['m3 16 4 4 4-4', 'M7 20V4', 'M20 8h-5', 'M15 10V6.5a2.5 2.5 0 0 1 5 0V10', 'M15 14h5l-5 6h5'],
  za: ['m3 8 4-4 4 4', 'M7 4v16', 'M20 8h-5', 'M15 10V6.5a2.5 2.5 0 0 1 5 0V10', 'M15 14h5l-5 6h5'],
  check: ['M20 6 9 17l-5-5'],
  x: ['M18 6 6 18', 'm6 6 12 12'],
  github: ['M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4', 'M9 18c-4.51 2-5-2-7-2'],
}
export function Icon({ n, s = 16 }: { n: string; s?: number }) {
  return <svg className="icon" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {(ICONS[n] ?? []).map((d, i) => { if (!d.startsWith('c:')) return <path key={i} d={d} />; const [cx, cy, r] = d.slice(2).split(','); return <circle key={i} cx={cx} cy={cy} r={r} /> })}
  </svg>
}

/** The site's icon, or a globe when it has none. */
export function Favicon({ url }: { url: string }) {
  const [bad, setBad] = useState(false), host = hostOf(url)
  if (bad || !/^https?:/i.test(url)) return <span className="fav none"><Icon n="globe" s={15} /></span>
  return <img className="fav" alt="" src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`} onError={() => setBad(true)} referrerPolicy="no-referrer" />
}

export function Modal({ title, children, onClose, onSubmit, submit, busy, disabled, wide }: { title: string; children: ReactNode; onClose(): void; onSubmit(): void; submit: string; busy?: string | false; disabled?: boolean; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) { e.preventDefault(); onClose() } }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [onClose, busy])
  return <div className="veil" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
    <form className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-label={title} onSubmit={(e) => { e.preventDefault(); if (!disabled && !busy) onSubmit() }}>
      <h2>{title}</h2>
      {children}
      <div className="row end"><button type="button" onClick={onClose} disabled={!!busy}>Cancel</button><button className="primary" type="submit" disabled={disabled || !!busy}>{busy || submit}</button></div>
    </form>
  </div>
}

export function Ask() {
  const a = useStore((s) => s.ask), ok = useRef<HTMLButtonElement>(null)
  useEffect(() => { ok.current?.focus() }, [a])
  if (!a) return null
  return <Modal title={a.title} onClose={() => a.done(false)} onSubmit={() => a.done(true)} submit={a.confirm}><p className="muted">{a.body}</p></Modal>
}

export function Toast() {
  const t = useStore((s) => s.toast)
  useEffect(() => {
    if (!t) return
    const id = setTimeout(() => { if (useStore.getState().toast?.n === t.n) useStore.setState({ toast: null }) }, t.undo ? 6000 : t.bad ? 5000 : 2600)
    return () => clearTimeout(id)
  }, [t])
  if (!t) return null
  return <div className={`toast ${t.bad ? 'bad' : ''}`} role={t.bad ? 'alert' : 'status'}><span>{t.text}</span>
    {t.undo && <button className="link" onClick={() => { t.undo!(); useStore.setState({ toast: null }) }}>Undo</button>}</div>
}
