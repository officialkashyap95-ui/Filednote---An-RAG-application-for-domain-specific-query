import mongoose, { Schema, type InferSchemaType } from "mongoose";

const conversationSchema = new Schema(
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

    title: {
      type: String,
      trim: true,
      maxlength: 160,
      default: "New conversation",
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

conversationSchema.index({
  userId: 1,
  notebookId: 1,
  updatedAt: -1,
});

export type ConversationRecord = InferSchemaType<
  typeof conversationSchema
>;

export const Conversation =
  mongoose.models.Conversation ??
  mongoose.model("Conversation", conversationSchema);