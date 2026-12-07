import mongoose, { Schema, type InferSchemaType } from "mongoose";

export const SOURCE_PROCESSING_STATUSES = [
  "uploaded",
  "queued",
  "extracting",
  "chunking",
  "embedding",
  "indexing",
  "indexed",
  "failed",
  "cancelled",
] as const;

export const SOURCE_EXTRACTION_STATUSES = [
  "pending",
  "processing",
  "completed",
  "failed",
  "not_applicable",
] as const;

const sourceSchema = new Schema(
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

    originalFilename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },

    mimeType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 127,
    },

    fileSize: {
      type: Number,
      required: true,
      min: 1,
    },

    storageKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1024,
    },

    checksumSha256: {
      type: String,
      required: true,
      lowercase: true,
      match: /^[a-f0-9]{64}$/,
    },

    processingStatus: {
      type: String,
      enum: SOURCE_PROCESSING_STATUSES,
      default: "uploaded",
      required: true,
    },

    extractionStatus: {
      type: String,
      enum: SOURCE_EXTRACTION_STATUSES,
      default: "pending",
      required: true,
    },

    pageCount: {
      type: Number,
      min: 0,
      default: null,
    },

    processingError: {
      type: String,
      maxlength: 2000,
      default: null,
    },

    processedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

sourceSchema.index({
  userId: 1,
  notebookId: 1,
  createdAt: -1,
});

sourceSchema.index({
  notebookId: 1,
  processingStatus: 1,
});

sourceSchema.index({
  userId: 1,
  checksumSha256: 1,
});

export type SourceRecord = InferSchemaType<
  typeof sourceSchema
>;

export const Source =
  mongoose.models.Source ??
  mongoose.model("Source", sourceSchema);