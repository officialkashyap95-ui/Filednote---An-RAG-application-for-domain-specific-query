
import { getEncoding } from "js-tiktoken";

import type {
    DocumentExtractionResult,
} from "../../services/documents/document-extraction.service.js";

const encoding = getEncoding("cl100k_base");

export interface ChunkingOptions {
    maxTokens?: number;
    overlapTokens?: number;
}

export interface GeneratedChunk {
    chunkIndex: number;
    text: string;

    pageStart: number | null;
    pageEnd: number | null;

    section: string | null;

    charStart: number;
    charEnd: number;

    tokenStart: number;
    tokenEnd: number;
}

interface TextUnit {
    start: number;
    end: number;
    text: string;
    section: string | null;
}

interface PageRange {
    pageNumber: number;
    start: number;
    end: number;
}

const DEFAULT_MAX_TOKENS = 700;
const DEFAULT_OVERLAP_TOKENS = 100;

function countTokens(text: string): number {
    return encoding.encode(text).length;
}

function normalizeOptions(options: ChunkingOptions) {
    const maxTokens = options.maxTokens ?? DEFAULT_MAX_TOKENS;
    const overlapTokens = options.overlapTokens ?? DEFAULT_OVERLAP_TOKENS;

    if (!Number.isInteger(maxTokens) || maxTokens < 1) {
        throw new Error("maxTokens must be a positive integer.");
    }

    if (
        !Number.isInteger(overlapTokens) ||
        overlapTokens < 0 ||
        overlapTokens >= maxTokens
    ) {
        throw new Error(
            "overlapTokens must be a non-negative integer smaller than maxTokens.",
        );
    }

    return { maxTokens, overlapTokens };
}

/**
 * Identifies likely section headings.
 *
 * The extractor does not preserve DOCX heading styles,
 * so this uses recognizable text patterns instead.
 */
function isHeading(text: string): boolean {
    const value = text.trim();

    if (!value || value.length > 180) {
        return false;
    }

    return (
        /^#{1,6}\s+/.test(value) ||
        /^(chapter|section|unit|module|part)\s+[\w.-]+/i.test(value) ||
        /^\d+(\.\d+)*\.?\s+[A-Z]/.test(value) ||
        /^[A-Z][A-Z0-9\s:&(),/-]{2,}$/.test(value)
    );
}

/**
 * Extracts paragraphs while retaining their original
 * character positions in the normalized document text.
 */
function extractParagraphs(text: string): TextUnit[] {
    const paragraphs: TextUnit[] = [];

    const regex = /\S[\s\S]*?(?=\n[ \t]*\n|$)/g;

    let match: RegExpExecArray | null;

    while ((match = regex.exec(text)) !== null) {
        const rawText = match[0];

        const leadingWhitespace = rawText.length - rawText.trimStart().length;
        const trimmedText = rawText.trim();

        if (!trimmedText) {
            continue;
        }

        const start = match.index + leadingWhitespace;
        const end = start + trimmedText.length;

        paragraphs.push({
            start,
            end,
            text: trimmedText,
            section: null,
        });
    }

    return paragraphs;
}

/**
 * Keeps a heading together with its following paragraph.
 * Also tracks the current section for subsequent paragraphs.
 */
function buildStructuredUnits(text: string): TextUnit[] {
    const paragraphs = extractParagraphs(text);
    const units: TextUnit[] = [];

    let currentSection: string | null = null;

    for (let i = 0; i < paragraphs.length; i++) {
        const current = paragraphs[i];

        if (isHeading(current.text)) {
            currentSection = current.text;

            const next = paragraphs[i + 1];

            if (next) {
                units.push({
                    start: current.start,
                    end: next.end,
                    text: text.slice(current.start, next.end),
                    section: currentSection,
                });

                i++;
            } else {
                units.push({
                    ...current,
                    section: currentSection,
                });
            }

            continue;
        }

        units.push({
            ...current,
            section: currentSection,
        });
    }

    return units;
}

/**
 * Splits text at sentence boundaries.
 * Character offsets always refer to the original text.
 */
