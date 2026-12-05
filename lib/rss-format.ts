export type RssResponseFormat = 'xml' | 'html'

export function rssResponseFormat(format: string | null, accept: string | null): RssResponseFormat {
  if (format === 'xml' || format === 'html') return format
  const preferences = new Map<string, number>()
  for (const part of (accept || '').toLowerCase().split(',')) {
    const [type, ...parameters] = part.trim().split(';')
    const quality = parameters.find(parameter => parameter.trim().startsWith('q='))
    const q = quality ? Number(quality.trim().slice(2)) : 1
    if (type && Number.isFinite(q) && q >= 0 && q <= 1) preferences.set(type.trim(), q)
  }
  const quality = (type: string) => preferences.get(type) ?? preferences.get(`${type.split('/')[0]}/*`) ?? preferences.get('*/*') ?? 0
  const html = quality('text/html')
  const xml = Math.max(quality('application/rss+xml'), quality('application/xml'), quality('text/xml'))
  // Wildcards, missing Accept, and ties favor feeds, so readers keep receiving RSS.
  return html > xml ? 'html' : 'xml'
}
