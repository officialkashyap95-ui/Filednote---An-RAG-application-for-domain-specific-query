
import { Conversation } from "./conversation.model.js";
import { Message } from "../messages/message.model.js";
import { Notebook } from "../notebooks/notebook.model.js";
import { Source } from "../sources/source.model.js";
import { generateRAGAnswer } from "../../services/rag/rag.service.js";

// ---------------- ERRORS ----------------

export class NotebookNotFoundError extends Error {
    constructor() {
        super("Notebook not found.");
        this.name = "NotebookNotFoundError";
    }
}

export class ConversationNotFoundError extends Error {
    constructor() {
        super("Conversation not found.");
        this.name = "ConversationNotFoundError";
    }
}

export class InvalidSourceSelectionError extends Error {
    constructor() {
        super("One or more selected sources are invalid.");
        this.name = "InvalidSourceSelectionError";
    }
}

// ---------------- CONVERSATIONS ----------------

export async function createConversation(
    userId: string,
    notebookId: string,
) {
    const notebook = await Notebook.findOne({
        _id: notebookId,
        userId,
    }).select("_id");

    if (!notebook) {
        throw new NotebookNotFoundError();
    }

    return Conversation.create({
        userId,
        notebookId: notebook._id,
        title: "New conversation",
    });
}

export async function getUserConversations(
    userId: string,
    notebookId: string,
) {
    const notebook = await Notebook.findOne({
        _id: notebookId,
        userId,
    }).select("_id");

    if (!notebook) {
        throw new NotebookNotFoundError();
    }

    return Conversation.find({
        userId,
        notebookId,
    })
        .sort({ updatedAt: -1 })
        .lean();
}

export async function getConversationMessages(
    userId: string,
    conversationId: string,
) {
    const conversation = await Conversation.findOne({
        _id: conversationId,
        userId,
    }).select("_id");

    if (!conversation) {
        throw new ConversationNotFoundError();
    }

    const messages = await Message.find({
        userId,
        conversationId,
    })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean();

    return messages.reverse();
}

// ---------------- SEND MESSAGE ----------------

export async function sendConversationMessage(
    userId: string,
    conversationId: string,
    question: string,
    sourceIds?: string[],
) {
    const conversation = await Conversation.findOne({
        _id: conversationId,
        userId,
    });

    if (!conversation) {
        throw new ConversationNotFoundError();
    }

    const notebookId = conversation.notebookId.toString();

    // Validate selected sources belong to this user and notebook.
    if (sourceIds !== undefined) {
        const uniqueSourceIds = [...new Set(sourceIds)];

        const validSources = await Source.find({
            _id: { $in: uniqueSourceIds },
            userId,
            notebookId,
        }).select("_id");

        if (validSources.length !== uniqueSourceIds.length) {
            throw new InvalidSourceSelectionError();
        }
    }

    // Save the user's message first.
    const userMessage = await Message.create({
        userId,
        conversationId,
        role: "user",
        content: question,
        status: "completed",
    });

    // Create an assistant message while RAG is running.
    const assistantMessage = await Message.create({
        userId,
        conversationId,
        role: "assistant",
        content: "Generating answer...",
        status: "pending",
    });

    try {
        // Call your existing RAG pipeline.
        const ragResult = await generateRAGAnswer({
            userId,
            notebookId,
            question,
            ...(sourceIds !== undefined ? { sourceIds } : {}),
        });

        // Get filenames for the citations returned by RAG.
        const citedSourceIds = [
            ...new Set(ragResult.citations.map((citation) => citation.sourceId)),
        ];

        const citedSources = await Source.find({
            _id: { $in: citedSourceIds },
            userId,
            notebookId,
        })
            .select("_id originalFilename")
            .lean();

        const sourceMap = new Map(
            citedSources.map((source) => [
                source._id.toString(),
                source.originalFilename,
            ]),
        );

        const citations = ragResult.citations
            .filter((citation) => sourceMap.has(citation.sourceId))
            .map((citation) => ({
                citationId: citation.citationId,
                sourceId: citation.sourceId,
                chunkId: citation.chunkId,
                filename: sourceMap.get(citation.sourceId)!,
                pageStart: citation.pageStart,
                pageEnd: citation.pageEnd,
                quote: null,
            }));

        // Save the generated answer and its citations.
        assistantMessage.content = ragResult.answer;
        assistantMessage.citations = citations;
        assistantMessage.model = ragResult.model;
        assistantMessage.status = "completed";

        assistantMessage.tokenUsage = {
            inputTokens: ragResult.usage?.promptTokens ?? null,
            outputTokens: ragResult.usage?.completionTokens ?? null,
            totalTokens:
                ragResult.usage?.promptTokens != null &&
                    ragResult.usage?.completionTokens != null
                    ? ragResult.usage.promptTokens +
                    ragResult.usage.completionTokens
                    : null,
        };

        await assistantMessage.save();

        // Use the first question as the conversation title.
        if (conversation.title === "New conversation") {
            conversation.title =
                question.length > 157
                    ? `${question.slice(0, 157)}...`
                    : question;
        }

        await conversation.save();

        return {
            userMessage,
            assistantMessage,
            ragResult,
        };
    } catch (error) {
        // Preserve the failed assistant message for history.
        assistantMessage.status = "failed";
        assistantMessage.content =
            "I couldn't generate an answer. Please try again.";
        assistantMessage.errorCode = "RAG_GENERATION_FAILED";

        await assistantMessage.save();

        throw error;
    }
}

// ---------------- DELETE CONVERSATION ----------------

export async function deleteConversation(
    userId: string,
    conversationId: string,
) {
    const conversation = await Conversation.findOne({
        _id: conversationId,
        userId,
    });

    if (!conversation) {
        throw new ConversationNotFoundError();
    }

    await Message.deleteMany({
        userId,
        conversationId,
    });

    await conversation.deleteOne();

    return { deleted: true };
}