function splitIntoSentences(
    text: string,
    originalStart: number,
): TextUnit[] {
    const sentences: TextUnit[] = [];

    const regex = /\S[\s\S]*?(?:(?<=[.!?])\s+(?=[A-Z0-9"'“‘(\[] )|$)/gu;

    // Use a simpler boundary matcher as a fallback for
    // text that does not match the sentence pattern.
    const pieces = text.split(/(?<=[.!?])\s+/u);

    let cursor = 0;

    for (const piece of pieces) {
        const leadingWhitespace = piece.length - piece.trimStart().length;
        const trimmed = piece.trim();

        if (!trimmed) {
            cursor += piece.length;
            continue;
        }

        const start = originalStart + cursor + leadingWhitespace;
        const end = start + trimmed.length;

        sentences.push({
            start,
            end,
            text: trimmed,
            section: null,
        });

        cursor += piece.length;
    }

    // The regex is intentionally not used to alter source text.
    void regex;

    return sentences;
}

/**
 * Splits an unusually long sentence at word boundaries.
 * This avoids cutting a word in half.
 */
function splitLongSentence(
    unit: TextUnit,
    maxTokens: number,
): TextUnit[] {
    const words = [...unit.text.matchAll(/\S+/g)];

    const pieces: TextUnit[] = [];

    let pieceStart = 0;
    let pieceEnd = 0;
    let pieceText = "";

    for (const wordMatch of words) {
        const word = wordMatch[0];
        const wordStart = wordMatch.index!;
        const wordEnd = wordStart + word.length;

        const candidateStart = pieceText
            ? pieceStart
            : wordStart;

        const candidateText = pieceText
            ? unit.text.slice(candidateStart, wordEnd)
            : word;

        if (
            pieceText &&
            countTokens(candidateText) > maxTokens
        ) {
            pieces.push({
                start: unit.start + pieceStart,
                end: unit.start + pieceEnd,
                text: unit.text.slice(pieceStart, pieceEnd),
                section: unit.section,
            });

            pieceStart = wordStart;
            pieceEnd = wordEnd;
            pieceText = word;
        } else {
            if (!pieceText) {
                pieceStart = wordStart;
            }

            pieceEnd = wordEnd;
            pieceText = unit.text.slice(pieceStart, pieceEnd);
        }
    }

    if (pieceText) {
        pieces.push({
            start: unit.start + pieceStart,
            end: unit.start + pieceEnd,
            text: unit.text.slice(pieceStart, pieceEnd),
            section: unit.section,
        });
    }

    return pieces;
}

/**
 * Ensures every atomic unit fits within the maximum
 * token limit.
 */
function createAtomicUnits(
    units: TextUnit[],
    maxTokens: number,
): TextUnit[] {
    const result: TextUnit[] = [];

    for (const unit of units) {
        if (countTokens(unit.text) <= maxTokens) {
            result.push(unit);
            continue;
        }

        const sentences = splitIntoSentences(
            unit.text,
            unit.start,
        );

        for (const sentence of sentences) {
            sentence.section = unit.section;

            if (countTokens(sentence.text) <= maxTokens) {
                result.push(sentence);
            } else {
                result.push(
                    ...splitLongSentence(sentence, maxTokens),
                );
            }
        }
    }

    return result;
}

/**
 * Maps PDF page numbers to character ranges in the
 * combined extracted document text.
 */
function buildPageRanges(
    extraction: DocumentExtractionResult,
): PageRange[] {
    if (extraction.format !== "pdf") {
        return [];
    }

    const ranges: PageRange[] = [];

    let cursor = 0;

    for (const page of extraction.pages) {
        if (!page.text) {
            continue;
        }

        const start = extraction.text.indexOf(
            page.text,
            cursor,
        );

        if (start === -1) {
            continue;
        }

        const end = start + page.text.length;

        ranges.push({
            pageNumber: page.pageNumber,
            start,
            end,
        });

        cursor = end;
    }

    return ranges;
}

function findPageRange(
    start: number,
    end: number,
    pageRanges: PageRange[],
): {
    pageStart: number | null;
    pageEnd: number | null;
} {
    const matchingPages = pageRanges.filter(
        (page) => page.end > start && page.start < end,
    );

    if (matchingPages.length === 0) {
        return {
            pageStart: null,
            pageEnd: null,
        };
    }

    return {
        pageStart: matchingPages[0].pageNumber,
        pageEnd: matchingPages[matchingPages.length - 1].pageNumber,
    };
}

function getChunkSection(units: TextUnit[]): string | null {
    for (let i = units.length - 1; i >= 0; i--) {
        if (units[i].section) {
            return units[i].section;
        }
    }

    return null;
}

/**
 * Generates structure-aware chunks with token overlap.
 *
 * This function does not write to MongoDB or call an API.
 */
export function chunkDocument(
    extraction: DocumentExtractionResult,
    options: ChunkingOptions = {},
): GeneratedChunk[] {
    const { maxTokens, overlapTokens } = normalizeOptions(options);

    const documentText = extraction.text;

    if (!documentText.trim()) {
        throw new Error(
            "Cannot create chunks because the document contains no readable text.",
        );
    }

    const structuredUnits = buildStructuredUnits(documentText);

    const atomicUnits = createAtomicUnits(
        structuredUnits,
        maxTokens,
    );

    if (atomicUnits.length === 0) {
        throw new Error("No meaningful text units were found.");
    }

    const pageRanges = buildPageRanges(extraction);

    const chunks: GeneratedChunk[] = [];

    let currentUnits: TextUnit[] = [];
    let currentTokenCount = 0;

    function saveChunk() {
        if (currentUnits.length === 0) {
            return;
        }

        const first = currentUnits[0];
        const last = currentUnits[currentUnits.length - 1];

        let charStart = first.start;
        let charEnd = last.end;

        while (
            charStart < charEnd &&
            /\s/.test(documentText[charStart])
        ) {
            charStart++;
        }

        while (
            charEnd > charStart &&
            /\s/.test(documentText[charEnd - 1])
        ) {
            charEnd--;
        }

        const chunkText = documentText.slice(charStart, charEnd);

        if (!chunkText.trim()) {
            currentUnits = [];
            currentTokenCount = 0;
            return;
        }

        const pageInfo = findPageRange(
            charStart,
            charEnd,
            pageRanges,
        );

        const tokenStart = countTokens(
            documentText.slice(0, charStart),
        );

        const tokenEnd = countTokens(
            documentText.slice(0, charEnd),
        );

        chunks.push({
            chunkIndex: chunks.length,
            text: chunkText,

            pageStart: pageInfo.pageStart,
            pageEnd: pageInfo.pageEnd,

            section: getChunkSection(currentUnits),

            charStart,
            charEnd,

            tokenStart,
            tokenEnd,
        });

        currentUnits = [];
        currentTokenCount = 0;
    }


    for (const unit of atomicUnits) {
        const unitTokens = countTokens(unit.text);

        if (
            currentUnits.length > 0 &&
            currentTokenCount + unitTokens > maxTokens
        ) {
            const previousUnits = [...currentUnits];

            saveChunk();

            // Select previous complete units for contextual overlap.
            const overlapUnits: TextUnit[] = [];
            let overlapCount = 0;

            for (let i = previousUnits.length - 1; i >= 0; i--) {
                const candidate = previousUnits[i];
                const candidateTokens = countTokens(candidate.text);

                if (overlapCount + candidateTokens > overlapTokens) {
                    break;
                }

                overlapUnits.unshift(candidate);
                overlapCount += candidateTokens;
            }

            // Reduce overlap if it would prevent the next unit from fitting.
            while (
                overlapUnits.length > 0 &&
                overlapCount + unitTokens > maxTokens
            ) {
                const removed = overlapUnits.shift()!;
                overlapCount -= countTokens(removed.text);
            }

            currentUnits = overlapUnits;
            currentTokenCount = overlapCount;
        }

        currentUnits.push(unit);
        currentTokenCount += unitTokens;
    }

    saveChunk();


    return chunks;
}
