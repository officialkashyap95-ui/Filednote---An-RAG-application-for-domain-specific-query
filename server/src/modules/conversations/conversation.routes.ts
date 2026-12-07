
import { Router } from "express";

import { requireAuth } from "../../middleware/require-auth.js";

import {
  createConversationController,
  getConversationsController,
  getConversationMessagesController,
  sendMessageController,
  deleteConversationController,
} from "./conversation.controller.js";

const router = Router();

// Protect every conversation endpoint.
router.use(requireAuth);

// Create a conversation inside a notebook.
router.post(
  "/notebooks/:notebookId/conversations",
  createConversationController,
);

// Get conversations belonging to a notebook.
router.get(
  "/notebooks/:notebookId/conversations",
  getConversationsController,
);

// Get messages from a conversation.
router.get(
  "/conversations/:conversationId/messages",
  getConversationMessagesController,
);

// Send a message and generate a RAG answer.
router.post(
  "/conversations/:conversationId/messages",
  sendMessageController,
);

// Delete a conversation and its messages.
router.delete(
  "/conversations/:conversationId",
  deleteConversationController,
);

export default router;
