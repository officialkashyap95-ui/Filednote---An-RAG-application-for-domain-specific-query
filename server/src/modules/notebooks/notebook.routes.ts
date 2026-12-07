
import { Router } from "express";
import { requireAuth } from "../../middleware/require-auth.js";
import {
  createNotebookController,
  getNotebooksController,
  getNotebookController,
  updateNotebookController,
  deleteNotebookController,
} from "./notebook.controller.js";

const router = Router();

router.use(requireAuth);

router.post("/", createNotebookController);
router.get("/", getNotebooksController);
router.get("/:id", getNotebookController);
router.patch("/:id", updateNotebookController);
router.delete("/:id", deleteNotebookController);

export default router;
