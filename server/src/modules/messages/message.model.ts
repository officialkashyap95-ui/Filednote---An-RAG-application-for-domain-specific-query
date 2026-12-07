import mongoose, { Schema, type InferSchemaType } from "mongoose";

export const MESSAGE_ROLES = [
  "user",
  "assistant",
] as const;

export const MESSAGE_STATUSES = [
  "pending",
  "completed",
  "failed",
] as const;

const citationSchema = new Schema(
  {
    sourceId: {
      type: Schema.Types.ObjectId,
      ref: "Source",
      required: true,
    },

    chunkId: {
      type: Schema.Types.ObjectId,
      ref: "Chunk",
      default: null,
    },

    filename: {
      type: String,
      trim: true,
      maxlength: 255,
      default: null,
    },

    pageStart: {
      type: Number,
      min: 1,
      default: null,
    },

    pageEnd: {
      type: Number,
      min: 1,
      default: null,
    },

    quote: {
      type: String,
      maxlength: 2000,
      default: null,
    },
    citationId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 10,
    },
  },
  {
    _id: false,
  },
);

const messageSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    conversationId: {
      type: Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
    },

    role: {
      type: String,
      enum: MESSAGE_ROLES,
      required: true,
    },

    content: {
      type: String,
      required: true,
      maxlength: 100000,
    },

    citations: {
      type: [citationSchema],
      default: [],
    },

    model: {
      type: String,
      trim: true,
      default: null,
    },

    tokenUsage: {
      inputTokens: {
        type: Number,
        min: 0,
        default: null,
      },

      outputTokens: {
        type: Number,
        min: 0,
        default: null,
      },

      totalTokens: {
        type: Number,
        min: 0,
        default: null,
      },
    },

    status: {
      type: String,
      enum: MESSAGE_STATUSES,
      default: "completed",
      required: true,
    },

    errorCode: {
      type: String,
      trim: true,
      maxlength: 100,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

messageSchema.index({
  conversationId: 1,
  createdAt: 1,
});

messageSchema.index({
  userId: 1,
  conversationId: 1,
  createdAt: 1,
});

export type MessageRecord = InferSchemaType<
  typeof messageSchema
>;

export const Message =
  mongoose.models.Message ??
  mongoose.model("Message", messageSchema);