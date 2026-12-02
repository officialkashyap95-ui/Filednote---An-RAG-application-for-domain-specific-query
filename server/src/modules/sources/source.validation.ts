
import { fileTypeFromBuffer } from "file-type";

export class SourceValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SourceValidationError";
  }
}

// Initial default: 20 MB per document.
// Can be overridden through MAX_SOURCE_FILE_SIZE_BYTES.
const DEFAULT_MAX_FILE_SIZE = 20 * 1024 * 1024;

const configuredMaxFileSize = Number(
  process.env.MAX_SOURCE_FILE_SIZE_BYTES ?? DEFAULT_MAX_FILE_SIZE,
);

if (
  !Number.isSafeInteger(configuredMaxFileSize) ||
  configuredMaxFileSize < 1
) {
  throw new Error("Invalid MAX_SOURCE_FILE_SIZE_BYTES configuration.");
}

export const MAX_SOURCE_FILE_SIZE_BYTES = configuredMaxFileSize;

const MIME_TYPES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
} as const;

export type ValidatedSourceFile = {
  originalFilename: string;
  extension: "pdf" | "docx" | "txt";
  mimeType: string;
};

export async function validateSourceFile(
  file: Express.Multer.File,
): Promise<ValidatedSourceFile> {
  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw new SourceValidationError("Invalid uploaded file.");
  }

  if (file.size < 1 || file.buffer.length < 1) {
    throw new SourceValidationError("Empty files cannot be uploaded.");
  }

  if (file.size !== file.buffer.length) {
    throw new SourceValidationError("File integrity validation failed.");
  }

  if (file.size > MAX_SOURCE_FILE_SIZE_BYTES) {
    throw new SourceValidationError("File exceeds the maximum upload size.");
  }

  const originalFilename = file.originalname
    .replace(/\\/g, "/")
    .split("/")
    .pop()
    ?.normalize("NFC")
    .trim() ?? "";

  if (
    !originalFilename ||
    originalFilename.length > 255 ||
    /[\u0000-\u001f\u007f]/.test(originalFilename)
  ) {
    throw new SourceValidationError("Invalid filename.");
  }

  const extensionIndex = originalFilename.lastIndexOf(".");

  if (extensionIndex <= 0) {
    throw new SourceValidationError("File extension is required.");
  }

  const extension = originalFilename
    .slice(extensionIndex + 1)
    .toLowerCase();

  if (!["pdf", "docx", "txt"].includes(extension)) {
    throw new SourceValidationError(
      "Only PDF, DOCX and TXT documents are supported.",
    );
  }

  const declaredMimeType = file.mimetype
    .toLowerCase()
    .split(";")[0]
    .trim();

  const allowedDeclaredMimeTypes: Record<string, string[]> = {
    pdf: ["application/pdf", "application/octet-stream"],
    docx: [
      MIME_TYPES.docx,
      "application/octet-stream",
    ],
    txt: ["text/plain", "application/octet-stream"],
  };

  if (!allowedDeclaredMimeTypes[extension].includes(declaredMimeType)) {
    throw new SourceValidationError("Unsupported file MIME type.");
  }

  const buffer = file.buffer;

  if (extension === "pdf") {
    const detectedType = await fileTypeFromBuffer(buffer);

    if (detectedType?.mime !== "application/pdf") {
      throw new SourceValidationError(
        "The uploaded file is not a valid PDF document.",
      );
    }

    return {
      originalFilename,
      extension: "pdf",
      mimeType: MIME_TYPES.pdf,
    };
  }

  if (extension === "docx") {
    // DOCX is a ZIP-based Office Open XML document.
    const isZipFile =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (
        (buffer[2] === 0x03 && buffer[3] === 0x04) ||
        (buffer[2] === 0x05 && buffer[3] === 0x06) ||
        (buffer[2] === 0x07 && buffer[3] === 0x08)
      );

    const hasContentTypes = buffer.includes(
      Buffer.from("[Content_Types].xml"),
    );

    const hasWordDocument = buffer.includes(
      Buffer.from("word/document.xml"),
    );

    if (!isZipFile || !hasContentTypes || !hasWordDocument) {
      throw new SourceValidationError(
        "The uploaded file is not a valid DOCX document.",
      );
    }

    return {
      originalFilename,
      extension: "docx",
      mimeType: MIME_TYPES.docx,
    };
  }

  // TXT files must contain valid UTF-8 text.
  try {
    const text = new TextDecoder("utf-8", {
      fatal: true,
    }).decode(buffer);

    if (!text.trim() || text.includes("\u0000")) {
      throw new SourceValidationError(
        "The uploaded TXT document is empty or invalid.",
      );
    }
  } catch (error) {
    if (error instanceof SourceValidationError) {
      throw error;
    }

    throw new SourceValidationError(
      "TXT documents must contain valid UTF-8 text.",
    );
  }

  return {
    originalFilename,
    extension: "txt",
    mimeType: MIME_TYPES.txt,
  };
}
