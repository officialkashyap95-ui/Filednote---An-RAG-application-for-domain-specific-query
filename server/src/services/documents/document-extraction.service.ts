import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import mammoth from "mammoth";

export type SupportedDocumentFormat = "pdf" | "docx" | "txt";

export interface ExtractedPage {
  pageNumber: number;
  text: string;
}

export interface DocumentExtractionResult {
  format: SupportedDocumentFormat;
  text: string;
  pageCount: number | null;
  pages: ExtractedPage[];
  pagesNeedingOcr: number[];
  needsOcr: boolean;
  warnings: string[];
}

interface ExtractDocumentOptions {
  buffer: Buffer;
  mimeType: string;
}

function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function detectDocumentFormat(
  mimeType: string,
): SupportedDocumentFormat {
  switch (mimeType.toLowerCase()) {
    case "application/pdf":
      return "pdf";

    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return "docx";

    case "text/plain":
      return "txt";

    default:
      throw new Error(
        `Unsupported document MIME type: ${mimeType}`,
      );
  }
}

async function extractPdf(
  buffer: Buffer,
): Promise<DocumentExtractionResult> {
  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
  });

  try {
    const pdfDocument = await loadingTask.promise;

    const pages: ExtractedPage[] = [];
    const pagesNeedingOcr: number[] = [];

    for (
      let pageNumber = 1;
      pageNumber <= pdfDocument.numPages;
      pageNumber++
    ) {
      const page = await pdfDocument.getPage(pageNumber);

      try {
        const textContent = await page.getTextContent();

        const extractedText = textContent.items
          .map((item) => {
            if (!("str" in item)) {
              return "";
            }

            return item.str + (item.hasEOL ? "\n" : " ");
          })
          .join("");

        const pageText = normalizeText(extractedText);

        pages.push({
          pageNumber,
          text: pageText,
        });

        if (!pageText) {
          pagesNeedingOcr.push(pageNumber);
        }
      } finally {
        page.cleanup();
      }
    }

    const fullText = normalizeText(
      pages
        .map((page) => page.text)
        .filter(Boolean)
        .join("\n\n"),
    );

    const warnings: string[] = [];

    if (pagesNeedingOcr.length > 0) {
      warnings.push(
        `${pagesNeedingOcr.length} page(s) contain no selectable text. They may be blank or require OCR.`,
      );
    }

    if (!fullText) {
      warnings.push(
        "No selectable text was extracted from this PDF. OCR may be required.",
      );
    }

    return {
      format: "pdf",
      text: fullText,
      pageCount: pdfDocument.numPages,
      pages,
      pagesNeedingOcr,
      needsOcr: pagesNeedingOcr.length > 0,
      warnings,
    };
  } finally {
    await loadingTask.destroy();
  }
}

async function extractDocx(
  buffer: Buffer,
): Promise<DocumentExtractionResult> {
  const result = await mammoth.extractRawText({
    buffer,
  });

  const text = normalizeText(result.value);

  const warnings: string[] = [];

  if (!text) {
    warnings.push(
      "No readable text was extracted from this DOCX document.",
    );
  }

  if (result.messages.length > 0) {
    warnings.push(
      ...result.messages.map((message) => message.message),
    );
  }

  return {
    format: "docx",
    text,
    pageCount: null,
    pages: [],
    pagesNeedingOcr: [],
    needsOcr: false,
    warnings,
  };
}

function extractTxt(
  buffer: Buffer,
): DocumentExtractionResult {
  const text = normalizeText(
    buffer.toString("utf8"),
  );

  const warnings: string[] = [];

  if (!text) {
    warnings.push(
      "The TXT document contains no readable text.",
    );
  }

  return {
    format: "txt",
    text,
    pageCount: null,
    pages: [],
    pagesNeedingOcr: [],
    needsOcr: false,
    warnings,
  };
}

export async function extractDocument({
  buffer,
  mimeType,
}: ExtractDocumentOptions): Promise<DocumentExtractionResult> {
  if (!buffer.length) {
    throw new Error("Cannot extract an empty document.");
  }

  const format = detectDocumentFormat(mimeType);

  switch (format) {
    case "pdf":
      return extractPdf(buffer);

    case "docx":
      return extractDocx(buffer);

    case "txt":
      return extractTxt(buffer);
  }
}
