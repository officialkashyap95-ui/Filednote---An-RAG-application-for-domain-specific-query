import mongoose, { Schema, type InferSchemaType } from "mongoose";

export const INGESTION_JOB_STATUSES = [
  "queued",
  "extracting",
  "chunking",
  "embedding",
  "indexing",
  "completed",
  "failed",
  "cancelled",
] as const;

const ingestionJobSchema = new Schema(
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

    queueJobId: {
      type: String,
      trim: true,
      maxlength: 255,
      default: null,
    },

    status: {
      type: String,
      enum: INGESTION_JOB_STATUSES,
      default: "queued",
      required: true,
    },

    progress: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },

    attempts: {
      type: Number,
      min: 0,
      default: 0,
    },

    maxAttempts: {
      type: Number,
      min: 1,
      default: 3,
    },

    error: {
      type: String,
      maxlength: 2000,
      default: null,
    },

    startedAt: {
      type: Date,
      default: null,
    },

    completedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

ingestionJobSchema.index({
  sourceId: 1,
  createdAt: -1,
});

ingestionJobSchema.index({
  userId: 1,
  status: 1,
  createdAt: -1,
});

ingestionJobSchema.index(
  { queueJobId: 1 },
  { sparse: true },
);

export type IngestionJobRecord = InferSchemaType<
  typeof ingestionJobSchema
>;

export const IngestionJob =
  mongoose.models.IngestionJob ??
  mongoose.model("IngestionJob", ingestionJobSchema);