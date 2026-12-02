
import { Queue } from "bullmq";
import { redisConnection } from "../config/redis.js";

export const DOCUMENT_PROCESSING_QUEUE = "document-processing";

export interface DocumentProcessingJobData {
  ingestionJobId: string;
  sourceId: string;
  userId: string;
  notebookId: string;
}

export const documentProcessingQueue =
  new Queue<DocumentProcessingJobData>(
    DOCUMENT_PROCESSING_QUEUE,
    {
      connection: redisConnection,

      defaultJobOptions: {
        attempts: 3,

        backoff: {
          type: "exponential",
          delay: 5000,
        },

        removeOnComplete: {
          age: 24 * 60 * 60,
          count: 1000,
        },

        removeOnFail: {
          age: 7 * 24 * 60 * 60,
          count: 5000,
        },
      },
    },
  );
