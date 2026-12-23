const { MAX_SOURCE_CHARACTERS } = require("./groq.js");

const MAX_PDF_PAGES = 200;

const inputError = (message, statusCode, cause) => {
  const error = new Error(message, cause ? { cause } : undefined);
  error.statusCode = statusCode;
  return error;
};

const pageText = (items) => items
  .map((item) => {
    if (typeof item.str !== "string" || !item.str) return "";
    return `${item.str}${item.hasEOL ? "\n" : " "}`;
  })
  .join("")
  .replace(/[ \t]+\n/g, "\n")
  .replace(/\n{3,}/g, "\n\n")
  .trim();

const extractPdfText = async (pdfBytes, { maxPages = MAX_PDF_PAGES, maxCharacters = MAX_SOURCE_CHARACTERS } = {}) => {
  if (!(pdfBytes instanceof Uint8Array) || pdfBytes.length === 0) {
    throw inputError("The uploaded PDF is empty or invalid.", 422);
  }

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loadingTask = pdfjs.getDocument({
    data: Uint8Array.from(pdfBytes),
    isEvalSupported: false,
    stopAtErrors: true,
    verbosity: pdfjs.VerbosityLevel.ERRORS
  });

  let document;
  try {
    document = await loadingTask.promise;
  } catch (error) {
    await loadingTask.destroy();
    throw inputError("Could not read this PDF. It may be damaged, encrypted, or unsupported.", 422, error);
  }

  try {
    if (document.numPages > maxPages) {
      throw inputError(`This PDF has ${document.numPages} pages; the text extraction limit is ${maxPages}.`, 413);
    }

    const extractedPages = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      let textContent;
      try {
        const page = await document.getPage(pageNumber);
        textContent = await page.getTextContent();
      } catch (error) {
        throw inputError(`Could not extract text from PDF page ${pageNumber}.`, 422, error);
      }

      const text = pageText(textContent.items);
      if (text) extractedPages.push(`Page ${pageNumber}\n${text}`);
      const sourceText = extractedPages.join("\n\n");
      if (sourceText.length > maxCharacters) {
        throw inputError(`This PDF has too much extracted text for one generation (${maxCharacters} character limit).`, 413);
      }
    }

    const sourceText = extractedPages.join("\n\n").trim();
    if (!sourceText) {
      const error = inputError("This PDF has no selectable text. Scanned or image-only PDFs require verified OCR.", 422);
      error.code = "NO_SELECTABLE_PDF_TEXT";
      throw error;
    }
    return { sourceText, pageCount: document.numPages };
  } finally {
    await document.destroy();
  }
};

module.exports = { extractPdfText, MAX_PDF_PAGES };
