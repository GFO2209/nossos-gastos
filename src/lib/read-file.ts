// Abre o arquivo da fatura neste aparelho. Nada é enviado: PDF, planilha e reconhecimento de imagem rodam aqui.
// As bibliotecas são grandes e só são baixadas na primeira importação.
import { parseCsv, parseTable, parseText, toLines, type Piece, type Statement, type TextLine } from './statement.ts'

export class ReadError extends Error {
  password: boolean
  constructor(message: string, password = false) { super(message); this.password = password }
}
export interface ReadResult { statement: Statement; hash: string; ocr: boolean }
type Progress = (text: string) => void

export const ACCEPT = '.pdf,.jpg,.jpeg,.png,.csv,.xlsx,application/pdf,image/jpeg,image/png,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const MAX = 25 * 1024 * 1024
const PAGES = 40
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')

export async function readStatement(file: File, today: string, progress: Progress, password?: string): Promise<ReadResult> {
  if (file.size > MAX) throw new ReadError('O arquivo passa de 25 MB. Envie um menor.')
  const bytes = await file.arrayBuffer()
  if (!bytes.byteLength) throw new ReadError('O arquivo está vazio.')
  const hash = hex(await crypto.subtle.digest('SHA-256', bytes))
  const head = new Uint8Array(bytes.slice(0, 8))
  const starts = (...b: number[]) => b.every((x, i) => head[i] === x)
  let statement: Statement
  let ocr = false
  // o conteúdo decide, não a extensão
  if (starts(0x25, 0x50, 0x44, 0x46)) ({ statement, ocr } = await readPdf(bytes, today, progress, password))
  else if (starts(0xff, 0xd8, 0xff) || starts(0x89, 0x50, 0x4e, 0x47)) {
    ocr = true
    statement = parseText(await readImage(await toCanvas(file), progress), today)
  } else if (starts(0x50, 0x4b)) statement = await readSheet(bytes, today, progress)
  else if (starts(0xd0, 0xcf, 0x11, 0xe0)) throw new ReadError('Planilha .xls antiga não é aceita. Salve como .xlsx ou .csv e tente de novo.')
  else {
    let text = ''
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { text = new TextDecoder('windows-1252').decode(bytes) }
    if (/[\u0000-\u0008]/.test(text.slice(0, 2000))) throw new ReadError('Arquivo não reconhecido. Use PDF, JPG, PNG, CSV ou XLSX.')
    statement = parseTable(parseCsv(text.replace(/^\ufeff/, '')), today)
  }
  if (!statement.lines.length) throw new ReadError(ocr
    ? 'Não encontramos lançamentos na imagem. Use uma foto nítida, reta e com a lista inteira, ou o PDF da fatura.'
    : 'Não encontramos lançamentos neste arquivo. Confira se é a fatura completa.')
  return { statement, hash, ocr }
}

// ---------------------------------------------------------------- PDF

