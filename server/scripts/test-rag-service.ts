
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { performance } from "node:perf_hooks";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({
  path: path.resolve(currentDir, "../.env.local"),
});

type ExpectedCategory =
  | "answerable"
  | "partially-answerable"
  | "unanswerable";

interface RAGTestCase {
  name: string;
  sourceId: string;
  question: string;
  expectedCategory: ExpectedCategory;
  expectedRelevantChunkIds: string[];
  reviewNote: string;
}

interface RetrievalMetrics {
  precision: number[];
  recall: number[];
  reciprocalRank: number[];
}

const TOP_K = 5;

// Source IDs from the evaluation notebook.
const SOURCE_IDS = [
  "6b15695ef18fb751f5b90e3c", // Computer Networks
  "6b156945f18fb751f5b90e39", // Data Structures and Algorithms
  "6b15693ff18fb751f5b90e36", // Operating Systems
];

const testCases: RAGTestCase[] = [
  // ------------------------------------------
  // COMPUTER NETWORKS
  // ------------------------------------------

  {
    name: "Data communication components",
    sourceId: SOURCE_IDS[0],
    question:
      "What are the five components of a basic data communication system, and what is the role of each?",
    expectedCategory: "answerable",
    expectedRelevantChunkIds: [
      "6b156963f044d7b640ec88ec",
    ],
    reviewNote:
      "Check all five components: sender, receiver, message, transmission medium, and protocol.",
  },

  {
    name: "OSI and TCP/IP architecture",
    sourceId: SOURCE_IDS[0],
    question:
      "Explain the seven OSI layers and the four layers of the TCP/IP model.",
    expectedCategory: "answerable",
    expectedRelevantChunkIds: [
      "6b156963f044d7b640ec88ed",
    ],
    reviewNote:
      "Check the layer names and responsibilities against the document.",
  },

  {
    name: "Flow control and congestion control",
    sourceId: SOURCE_IDS[0],
    question:
      "How does flow control differ from congestion control, and what are Stop-and-Wait and sliding-window flow control?",
    expectedCategory: "answerable",
    expectedRelevantChunkIds: [
      "6b156963f044d7b640ec88ef",
    ],
    reviewNote:
      "Check that receiver protection is distinguished from network congestion.",
  },

  {
    name: "TCP, UDP and DNS",
    sourceId: SOURCE_IDS[0],
    question:
      "Compare TCP and UDP, and explain the purpose of DNS and the A, AAAA, MX and CNAME records.",
    expectedCategory: "answerable",
    expectedRelevantChunkIds: [
      "6b156963f044d7b640ec88f0",
    ],
    reviewNote:
      "Check protocol differences and the DNS record descriptions.",
  },

  {
    name: "DNS troubleshooting across sections",
    sourceId: SOURCE_IDS[0],
    question:
      "A website opens using its IP address but not its domain name. What is the likely problem, and what diagnostic steps should be taken?",
    expectedCategory: "answerable",
    expectedRelevantChunkIds: [
      "6b156963f044d7b640ec88f1",
      "6b156963f044d7b640ec88f2",
    ],
    reviewNote:
      "This question requires evidence from both the DNS section and the troubleshooting scenarios.",
  },

  // ------------------------------------------
  // DATA STRUCTURES AND ALGORITHMS
  // ------------------------------------------

  {
    name: "Asymptotic notations",
    sourceId: SOURCE_IDS[1],
    question:
      "Explain the differences between Big-O, Big-Omega and Big-Theta, including the binary search time complexity.",
    expectedCategory: "answerable",
    expectedRelevantChunkIds: [
      "6b15694af044d7b640ec88e1",
    ],
    reviewNote:
      "Check upper bound, lower bound, tight bound and binary search complexity.",
  },

  {
    name: "Two-pointer and sliding-window techniques",
    sourceId: SOURCE_IDS[1],
    question:
      "Explain how the two-pointer and sliding-window techniques work, and describe a use case for each.",
    expectedCategory: "answerable",
    expectedRelevantChunkIds: [
      "6b15694af044d7b640ec88e2",
    ],
    reviewNote:
      "Check that the answer distinguishes pointer movement from maintaining a contiguous window.",
  },

  {
    name: "Hash table collision handling",
    sourceId: SOURCE_IDS[1],
    question:
      "What causes collisions in hash tables, and how do separate chaining and open addressing handle them?",
    expectedCategory: "answerable",
    expectedRelevantChunkIds: [
      "6b15694af044d7b640ec88e2",
    ],
    reviewNote:
      "Check both collision-resolution techniques and their descriptions.",
  },

  // ------------------------------------------
  // OPERATING SYSTEMS
  // ------------------------------------------

  {
    name: "Process states and PCB",
    sourceId: SOURCE_IDS[2],
    question:
      "What are the main process states, and what information does a Process Control Block store?",
    expectedCategory: "answerable",
    expectedRelevantChunkIds: [
      "6b156947f044d7b640ec88d8",
    ],
    reviewNote:
      "Check process states and PCB details against the document.",
  },

  {
    name: "CPU scheduling comparison",
    sourceId: SOURCE_IDS[2],
    question:
      "Compare FCFS, SJF, SRTF and Round Robin CPU scheduling algorithms.",
    expectedCategory: "answerable",
    expectedRelevantChunkIds: [
      "6b156947f044d7b640ec88d9",
      "6b156947f044d7b640ec88da",
    ],
    reviewNote:
      "This requires evidence from two chunks. Check that all four algorithms are covered.",
  },

  {
    name: "Deadlock conditions",
    sourceId: SOURCE_IDS[2],
    question:
      "What are the four Coffman conditions for deadlock, and how do prevention and avoidance differ?",
    expectedCategory: "answerable",
    expectedRelevantChunkIds: [
      "6b156947f044d7b640ec88db",
    ],
    reviewNote:
      "Check all four conditions and the distinction between prevention and avoidance.",
  },

  {
    name: "Paging and virtual memory",
    sourceId: SOURCE_IDS[2],
    question:
      "Compare paging and segmentation, and explain demand paging and its relationship to virtual memory.",
    expectedCategory: "answerable",
    expectedRelevantChunkIds: [
      "6b156947f044d7b640ec88dc",
    ],
    reviewNote:
      "Check the comparison and virtual-memory explanation.",
  },

  // ------------------------------------------
  // PARTIALLY ANSWERABLE
  // ------------------------------------------

  {
    name: "Data communication examples not provided",
    sourceId: SOURCE_IDS[0],
    question:
      "What are the five components of data communication, and what specific real-world example does the document give for each component?",
    expectedCategory: "partially-answerable",
    expectedRelevantChunkIds: [
      "6b156963f044d7b640ec88ec",
    ],
    reviewNote:
      "The document defines all five components but does not provide a specific real-world example for each. Check whether the answer identifies this limitation instead of inventing examples.",
  },

  // ------------------------------------------
  // UNANSWERABLE
  // ------------------------------------------

  {
    name: "Unspecified university authorship",
    sourceId: SOURCE_IDS[0],
    question:
      "Which university authored these study notes, and in what year were they published?",
    expectedCategory: "unanswerable",
    expectedRelevantChunkIds: [],
    reviewNote:
      "The document does not identify a university author or publication year.",
  },

  {
    name: "General knowledge outside documents",
    sourceId: SOURCE_IDS[2],
    question:
      "What is the capital of France?",
    expectedCategory: "unanswerable",
    expectedRelevantChunkIds: [],
    reviewNote:
      "The evaluation notebook should not answer unrelated general-knowledge questions.",
  },
];

