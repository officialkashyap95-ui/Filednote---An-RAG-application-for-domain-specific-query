
import type { Request, Response } from "express";

import {
  createConversation,
  getUserConversations,
  getConversationMessages,
  sendConversationMessage,
  deleteConversation,
  NotebookNotFoundError,
  ConversationNotFoundError,
  InvalidSourceSelectionError,
} from "./conversation.service.js";

import { isValidNotebookId } from "../notebooks/notebook.validation.js";

function isValidObjectId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-fA-F0-9]{24}$/.test(value)
  );
}

// CREATE CONVERSATION
export async function createConversationController(
  req: Request,
  res: Response,
) {
  const notebookId = String(req.params.notebookId);

  if (!isValidNotebookId(notebookId)) {
    res.status(400).json({ error: "Invalid notebook ID." });
    return;
  }

  try {
    const conversation = await createConversation(
      req.session.userId!,
      notebookId,
    );

    res.status(201).json({
      message: "Conversation created successfully.",
      conversation,
    });
  } catch (error) {
    if (error instanceof NotebookNotFoundError) {
      res.status(404).json({ error: error.message });
      return;
    }

    console.error("Create conversation failed:", error);
    res.status(500).json({ error: "Unable to create conversation." });
  }
}

// GET NOTEBOOK CONVERSATIONS
export async function getConversationsController(
  req: Request,
  res: Response,
) {
  const notebookId = String(req.params.notebookId);

  if (!isValidNotebookId(notebookId)) {
    res.status(400).json({ error: "Invalid notebook ID." });
    return;
  }

  try {
    const conversations = await getUserConversations(
      req.session.userId!,
      notebookId,
    );

    res.status(200).json({
      conversations,
      count: conversations.length,
    });
  } catch (error) {
    if (error instanceof NotebookNotFoundError) {
      res.status(404).json({ error: error.message });
      return;
    }

    console.error("Get conversations failed:", error);
    res.status(500).json({ error: "Unable to retrieve conversations." });
  }
}

// GET CONVERSATION MESSAGES
export async function getConversationMessagesController(
  req: Request,
  res: Response,
) {
  const conversationId = String(req.params.conversationId);

  if (!isValidObjectId(conversationId)) {
    res.status(400).json({ error: "Invalid conversation ID." });
    return;
  }

  try {
    const messages = await getConversationMessages(
      req.session.userId!,
      conversationId,
    );

    res.status(200).json({
      messages,
      count: messages.length,
    });
  } catch (error) {
    if (error instanceof ConversationNotFoundError) {
      res.status(404).json({ error: error.message });
      return;
    }

    console.error("Get messages failed:", error);
    res.status(500).json({ error: "Unable to retrieve messages." });
  }
}

// SEND MESSAGE
export async function sendMessageController(
  req: Request,
  res: Response,
) {
  const conversationId = String(req.params.conversationId);

  if (!isValidObjectId(conversationId)) {
    res.status(400).json({ error: "Invalid conversation ID." });
    return;
  }

  const body = req.body as {
    question?: unknown;
    sourceIds?: unknown;
  };

  if (
    typeof body?.question !== "string" ||
    !body.question.trim()
  ) {
    res.status(400).json({ error: "A question is required." });
    return;
  }

  const question = body.question.trim();

  if (question.length > 4000) {
    res.status(400).json({
      error: "Question cannot exceed 4000 characters.",
    });
    return;
  }

  let sourceIds: string[] | undefined;

  if (body.sourceIds !== undefined) {
    if (
      !Array.isArray(body.sourceIds) ||
      !body.sourceIds.every(isValidObjectId)
    ) {
      res.status(400).json({ error: "Invalid source selection." });
      return;
    }

    sourceIds = body.sourceIds;
  }

  try {
    const result = await sendConversationMessage(
      req.session.userId!,
      conversationId,
      question,
      sourceIds,
    );

    res.status(201).json({
      message: "Message sent successfully.",
      userMessage: result.userMessage,
      assistantMessage: result.assistantMessage,
    });
  } catch (error) {
    if (error instanceof ConversationNotFoundError) {
      res.status(404).json({ error: error.message });
      return;
    }

    if (error instanceof InvalidSourceSelectionError) {
      res.status(400).json({ error: error.message });
      return;
    }

    console.error("Send message failed:", error);
    res.status(500).json({
      error: "Unable to generate an answer. Please try again.",
    });
  }
}

// DELETE CONVERSATION
export async function deleteConversationController(
  req: Request,
  res: Response,
) {
  const conversationId = String(req.params.conversationId);

  if (!isValidObjectId(conversationId)) {
    res.status(400).json({ error: "Invalid conversation ID." });
    return;
  }

  try {
    await deleteConversation(
      req.session.userId!,
      conversationId,
    );

    res.status(200).json({
      message: "Conversation deleted successfully.",
    });
  } catch (error) {
    if (error instanceof ConversationNotFoundError) {
      res.status(404).json({ error: error.message });
      return;
    }

    console.error("Delete conversation failed:", error);
    res.status(500).json({ error: "Unable to delete conversation." });
  }
}

