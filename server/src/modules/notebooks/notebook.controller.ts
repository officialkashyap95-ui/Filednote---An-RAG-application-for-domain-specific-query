
import type { Request, Response } from "express";
import {
  createNotebook,
  getUserNotebooks,
  getNotebookById,
  updateNotebook,
  deleteNotebook,
} from "./notebook.service.js";
import {
  validateCreateNotebook,
  validateUpdateNotebook,
  isValidNotebookId,
} from "./notebook.validation.js";
import {
  SourceProcessingError,
} from "../sources/source.service.js";

export async function createNotebookController(
  req: Request,
  res: Response,
) {
  const validation = validateCreateNotebook(req.body);

  if (!validation.success) {
    res.status(400).json({ error: validation.error });
    return;
  }

  try {
    const notebook = await createNotebook(
      req.session.userId!,
      validation.data,
    );

    res.status(201).json({
      message: "Notebook created successfully.",
      notebook,
    });
  } catch {
    res.status(500).json({ error: "Unable to create notebook." });
  }
}

export async function getNotebooksController(
  req: Request,
  res: Response,
) {
  try {
    const notebooks = await getUserNotebooks(req.session.userId!);

    res.status(200).json({
      notebooks,
      count: notebooks.length,
    });
  } catch {
    res.status(500).json({ error: "Unable to retrieve notebooks." });
  }
}

export async function getNotebookController(
  req: Request,
  res: Response,
) {
  const notebookId = String(req.params.id);

  if (!isValidNotebookId(notebookId)) {
    res.status(400).json({ error: "Invalid notebook ID." });
    return;
  }

  try {
    const notebook = await getNotebookById(
      req.session.userId!,
      notebookId,
    );

    if (!notebook) {
      res.status(404).json({ error: "Notebook not found." });
      return;
    }

    res.status(200).json({ notebook });
  } catch {
    res.status(500).json({ error: "Unable to retrieve notebook." });
  }
}

export async function updateNotebookController(
  req: Request,
  res: Response,
) {
  const notebookId = String(req.params.id);

  if (!isValidNotebookId(notebookId)) {
    res.status(400).json({ error: "Invalid notebook ID." });
    return;
  }

  const validation = validateUpdateNotebook(req.body);

  if (!validation.success) {
    res.status(400).json({ error: validation.error });
    return;
  }

  try {
    const notebook = await updateNotebook(
      req.session.userId!,
      notebookId,
      validation.data,
    );

    if (!notebook) {
      res.status(404).json({ error: "Notebook not found." });
      return;
    }

    res.status(200).json({
      message: "Notebook updated successfully.",
      notebook,
    });
  } catch {
    res.status(500).json({ error: "Unable to update notebook." });
  }
}


export async function deleteNotebookController(
  req: Request,
  res: Response,
) {
  const notebookId = String(req.params.id);

  if (!isValidNotebookId(notebookId)) {
    res.status(400).json({
      error: "Invalid notebook ID.",
    });
    return;
  }

  try {
    const result = await deleteNotebook(
      req.session.userId!,
      notebookId,
    );

    if (!result.deleted) {
      res.status(404).json({
        error: "Notebook not found.",
      });
      return;
    }

    res.status(200).json({
      message:
        "Notebook and all its associated data deleted successfully.",
    });
  } catch (error) {
    if (error instanceof SourceProcessingError) {
      res.status(409).json({
        error:
          "One or more documents are currently being processed. Please wait until processing finishes, then try deleting the notebook again.",
      });
      return;
    }

    console.error("Notebook deletion failed:", error);

    res.status(500).json({
      error:
        "Unable to delete notebook. Please try again.",
    });
  }
}
