
import multer from "multer";
import type {
  Request,
  Response,
  NextFunction,
} from "express";

import {
  MAX_SOURCE_FILE_SIZE_BYTES,
} from "./source.validation.js";

const upload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: MAX_SOURCE_FILE_SIZE_BYTES,
    files: 1,
    fields: 0,
    parts: 1,
  },
});

export function handleSourceUpload(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  upload.single("file")(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }

    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        res.status(413).json({
          error: "Document exceeds the maximum upload size.",
        });
        return;
      }

      res.status(400).json({
        error: "Invalid document upload request.",
      });
      return;
    }

    res.status(400).json({
      error: "Unable to process the uploaded document.",
    });
  });
}
