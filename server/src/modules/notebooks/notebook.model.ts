import mongoose, { Schema, type InferSchemaType } from "mongoose";

export const NOTEBOOK_DOMAINS = [
  "education",
  "legal",
  "medical",
  "agriculture",
  "universal",
] as const;

const notebookSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 120,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },

    domain: {
      type: String,
      enum: NOTEBOOK_DOMAINS,
      required: true,
      default: "education",
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

notebookSchema.index({ userId: 1, updatedAt: -1 });

export type NotebookRecord = InferSchemaType<
  typeof notebookSchema
>;

export const Notebook =
  mongoose.models.Notebook ??
  mongoose.model("Notebook", notebookSchema);