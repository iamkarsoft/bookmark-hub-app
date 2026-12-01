import { useEffect, useState } from 'react'
import { formatBytes, formatDateTime, QUICK_ADD } from '../shared/logic.ts'
import { AUTO_SYNC, type Theme } from '../shared/types.ts'
import { backupNow, boot, call, exportFile, fail, importFile, importGlaze, toast, useStore } from './store.ts'
import { Icon, Toast } from './ui.tsx'

const base = (p: string) => p.split('/').pop() || p

export function Settings() {
  const { ready, data, status } = useStore()
  useEffect(() => {
    document.documentElement.classList.add('settingswin')
    boot()
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(document.activeElement instanceof HTMLInputElement)) call('settings.close') }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [])
  if (!ready || !data || !status) return null
  const s = data.sync
  return <div className="settings"><div className="drag"><h1>Settings</h1></div>
    <div className="scroll"><div className="sections">
      <section>
        <h2>Syncing</h2>
        <p className="muted">Keeps a JSON file up to date with every change. Put it in iCloud Drive or Dropbox to keep a copy there.</p>
        <div className="card">
          {s.enabled && s.filePath ? <>
            <div className="grow min"><b>Syncing to</b><div className="mono" title={s.filePath}>{base(s.filePath)}</div>
              <small className={s.error ? 'warn' : 'muted'}>{s.error ? `Could not write it: ${s.error}` : s.lastSyncedAt ? `Last synced ${formatDateTime(s.lastSyncedAt)}${s.lastSyncedSize ? ` · ${formatBytes(s.lastSyncedSize)}` : ''}` : 'Not synced yet'}</small></div>
            <button onClick={() => call('sync.now').then(() => toast('Synced'), fail)}>Sync Now</button>
            <button onClick={() => call('sync.disable').then(() => toast('Syncing is off'), fail)}>Turn Off</button>
          </> : <>
            <div className="grow"><b>Not syncing</b><small className="muted">Choose a file to keep in step with your bookmarks.</small></div>
            <button onClick={() => call('sync.enable').then((ok) => { if (ok) toast('Syncing is on') }, fail)}>Turn On…</button>
          </>}
        </div>
        {s.enabled && s.filePath && <div className="card">
          <div className="grow"><b>Sync automatically</b><small className="muted">Writes the file again on a schedule, on top of every change.</small></div>
          <select aria-label="Sync automatically" value={s.autoSyncMinutes} onChange={(e) => call('sync.auto', Number(e.target.value)).catch(fail)}>
            {AUTO_SYNC.map((m) => <option key={m} value={m}>{m === 0 ? 'Off' : m === 60 ? 'Every hour' : `Every ${m} minutes`}</option>)}
          </select>
        </div>}
      </section>

      <section>
        <h2>Backup</h2>
        <p className="muted">Save everything to a file, or bring in one. Importing adds what is new and keeps what you have.</p>
        <div className="card"><div className="grow"><b>Backup file</b><small className="muted">A JSON file of your bookmarks and categories.</small></div>
          <button onClick={exportFile}>Export…</button><button onClick={importFile}>Import…</button></div>
        {status.glaze && <div className="card"><div className="grow"><b>Glaze version</b><small className="muted">Copies your bookmarks, categories, sync file and GitHub repository. The Glaze app is only read.</small></div>
          <button onClick={importGlaze}>Import from Glaze</button></div>}
      </section>

      <GitHubSection />

      <section>
        <h2>Raycast</h2>
        <p className="muted">Add links from Raycast with the “Add Bookmark” script command: <code>https://example.com ~Reading ~Ideas | My title</code>. The categories and title are optional.</p>
        <div className="card"><div className="grow"><b>“Add Bookmark” script command</b><small className="muted">Save it into a folder Raycast watches for script commands.</small></div>
          <button className="primary" onClick={() => call('raycast.install').then((p) => { if (p) toast(`Saved ${base(p)}`) }, fail)}>Install…</button></div>
        <div className="card"><code className="grow min mono">{QUICK_ADD}</code>
          <button onClick={() => call('copy', QUICK_ADD).then(() => toast('Command copied'), fail)}>Copy</button></div>
        <p className="muted">For Alfred, a terminal or any script. Repeat <code>category=</code> for more than one.</p>
      </section>

      <section>
        <h2>Appearance</h2>
        <div className="card"><b className="grow">Theme</b>
          <div className="seg" role="radiogroup" aria-label="Theme">{(['system', 'light', 'dark'] as Theme[]).map((t) => <button key={t} role="radio" aria-checked={data.theme === t} className={data.theme === t ? 'on' : ''} onClick={() => call('theme', t).catch(fail)}>{t === 'system' ? 'Auto' : t[0].toUpperCase() + t.slice(1)}</button>)}</div></div>
      </section>

      <section>
        <h2>Your data</h2>
        <div className="card"><div className="grow min"><b>Stored on this Mac</b><small className="muted mono" title={status.dataDir}>{status.dataDir.replace(/^\/Users\/[^/]+/, '~')}</small></div>
          <button onClick={() => call('data.reveal').catch(fail)}>Show in Finder</button></div>
      </section>
    </div></div>
    <Toast />
  </div>
}

