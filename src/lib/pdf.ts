import PDFDocument from "pdfkit"

// A PDF that `draw` fills in, as the finished file's bytes
export const renderPdf = (
  options: PDFKit.PDFDocumentOptions,
  draw: (doc: PDFKit.PDFDocument) => void,
) =>
  new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument(options)
    const chunks: Buffer[] = []

    doc.on("data", (chunk: Buffer) => chunks.push(chunk))
    doc.on("end", () => resolve(Buffer.concat(chunks)))
    doc.on("error", reject)

    draw(doc)
    doc.end()
  })
