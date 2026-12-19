// Prints a report, or saves it as an A4 PDF, from an independent copy so the page
// behind never changes. Pages break between the blocks marked data-break="block"
// (or, for a block taller than a page, between its data-break="row" parts), and each
// element marked data-page-start begins a new page.
const page = { width: 210, height: 297, top: 14, side: 14, bottom: 18 }
const contentWidth = page.width - 2 * page.side
const contentHeight = page.height - page.top - page.bottom
// The width the report is laid out at; 720px across 182mm keeps body text near 10pt.
export const reportWidth = 720
const scale = 2
// Several pages are drawn at once, within the canvas size every browser allows.
const chunkHeight = 5000

// The built-in PDF fonts cover Latin-1 only, so the footer keeps to it.
function latin(text) {
  return String(text || '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, '')
    .trim()
}

const cssString = (text) => '"' + String(text || '').replace(/["\\]/g, '\\$&').replace(/[\n\r]/g, ' ') + '"'

// Where each page ends, in CSS pixels from the top of the report.
export function pageBreaks(total, pageHeight, { blocks = [], rows = [], starts = [] }) {
  const pages = []
  for (let y = 0; y < total;) {
    const limit = Math.min(y + pageHeight, total)
    const forced = starts.find((v) => v > y + 1 && v <= limit && v < total)
    const end = forced ??
      (limit === total
        ? total
        : blocks.findLast((v) => v <= limit && v > y + pageHeight * 0.45) ||
          rows.findLast((v) => v <= limit && v > y + pageHeight * 0.25) ||
          limit)
    pages.push([y, end])
    y = end
  }
  return pages
}

async function loadCopy(frame, node, title, printing) {
  const doc = frame.contentDocument
  doc.open()
  doc.write('<!DOCTYPE html><html><head><meta charset="utf-8"></head><body></body></html>')
  doc.close()
  doc.title = title
  for (const style of document.querySelectorAll('style,link[rel="stylesheet"]')) {
    const copy = style.cloneNode(true)
    const ready = copy.tagName === 'LINK'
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
    `@page{size:A4;margin:${page.top}mm ${page.side}mm ${page.bottom}mm;` +
    `@bottom-left{content:${cssString(title)};font:8pt sans-serif;color:#706a76}` +
    '@bottom-right{content:"Page " counter(page) " of " counter(pages);font:8pt sans-serif;color:#706a76}}' +
    'html,body{margin:0;padding:0;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    (printing
      ? '.qd-document{width:auto}[data-page-start]{break-before:page}' +
        '[data-break="block"],[data-break="row"]{break-inside:avoid}' +
        '.qd-section-title,.qd-subsection,.qd-question-head{break-after:avoid}'
      : `.qd-document{width:${reportWidth}px}`)
  doc.head.append(style)
  const copy = node.cloneNode(true)
  doc.body.append(copy)
  await Promise.all(
    [...doc.images].map((img) =>
      img.complete ? null : new Promise((resolve) => { img.onload = img.onerror = resolve })),
  )
  await doc.fonts.ready
  return copy
}

// `output` is 'print' or 'pdf'. `onProgress` hears which page is being drawn.
export async function exportReport(node, output, { title, fileName, footer, onProgress } = {}) {
  if (!node) throw Error('The document is not ready.')
  const frame = document.createElement('iframe')
  frame.title = 'Printable document'
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = `position:fixed;top:0;left:-12000px;width:${reportWidth}px;height:1000px;border:0;`
  document.body.append(frame)
  let printing = false
  try {
    const copy = await loadCopy(frame, node, title || 'Document', output === 'print')
    const view = frame.contentWindow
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
    const width = copy.offsetWidth
    const top = copy.getBoundingClientRect().top
    const total = Math.ceil(copy.getBoundingClientRect().height)
    const edges = (selector, side) =>
      [...copy.querySelectorAll(selector)]
        .map((el) => Math.round(el.getBoundingClientRect()[side] - top))
        .filter((v) => v > 0 && v < total)
        .sort((a, b) => a - b)
    const pages = pageBreaks(total, Math.floor((width * contentHeight) / contentWidth), {
      blocks: edges('[data-break="block"]', 'bottom'),
      rows: edges('[data-break="row"]', 'bottom'),
      starts: edges('[data-page-start]', 'top'),
    })
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
    pdf.setProperties({ title: latin(title) || 'Document' })
    for (let i = 0; i < pages.length;) {
      const start = pages[i][0]
      let last = i
      while (last + 1 < pages.length && pages[last + 1][1] - start <= chunkHeight) last++
      onProgress?.(i + 1, pages.length)
      const canvas = await html2canvas(copy, {
        x: 0,
        y: start,
        width,
        height: pages[last][1] - start,
        scale,
        backgroundColor: '#ffffff',
        logging: false,
      })
      for (let n = i; n <= last; n++) {
        const [from, to] = pages[n]
        const slice = document.createElement('canvas')
        slice.width = canvas.width
        slice.height = Math.max(1, Math.round((to - from) * scale))
        const context = slice.getContext('2d')
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, slice.width, slice.height)
        context.drawImage(canvas, 0, Math.round((from - start) * scale), canvas.width, slice.height, 0, 0, slice.width, slice.height)
        if (n) pdf.addPage()
        pdf.addImage(slice.toDataURL('image/jpeg', 0.9), 'JPEG', page.side, page.top, contentWidth, (contentWidth * (to - from)) / width)
        slice.width = slice.height = 0
      }
      canvas.width = canvas.height = 0
      i = last + 1
    }
    const note = latin(footer || title)
    for (let n = 1; n <= pages.length; n++) {
      pdf.setPage(n)
      pdf.setDrawColor(227, 221, 232)
      pdf.setLineWidth(0.2)
      pdf.line(page.side, page.height - page.bottom + 5, page.width - page.side, page.height - page.bottom + 5)
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(8)
      pdf.setTextColor(112, 106, 118)
      if (note) pdf.text(note.length > 110 ? note.slice(0, 107) + '...' : note, page.side, page.height - page.bottom + 10)
      pdf.text('Page ' + n + ' of ' + pages.length, page.width - page.side, page.height - page.bottom + 10, { align: 'right' })
    }
    pdf.save((fileName || 'document').replace(/[^\p{L}\p{N}._-]+/gu, '-') + '.pdf')
  } finally {
    if (!printing) frame.remove()
  }
}
