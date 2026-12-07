
import dotenv from "dotenv";
import path from "node:path";
import mongoose from "mongoose";

import { Source } from "../src/modules/sources/source.model.js";
import { Chunk } from "../src/modules/chunks/chunk.model.js";
import { IngestionJob } from "../src/modules/ingestion/ingestion-job.model.js";
import { retrieveRelevantChunks } from "../src/services/vector-search/vector-search.service.js";

dotenv.config({
  path: path.resolve(".env.local"),
});


const TEST_QUESTIONS = [
  // ANSWERABLE
  {
    category: "ANSWERABLE",
    question: "Why was the NPTEL examination not completed in the third semester?",
    expectedSource: "NPTEL Result Request.pdf",
  },
  {
    category: "ANSWERABLE",
    question: "During which semester was the NPTEL examination completed?",
    expectedSource: "NPTEL Result Request.pdf",
  },
  {
    category: "ANSWERABLE",
    question: "Which documents were attached with the NPTEL request letter?",
    expectedSource: "NPTEL Result Request.pdf",
  },
  {
    category: "ANSWERABLE",
    question: "Which searching algorithms are covered in the practice assignment?",
    expectedSource: "Practice Set Assignment- 01.pdf",
  },
  {
    category: "ANSWERABLE",
    question: "Which sorting algorithms are discussed in the practice assignment?",
    expectedSource: "Practice Set Assignment- 01.pdf",
  },

  // PARTIALLY ANSWERABLE
  {
    category: "PARTIALLY ANSWERABLE",
    question:
      "Which questions have sample solutions in the assignment, and what do those solutions contain?",
    expectedSource: "Practice Set Assignment- 01.pdf",
  },
  {
    category: "PARTIALLY ANSWERABLE",
    question:
      "What is the purpose of the NPTEL letter, and what exact university procedure does it specify for submitting the certificate?",
    expectedSource: "NPTEL Result Request.pdf",
  },

  // UNANSWERABLE
  {
    category: "UNANSWERABLE",
    question: "What is the capital of France?",
    expectedSource: null,
  },
  {
    category: "UNANSWERABLE",
    question: "How do I bake a chocolate cake?",
    expectedSource: null,
  },
  {
    category: "UNANSWERABLE",
    question: "What marks did the student obtain in the NPTEL examination?",
    expectedSource: null,
  },
  {
    category: "UNANSWERABLE",
    question: "What is the name of the NPTEL course?",
    expectedSource: null,
  },
];


async function testRetrieval() {
  const mongoUrl = process.env.MONGODB_URI;

  if (!mongoUrl) {
    throw new Error("MONGODB_URI is missing.");
  }

  await mongoose.connect(mongoUrl);

  try {
    // 1. Find the NPTEL letter to identify the notebook and user.
    const source = await Source.findOne({
      originalFilename: {
        $regex: "NPTEL result request",
        $options: "i",
      },
    })
      .select("_id userId notebookId originalFilename")
      .sort({ createdAt: -1 })
      .lean();

    if (!source) {
      throw new Error("NPTEL result request file was not found.");
    }

    // 2. Get all sources belonging to this notebook.
    const notebookSources = await Source.find({
      userId: source.userId,
      notebookId: source.notebookId,
    })
      .select("_id originalFilename")
      .lean();

    const sourceNames = new Map(
      notebookSources.map((item) => [
        item._id.toString(),
        item.originalFilename,
      ]),
    );

    // 3. Check source processing, chunk count and ingestion job.
    console.log("\nSOURCE PROCESSING SUMMARY:");
    console.log("Total sources:", notebookSources.length);

    for (const item of notebookSources) {
      const [chunkCount, sourceDetails, ingestionJob] =
        await Promise.all([
          Chunk.countDocuments({
            sourceId: item._id,
            userId: source.userId,
            notebookId: source.notebookId,
          }),

          Source.findOne({
            _id: item._id,
            userId: source.userId,
            notebookId: source.notebookId,
          })
            .select(
              "processingStatus extractionStatus processingError",
            )
            .lean(),

          IngestionJob.findOne({
            sourceId: item._id,
            userId: source.userId,
            notebookId: source.notebookId,
          })
            .sort({ createdAt: -1 })
            .select(
              "status progress attempts error queueJobId",
            )
            .lean(),
        ]);

      console.log("\nSource:", item.originalFilename);

      console.log("Processing details:", {
        processingStatus: sourceDetails?.processingStatus,
        extractionStatus: sourceDetails?.extractionStatus,
        chunkCount,
        processingError: sourceDetails?.processingError ?? null,
      });

      console.log(
        "Ingestion job:",
        ingestionJob ?? "No ingestion job found",
      );
    }

    // 4. Inspect actual stored text for evaluation documents.
    console.log("\n========================================");
    console.log("STORED CHUNK CONTENT");
    console.log("========================================");

    const evaluationSources = notebookSources.filter((item) =>
      /NPTEL result request|Practice Set Assignment/i.test(
        item.originalFilename,
      ),
    );

    const storedChunks = await Chunk.find({
      userId: source.userId,
      notebookId: source.notebookId,
      sourceId: {
        $in: evaluationSources.map((item) => item._id),
      },
    })
      .select("sourceId chunkIndex pageStart pageEnd text")
      .sort({ sourceId: 1, chunkIndex: 1 })
      .lean();

    if (storedChunks.length === 0) {
      console.log("No stored chunks found for evaluation documents.");
    }

    for (const chunk of storedChunks) {
      const filename =
        sourceNames.get(chunk.sourceId.toString()) ?? "Unknown source";

      console.log("\n----------------------------------------");
      console.log("Source:", filename);
      console.log("Chunk:", chunk.chunkIndex);
      console.log("Page:", chunk.pageStart ?? "Unknown");
      console.log("----------------------------------------");

      console.log(chunk.text);
    }

    // 5. Evaluate retrieval across the notebook.
    console.log("\n========================================");
    console.log("RETRIEVAL EVALUATION");
    console.log("========================================");

    for (const test of TEST_QUESTIONS) {
      console.log("\n========================================");
      console.log(`${test.category}: ${test.question}`);
      console.log("========================================");

      const results = await retrieveRelevantChunks({
        userId: source.userId.toString(),
        notebookId: source.notebookId.toString(),
        question: test.question,
        limit: 5,
      });

      if (results.length === 0) {
        console.log("No chunks retrieved.");
        continue;
      }

      results.forEach((chunk, index) => {
        const filename =
          sourceNames.get(chunk.sourceId.toString()) ??
          "Unknown source";

        console.log(`\nResult ${index + 1}`);
        console.log("Source:", filename);
        console.log("Chunk:", chunk.chunkIndex);
        console.log("Page:", chunk.pageStart ?? "Unknown");
        console.log("Score:", chunk.score.toFixed(4));

        console.log(
          "Excerpt:",
          chunk.text.slice(0, 180).replace(/\s+/g, " "),
        );
      });
    }
  } finally {
    await mongoose.disconnect();
  }
}

testRetrieval().catch((error) => {
  console.error("Retrieval evaluation failed:", error);
  process.exitCode = 1;
});
