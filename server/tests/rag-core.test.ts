import assert from "node:assert/strict";
import test from "node:test";

import { rerankChunksWithBM25 } from "../src/services/vector-search/hybrid-reranking.js";
import { parseRAGAuditResponse } from "../src/services/rag/rag.service.js";

test("BM25 reranking promotes exact technical-term matches", () => {
  const candidates = [
    {
      text: "A general overview of computer network troubleshooting and connectivity.",
      score: 0.91,
      id: "semantic-first",
    },
    {
      text: "DNS resolution checks include nslookup, checking the configured DNS server, and flushing the DNS cache.",
      score: 0.87,
      id: "lexical-match",
    },
    {
      text: "Network security includes TLS, firewalls and access control.",
      score: 0.83,
      id: "unrelated",
    },
  ];

  const ranked = rerankChunksWithBM25(
    "What DNS diagnostic steps should I take?",
    candidates,
  );

  assert.equal(ranked.length, 3);
  assert.equal(ranked[0].chunk.id, "lexical-match");
  assert.equal(ranked[0].vectorRank, 2);
  assert.ok(ranked[0].lexicalScore > 0);
});

test("BM25 reranking preserves vector order when there are no lexical terms", () => {
  const candidates = [
    { text: "First passage", score: 0.9, id: "first" },
    { text: "Second passage", score: 0.8, id: "second" },
  ];

  const ranked = rerankChunksWithBM25("the and of", candidates);

  assert.deepEqual(
    ranked.map((item) => item.chunk.id),
    ["first", "second"],
  );
});

test("BM25 reranking handles an empty candidate set", () => {
  assert.deepEqual(rerankChunksWithBM25("DNS troubleshooting", []), []);
});

test("RAG audit parser accepts a complete, fully-indexed audit", () => {
  const result = parseRAGAuditResponse(
    JSON.stringify({
      claimVerdicts: [
        { claimIndex: 0, supported: true },
        { claimIndex: 1, supported: true },
      ],
      coverageStatus: "complete",
      missingInformation: [],
    }),
    2,
  );

  assert.equal(result.coverageStatus, "complete");
  assert.equal(result.claimVerdicts.length, 2);
});

test("RAG audit parser rejects omitted claim verdicts", () => {
  assert.throws(
    () =>
      parseRAGAuditResponse(
        JSON.stringify({
          claimVerdicts: [{ claimIndex: 0, supported: true }],
          coverageStatus: "complete",
          missingInformation: [],
        }),
        2,
      ),
    /one verdict for every claim/,
  );
});

test("RAG audit parser rejects incomplete status without requested missing information", () => {
  assert.throws(
    () =>
      parseRAGAuditResponse(
        JSON.stringify({
          claimVerdicts: [{ claimIndex: 0, supported: true }],
          coverageStatus: "incomplete",
          missingInformation: [],
        }),
        1,
      ),
    /must identify the unanswered requirement/,
  );
});

test("RAG audit parser rejects unsupported status values", () => {
  assert.throws(
    () =>
      parseRAGAuditResponse(
        JSON.stringify({
          claimVerdicts: [{ claimIndex: 0, supported: true }],
          coverageStatus: "mostly_complete",
          missingInformation: [],
        }),
        1,
      ),
    /invalid coverage status/,
  );
});

test("RAG audit parser accepts an explicitly incomplete multi-part answer", () => {
  const result = parseRAGAuditResponse(
    JSON.stringify({
      claimVerdicts: [{ claimIndex: 0, supported: true }],
      coverageStatus: "incomplete",
      missingInformation: ["The requested diagnostic steps"],
    }),
    1,
  );

  assert.equal(result.coverageStatus, "incomplete");
  assert.deepEqual(result.missingInformation, [
    "The requested diagnostic steps",
  ]);
});

test("RAG audit parser rejects duplicate claim indexes", () => {
  assert.throws(
    () =>
      parseRAGAuditResponse(
        JSON.stringify({
          claimVerdicts: [
            { claimIndex: 0, supported: true },
            { claimIndex: 0, supported: false },
          ],
          coverageStatus: "complete",
          missingInformation: [],
        }),
        2,
      ),
    /invalid or duplicate index/,
  );
});
