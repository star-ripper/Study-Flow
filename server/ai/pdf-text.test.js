const assert = require("node:assert/strict");
const test = require("node:test");
const { extractPdfText } = require("./pdf-text.js");

const createPdf = (pageContents) => {
  const fontId = 3 + pageContents.length * 2;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageContents.map((_, index) => `${3 + index * 2} 0 R`).join(" ")}] /Count ${pageContents.length} >>`
  ];

  pageContents.forEach((content, index) => {
    const pageId = 3 + index * 2;
    const contentId = pageId + 1;
    const contentLength = Buffer.byteLength(content);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    objects.push(`<< /Length ${contentLength} >>\nstream\n${content}\nendstream`);
  });
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, "ascii");
};

test("extracts selectable text from PDF pages", async () => {
  const pdf = createPdf([
    "BT /F1 18 Tf 50 200 Td (Hello searchable PDF) Tj ET",
    "BT /F1 18 Tf 50 200 Td (Second page text) Tj ET"
  ]);
  const result = await extractPdfText(pdf);

  assert.equal(result.pageCount, 2);
  assert.match(result.sourceText, /Hello searchable PDF/);
  assert.match(result.sourceText, /Page 2\nSecond page text/);
});

test("rejects image-only PDFs instead of falling back to OCR", async () => {
  const pdf = createPdf(["q 0 0 100 100 re S Q"]);

  await assert.rejects(
    extractPdfText(pdf),
    (error) => error.statusCode === 422
      && error.code === "NO_SELECTABLE_PDF_TEXT"
      && /no selectable text/.test(error.message)
  );
});

test("rejects PDFs that exceed the page or text limits", async () => {
  const twoPagePdf = createPdf([
    "BT /F1 18 Tf 50 200 Td (First page) Tj ET",
    "BT /F1 18 Tf 50 200 Td (Second page) Tj ET"
  ]);
  const onePagePdf = createPdf(["BT /F1 18 Tf 50 200 Td (Too long) Tj ET"]);

  await assert.rejects(
    extractPdfText(twoPagePdf, { maxPages: 1 }),
    (error) => error.statusCode === 413 && /page.*limit/.test(error.message)
  );
  await assert.rejects(
    extractPdfText(onePagePdf, { maxCharacters: 3 }),
    (error) => error.statusCode === 413 && /character limit/.test(error.message)
  );
});
