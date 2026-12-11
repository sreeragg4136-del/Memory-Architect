const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'but', 'by',
  'can', 'could', 'did', 'do', 'does', 'doing', 'done', 'each', 'for', 'from',
  'get', 'gets', 'had', 'has', 'have', 'having', 'how', 'if', 'in', 'into',
  'is', 'it', 'its', 'just', 'make', 'makes', 'may', 'more', 'most', 'must',
  'no', 'not', 'of', 'off', 'on', 'one', 'only', 'or', 'other', 'our', 'out',
  'over', 'per', 'same', 'should', 'so', 'some', 'such', 'than', 'that', 'the',
  'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those', 'through',
  'to', 'too', 'two', 'under', 'up', 'use', 'used', 'uses', 'using', 'very',
  'via', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'while', 'who',
  'why', 'will', 'with', 'within', 'without', 'would', 'you', 'your',
]);

export type SegmentStatus = 'matched' | 'missed' | 'neutral';

export interface HighlightSegment {
  text: string;
  status: SegmentStatus;
}

export interface KeyPointComparison {
  original: string;
  segments: HighlightSegment[];
  matchedCount: number;
  totalCount: number;
  covered: boolean;
}

export interface RecallComparisonResult {
  attemptSegments: HighlightSegment[];
  definitionSegments: HighlightSegment[];
  keyPointResults: KeyPointComparison[];
  matchedKeywords: string[];
  missedKeywords: string[];
  totalKeywords: number;
  matchPercent: number;
  coveredKeyPointsCount: number;
}

const TOKEN_SPLIT_REGEX = /([A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*)/g;

export function normalizeKeyword(raw: string): string {
  let word = raw.toLowerCase().replace(/^['-]+|['-]+$/g, '');
  if (word.length <= 3) return word;

  if (word.endsWith('ies') && word.length > 4) {
    word = `${word.slice(0, -3)}y`;
  } else if (word.endsWith('ing') && word.length > 5) {
    word = word.slice(0, -3);
  } else if (word.endsWith('ed') && word.length > 4) {
    word = word.slice(0, -2);
  } else if (word.endsWith('es') && word.length > 4 && !word.endsWith('tes') && !word.endsWith('nes')) {
    word = word.slice(0, -2);
  } else if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) {
    word = word.slice(0, -1);
  }

  return word;
}

function isKeywordCandidate(token: string): boolean {
  if (!/^[A-Za-z0-9]/.test(token)) return false;
  const lower = token.toLowerCase();
  if (STOP_WORDS.has(lower)) return false;
  // Allow 2-letter acronyms or alphanumeric tokens like O(n) -> O, L1, DB, IO, AC
  const hasDigit = /\d/.test(token);
  const isAcronym = token.length >= 2 && token === token.toUpperCase() && /[A-Z]/.test(token);
  if (hasDigit || isAcronym) return true;
  return lower.length >= 3;
}

function extractNormalizedKeywordSet(text: string): Map<string, string> {
  const map = new Map<string, string>();
  const parts = text.split(TOKEN_SPLIT_REGEX);
  for (const part of parts) {
    if (!part || !isKeywordCandidate(part)) continue;
    const norm = normalizeKeyword(part);
    if (!map.has(norm)) {
      map.set(norm, part);
    }
  }
  return map;
}

function segmentTextByKeywords(
  text: string,
  matchedSet: Set<string>,
  markUnmatchedAsMissed: boolean
): { segments: HighlightSegment[]; matchedNorms: Set<string>; totalNorms: Set<string> } {
  const parts = text.split(TOKEN_SPLIT_REGEX);
  const segments: HighlightSegment[] = [];
  const matchedNorms = new Set<string>();
  const totalNorms = new Set<string>();

  for (const part of parts) {
    if (!part) continue;
    if (isKeywordCandidate(part)) {
      const norm = normalizeKeyword(part);
      totalNorms.add(norm);
      if (matchedSet.has(norm)) {
        matchedNorms.add(norm);
        segments.push({ text: part, status: 'matched' });
      } else {
        segments.push({ text: part, status: markUnmatchedAsMissed ? 'missed' : 'neutral' });
      }
    } else {
      segments.push({ text: part, status: 'neutral' });
    }
  }

  return { segments, matchedNorms, totalNorms };
}

export function compareRecallAttempt(
  attempt: string,
  definition: string,
  keyPoints: string[]
): RecallComparisonResult {
  const referenceFullText = [definition, ...keyPoints].join(' ');
  const referenceKeywordMap = extractNormalizedKeywordSet(referenceFullText);
  const attemptKeywordMap = extractNormalizedKeywordSet(attempt);

  const matchedSet = new Set<string>();
  const matchedKeywords: string[] = [];
  const missedKeywords: string[] = [];

  for (const [norm, displayWord] of referenceKeywordMap.entries()) {
    if (attemptKeywordMap.has(norm)) {
      matchedSet.add(norm);
      matchedKeywords.push(displayWord);
    } else {
      missedKeywords.push(displayWord);
    }
  }

  const attemptRes = segmentTextByKeywords(attempt, matchedSet, false);
  const defRes = segmentTextByKeywords(definition, matchedSet, true);

  const keyPointResults: KeyPointComparison[] = keyPoints.map((kp) => {
    const kpRes = segmentTextByKeywords(kp, matchedSet, true);
    const totalCount = kpRes.totalNorms.size;
    const matchedCount = kpRes.matchedNorms.size;
    const covered = totalCount > 0 ? matchedCount / totalCount >= 0.45 : false;
    return {
      original: kp,
      segments: kpRes.segments,
      matchedCount,
      totalCount,
      covered,
    };
  });

  const totalKeywords = referenceKeywordMap.size;
  const matchPercent =
    totalKeywords === 0 ? 0 : Math.round((matchedKeywords.length / totalKeywords) * 100);
  const coveredKeyPointsCount = keyPointResults.filter((kp) => kp.covered).length;

  return {
    attemptSegments: attemptRes.segments,
    definitionSegments: defRes.segments,
    keyPointResults,
    matchedKeywords,
    missedKeywords,
    totalKeywords,
    matchPercent,
    coveredKeyPointsCount,
  };
}
