
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";

import { requireAuth } from "../../middleware/require-auth.js";
import { Notebook } from "../notebooks/notebook.model.js";
import { isValidNotebookId } from "../notebooks/notebook.validation.js";

import { handleSourceUpload } from "./source.upload.middleware.js";

import {
  uploadSourceController,
  getNotebookSourcesController,
  deleteSourceController,
} from "./source.controller.js";

const router = Router({
  mergeParams: true,
});

// Verify authentication before accessing notebook sources.
router.use(requireAuth);

// Verify notebook ownership before processing requests.
// This also ensures Multer does not buffer unauthorized uploads.
async function verifyNotebookOwnership(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const userId = req.session.userId;
  const notebookId = req.params.notebookId;

  if (!userId) {
    res.status(401).json({
      error: "Authentication required.",
    });
    return;
  }

  if (
    typeof notebookId !== "string" ||
    !isValidNotebookId(notebookId)
  ) {
    res.status(400).json({
      error: "Invalid notebook ID.",
    });
    return;
  }

  try {
    const notebook = await Notebook.findOne({
      _id: notebookId,
      userId,
    })
      .select("_id")
      .lean();

    if (!notebook) {
      res.status(404).json({
        error: "Notebook not found.",
      });
      return;
    }

    next();
  } catch (error) {
    console.error(
      "Notebook ownership verification failed:",
      error,
    );

    res.status(500).json({
      error: "Unable to verify notebook access.",
    });
  }
}

// GET: Fetch all sources belonging to the selected notebook.
router.get(
  "/",
  verifyNotebookOwnership,
  getNotebookSourcesController,
);

// POST: Upload a new source to the selected notebook.
router.post(
  "/",
  verifyNotebookOwnership,
  handleSourceUpload,
  uploadSourceController,
);

export default router;

// Source deletion is addressed by source ID.
// The controller/service scope the lookup to the authenticated user.
const sourceDeleteRouter = Router();

sourceDeleteRouter.use(requireAuth);

sourceDeleteRouter.delete(
  "/:sourceId",
  deleteSourceController,
);

export { sourceDeleteRouter };
