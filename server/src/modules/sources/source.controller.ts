
import type {
    Request,
    Response,
} from "express";

import {
    isValidNotebookId,
} from "../notebooks/notebook.validation.js";

import {
    uploadSource,
    getNotebookSources,
    NotebookNotFoundError,
    deleteSource,
    SourceNotFoundError,
    SourceProcessingError,
} from "./source.service.js";

import {
    SourceValidationError,
} from "./source.validation.js";

// Upload a document to a notebook.
export async function uploadSourceController(
    req: Request,
    res: Response,
) {
    const userId = req.session.userId;

    if (!userId) {
        return res.status(401).json({
            error: "Authentication required.",
        });
    }

    const notebookId = req.params.notebookId;

    if (
        typeof notebookId !== "string" ||
        !isValidNotebookId(notebookId)
    ) {
        res.status(400).json({
            error: "Invalid notebook ID.",
        });
        return;
    }

    if (!req.file) {
        return res.status(400).json({
            error: "Please select a document to upload.",
        });
    }

    try {
        const {
            source,
            ingestionJob,
            queueDispatchPending,
        } = await uploadSource(
            userId,
            notebookId,
            req.file,
        );

        return res.status(201).json({
            message: "Document uploaded successfully.",

            queueDispatchPending,

            source: {
                id: source._id.toString(),
                notebookId: source.notebookId.toString(),
                originalFilename: source.originalFilename,
                mimeType: source.mimeType,
                fileSize: source.fileSize,
                checksumSha256: source.checksumSha256,
                processingStatus: source.processingStatus,
                extractionStatus: source.extractionStatus,
                pageCount: source.pageCount ?? null,
                createdAt: source.createdAt,
            },

            ingestionJob: {
                id: ingestionJob._id.toString(),
                status: ingestionJob.status,
                progress: ingestionJob.progress,
            },
        });
    } catch (error) {
        if (error instanceof SourceValidationError) {
            return res.status(400).json({
                error: error.message,
            });
        }

        if (error instanceof NotebookNotFoundError) {
            return res.status(404).json({
                error: error.message,
            });
        }

        console.error("Source upload failed:", error);

        return res.status(500).json({
            error: "Unable to upload document. Please try again.",
        });
    }
}

// Fetch all documents belonging to a notebook.
export async function getNotebookSourcesController(
    req: Request,
    res: Response,
) {
    const userId = req.session.userId;

    if (!userId) {
        return res.status(401).json({
            error: "Authentication required.",
        });
    }

    const notebookId = req.params.notebookId;

    if (
        typeof notebookId !== "string" ||
        !isValidNotebookId(notebookId)
    ) {
        return res.status(400).json({
            error: "Invalid notebook ID.",
        });
    }

    try {
        const sources = await getNotebookSources(
            userId,
            notebookId,
        );

        return res.status(200).json({
            sources: sources.map((source) => ({
                id: source._id.toString(),
                notebookId: source.notebookId.toString(),
                originalFilename: source.originalFilename,
                mimeType: source.mimeType,
                fileSize: source.fileSize,
                checksumSha256: source.checksumSha256,
                processingStatus: source.processingStatus,
                extractionStatus: source.extractionStatus,
                pageCount: source.pageCount ?? null,
                createdAt: source.createdAt,
            })),
            count: sources.length,
        });
    } catch (error) {
        console.error(
            "Fetching notebook sources failed:",
            error,
        );

        return res.status(500).json({
            error: "Unable to fetch notebook sources.",
        });
    }
}

// Permanently delete a source and all of its stored/indexed data.
export async function deleteSourceController(
    req: Request,
    res: Response,
) {
    const userId = req.session.userId;

    if (!userId) {
        return res.status(401).json({
            error: "Authentication required.",
        });
    }

    const sourceId = req.params.sourceId;

    if (
        typeof sourceId !== "string" ||
        !/^[a-f\d]{24}$/i.test(sourceId)
    ) {
        return res.status(400).json({
            error: "Invalid source ID.",
        });
    }

    try {
        const deleted = await deleteSource(userId, sourceId);

        return res.status(200).json({
            message: "Source deleted successfully.",
            sourceId: deleted.sourceId,
        });
    } catch (error) {
        if (error instanceof SourceNotFoundError) {
            return res.status(404).json({
                error: error.message,
            });
        }

        if (error instanceof SourceProcessingError) {
            return res.status(409).json({
                error: error.message,
            });
        }

        console.error("Source deletion failed:", error);

        return res.status(500).json({
            error: "Unable to delete this source. Please try again.",
        });
    }
}
