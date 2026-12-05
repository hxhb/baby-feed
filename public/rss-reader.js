/* No credentials are embedded in the document or sent to third parties. */
(() => {
  function xmlUrl() {
    const url = new URL(window.location.href)
    url.searchParams.set('format', 'xml')
    url.hash = ''
    return url.toString()
  }

  document.querySelector('[data-action="xml"]')?.addEventListener('click', () => {
    window.location.assign(xmlUrl())
  })

  document.querySelector('[data-action="copy"]')?.addEventListener('click', async () => {
    const status = document.getElementById('copy-status')
    try {
      await navigator.clipboard.writeText(xmlUrl())
      if (status) status.textContent = '订阅链接已复制，可粘贴到 RSS 阅读器中。'
    } catch {
      const manual = document.getElementById('manual-copy')
      const field = document.getElementById('feed-address')
      if (manual && field instanceof HTMLTextAreaElement) {
        manual.hidden = false
        field.value = xmlUrl()
        field.focus()
        field.select()
      }
      if (status) status.textContent = '请手动复制下方完整订阅地址。'
    }
  })

  function revealDate(date) {
    const details = document.getElementById(`day-${date}`)?.querySelector('details')
    if (details) details.open = true
    document.querySelectorAll('.date-link').forEach(link => {
      link.classList.toggle('current', link.getAttribute('data-day') === date)
    })
  }
  document.querySelectorAll('[data-day]').forEach(link => {
    link.addEventListener('click', () => revealDate(link.getAttribute('data-day')))
  })
  if (/^#day-\d{4}-\d{2}-\d{2}$/.test(window.location.hash)) revealDate(window.location.hash.slice(5))
  window.addEventListener('hashchange', () => {
    if (/^#day-\d{4}-\d{2}-\d{2}$/.test(window.location.hash)) revealDate(window.location.hash.slice(5))
  })
})()