function GitHubSection() {
  const { data, status } = useStore(), g = data!.github
  const [token, setToken] = useState(''), [useToken, setUseToken] = useState(false), [repo, setRepo] = useState(g.repo), [owners, setOwners] = useState<string[] | null>(null), [busy, setBusy] = useState(false)
  useEffect(() => setRepo(g.repo), [g.repo])
  useEffect(() => { setOwners(null); if (g.auth) call('gh.owners').then(setOwners, () => setOwners(null)) }, [g.auth, g.login])
  const connect = (how: 'gh' | 'token') => { setBusy(true); call('gh.connect', how, token).then((l) => { toast(`Connected as @${l}`); setToken('') }, fail).finally(() => setBusy(false)) }
  const saveRepo = () => { if (repo.trim() !== g.repo) call('gh.set', { repo }).catch((e) => { setRepo(g.repo); fail(e) }) }
  const owner = g.owner ?? g.login ?? '', list = [...new Set([...(owners ?? [g.login ?? '']), owner].filter(Boolean))]
  return <section>
    <h2>GitHub backup</h2>
    <p className="muted">Saves <code>bookmarks.json</code> to a private repository, which is made for you if it does not exist. Public repositories are refused.</p>
    {g.auth ? <>
      <div className="card"><Icon n="github" /><div className="grow"><b>@{g.login}</b><small className="muted">{g.auth === 'gh' ? 'Signed in through the GitHub CLI' : 'Signed in with a token, kept in your keychain'}</small></div>
        <button onClick={() => call('gh.disconnect').catch(fail)}>Disconnect</button></div>
      <div className="card col">
        <div className="row"><label className="stack grow">Store under<select value={owner} onChange={(e) => call('gh.set', { owner: e.target.value }).catch(fail)}>
          {list.map((o) => <option key={o} value={o}>{o === g.login ? `${o} (personal)` : o}</option>)}</select></label>
          <label className="stack grow">Repository<input value={repo} onChange={(e) => setRepo(e.target.value)} onBlur={saveRepo} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} spellCheck={false} /></label></div>
        <div className="row"><small className="grow muted">{g.lastBackupAt ? `Last backed up ${formatDateTime(g.lastBackupAt)}` : 'Not backed up yet'}
          {g.lastBackupUrl && <> · <button className="link" onClick={() => call('bookmark.open', g.lastBackupUrl!).catch(fail)}>Open repository</button></>}</small>
          <button className="primary" disabled={status!.githubBusy || !repo.trim()} onClick={async () => { if (repo.trim() !== g.repo) { try { await call('gh.set', { repo }) } catch (e) { return fail(e) } } backupNow() }}>{status!.githubBusy ? 'Backing Up…' : 'Back Up Now'}</button></div>
      </div>
    </> : <div className="card col">
      {status!.gh && !useToken ? <div className="row"><div className="grow"><b>Not connected</b><small className="muted">Uses the account you signed in to with <code>gh auth login</code>.</small></div>
        <button className="primary" disabled={busy} onClick={() => connect('gh')}>Connect with GitHub CLI</button></div>
        : <div className="row"><label className="stack grow">Fine-grained token with Contents: read and write (and Administration to create the repository)<input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" /></label>
          <button className="primary end" disabled={busy || !token.trim()} onClick={() => connect('token')}>Connect</button></div>}
      {status!.gh && <button className="link start" onClick={() => setUseToken(!useToken)}>{useToken ? 'Use the GitHub CLI instead' : 'Use a token instead'}</button>}
    </div>}
  </section>
}