async function readPdf(bytes: ArrayBuffer, today: string, progress: Progress, password?: string) {
  progress('Abrindo o PDF…')
  const [pdf, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.min.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')])
  pdf.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdf.getDocument({ data: bytes.slice(0), password, isEvalSupported: false } as Parameters<typeof pdf.getDocument>[0])
  try {
    const doc = await task.promise
    if (doc.numPages > PAGES) throw new ReadError(`O PDF tem ${doc.numPages} páginas. O limite é ${PAGES}.`)
    const lines: TextLine[] = []
    const scanned: number[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      progress(`Lendo a página ${n} de ${doc.numPages}…`)
      const page = await doc.getPage(n)
      const view = page.getViewport({ scale: 1 })
      const pieces: Piece[] = []
      for (const item of (await page.getTextContent()).items) {
        if (!('str' in item) || !item.str.trim()) continue
        const [x, y] = view.convertToViewportPoint(item.transform[4], item.transform[5])
        pieces.push({ x, y, w: item.width, h: item.height || 8, text: item.str })
      }
      if (pieces.length) lines.push(...toLines(pieces, view.width)); else scanned.push(n)
    }
    let statement = parseText(lines, today)
    const ocr = !statement.lines.length && scanned.length > 0 // PDF feito de fotos
    if (ocr) {
      for (const n of scanned.slice(0, 12)) {
        const page = await doc.getPage(n)
        const view = page.getViewport({ scale: 2.2 })
        const canvas = document.createElement('canvas')
        canvas.width = view.width; canvas.height = view.height
        await page.render({ canvas, viewport: view }).promise
        lines.push(...await readImage(canvas, progress, `página ${n}`))
      }
      statement = parseText(lines, today)
    }
    return { statement, ocr }
  } catch (e) {
    if ((e as Error).name === 'PasswordException') throw new ReadError(password ? 'Senha incorreta. Confira e tente de novo.' : 'Este PDF tem senha. Em geral são os primeiros números do CPF do titular.', true)
    if (e instanceof ReadError) throw e
    if ((e as Error).name === 'InvalidPDFException') throw new ReadError('O PDF está danificado. Baixe a fatura de novo e tente outra vez.')
    throw e
  } finally { task.destroy() }
}

// ---------------------------------------------------------------- Imagem

async function toCanvas(file: File): Promise<HTMLCanvasElement> {
  let img: ImageBitmap
  try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { throw new ReadError('Não foi possível abrir essa imagem. Tente outra.') }
  // letras pequenas demais confundem o reconhecimento; imagens enormes travam o celular
  const scale = Math.min(3, Math.max(0.2, 1800 / img.width), 5000 / img.height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  img.close()
  // captura em tema escuro: inverte para letra escura em fundo claro
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height)
  let light = 0
  for (let i = 0; i < data.data.length; i += 4000) light += data.data[i + 1]
  if (light / (data.data.length / 4000) < 110) {
    for (let i = 0; i < data.data.length; i += 4) for (let c = 0; c < 3; c++) data.data[i + c] = 255 - data.data[i + c]
    ctx.putImageData(data, 0, 0)
  }
  return canvas
}

// i32x4.extadd_pairwise: aceito só por navegadores com SIMD
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])
async function readImage(canvas: HTMLCanvasElement, progress: Progress, what = 'imagem'): Promise<TextLine[]> {
  progress('Preparando o reconhecimento de texto…')
  const [{ createWorker, OEM }, worker, core, lang] = await Promise.all([
    import('tesseract.js'),
    import('tesseract.js/dist/worker.min.js?url'),
    WebAssembly.validate(SIMD) ? import('tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url') : import('tesseract.js-core/tesseract-core-lstm.wasm.js?url'),
    import('@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz?url'),
  ])
  const absolute = (u: string) => new URL(u, document.baseURI).href
  // sem isto, uma falha ao carregar deixaria a tela esperando para sempre
  let fail = (_: unknown) => {}
  const failed = new Promise<never>((_, no) => { fail = no })
  failed.catch(() => {})
  const w = await Promise.race([failed, createWorker('por', OEM.LSTM_ONLY, {
    errorHandler: (e: unknown) => fail(new Error(String(e))),
    langPath: absolute(lang.default).replace(/\/[^/]+$/, ''), // a biblioteca completa com /por.traineddata.gz
    workerPath: absolute(worker.default), corePath: absolute(core.default), workerBlobURL: false, cacheMethod: 'none',
    logger: (m: { status: string; progress: number }) => { if (m.status === 'recognizing text') progress(`Reconhecendo o texto da ${what}: ${Math.round(m.progress * 100)}%`) },
  })])
  try {
    const { data: page } = await Promise.race([failed, w.recognize(canvas, {}, { blocks: true, text: false })])
    const pieces: Piece[] = (page.blocks ?? []).flatMap((b) => b.paragraphs).flatMap((p) => p.lines).flatMap((l) =>
      l.words.map((word) => ({ x: word.bbox.x0, y: (l.bbox.y0 + l.bbox.y1) / 2, w: word.bbox.x1 - word.bbox.x0, h: l.bbox.y1 - l.bbox.y0, text: word.text, confidence: word.confidence })))
    return toLines(pieces, canvas.width)
  } finally { await w.terminate() }
}

// ---------------------------------------------------------------- Planilha

async function readSheet(bytes: ArrayBuffer, today: string, progress: Progress): Promise<Statement> {
  progress('Abrindo a planilha…')
  const { default: read } = await import('read-excel-file/universal')
  let sheets: { data: unknown[][] }[]
  try { sheets = await read(new Blob([bytes])) as unknown as { data: unknown[][] }[] } catch { throw new ReadError('Não foi possível abrir a planilha. Use um arquivo .xlsx.') }
  // a aba com mais lançamentos é a da fatura
  return sheets.map((s) => parseTable(s.data, today)).sort((a, b) => b.lines.length - a.lines.length)[0]
}
