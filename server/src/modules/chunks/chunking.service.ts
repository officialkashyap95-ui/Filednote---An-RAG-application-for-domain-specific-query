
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

/**
 * Units are re-joined with whitespace ("\n\n" is one cl100k token), so each
 * unit boundary costs roughly one token that per-unit counting does not see.
 */
const SEPARATOR_TOKENS = 1;

/**
 * A partial overlap smaller than this is just noise (a few stray words), so
 * it is not worth carrying into the next chunk.
 */
const MIN_PARTIAL_OVERLAP_TOKENS = 16;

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
 * A sentence boundary is whitespace that follows terminal punctuation
 * (optionally followed by closing quotes/brackets) and precedes anything that
 * is not a lowercase letter. Requiring a non-lowercase next character avoids
 * splitting after abbreviations such as "e.g. the" and also works for
 * caseless scripts (for example Devanagari, which ends sentences with "।").
 */
const SENTENCE_BOUNDARY =
    /(?<=[.!?।。！？…][)"'”’\]]*)\s+(?=[^\s\p{Ll}])/gu;

/**
 * Splits text at sentence boundaries.
 *
 * Every returned offset refers to the ORIGINAL document: each sentence's
 * start is derived from the real index of the boundary match, so the
 * whitespace consumed by a boundary is always accounted for.
 */
function splitIntoSentences(
    text: string,
    originalStart: number,
): TextUnit[] {
    const sentences: TextUnit[] = [];

    function pushSpan(from: number, to: number): void {
        const raw = text.slice(from, to);
        const trimmed = raw.trim();

        if (!trimmed) {
            return;
        }

        const leadingWhitespace = raw.length - raw.trimStart().length;
        const start = originalStart + from + leadingWhitespace;

        sentences.push({
            start,
            end: start + trimmed.length,
            text: trimmed,
            section: null,
        });
    }

    let sentenceStart = 0;

    for (const boundary of text.matchAll(SENTENCE_BOUNDARY)) {
        pushSpan(sentenceStart, boundary.index!);
        sentenceStart = boundary.index! + boundary[0].length;
    }

    pushSpan(sentenceStart, text.length);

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

/**
 * Returns the trailing part of a unit that fits in `budget` tokens.
 *
 * Prefers whole trailing sentences so the overlap starts cleanly. Only when
 * `allowWordLevel` is set and even the last sentence is larger than the
 * budget does it fall back to a word-aligned suffix.
 */
function carveTail(
    unit: TextUnit,
    budget: number,
    minTokens: number,
    allowWordLevel: boolean,
): TextUnit | null {
    if (budget < 1) {
        return null;
    }

    // 1. Sentence-aligned tail.
    const sentences = splitIntoSentences(unit.text, unit.start);

    let tailStart = -1;
    let tailTokens = 0;

    for (let i = sentences.length - 1; i >= 0; i--) {
        const sentenceTokens = countTokens(sentences[i].text);

        if (tailTokens + sentenceTokens > budget) {
            break;
        }

        tailTokens += sentenceTokens;
        tailStart = sentences[i].start;
    }

    // Any whole-sentence tail is preferable to a ragged word-level cut,
    // so the minimum size only applies to the word-level fallback below.
    if (tailStart !== -1) {
        const relativeStart = tailStart - unit.start;

        return {
            start: tailStart,
            end: unit.end,
            text: unit.text.slice(relativeStart),
            section: unit.section,
        };
    }

    // 2. Word-aligned tail for sentences larger than the budget. This is a
    // last resort used only when no clean overlap exists, so that overlap is
    // never lost entirely - it is not used to top up an existing overlap.
    if (!allowWordLevel) {
        return null;
    }

    const words = [...unit.text.matchAll(/\S+/g)];

    let relativeStart = -1;

    for (let i = words.length - 1; i >= 0; i--) {
        const candidate = unit.text.slice(words[i].index!);

        if (countTokens(candidate) > budget) {
            break;
        }

        relativeStart = words[i].index!;
    }

    if (relativeStart === -1) {
        return null;
    }

    const text = unit.text.slice(relativeStart);

    if (countTokens(text) < minTokens) {
        return null;
    }

    return {
        start: unit.start + relativeStart,
        end: unit.end,
        text,
        section: unit.section,
    };
}

/**
 * Selects the trailing context of the previous chunk to repeat at the start
 * of the next one. Whole units are used while they fit; the unit that does
 * not fit contributes a partial tail instead of being discarded, so the
 * configured overlap is honoured even when paragraphs are larger than it.
 *
 * The result is always a contiguous suffix of `previousUnits`.
 */
function selectOverlap(
    previousUnits: TextUnit[],
    budget: number,
): TextUnit[] {
    if (budget < 1) {
        return [];
    }

    const overlap: TextUnit[] = [];
    let used = 0;

    for (let i = previousUnits.length - 1; i >= 0; i--) {
        const unit = previousUnits[i];
        const unitTokens = countTokens(unit.text);

        if (used + unitTokens <= budget) {
            overlap.unshift(unit);
            used += unitTokens;
            continue;
        }

        const remaining = budget - used;

        const tail = carveTail(
            unit,
            remaining,
            Math.min(MIN_PARTIAL_OVERLAP_TOKENS, remaining),
            overlap.length === 0,
        );

        if (tail) {
            overlap.unshift(tail);
        }

        break;
    }

    return overlap;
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

    // Token offsets are metadata, so they are computed incrementally: char
    // starts and char ends are each non-decreasing across chunks, which lets
    // every character be tokenized once per cursor instead of re-tokenizing
    // the whole document prefix for every chunk.
    function createTokenCursor() {
        let charPosition = 0;
        let tokenCount = 0;

        return (charIndex: number): number => {
            if (charIndex > charPosition) {
                tokenCount += countTokens(
                    documentText.slice(charPosition, charIndex),
                );
                charPosition = charIndex;
            }

            return tokenCount;
        };
    }

    const tokensBeforeStart = createTokenCursor();
    const tokensBeforeEnd = createTokenCursor();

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

        const tokenStart = tokensBeforeStart(charStart);
        const tokenEnd = tokensBeforeEnd(charEnd);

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
            currentTokenCount + SEPARATOR_TOKENS + unitTokens > maxTokens
        ) {
            const previousUnits = currentUnits;

            saveChunk();

            // Carry trailing context into the next chunk, shrinking the
            // overlap only as far as needed for the next unit to fit.
            const overlapBudget = Math.min(
                overlapTokens,
                maxTokens - unitTokens - SEPARATOR_TOKENS,
            );

            const overlapUnits = selectOverlap(
                previousUnits,
                overlapBudget,
            );

            currentUnits = overlapUnits;
            currentTokenCount = overlapUnits.reduce(
                (total, item) => total + countTokens(item.text),
                0,
            );
        }

        currentUnits.push(unit);
        currentTokenCount += unitTokens + (
            currentUnits.length > 1 ? SEPARATOR_TOKENS : 0
        );
    }

    saveChunk();


    return chunks;
}
