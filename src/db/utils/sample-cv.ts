import { uploadPdf } from "../../lib/cloudinary.js"
import { renderPdf } from "../../lib/pdf.js"

// A fixed id, so seeding again replaces the file instead of adding another
export const SAMPLE_CV_ID = "seed-sample-cv"

const buildSampleCv = () =>
  renderPdf({ size: "A4", margin: 50, info: { Title: "Sample CV" } }, (doc) => {
    doc.font("Helvetica-Bold").fontSize(22).text("Sample CV")
    doc.moveDown(0.5).font("Helvetica").fontSize(11).fillColor("#6b7280")
    doc.text(
      "Every seeded GridLine application links to this file. Real applicants upload their own.",
    )
  })

// The one CV every seeded application points to
export const uploadSampleCv = async () =>
  uploadPdf(await buildSampleCv(), "gridline/cvs", SAMPLE_CV_ID)