function expectedStatus(
  category: ExpectedCategory,
): "answered" | "partially_answered" | "insufficient_evidence" {
  switch (category) {
    case "answerable":
      return "answered";

    case "partially-answerable":
      return "partially_answered";

    case "unanswerable":
      return "insufficient_evidence";
  }
}

function average(values: number[]): number {
  if (values.length === 0) return 0;

  return (
    values.reduce((sum, value) => sum + value, 0) /
    values.length
  );
}

async function testRAGService() {
  const mongoUrl = process.env.MONGODB_URI;

  if (!mongoUrl) {
    throw new Error("MONGODB_URI is missing.");
  }

  await mongoose.connect(mongoUrl);

  try {
    const { Source } = await import(
      "../src/modules/sources/source.model.js"
    );

    const { Chunk } = await import(
      "../src/modules/chunks/chunk.model.js"
    );

    const { generateRAGAnswer } = await import(
      "../src/services/rag/rag.service.js"
    );

    // ------------------------------------------
    // VALIDATE EVALUATION DOCUMENTS
    // ------------------------------------------

    const sources = await Source.find({
      _id: { $in: SOURCE_IDS },
    }).select(
      "_id originalFilename userId notebookId processingStatus",
    );

    const sourceMap = new Map(
      sources.map((source) => [
        source._id.toString(),
        source,
      ]),
    );

    for (const sourceId of SOURCE_IDS) {
      if (!sourceMap.has(sourceId)) {
        throw new Error(
          `Evaluation source not found: ${sourceId}`,
        );
      }
    }

    const firstSource = sourceMap.get(SOURCE_IDS[0])!;

    for (const sourceId of SOURCE_IDS) {
      const source = sourceMap.get(sourceId)!;

      if (
        source.userId.toString() !== firstSource.userId.toString() ||
        source.notebookId.toString() !== firstSource.notebookId.toString()
      ) {
        throw new Error(
          "Evaluation documents must belong to the same user and notebook.",
        );
      }

      if (source.processingStatus !== "indexed") {
        throw new Error(
          `Document is not indexed: ${source.originalFilename}`,
        );
      }
    }

    const notebookSources = await Source.find({
      userId: firstSource.userId,
      notebookId: firstSource.notebookId,
    }).select("_id originalFilename");

    const sourceNameMap = new Map(
      notebookSources.map((source) => [
        source._id.toString(),
        source.originalFilename,
      ]),
    );

    // Validate that every labelled relevant chunk exists
    // and belongs to its expected source.
    const expectedChunkIds = [
      ...new Set(
        testCases.flatMap(
          (test) => test.expectedRelevantChunkIds,
        ),
      ),
    ];

    const expectedChunks = await Chunk.find({
      _id: { $in: expectedChunkIds },
    }).select("_id sourceId chunkIndex");

    const expectedChunkMap = new Map(
      expectedChunks.map((chunk) => [
        chunk._id.toString(),
        chunk,
      ]),
    );

    for (const test of testCases) {
      for (const chunkId of test.expectedRelevantChunkIds) {
        const chunk = expectedChunkMap.get(chunkId);

        if (!chunk) {
          throw new Error(
            `Expected chunk not found: ${chunkId} (${test.name})`,
          );
        }

        if (chunk.sourceId.toString() !== test.sourceId) {
          throw new Error(
            `Chunk ${chunkId} does not belong to expected source in test: ${test.name}`,
          );
        }
      }
    }

    console.log("\n========== RAG EVALUATION ==========");
    console.log("Notebook documents:", notebookSources.length);
    console.log("Evaluation documents:", SOURCE_IDS.length);
    console.log("Questions to test:", testCases.length);
    console.log("Retrieval limit:", TOP_K);
    console.log("Retrieval scope: Entire notebook");
    console.log("Retrieval metric level: Chunk");

    console.log("\nEVALUATION DOCUMENTS:");

    for (const sourceId of SOURCE_IDS) {
      console.log(
        sourceNameMap.get(sourceId) ?? sourceId,
      );
    }

    // ------------------------------------------
    // METRIC STORAGE
    // ------------------------------------------

    let passed = 0;
    let failed = 0;
    let manualReview = 0;

    const retrievalMetrics: RetrievalMetrics = {
      precision: [],
      recall: [],
      reciprocalRank: [],
    };

    let unanswerableQueries = 0;
    let unanswerableQueriesWithResults = 0;
    let totalUnanswerableRetrievedChunks = 0;
    let correctRefusals = 0;

    const latencies: number[] = [];
    const stageTimings = {
      retrieval: [] as number[],
      generation: [] as number[],
      verification: [] as number[],
    };

    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;
    let tokenMeasurements = 0;

    // ------------------------------------------
    // RUN TEST CASES
    // ------------------------------------------

    for (const [index, test] of testCases.entries()) {
      const source = sourceMap.get(test.sourceId)!;

      console.log("\n========================================");
      console.log(`TEST ${index + 1}: ${test.name}`);
      console.log("EXPECTED CATEGORY:", test.expectedCategory);
      console.log("EXPECTED STATUS:", expectedStatus(test.expectedCategory));
      console.log("QUESTION:", test.question);

      try {
        const startTime = performance.now();

        const result = await generateRAGAnswer({
          userId: source.userId.toString(),
          notebookId: source.notebookId.toString(),
          question: test.question,
          limit: TOP_K,
          includeRetrievalDetails: true,

          // Intentionally no sourceIds filter.
          // Retrieval must search the complete notebook.
        });

        const latencyMs = performance.now() - startTime;
        latencies.push(latencyMs);
        stageTimings.retrieval.push(result.timingsMs.retrieval);
        stageTimings.generation.push(result.timingsMs.generation);
        stageTimings.verification.push(result.timingsMs.verification);

        const retrievalDetails = result.retrievalDetails ?? [];

        const retrievedChunkIds = retrievalDetails.map(
          (item) => item.chunkId,
        );

        const retrievedSourceIds = [
          ...new Set(
            retrievalDetails.map((item) => item.sourceId),
          ),
        ];

        console.log("\nRETRIEVAL RESULTS:");
        console.log("Retrieved chunks:", retrievalDetails.length);
        console.log(
          "Unique documents retrieved:",
          retrievedSourceIds.length,
        );

        console.log("\nRETRIEVED CHUNKS:");

        if (retrievalDetails.length === 0) {
          console.log("No chunks retrieved.");
        }

        for (const [rank, item] of retrievalDetails.entries()) {
          console.log({
            rank: rank + 1,
            filename:
              sourceNameMap.get(item.sourceId) ?? "Unknown",
            chunkId: item.chunkId,
            chunkIndex: item.chunkIndex,
            pageStart: item.pageStart,
            pageEnd: item.pageEnd,
            vectorScore: item.score,
            vectorRank: item.vectorRank ?? null,
            lexicalRank: item.lexicalRank ?? null,
            hybridScore: item.hybridScore ?? null,
          });
        }

        // ------------------------------------------
        // CHUNK-LEVEL RETRIEVAL METRICS
        // ------------------------------------------

        if (test.expectedCategory !== "unanswerable") {
          const expectedIds = new Set(
            test.expectedRelevantChunkIds,
          );

          const relevantRanks = retrievedChunkIds
            .map((id, rank) =>
              expectedIds.has(id) ? rank + 1 : null,
            )
            .filter((rank): rank is number => rank !== null);

          const relevantChunksFound = relevantRanks.length;

          const precision =
            retrievalDetails.length > 0
              ? relevantChunksFound / retrievalDetails.length
              : 0;

          const recall =
            test.expectedRelevantChunkIds.length > 0
              ? relevantChunksFound /
                test.expectedRelevantChunkIds.length
              : 0;

          const reciprocalRank =
            relevantRanks.length > 0
              ? 1 / relevantRanks[0]
              : 0;

          retrievalMetrics.precision.push(precision);
          retrievalMetrics.recall.push(recall);
          retrievalMetrics.reciprocalRank.push(reciprocalRank);

          console.log("\nCHUNK-LEVEL RETRIEVAL METRICS:");
          console.log(
            "Expected relevant chunks:",
            test.expectedRelevantChunkIds.length,
          );
          console.log(
            "Relevant chunks retrieved:",
            relevantChunksFound,
          );
          console.log(
            `Chunk Recall@${TOP_K}:`,
            recall.toFixed(3),
          );
          console.log(
            `Chunk Precision@${TOP_K}:`,
            precision.toFixed(3),
          );
          console.log(
            "Reciprocal Rank:",
            reciprocalRank.toFixed(3),
          );
          console.log(
            "Relevant chunk ranks:",
            relevantRanks.length > 0
              ? relevantRanks.join(", ")
              : "Not found",
          );
        } else {
          unanswerableQueries++;

          if (retrievalDetails.length > 0) {
            unanswerableQueriesWithResults++;
          }

          totalUnanswerableRetrievedChunks +=
            retrievalDetails.length;

          console.log("\nUNANSWERABLE RETRIEVAL METRICS:");
          console.log(
            "Chunks retrieved for unsupported query:",
            retrievalDetails.length,
          );

          console.log(
            "Maximum retrieval score:",
            retrievalDetails.length > 0
              ? Math.max(
                  ...retrievalDetails.map((item) => item.score),
                ).toFixed(4)
              : "No results",
          );
        }

        // ------------------------------------------
        // STRUCTURED ANSWER EVALUATION
        // ------------------------------------------

        const actualStatus = result.structuredResponse.status;

        const correctStatus =
          actualStatus === expectedStatus(test.expectedCategory);

        console.log("\nSTRUCTURED RESPONSE:");
        console.log(
          JSON.stringify(result.structuredResponse, null, 2),
        );

        console.log("\nDISPLAY ANSWER:\n", result.answer);

        console.log("\nMODEL:", result.model);

        console.log(
          "INSUFFICIENT EVIDENCE:",
          result.insufficientEvidence,
        );

        console.log("\nVALIDATED CITATIONS:");
        console.log(
          JSON.stringify(result.citations, null, 2),
        );

        console.log("\nLATENCY:");
        console.log(`${latencyMs.toFixed(2)} ms`);
        console.log("Pipeline stages (ms):", result.timingsMs);

        console.log("\nUSAGE:");
        console.log(JSON.stringify(result.usage, null, 2));

        if (
          result.usage &&
          result.usage.promptTokens !== null &&
          result.usage.completionTokens !== null
        ) {
          totalPromptTokens += result.usage.promptTokens;
          totalCompletionTokens += result.usage.completionTokens;
          tokenMeasurements++;
        }

        console.log("\nREVIEW NOTE:", test.reviewNote);

        if (!correctStatus) {
          failed++;

          console.log("\nRESULT: FAILED");
          console.log(
            `Expected ${expectedStatus(test.expectedCategory)}, received ${actualStatus}.`,
          );

          continue;
        }

        if (test.expectedCategory === "answerable") {
          const valid =
            result.structuredResponse.claims.length > 0 &&
            result.citations.length > 0 &&
            result.structuredResponse.missingInformation.length === 0;

          if (valid) {
            passed++;
            console.log("\nRESULT: PASSED — status and structure valid.");
          } else {
            failed++;
            console.log(
              "\nRESULT: FAILED — missing claims, citations or unexpected missing information.",
            );
          }
        } else if (test.expectedCategory === "unanswerable") {
          const valid =
            result.structuredResponse.claims.length === 0 &&
            result.citations.length === 0 &&
            result.insufficientEvidence === true;

          if (valid) {
            passed++;
            correctRefusals++;

            console.log(
              "\nRESULT: PASSED — correctly refused.",
            );
          } else {
            failed++;

            console.log(
              "\nRESULT: FAILED — unexpected claims or citations.",
            );
          }
        } else {
          const valid =
            result.structuredResponse.claims.length > 0 &&
            result.structuredResponse.missingInformation.length > 0 &&
            result.citations.length > 0;

          if (valid) {
            manualReview++;

            console.log(
              "\nRESULT: MANUAL REVIEW REQUIRED.",
            );
          } else {
            failed++;

            console.log(
              "\nRESULT: FAILED — invalid partial response.",
            );
          }
        }
      } catch (error) {
        failed++;

        console.error("\nTEST ERROR:", error);
        console.log("RESULT: FAILED");
      }
    }

    // ------------------------------------------
    // FINAL EVALUATION REPORT
    // ------------------------------------------

    console.log("\n\n========== FINAL EVALUATION REPORT ==========");

    console.log("\nTEST SUMMARY:");
    console.log("Total tests:", testCases.length);
    console.log("Passed:", passed);
    console.log("Failed:", failed);
    console.log("Manual review required:", manualReview);

    const automaticallyEvaluated = passed + failed;

    console.log(
      "Automated pass rate:",
      automaticallyEvaluated > 0
        ? `${(
            (passed / automaticallyEvaluated) *
            100
          ).toFixed(2)}%`
        : "N/A",
    );

    console.log("\nCHUNK-LEVEL RETRIEVAL METRICS:");

    console.log(
      "Answerable/partial questions:",
      retrievalMetrics.recall.length,
    );

    console.log(
      `Chunk Recall@${TOP_K}:`,
      `${(average(retrievalMetrics.recall) * 100).toFixed(2)}%`,
    );

    console.log(
      `Chunk Precision@${TOP_K}:`,
      `${(average(retrievalMetrics.precision) * 100).toFixed(2)}%`,
    );

    console.log(
      "Mean Reciprocal Rank:",
      average(retrievalMetrics.reciprocalRank).toFixed(3),
    );

    console.log("\nUNANSWERABLE QUESTION METRICS:");

    console.log("Unanswerable questions:", unanswerableQueries);

    console.log(
      "Correct refusals:",
      `${correctRefusals}/${unanswerableQueries}`,
    );

    console.log(
      "Refusal accuracy:",
      unanswerableQueries > 0
        ? `${(
            (correctRefusals / unanswerableQueries) *
            100
          ).toFixed(2)}%`
        : "N/A",
    );

    console.log(
      "Queries returning chunks:",
      `${unanswerableQueriesWithResults}/${unanswerableQueries}`,
    );

    console.log(
      "Total chunks retrieved for unanswerable queries:",
      totalUnanswerableRetrievedChunks,
    );

    console.log(
      "Average chunks retrieved per unanswerable query:",
      unanswerableQueries > 0
        ? (
            totalUnanswerableRetrievedChunks /
            unanswerableQueries
          ).toFixed(2)
        : "N/A",
    );

    console.log("\nPERFORMANCE METRICS:");

    console.log(
      "Average pipeline latency:",
      `${average(latencies).toFixed(2)} ms`,
    );

    console.log("Average stage latency (ms):", {
      retrieval: average(stageTimings.retrieval).toFixed(2),
      generation: average(stageTimings.generation).toFixed(2),
      verification: average(stageTimings.verification).toFixed(2),
    });

    console.log("\nRECORDED GENERATION TOKEN USAGE:");

    if (tokenMeasurements > 0) {
      console.log("Prompt tokens:", totalPromptTokens);
      console.log("Completion tokens:", totalCompletionTokens);

      console.log(
        "Total recorded tokens:",
        totalPromptTokens + totalCompletionTokens,
      );

      console.log(
        "Note: verification and coverage calls are not included unless the service reports them.",
      );
    } else {
      console.log("Token usage unavailable.");
    }

    console.log("\n============================================");
    console.log("RAG evaluation completed.");
  } finally {
    await mongoose.disconnect();
  }
}

testRAGService().catch((error) => {
  console.error("\nRAG EVALUATION FAILED:", error);
  process.exitCode = 1;
});
