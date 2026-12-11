export interface FormattedOcrResult {
  definition: string;
  keyPoints: string[];
  suggestedTitle?: string;
}

const BULLET_PREFIX_REGEX = /^\s*(?:[•●▪◦‣–—*-]+|\(?\d+[.)]|[a-zA-Z][.)])\s+/;

function cleanLine(line: string): string {
  return line
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripBulletPrefix(line: string): string {
  return line.replace(BULLET_PREFIX_REGEX, '').trim();
}

/**
 * Splits a block of prose into clean sentences while avoiding common abbreviation splits.
 */
function splitIntoSentences(text: string): string[] {
  const normalized = cleanLine(text);
  if (!normalized) return [];

  // Split after sentence-ending punctuation followed by whitespace and an uppercase/digit/quote start
  const rawParts = normalized.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/);
  return rawParts.map((part) => part.trim()).filter((part) => part.length > 0);
}

/**
 * Formats raw OCR output into a Definition (first sentence) and clean editable Key Points
 * (remaining lines/sentences), stripping bullet characters and fixing common OCR spacing noise.
 */
export function parseRawOcrText(rawText: string): FormattedOcrResult {
  const normalizedRaw = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    // Rejoin hyphenated line breaks typical in scanned printed notes
    .replace(/([a-zA-Z])-\n([a-zA-Z])/g, '$1$2')
    .trim();

  if (!normalizedRaw) {
    return { definition: '', keyPoints: [''] };
  }

  const rawLines = normalizedRaw
    .split('\n')
    .map(cleanLine)
    .filter((line) => line.length > 0);

  if (rawLines.length === 0) {
    return { definition: '', keyPoints: [''] };
  }

  let suggestedTitle: string | undefined;
  const workingLines = [...rawLines];

  // If the very first line looks like a short standalone heading (no trailing period, <= 64 chars, and more lines follow)
  if (
    workingLines.length >= 2 &&
    workingLines[0].length <= 64 &&
    !/[.!?]$/.test(workingLines[0]) &&
    !BULLET_PREFIX_REGEX.test(workingLines[0])
  ) {
    const candidate = stripBulletPrefix(workingLines[0]);
    if (candidate.split(/\s+/).length <= 8) {
      suggestedTitle = candidate;
      workingLines.shift();
    }
  }

  // Detect whether the remaining lines are bulleted/line-separated or a continuous paragraph
  const firstLineCleaned = stripBulletPrefix(workingLines[0]);
  const firstLineSentences = splitIntoSentences(firstLineCleaned);

  let definition = '';
  const remainingKeyPoints: string[] = [];

  if (firstLineSentences.length > 1) {
    // First line contains multiple sentences: take first sentence as Definition, rest as Key Points
    definition = firstLineSentences[0];
    for (let i = 1; i < firstLineSentences.length; i += 1) {
      remainingKeyPoints.push(firstLineSentences[i]);
    }
    for (let i = 1; i < workingLines.length; i += 1) {
      const cleaned = stripBulletPrefix(workingLines[i]);
      if (!cleaned) continue;
      if (BULLET_PREFIX_REGEX.test(workingLines[i])) {
        remainingKeyPoints.push(cleaned);
      } else {
        const sentences = splitIntoSentences(cleaned);
        if (sentences.length > 1) {
          remainingKeyPoints.push(...sentences);
        } else {
          remainingKeyPoints.push(cleaned);
        }
      }
    }
  } else {
    // First line is a single sentence (or wrapped first sentence across lines)
    // Join all non-bullet lines if the first line doesn't end in punctuation and isn't followed by a bullet
    const combinedFirstBlock: string[] = [firstLineCleaned];
    let nextIdx = 1;

    while (
      nextIdx < workingLines.length &&
      !/[.!?]$/.test(combinedFirstBlock[combinedFirstBlock.length - 1]) &&
      !BULLET_PREFIX_REGEX.test(workingLines[nextIdx])
    ) {
      combinedFirstBlock.push(workingLines[nextIdx]);
      nextIdx += 1;
    }

    const firstBlockText = cleanLine(combinedFirstBlock.join(' '));
    const blockSentences = splitIntoSentences(firstBlockText);

    if (blockSentences.length > 0) {
      definition = blockSentences[0];
      for (let i = 1; i < blockSentences.length; i += 1) {
        remainingKeyPoints.push(blockSentences[i]);
      }
    } else {
      definition = firstBlockText;
    }

    // Collect remaining lines as key points
    for (let i = nextIdx; i < workingLines.length; i += 1) {
      const line = workingLines[i];
      const cleaned = stripBulletPrefix(line);
      if (!cleaned) continue;

      if (BULLET_PREFIX_REGEX.test(line)) {
        remainingKeyPoints.push(cleaned);
      } else {
        const sentences = splitIntoSentences(cleaned);
        if (sentences.length > 1) {
          remainingKeyPoints.push(...sentences);
        } else {
          remainingKeyPoints.push(cleaned);
        }
      }
    }
  }

  // Deduplicate and clean tiny OCR noise
  const dedupedPoints = remainingKeyPoints
    .map((kp) => cleanLine(stripBulletPrefix(kp)))
    .filter((kp) => kp.length >= 2);

  return {
    definition: cleanLine(definition),
    keyPoints: dedupedPoints.length > 0 ? dedupedPoints : [''],
    suggestedTitle,
  };
}

export function formatOcrStatusLabel(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized.includes('loading tesseract core')) return 'Loading OCR engine…';
  if (normalized.includes('initializing tesseract')) return 'Initializing OCR worker…';
  if (normalized.includes('loading language')) return 'Loading English language data…';
  if (normalized.includes('initializing api')) return 'Preparing text analyzer…';
  if (normalized.includes('recognizing text')) return 'Extracting text from image…';
  return 'Processing image…';
}
