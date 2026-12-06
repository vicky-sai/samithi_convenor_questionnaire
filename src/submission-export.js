// Create an expanded, independent copy so printing never changes the reading position.
export async function exportReading(node, output, name) {
  const frame = document.createElement('iframe')
  frame.title = 'Printable submission'
  frame.style.cssText =
    'position:fixed;top:0;left:-12000px;width:820px;height:1000px;border:0;'
  document.body.append(frame)
  let printing = false
  try {
    const doc = frame.contentDocument,
      view = frame.contentWindow
    doc.title = name
    for (const style of document.querySelectorAll(
      'style,link[rel="stylesheet"]',
    )) {
      const copy = style.cloneNode(true)
      const ready =
        copy.tagName === 'LINK'
          ? new Promise((resolve, reject) => {
              copy.onload = resolve
              copy.onerror = () => reject(Error('Unable to load print styles.'))
            })
          : null
      doc.head.append(copy)
      if (ready) await ready
    }
    const style = doc.createElement('style')
    style.textContent =
      '@page{size:A4;margin:12mm}body{background:white;margin:0;padding:8px}.st-document{border:none}.st-document details>summary{list-style:none}.st-section,.st-subsection,.st-cover{break-inside:auto}.st-answer,tr{break-inside:avoid}.st-table-scroll{overflow:visible}.st-records{width:100%;min-width:0;table-layout:fixed;overflow-wrap:anywhere}.st-records th,.st-records td{min-width:0;padding:4px}.st-cover dl{grid-template-columns:repeat(2,minmax(0,1fr))}.st-section>summary svg{display:none}'
    doc.head.append(style)
    const clone = node.cloneNode(true)
    clone.querySelectorAll('[data-reader-control]').forEach((el) => el.remove())
    clone.querySelectorAll('details').forEach((d) => (d.open = true))
    doc.body.append(clone)
    await doc.fonts.ready
    if (output === 'print') {
      view.addEventListener('afterprint', () => frame.remove(), { once: true })
      printing = true
      view.focus()
      view.print()
      return
    }
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
      import('html2canvas'),
      import('jspdf'),
    ])
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
    pdf.setProperties({ title: name })
    const width = clone.clientWidth,
      pageHeight = Math.floor((width * 273) / 186)
    const top = clone.getBoundingClientRect().top
    const breaks = [
      ...clone.querySelectorAll('.st-cover,summary,.st-answer,tr,.st-outcomes'),
    ]
      .map((el) => Math.ceil(el.getBoundingClientRect().bottom - top))
      .sort((a, b) => a - b)
    // Render one page at a time, breaking at answer or table-row boundaries when possible.
    for (let y = 0; y < clone.scrollHeight;) {
      const limit = Math.min(y + pageHeight, clone.scrollHeight)
      const end =
        limit === clone.scrollHeight
          ? limit
          : breaks.findLast((v) => v <= limit && v > y + pageHeight * 0.35) ||
            limit
      const canvas = await html2canvas(clone, {
        x: 0,
        y,
        width,
        height: end - y,
        scale: 1.6,
        backgroundColor: '#ffffff',
        logging: false,
      })
      if (y) pdf.addPage()
      pdf.addImage(
        canvas.toDataURL('image/jpeg', 0.92),
        'JPEG',
        12,
        12,
        186,
        (186 * (end - y)) / width,
      )
      canvas.width = canvas.height = 0
      y = end
    }
    pdf.save(name.replace(/[^\p{L}\p{N}._-]+/gu, '-') + '.pdf')
  } finally {
    if (!printing) frame.remove()
  }
}
