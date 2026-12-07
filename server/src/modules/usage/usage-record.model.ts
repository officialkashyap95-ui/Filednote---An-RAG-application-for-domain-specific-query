import mongoose, { Schema, type InferSchemaType } from "mongoose";

export const USAGE_OPERATIONS = [
  "embedding",
  "chat",
  "reranking",
  "document_processing",
] as const;

const usageRecordSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    operation: {
      type: String,
      enum: USAGE_OPERATIONS,
      required: true,
    },

    provider: {
      type: String,
      trim: true,
      maxlength: 80,
      default: null,
    },

    model: {
      type: String,
      trim: true,
      maxlength: 120,
      default: null,
    },

    inputTokens: {
      type: Number,
      min: 0,
      default: 0,
    },

    outputTokens: {
      type: Number,
      min: 0,
      default: 0,
    },

    totalTokens: {
      type: Number,
      min: 0,
      default: 0,
    },

    requestCount: {
      type: Number,
      min: 1,
      default: 1,
    },

    estimatedCostUsd: {
      type: Number,
      min: 0,
      default: 0,
    },

    periodStart: {
      type: Date,
      required: true,
    },

    periodEnd: {
      type: Date,
      required: true,
    },

    requestId: {
      type: String,
      trim: true,
      maxlength: 255,
      default: null,
    },

    metadata: {
      type: Schema.Types.Mixed,
      default: undefined,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

usageRecordSchema.index({
  userId: 1,
  periodStart: -1,
});

usageRecordSchema.index({
  userId: 1,
  operation: 1,
  periodStart: -1,
});

usageRecordSchema.index(
  { requestId: 1 },
  { sparse: true },
);

export type UsageRecordDocument = InferSchemaType<
  typeof usageRecordSchema
>;

export const UsageRecord =
  mongoose.models.UsageRecord ??
  mongoose.model("UsageRecord", usageRecordSchema);