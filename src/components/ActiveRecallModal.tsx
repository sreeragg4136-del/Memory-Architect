import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Camera,
  Check,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Keyboard,
  Link2,
  Mic,
  MicOff,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import type { Worker } from 'tesseract.js';
import { calculateGradeXp, RECALL_SURGE_BONUS_XP } from '../lib/achievements';
import { formatOcrStatusLabel } from '../lib/ocrParser';
import { requestMicrophonePermission } from '../lib/permissions';
import { compareRecallAttempt, type HighlightSegment } from '../lib/recallMatcher';
import { playTapSound } from '../lib/soundEffects';
import {
  formatIntervalLabel,
  formatRelativeDueLabel,
  getAllSchedulePreviews,
  getStageDayLabel,
} from '../lib/srs';
import type { GradeRating, TopicCard } from '../types/topic';
import { CameraCaptureModal } from './CameraCaptureModal';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart?: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

const VOICE_REARM_COOLDOWN_MS = 200;
const MAX_VOICE_REARM_RETRIES = 4;

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function normalizeSpeechWord(word: string): string {
  return word.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, '');
}

function dedupeAdjacentSpeechWords(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return words.join(' ');

  const deduped: string[] = [];
  for (const word of words) {
    const prev = deduped[deduped.length - 1];
    const normCur = normalizeSpeechWord(word);
    const normPrev = prev ? normalizeSpeechWord(prev) : '';
    if (prev && normCur && normCur === normPrev) {
      continue;
    }
    deduped.push(word);
  }
  return deduped.join(' ');
}

function appendDeduplicatedSpeechChunk(existing: string, incoming: string): string {
  const cleanIncoming = dedupeAdjacentSpeechWords(incoming);
  if (!cleanIncoming) return existing;

  const base = existing.trimEnd();
  if (!base) return cleanIncoming;

  const baseWords = base.split(/\s+/).filter(Boolean);
  const incomingWords = cleanIncoming.split(/\s+/).filter(Boolean);
  const normBase = baseWords.map(normalizeSpeechWord);
  const normIncoming = incomingWords.map(normalizeSpeechWord);

  // Strip the longest overlapping suffix of `base` that matches a prefix of `incoming`
  // (prevents mobile Chrome's cumulative isFinal emissions from repeating words/phrases)
  const maxOverlap = Math.min(normBase.length, normIncoming.length);
  let overlapLen = 0;
  for (let len = maxOverlap; len >= 1; len -= 1) {
    let matches = true;
    for (let j = 0; j < len; j += 1) {
      const a = normBase[normBase.length - len + j];
      const b = normIncoming[j];
      if (!a || !b || a !== b) {
        matches = false;
        break;
      }
    }
    if (matches) {
      overlapLen = len;
      break;
    }
  }

  const remainder = incomingWords.slice(overlapLen);
  if (remainder.length === 0) {
    return base;
  }

  return `${base} ${remainder.join(' ')}`;
}

function stripCommittedOverlapFromInterim(committed: string, interim: string): string {
  const cleanInterim = dedupeAdjacentSpeechWords(interim);
  if (!cleanInterim) return '';

  const base = committed.trimEnd();
  if (!base) return cleanInterim;

  const baseWords = base.split(/\s+/).filter(Boolean);
  const interimWords = cleanInterim.split(/\s+/).filter(Boolean);
  const normBase = baseWords.map(normalizeSpeechWord);
  const normInterim = interimWords.map(normalizeSpeechWord);

  const maxOverlap = Math.min(normBase.length, normInterim.length);
  let overlapLen = 0;
  for (let len = maxOverlap; len >= 1; len -= 1) {
    let matches = true;
    for (let j = 0; j < len; j += 1) {
      const a = normBase[normBase.length - len + j];
      const b = normInterim[j];
      if (!a || !b || a !== b) {
        matches = false;
        break;
      }
    }
    if (matches) {
      overlapLen = len;
      break;
    }
  }

  return interimWords.slice(overlapLen).join(' ');
}

interface ActiveRecallModalProps {
  topic: TopicCard;
  queuePosition?: { current: number; total: number } | null;
  virtualToday?: Date;
  particleBurstUnlocked?: boolean;
  recallSurgeCharges?: number;
  onGrade: (
    topicId: string,
    rating: GradeRating,
    typedAttempt: string,
    matchedKeywords: number,
    totalKeywords: number,
    matchPercent: number
  ) => void;
  onClose: () => void;
  onCopyDeepLink: (topicId: string) => void;
}

const BURST_PARTICLES = [
  { x: 0, y: -118, color: 'bg-[var(--accent)]' },
  { x: 64, y: -102, color: 'bg-[var(--secondary)]' },
  { x: 108, y: -56, color: 'bg-[#F4F4F6]' },
  { x: 122, y: 0, color: 'bg-[var(--accent)]' },
  { x: 104, y: 60, color: 'bg-[var(--secondary)]' },
  { x: 58, y: 104, color: 'bg-[var(--accent)]' },
  { x: 0, y: 118, color: 'bg-[#F4F4F6]' },
  { x: -62, y: 102, color: 'bg-[var(--accent)]' },
  { x: -106, y: 58, color: 'bg-[var(--secondary)]' },
  { x: -122, y: 0, color: 'bg-[var(--accent)]' },
  { x: -104, y: -58, color: 'bg-[#F4F4F6]' },
  { x: -60, y: -104, color: 'bg-[var(--secondary)]' },
];

