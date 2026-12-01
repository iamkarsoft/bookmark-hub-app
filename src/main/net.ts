const TIMEOUT = 6000, MAX_BYTES = 200_000
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' }

export function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m }
    return NAMED[e.toLowerCase()] ?? m
  })
}
/** The page's `<title>`, or its og:title when the title tag is empty. */
export function titleFromHtml(html: string): string | null {
  const pick = (s: string | undefined) => (s ? decodeEntities(s).replace(/\s+/g, ' ').trim() : '')
  const t = pick(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1])
  if (t) return t
  const og = html.match(/<meta[^>]+property=["']og:title["'][^>]*>/i)?.[0].match(/content=["']([^"']*)["']/i)?.[1]
  return pick(og) || null
}

/** Reads the start of the page, stopping once the title has gone by. Returns null on any failure. */
export async function fetchTitle(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT), redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', Accept: 'text/html' } })
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('html') || !r.body) return null
    const reader = r.body.getReader(), dec = new TextDecoder()
    let html = '', n = 0
    try {
      while (n < MAX_BYTES) {
        const { done, value } = await reader.read()
        if (done) break
        n += value.byteLength
        html += dec.decode(value, { stream: true })
        if (/<\/head>|<body[\s>]/i.test(html)) break
      }
    } finally { reader.cancel().catch(() => {}) }
    return titleFromHtml(html)
  } catch { return null }
}
