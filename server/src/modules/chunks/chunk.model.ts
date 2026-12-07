import mongoose, { Schema, type InferSchemaType } from "mongoose";

export const CHUNK_STATUSES = [
  "pending",
  "embedded",
  "indexed",
  "failed",
] as const;

const chunkSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    notebookId: {
      type: Schema.Types.ObjectId,
      ref: "Notebook",
      required: true,
    },

    sourceId: {
      type: Schema.Types.ObjectId,
      ref: "Source",
      required: true,
    },

    chunkIndex: {
      type: Number,
      required: true,
      min: 0,
    },

    text: {
      type: String,
      required: true,
      minlength: 1,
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

    section: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },

    charStart: {
      type: Number,
      min: 0,
      default: null,
    },

    charEnd: {
      type: Number,
      min: 0,
      default: null,
    },

    tokenStart: {
      type: Number,
      min: 0,
      default: null,
    },

    tokenEnd: {
      type: Number,
      min: 0,
      default: null,
    },

    embedding: {
      type: [Number],
      default: undefined,
      select: false,
    },

    embeddingModel: {
      type: String,
      trim: true,
      default: null,
    },

    embeddingDimensions: {
      type: Number,
      min: 1,
      default: null,
    },

    embeddingVersion: {
      type: String,
      trim: true,
      default: null,
    },

    status: {
      type: String,
      enum: CHUNK_STATUSES,
      default: "pending",
      required: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

chunkSchema.index(
  { sourceId: 1, chunkIndex: 1 },
  { unique: true },
);

chunkSchema.index({
  userId: 1,
  notebookId: 1,
  sourceId: 1,
});

chunkSchema.index({
  sourceId: 1,
  status: 1,
});

export type ChunkRecord = InferSchemaType<
  typeof chunkSchema
>;

export const Chunk =
  mongoose.models.Chunk ??
  mongoose.model("Chunk", chunkSchema);