type InputChannel = 'type' | 'voice' | 'scan';

function HighlightedText({
  segments,
  emphasizeMissed = false,
}: {
  segments: HighlightSegment[];
  emphasizeMissed?: boolean;
}) {
  return (
    <>
      {segments.map((seg, idx) => {
        if (seg.status === 'matched') {
          return (
            <mark
              key={idx}
              className="bg-[var(--secondary-soft)] text-[var(--secondary)] font-medium px-1 py-0.5 rounded-sm"
            >
              {seg.text}
            </mark>
          );
        }
        if (seg.status === 'missed' && emphasizeMissed) {
          return (
            <span
              key={idx}
              className="text-[#F4F4F6] underline decoration-[#2A2A32] decoration-1 underline-offset-4"
            >
              {seg.text}
            </span>
          );
        }
        return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
      })}
    </>
  );
}

export function ActiveRecallModal({
  topic,
  queuePosition,
  virtualToday,
  particleBurstUnlocked = false,
  recallSurgeCharges = 0,
  onGrade,
  onClose,
  onCopyDeepLink,
}: ActiveRecallModalProps) {
  const [attempt, setAttempt] = useState('');
  const [activeChannel, setActiveChannel] = useState<InputChannel>('type');
  const [isRevealed, setIsRevealed] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  // Voice Recall (Web Speech API) state — continuous session loop for desktop & Android WebView
  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionConstructor()), []);
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceMessage, setVoiceMessage] = useState<string | null>(null);
  const isVoiceSessionActiveRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const voiceRestartTimerRef = useRef<number | null>(null);
  const finalizedResultsRef = useRef<Map<number, string>>(new Map());
  const committedVoiceBufferRef = useRef('');
  const attemptRef = useRef('');
  const consecutiveVoiceFailuresRef = useRef(0);

  // Scan Written Note (Tesseract.js OCR) state
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [scanPreviewUrl, setScanPreviewUrl] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [scanStatus, setScanStatus] = useState('');
  const [scanError, setScanError] = useState<string | null>(null);
  const [celebration, setCelebration] = useState<{
    rating: 'good' | 'easy';
    prevStage: number;
    newStage: number;
    intervalLabel: string;
    xpEarned: number;
    isPerfectMatch: boolean;
    surgeApplied: boolean;
  } | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const ocrWorkerRef = useRef<Worker | null>(null);
  const ocrRunIdRef = useRef(0);
  const celebrationTimerRef = useRef<number | null>(null);

  useEffect(() => {
    attemptRef.current = attempt;
  }, [attempt]);

  const clearVoiceRestartTimer = useCallback(() => {
    if (voiceRestartTimerRef.current !== null) {
      window.clearTimeout(voiceRestartTimerRef.current);
      voiceRestartTimerRef.current = null;
    }
  }, []);

  const stopVoiceRecognition = useCallback(() => {
    isVoiceSessionActiveRef.current = false;
    consecutiveVoiceFailuresRef.current = 0;
    clearVoiceRestartTimer();

    if (recognitionRef.current) {
      const active = recognitionRef.current;
      recognitionRef.current = null;
      try {
        active.onstart = null;
        active.onresult = null;
        active.onerror = null;
        active.onend = null;
        active.stop();
      } catch {
        try {
          active.abort();
        } catch {
          // Ignore stop/abort errors
        }
      }
    }
    finalizedResultsRef.current.clear();
    setIsListening(false);
    setInterimTranscript('');
  }, [clearVoiceRestartTimer]);

  const stopOcrWorker = useCallback(() => {
    ocrRunIdRef.current += 1;
    if (ocrWorkerRef.current) {
      ocrWorkerRef.current.terminate().catch(() => {});
      ocrWorkerRef.current = null;
    }
    setIsScanning(false);
  }, []);

  // Reset modal state whenever the active topic changes
  useEffect(() => {
    stopVoiceRecognition();
    stopOcrWorker();
    if (celebrationTimerRef.current) {
      window.clearTimeout(celebrationTimerRef.current);
      celebrationTimerRef.current = null;
    }
    setCelebration(null);
    setAttempt('');
    attemptRef.current = '';
    committedVoiceBufferRef.current = '';
    setActiveChannel('type');
    setIsRevealed(false);
    setVoiceMessage(null);
    setCameraModalOpen(false);
    setScanError(null);
    setScanProgress(0);
    setScanStatus('');
    setScanPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });

    const timer = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [stopOcrWorker, stopVoiceRecognition, topic.id]);

  // Clean up voice, OCR worker, and timers on unmount
  useEffect(() => {
    return () => {
      if (celebrationTimerRef.current) {
        window.clearTimeout(celebrationTimerRef.current);
      }
      stopVoiceRecognition();
      stopOcrWorker();
    };
  }, [stopOcrWorker, stopVoiceRecognition]);

  useEffect(() => {
    return () => {
      if (scanPreviewUrl) {
        URL.revokeObjectURL(scanPreviewUrl);
      }
    };
  }, [scanPreviewUrl]);

  const startVoiceSegment = useCallback(() => {
    if (!isVoiceSessionActiveRef.current) return;

    const SpeechCtor = getSpeechRecognitionConstructor();
    if (!SpeechCtor) {
      stopVoiceRecognition();
      setVoiceMessage(
        'Microphone access granted, but live speech-to-text is not built into this browser. Try Chrome, Edge, or Safari, or type your recall below.'
      );
      return;
    }

    clearVoiceRestartTimer();

    const scheduleRearm = () => {
      if (!isVoiceSessionActiveRef.current) return;
      clearVoiceRestartTimer();
      voiceRestartTimerRef.current = window.setTimeout(() => {
        voiceRestartTimerRef.current = null;
        if (!isVoiceSessionActiveRef.current) return;
        startVoiceSegment();
      }, VOICE_REARM_COOLDOWN_MS);
    };

    try {
      const recognition = new SpeechCtor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';
      finalizedResultsRef.current.clear();

      recognition.onstart = () => {
        consecutiveVoiceFailuresRef.current = 0;
        if (isVoiceSessionActiveRef.current) {
          setIsListening(true);
        }
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        if (!isVoiceSessionActiveRef.current) return;
        consecutiveVoiceFailuresRef.current = 0;

        let finalChunk = '';
        let interimChunk = '';
        const startIdx = Math.max(0, event.resultIndex ?? 0);
        const endIdx = event.results.length - 1;

        for (let i = startIdx; i <= endIdx; i += 1) {
          const res = event.results[i];
          const text = (res?.[0]?.transcript ?? '').trim();
          if (!text) continue;

          if (res.isFinal) {
            const normalized = dedupeAdjacentSpeechWords(text).toLowerCase();
            if (finalizedResultsRef.current.get(i) === normalized) {
              continue;
            }
            finalizedResultsRef.current.set(i, normalized);
            finalChunk = appendDeduplicatedSpeechChunk(finalChunk, text);
          } else {
            interimChunk = appendDeduplicatedSpeechChunk(interimChunk, text);
          }
        }

        if (finalChunk) {
          const nextCommitted = appendDeduplicatedSpeechChunk(
            committedVoiceBufferRef.current,
            finalChunk
          );
          if (nextCommitted !== committedVoiceBufferRef.current) {
            committedVoiceBufferRef.current = nextCommitted;
            attemptRef.current = nextCommitted;
            setAttempt(nextCommitted);
          }
        }

        setInterimTranscript(
          stripCommittedOverlapFromInterim(committedVoiceBufferRef.current, interimChunk)
        );
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        const err = event.error;
        const isTransientSilenceOrReset =
          err === 'no-speech' || err === 'no-match' || err === 'aborted';

        if (isTransientSilenceOrReset && isVoiceSessionActiveRef.current) {
          // Keep the continuous voice session alive on Android silence / no-match timeouts
          finalizedResultsRef.current.clear();
          setInterimTranscript('');
          if (recognitionRef.current === recognition) {
            recognitionRef.current = null;
          }
          scheduleRearm();
          return;
        }

        if (err === 'not-allowed' || err === 'service-not-allowed') {
          setVoiceMessage(
            'Microphone access was denied. Allow microphone permissions in your browser to dictate your answer.'
          );
        } else if (err === 'audio-capture') {
          setVoiceMessage(
            'No active microphone was detected. Check your device audio settings and retry.'
          );
        } else if (err === 'network') {
          setVoiceMessage(
            'Voice recognition requires an active internet connection in this browser. You can keep typing your recall below.'
          );
        } else if (!isTransientSilenceOrReset) {
          setVoiceMessage(`Voice transcription stopped (${err}). You can keep typing below.`);
        }
        stopVoiceRecognition();
      };

      recognition.onend = () => {
        finalizedResultsRef.current.clear();
        setInterimTranscript('');
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null;
        }

        if (isVoiceSessionActiveRef.current) {
          // Automatically re-arm after 200ms cooldown so Android keeps listening across pauses
          scheduleRearm();
        } else {
          setIsListening(false);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
    } catch {
      recognitionRef.current = null;
      finalizedResultsRef.current.clear();
      consecutiveVoiceFailuresRef.current += 1;

      if (
        isVoiceSessionActiveRef.current &&
        consecutiveVoiceFailuresRef.current <= MAX_VOICE_REARM_RETRIES
      ) {
        scheduleRearm();
      } else {
        stopVoiceRecognition();
        setVoiceMessage('Could not start microphone transcription in this context.');
      }
    }
  }, [clearVoiceRestartTimer, stopVoiceRecognition]);

  const toggleVoiceRecall = useCallback(async () => {
    setActiveChannel('voice');
    setVoiceMessage(null);

    if (isVoiceSessionActiveRef.current || isListening) {
      stopVoiceRecognition();
      return;
    }

    const micResult = await requestMicrophonePermission();
    if (micResult.state !== 'granted') {
      setVoiceMessage(
        micResult.error ||
          'Microphone permission is required for voice recall. Allow microphone access in browser settings and retry.'
      );
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setVoiceMessage(
        'Microphone access granted, but browser speech-to-text requires internet access. Type your recall or scan a note below.'
      );
      return;
    }

    const SpeechCtor = getSpeechRecognitionConstructor();
    if (!SpeechCtor) {
      setVoiceMessage(
        'Microphone access granted, but live speech-to-text is not built into this browser. Try Chrome, Edge, or Safari, or type your recall below.'
      );
      return;
    }

    isVoiceSessionActiveRef.current = true;
    consecutiveVoiceFailuresRef.current = 0;
    committedVoiceBufferRef.current = attemptRef.current;
    setIsListening(true);
    startVoiceSegment();
  }, [isListening, startVoiceSegment, stopVoiceRecognition]);

  const runHandwrittenNoteOcr = useCallback(async (file: File) => {
    const runId = ++ocrRunIdRef.current;

    if (ocrWorkerRef.current) {
      try {
        await ocrWorkerRef.current.terminate();
      } catch {
        // Ignore cleanup errors
      }
      ocrWorkerRef.current = null;
    }

    setIsScanning(true);
    setScanError(null);
    setScanProgress(6);
    setScanStatus('Loading OCR engine…');

    try {
      const { createWorker } = await import('tesseract.js');
      if (ocrRunIdRef.current !== runId) return;

      const worker = await createWorker('eng', 1, {
        logger: (message) => {
          if (ocrRunIdRef.current !== runId) return;
          if (message.status) {
            setScanStatus(formatOcrStatusLabel(message.status));
          }
          if (typeof message.progress === 'number') {
            const isRecognizing = message.status?.toLowerCase().includes('recognizing');
            const scaled = isRecognizing
              ? Math.round(25 + message.progress * 75)
              : Math.max(8, Math.round(message.progress * 25));
            setScanProgress((prev) => Math.max(prev, Math.min(100, scaled)));
          }
        },
      });

      if (ocrRunIdRef.current !== runId) {
        await worker.terminate();
        return;
      }

      ocrWorkerRef.current = worker;
      const result = await worker.recognize(file);

      if (ocrRunIdRef.current !== runId) {
        await worker.terminate();
        return;
      }

      const extracted = result.data.text?.trim() ?? '';
      setScanProgress(100);
      setScanStatus('Text extracted');

      if (!extracted) {
        setScanError(
          'No clear text detected in the photo. Try better lighting or edit your recall manually below.'
        );
      } else {
        setAttempt((prev) => {
          const base = prev.trim();
          return base ? `${base}\n\n${extracted}` : extracted;
        });
      }

      await worker.terminate();
      ocrWorkerRef.current = null;
    } catch {
      if (ocrRunIdRef.current !== runId) return;
      const offline = typeof navigator !== 'undefined' && !navigator.onLine;
      setScanError(
        offline
          ? 'Offline: OCR needs one online scan to cache its language model locally. You can type your recall directly below.'
          : 'Could not scan this image. Try a crisp JPG or PNG photo of your written note.'
      );
    } finally {
      if (ocrRunIdRef.current === runId) {
        setIsScanning(false);
      }
    }
  }, []);

  const handleScanFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setScanError('Please choose an image file (JPG, PNG, or WebP).');
      return;
    }

    setActiveChannel('scan');
    stopVoiceRecognition();
    setScanPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
    runHandwrittenNoteOcr(file);
  };

  const fullAttemptText = useMemo(() => {
    const base = attempt.trim();
    const interim = interimTranscript.trim();
    if (!interim) return base;
    return appendDeduplicatedSpeechChunk(base, interim);
  }, [attempt, interimTranscript]);

  const wordCount = useMemo(() => {
    if (!fullAttemptText) return 0;
    return fullAttemptText.split(/\s+/).length;
  }, [fullAttemptText]);

  const comparison = useMemo(() => {
    if (!isRevealed) return null;
    return compareRecallAttempt(fullAttemptText, topic.definition, topic.keyPoints);
  }, [fullAttemptText, isRevealed, topic.definition, topic.keyPoints]);

  const schedulePreviews = useMemo(
    () => getAllSchedulePreviews(topic, virtualToday),
    [topic, virtualToday]
  );

  const handleReveal = useCallback(() => {
    if (interimTranscript.trim()) {
      const merged = appendDeduplicatedSpeechChunk(attemptRef.current, interimTranscript);
      committedVoiceBufferRef.current = merged;
      attemptRef.current = merged;
      setAttempt(merged);
    }
    stopVoiceRecognition();
    playTapSound();
    setIsRevealed(true);
  }, [interimTranscript, stopVoiceRecognition]);

  const handleSelectGrade = useCallback(
    (rating: GradeRating) => {
      if (!comparison || celebration) return;
      if (rating === 'good' || rating === 'easy') {
        const preview = schedulePreviews.find((p) => p.rating === rating);
        const surgeApplied = recallSurgeCharges > 0;
        const xpEarned =
          calculateGradeXp(rating, comparison.matchPercent) +
          (surgeApplied ? RECALL_SURGE_BONUS_XP : 0);
        const isPerfectMatch = comparison.matchPercent >= 100 && comparison.totalKeywords > 0;
        setCelebration({
          rating,
          prevStage: topic.stage,
          newStage: preview?.newStage ?? topic.stage + 1,
          intervalLabel: preview?.intervalLabel ?? 'Next review',
          xpEarned,
          isPerfectMatch,
          surgeApplied,
        });
        celebrationTimerRef.current = window.setTimeout(() => {
          setCelebration(null);
          onGrade(
            topic.id,
            rating,
            fullAttemptText,
            comparison.matchedKeywords.length,
            comparison.totalKeywords,
            comparison.matchPercent
          );
        }, 620);
        return;
      }

      onGrade(
        topic.id,
        rating,
        fullAttemptText,
        comparison.matchedKeywords.length,
        comparison.totalKeywords,
        comparison.matchPercent
      );
    },
    [
      celebration,
      comparison,
      fullAttemptText,
      onGrade,
      recallSurgeCharges,
      schedulePreviews,
      topic.id,
      topic.stage,
    ]
  );

  // Keyboard shortcuts: Cmd/Ctrl+Enter to reveal, 1-4 to grade when revealed, Escape to exit
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (!isRevealed) {
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
          event.preventDefault();
          handleReveal();
        }
        return;
      }

      if (comparison && !celebration && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const ratingMap: Record<string, GradeRating> = {
          '1': 'again',
          '2': 'hard',
          '3': 'good',
          '4': 'easy',
        };
        const selectedRating = ratingMap[event.key];
        if (selectedRating) {
          event.preventDefault();
          handleSelectGrade(selectedRating);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [celebration, comparison, handleReveal, handleSelectGrade, isRevealed, onClose]);

  const handleCopyLink = () => {
    onCopyDeepLink(topic.id);
    setLinkCopied(true);
    window.setTimeout(() => setLinkCopied(false), 1800);
  };

  const gradeVisualStyles: Record<
    GradeRating,
    { border: string; titleColor: string; metaColor: string; keyHint: string; icon: React.ReactNode }
  > = {
    again: {
      border: 'border-[#3E1B26] hover:border-[#FF4D6D] bg-[#140B0E] hover:bg-[#1D0E13]',
      titleColor: 'text-[#FF4D6D]',
      metaColor: 'text-[#C48B98]',
      keyHint: '1',
      icon: <RotateCcw className="w-3.5 h-3.5 opacity-80 shrink-0" />,
    },
    hard: {
      border: 'border-[#1C1C22] hover:border-[#2A2A32] bg-black hover:bg-[#141418]',
      titleColor: 'text-[#C7C7CC]',
      metaColor: 'text-[#8E8E93]',
      keyHint: '2',
      icon: <ShieldAlert className="w-3.5 h-3.5 opacity-80 shrink-0" />,
    },
    good: {
      border: 'border-[#2A2A32] hover:border-[var(--accent-border)] bg-black hover:bg-[#141418]',
      titleColor: 'text-[#F4F4F6]',
      metaColor: 'text-[#8E8E93]',
      keyHint: '3',
      icon: <TrendingUp className="w-3.5 h-3.5 opacity-80 shrink-0" />,
    },
    easy: {
      border: 'border-[var(--accent-border)] hover:border-[var(--accent)] bg-[var(--accent-soft)]',
      titleColor: 'text-[var(--accent)]',
      metaColor: 'text-[#C7C7CC]',
      keyHint: '4',
      icon: <Sparkles className="w-3.5 h-3.5 opacity-85 shrink-0" />,
    },
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 z-50 bg-black/88 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`Active recall for ${topic.title}`}
    >
      {/* Hidden inputs for rough-paper written note OCR */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleScanFileChange}
        className="hidden"
        aria-hidden="true"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        onChange={handleScanFileChange}
        className="hidden"
        aria-hidden="true"
      />

      {/* Focused Full-Height Executive Modal Container */}
      <motion.div
        initial={{ opacity: 0, y: 22, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 14, scale: 0.98 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full sm:max-w-4xl h-[96dvh] sm:h-auto sm:max-h-[90vh] bg-[#0A0A0C] border-t sm:border border-[#1C1C22] rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Celebratory Stage Progression, +XP & Perfect Precision Particle Burst */}
        <AnimatePresence>
          {celebration && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="absolute inset-0 z-30 bg-black/82 backdrop-blur-sm flex items-center justify-center p-6 overflow-hidden"
            >
              {(celebration.isPerfectMatch || (particleBurstUnlocked && celebration.rating === 'easy')) && (
                <div
                  className="pointer-events-none absolute inset-0 flex items-center justify-center"
                  aria-hidden="true"
                >
                  {BURST_PARTICLES.map((p, idx) => (
                    <motion.span
                      key={idx}
                      initial={{ x: 0, y: 0, scale: 0.3, opacity: 1 }}
                      animate={{ x: p.x, y: p.y, scale: [0.6, 1.3, 0], opacity: [1, 1, 0] }}
                      transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                      className={`absolute w-2.5 h-2.5 rounded-full ${p.color}`}
                    />
                  ))}
                </div>
              )}

              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: -8 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="relative rounded-2xl border border-[var(--secondary-border)] bg-[#0A0A0C] px-8 py-6 text-center max-w-sm w-full shadow-2xl"
              >
                <div className="flex items-center justify-center gap-2 mb-2 text-[var(--secondary)]">
                  <Sparkles className="w-5 h-5 opacity-85" />
                  <span className="text-sm font-mono font-bold tracking-wide">
                    +{celebration.xpEarned} XP
                    {celebration.surgeApplied ? ' · ⚡ SURGE' : ''}
                    {celebration.isPerfectMatch ? ' · 100% PERFECT' : ''}
                  </span>
                </div>
                <p className="font-display text-2xl font-bold text-[#F4F4F6] tracking-tight">
                  Stage {celebration.prevStage} → Stage {celebration.newStage}
                </p>
                <p className="text-xs font-mono text-[#8E8E93] mt-1.5 inline-flex items-center justify-center gap-1.5">
                  <span className="emoji-natural text-sm leading-none" aria-hidden="true">
                    🔥
                  </span>
                  <span>Locked in · Next review in {celebration.intervalLabel}</span>
                </p>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Top Header */}
        <header className="h-14 shrink-0 border-b border-[#1C1C22] px-4 sm:px-6 flex items-center justify-between gap-4 bg-[#0A0A0C]">
          <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#8E8E93] truncate">
            {queuePosition ? (
              <span>
                Session {queuePosition.current} / {queuePosition.total}
              </span>
            ) : (
              <span>Active Recall</span>
            )}
            <span aria-hidden="true" className="text-[#3C3C44]">·</span>
            <span>{getStageDayLabel(topic.stage)}</span>
            <span aria-hidden="true" className="text-[#3C3C44]">·</span>
            <span>{formatRelativeDueLabel(topic.nextReviewDate, virtualToday)}</span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleCopyLink}
              className="min-h-[38px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-[#8E8E93] hover:text-[var(--accent)] transition-colors whitespace-nowrap cursor-pointer"
              title={`Copy ?reviewId=${topic.id}`}
            >
              {linkCopied ? (
                <span className="inline-flex items-center gap-1.5 text-[var(--accent)]">
                  <Check className="w-3.5 h-3.5" />
                  <span>Copied</span>
                </span>
              ) : (
                <>
                  <Link2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Deep Link</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] -mr-2 inline-flex items-center justify-center text-[#8E8E93] hover:text-[#F4F4F6] transition-colors cursor-pointer"
              aria-label="Close recall modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* FRONT VIEW (NO PEEKING) */}
        {!isRevealed ? (
          <>
            <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6 sm:py-7 flex flex-col">
              {/* Only Topic Category & Title */}
              <div className="mb-5">
                <p className="text-xs font-medium text-[var(--secondary)] mb-1.5">{topic.category}</p>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F4F6]">
                  {topic.title}
                </h1>
              </div>

              {/* 3 Fast Recall Input Methods Toolbar (Type • Voice • Scan Written Note) */}
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div
                  className="inline-flex items-center gap-1 p-1 bg-black border border-[#1C1C22] rounded-xl"
                  role="tablist"
                  aria-label="Recall input method"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeChannel === 'type'}
                    onClick={() => {
                      stopVoiceRecognition();
                      setActiveChannel('type');
                      textareaRef.current?.focus();
                    }}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                      activeChannel === 'type'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[#8E8E93] hover:text-[#F4F4F6]'
                    }`}
                  >
                    <Keyboard className="w-3.5 h-3.5" />
                    <span>Type</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeChannel === 'voice'}
                    onClick={() => {
                      void toggleVoiceRecall();
                    }}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                      isListening
                        ? 'bg-[#2A1118] text-[#FF4D6D]'
                        : activeChannel === 'voice'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[#8E8E93] hover:text-[#F4F4F6]'
                    }`}
                  >
                    {isListening ? (
                      <>
                        <MicOff className="w-3.5 h-3.5" />
                        <span>Stop Voice</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5" />
                        <span>Voice Recall</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeChannel === 'scan'}
                    onClick={() => {
                      stopVoiceRecognition();
                      setActiveChannel('scan');
                    }}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                      activeChannel === 'scan'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[#8E8E93] hover:text-[#F4F4F6]'
                    }`}
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Scan Note</span>
                  </button>
                </div>

                {/* Live Voice Status Indicator (only shown when actively recording) */}
                {isListening && (
                  <div className="inline-flex items-center gap-2 text-xs font-mono text-[var(--accent)]">
                    <span className="w-2 h-2 rounded-full bg-[var(--accent)] animate-pulse" />
                    <span>Listening… speak your answer</span>
                  </div>
                )}
              </div>

              {/* Voice Helper / Unsupported Fallback Banner */}
              {activeChannel === 'voice' && (voiceMessage || !speechSupported) && (
                <div className="mb-3 px-3.5 py-2.5 rounded-xl bg-black border border-[#1C1C22] text-xs text-[#C7C7CC] flex items-center justify-between gap-3">
                  <span>
                    {voiceMessage ||
                      'Voice transcription requires SpeechRecognition support (Chrome, Edge, or Safari).'}
                  </span>
                  {!isListening && (
                    <button
                      type="button"
                      onClick={() => {
                        void toggleVoiceRecall();
                      }}
                      className="text-[var(--accent)] font-medium whitespace-nowrap cursor-pointer"
                    >
                      Retry Mic
                    </button>
                  )}
                </div>
              )}

              {/* Live Interim Speech Preview */}
              {isListening && interimTranscript && (
                <div className="mb-3 px-3.5 py-2 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-xs text-[#F4F4F6]">
                  <span className="font-mono text-[11px] text-[var(--accent)] mr-2">Hearing:</span>
                  <span>{interimTranscript}</span>
                </div>
              )}

              {/* Scan Written Note Strip (Camera / Gallery -> Tesseract.js OCR) */}
              {activeChannel === 'scan' && (
                <div className="mb-3 p-3.5 rounded-xl bg-black border border-[#1C1C22] space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {scanPreviewUrl && (
                        <img
                          src={scanPreviewUrl}
                          alt="Scanned rough note"
                          className="w-12 h-12 rounded-lg object-cover border border-[#1C1C22] shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#F4F4F6]">
                          Scan handwritten rough-paper recall
                        </p>
                        <p className="text-[11px] text-[#8E8E93]">
                          Extracts your written text directly into the recall box via browser OCR.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setCameraModalOpen(true)}
                        disabled={isScanning}
                        className="min-h-[38px] px-3.5 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] font-semibold text-xs inline-flex items-center gap-1.5 hover:bg-[var(--accent-hover)] shadow-[0_0_16px_var(--accent-glow)] transition-all cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Take Photo</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => galleryInputRef.current?.click()}
                        disabled={isScanning}
                        className="min-h-[38px] px-3.5 rounded-lg border border-[#1C1C22] hover:border-[var(--accent-border)] text-xs font-medium text-[#F4F4F6] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <ImageIcon className="w-3.5 h-3.5 opacity-80" />
                        <span>Gallery</span>
                      </button>
                    </div>
                  </div>

                  {isScanning && (
                    <div className="space-y-1.5" aria-live="polite">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#C7C7CC]">{scanStatus || 'Scanning note…'}</span>
                        <span className="font-mono tabular-nums text-[var(--accent)]">
                          {scanProgress}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-[#141418] rounded-full overflow-hidden">
                        <motion.div
                          className="h-full bg-[var(--accent)] shadow-[0_0_10px_var(--accent-glow)] rounded-full"
                          initial={{ width: 0 }}
                          animate={{ width: `${scanProgress}%` }}
                          transition={{ duration: 0.2 }}
                        />
                      </div>
                    </div>
                  )}

                  {scanError && (
                    <p className="text-xs text-[#FF8097]">{scanError}</p>
                  )}
                </div>
              )}

              {/* Main Recall Scratchpad */}
              <div className="flex-1 flex flex-col min-h-[200px]">
                <label htmlFor="recall-modal-scratchpad" className="sr-only">
                  Your recall attempt
                </label>
                <textarea
                  ref={textareaRef}
                  id="recall-modal-scratchpad"
                  value={attempt}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    attemptRef.current = nextVal;
                    committedVoiceBufferRef.current = nextVal;
                    setAttempt(nextVal);
                  }}
                  placeholder="Write, dictate via Voice Recall, or scan a photo of your handwritten notes from memory..."
                  className="flex-1 w-full min-h-[210px] sm:min-h-[260px] bg-black border border-[#1C1C22] focus:border-[var(--accent)] rounded-xl p-4 sm:p-5 text-[15px] leading-relaxed text-[#F4F4F6] placeholder:text-[#5A5A63] resize-none outline-none transition-colors"
                  autoComplete="off"
                  spellCheck
                />
              </div>
            </div>

            {/* Bottom Reveal Bar */}
            <footer className="shrink-0 border-t border-[#1C1C22] bg-[#0A0A0C] px-5 sm:px-8 py-3.5 pb-safe">
              <div className="flex items-center justify-between gap-4">
                <div className="text-xs text-[#8E8E93] font-mono tabular-nums">
                  <span>{wordCount} {wordCount === 1 ? 'word' : 'words'}</span>
                  <span className="hidden sm:inline text-[#5A5A63]"> · Ctrl/⌘ + Enter</span>
                </div>

                <button
                  type="button"
                  onClick={handleReveal}
                  disabled={isScanning}
                  className="min-h-[44px] px-5 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-[var(--accent-hover)] shadow-[0_0_16px_var(--accent-glow)] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Eye className="w-4 h-4" />
                  <span>Reveal & Compare</span>
                </button>
              </div>
            </footer>
          </>
        ) : (
          /* REVEAL & GRADE VIEW */
          <>
            <motion.div
              key="recall-reveal-panel"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="flex-1 overflow-y-auto px-5 sm:px-8 py-6 space-y-5"
            >
              {/* Header + Coverage Meter */}
              <div>
                <div className="flex items-center justify-between gap-3 mb-1.5">
                  <p className="text-xs font-medium text-[var(--secondary)]">{topic.category}</p>
                  <button
                    type="button"
                    onClick={() => setIsRevealed(false)}
                    className="text-xs text-[#8E8E93] hover:text-[#F4F4F6] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>Edit Attempt</span>
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F4F6]">
                    {topic.title}
                  </h1>

                  {comparison && (
                    <div className="text-xs font-mono tabular-nums text-[#8E8E93] flex flex-wrap items-center gap-2">
                      <span className="text-[var(--secondary)] font-semibold">
                        {comparison.matchedKeywords.length}/{comparison.totalKeywords} keywords (
                        {comparison.matchPercent}%)
                      </span>
                      <span aria-hidden="true" className="text-[#3C3C44]">·</span>
                      <span>
                        {comparison.coveredKeyPointsCount}/{topic.keyPoints.length} key points
                      </span>
                    </div>
                  )}
                </div>

                {comparison && (
                  <div className="mt-3 h-1.5 w-full bg-[#141418] rounded-full overflow-hidden">
                    <motion.div
                      className="h-full bg-[var(--accent)] shadow-[0_0_12px_var(--accent-glow)] rounded-full"
                      initial={{ width: 0 }}
                      animate={{
                        width: `${Math.min(100, Math.max(0, comparison.matchPercent))}%`,
                      }}
                      transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                    />
                  </div>
                )}
              </div>

              {/* Side-by-Side Comparison */}
              {comparison && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                  {/* Left: Your Attempt */}
                  <section className="bg-black border border-[#1C1C22] rounded-xl p-5 flex flex-col">
                    <div className="flex items-center justify-between gap-3 pb-3 mb-3.5 border-b border-[#1C1C22]">
                      <h2 className="text-xs font-semibold text-[#F4F4F6]">Your Recall Attempt</h2>
                      <span className="text-[11px] font-mono tabular-nums text-[#8E8E93]">
                        {wordCount} {wordCount === 1 ? 'word' : 'words'}
                      </span>
                    </div>

                    {fullAttemptText.length > 0 ? (
                      <div className="text-sm leading-relaxed text-[#C7C7CC] whitespace-pre-wrap flex-1">
                        <HighlightedText segments={comparison.attemptSegments} />
                      </div>
                    ) : (
                      <div className="flex-1 flex items-center justify-center py-6 text-center">
                        <p className="text-xs text-[#8E8E93]">
                          No attempt entered before revealing. Review the saved reference and grade honestly.
                        </p>
                      </div>
                    )}

                    {comparison.matchedKeywords.length > 0 && (
                      <div className="mt-4 pt-3 border-t border-[#1C1C22] text-[11px] text-[#8E8E93]">
                        <span className="text-[var(--secondary)] font-medium">Matched: </span>
                        <span>{comparison.matchedKeywords.slice(0, 12).join(', ')}</span>
                        {comparison.matchedKeywords.length > 12 && (
                          <span className="text-[#6E6E76]">
                            {' '}
                            +{comparison.matchedKeywords.length - 12} more
                          </span>
                        )}
                      </div>
                    )}
                  </section>

                  {/* Right: Saved Definition & Key Points */}
                  <section className="bg-black border border-[var(--accent-border)] rounded-xl p-5 flex flex-col">
                    <div className="flex items-center justify-between gap-3 pb-3 mb-3.5 border-b border-[#1C1C22]">
                      <h2 className="text-xs font-semibold text-[var(--accent)]">
                        Saved Definition & Key Points
                      </h2>
                      <span className="text-[11px] text-[#8E8E93] font-mono">
                        Interval {formatIntervalLabel(topic.intervalDays)}
                      </span>
                    </div>

                    <div className="space-y-4 flex-1">
                      <div>
                        <p className="text-[11px] font-medium text-[#8E8E93] mb-1">Definition</p>
                        <p className="text-sm leading-relaxed text-[#F4F4F6]">
                          <HighlightedText
                            segments={comparison.definitionSegments}
                            emphasizeMissed
                          />
                        </p>
                      </div>

                      {comparison.keyPointResults.length > 0 && (
                        <div>
                          <p className="text-[11px] font-medium text-[#8E8E93] mb-2">Key Points</p>
                          <ol className="space-y-2.5">
                            {comparison.keyPointResults.map((kp, idx) => (
                              <li
                                key={idx}
                                className="flex items-start gap-2.5 text-sm leading-relaxed text-[#C7C7CC]"
                              >
                                <span
                                  className={`font-mono text-xs tabular-nums pt-0.5 shrink-0 ${
                                    kp.covered ? 'text-[var(--secondary)]' : 'text-[#6E6E76]'
                                  }`}
                                >
                                  {String(idx + 1).padStart(2, '0')}.
                                </span>
                                <div className="flex-1 min-w-0">
                                  <p>
                                    <HighlightedText segments={kp.segments} emphasizeMissed />
                                  </p>
                                  <p className="text-[11px] font-mono tabular-nums mt-0.5 text-[#8E8E93]">
                                    {kp.covered ? (
                                      <span className="text-[var(--secondary)]">Recalled</span>
                                    ) : (
                                      <span>Review gap</span>
                                    )}
                                    <span aria-hidden="true"> · </span>
                                    <span>
                                      {kp.matchedCount}/{kp.totalCount} terms
                                    </span>
                                  </p>
                                </div>
                              </li>
                            ))}
                          </ol>
                        </div>
                      )}
                    </div>
                  </section>
                </div>
              )}
            </motion.div>

            {/* 4-Button Grading Bar */}
            <footer className="shrink-0 border-t border-[#1C1C22] bg-[#0A0A0C] px-5 sm:px-8 py-3.5 pb-safe space-y-2.5">
              {recallSurgeCharges > 0 && (
                <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[11px] font-mono text-[var(--accent)]">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <span className="emoji-natural text-xs leading-none" aria-hidden="true">
                      ⚡
                    </span>
                    <span>+{RECALL_SURGE_BONUS_XP} XP Recall Surge Armed</span>
                  </span>
                  <span className="text-[#C7C7CC]">
                    Triggers on Good or Easy ({recallSurgeCharges} ready)
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {schedulePreviews.map((preview) => {
                  const style = gradeVisualStyles[preview.rating];
                  return (
                    <button
                      key={preview.rating}
                      type="button"
                      onClick={() => handleSelectGrade(preview.rating)}
                      className={`min-h-[56px] px-3.5 py-2.5 rounded-xl border text-left transition-all active:scale-[0.98] cursor-pointer flex flex-col justify-between ${style.border}`}
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span
                          className={`inline-flex items-center gap-1.5 text-sm font-semibold whitespace-nowrap ${style.titleColor}`}
                        >
                          {style.icon}
                          {preview.label}
                        </span>
                        <span className="hidden sm:inline text-[11px] font-mono text-[#6E6E76]">
                          {style.keyHint}
                        </span>
                      </div>
                      <div
                        className={`text-xs font-mono tabular-nums mt-1 whitespace-nowrap truncate ${style.metaColor}`}
                      >
                        {preview.actionTag} · {preview.intervalLabel} · S{preview.newStage}
                      </div>
                    </button>
                  );
                })}
              </div>
            </footer>
          </>
        )}
      </motion.div>

      <AnimatePresence>
        {cameraModalOpen && (
          <CameraCaptureModal
            title="Scan Handwritten Recall"
            onCapture={(file) => {
              void runHandwrittenNoteOcr(file);
            }}
            onFallbackFileInput={() => cameraInputRef.current?.click()}
            onClose={() => setCameraModalOpen(false)}
          />
        )}
      </AnimatePresence>
    </motion.div>
  );
}
