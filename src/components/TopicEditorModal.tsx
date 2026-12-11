import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Camera,
  CheckCircle2,
  Image as ImageIcon,
  PenLine,
  Plus,
  RefreshCw,
  ScanText,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { Worker } from 'tesseract.js';
import { formatOcrStatusLabel, parseRawOcrText } from '../lib/ocrParser';
import type { TopicCard, TopicDraft } from '../types/topic';
import { CameraCaptureModal } from './CameraCaptureModal';

interface TopicEditorModalProps {
  initialTopic?: TopicCard | null;
  existingCategories: string[];
  onSave: (draft: TopicDraft, existingId?: string) => void;
  onClose: () => void;
}

type InputMode = 'manual' | 'ocr';

export function TopicEditorModal({
  initialTopic,
  existingCategories,
  onSave,
  onClose,
}: TopicEditorModalProps) {
  const [mode, setMode] = useState<InputMode>('manual');

  // Topic form fields
  const [title, setTitle] = useState(initialTopic?.title ?? '');
  const [category, setCategory] = useState(initialTopic?.category ?? '');
  const [definition, setDefinition] = useState(initialTopic?.definition ?? '');
  const [keyPoints, setKeyPoints] = useState<string[]>(
    initialTopic && initialTopic.keyPoints.length > 0 ? initialTopic.keyPoints : ['', '']
  );
  const [error, setError] = useState<string | null>(null);
  const [formattedBanner, setFormattedBanner] = useState<string | null>(null);

  // Scan Note (OCR) state
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrStatus, setOcrStatus] = useState('');
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [rawOcrText, setRawOcrText] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const scanRunIdRef = useRef(0);

  // Clean up object URL & active OCR worker on unmount
  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
      if (workerRef.current) {
        workerRef.current.terminate().catch(() => {});
        workerRef.current = null;
      }
    };
  }, [previewUrl]);

  useEffect(() => {
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  const runOcrOnFile = useCallback(async (file: File) => {
    const runId = ++scanRunIdRef.current;

    // Terminate any previous running worker
    if (workerRef.current) {
      try {
        await workerRef.current.terminate();
      } catch {
        // Ignore cleanup errors
      }
      workerRef.current = null;
    }

    setIsScanning(true);
    setOcrError(null);
    setOcrProgress(5);
    setOcrStatus('Loading OCR engine…');
    setOcrConfidence(null);

    try {
      const { createWorker } = await import('tesseract.js');
      if (scanRunIdRef.current !== runId) return;

      const worker = await createWorker('eng', 1, {
        logger: (message) => {
          if (scanRunIdRef.current !== runId) return;
          if (message.status) {
            setOcrStatus(formatOcrStatusLabel(message.status));
          }
          if (typeof message.progress === 'number') {
            // Map recognizing phase smoothly to 20%..100%, setup phases to 5%..30%
            const isRecognizing = message.status?.toLowerCase().includes('recognizing');
            const scaled = isRecognizing
              ? Math.round(25 + message.progress * 75)
              : Math.max(8, Math.round(message.progress * 25));
            setOcrProgress((prev) => Math.max(prev, Math.min(100, scaled)));
          }
        },
      });

      if (scanRunIdRef.current !== runId) {
        await worker.terminate();
        return;
      }

      workerRef.current = worker;
      const result = await worker.recognize(file);

      if (scanRunIdRef.current !== runId) {
        await worker.terminate();
        return;
      }

      const extracted = result.data.text?.trim() ?? '';
      setOcrProgress(100);
      setOcrStatus('Extraction complete');
      setOcrConfidence(
        typeof result.data.confidence === 'number' && result.data.confidence > 0
          ? Math.round(result.data.confidence)
          : null
      );

      if (!extracted) {
        setOcrError(
          'No readable text was detected in this image. Try better lighting, sharper focus, or crop closer to your notes.'
        );
      } else {
        setRawOcrText(extracted);
      }

      await worker.terminate();
      workerRef.current = null;
    } catch {
      if (scanRunIdRef.current !== runId) return;
      const offline = typeof navigator !== 'undefined' && !navigator.onLine;
      setOcrError(
        offline
          ? 'Offline: OCR needs one online scan to cache the English language model locally. Switch to Manual Input to add your topic right away.'
          : 'Could not process this image in the browser. Make sure it is a valid PNG, JPG, or WebP note photo and try again.'
      );
    } finally {
      if (scanRunIdRef.current === runId) {
        setIsScanning(false);
      }
    }
  }, []);

  const handleFileSelected = useCallback(
    (file: File | null) => {
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        setOcrError('Please select an image file (JPG, PNG, HEIC, or WebP).');
        return;
      }

      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
      const nextUrl = URL.createObjectURL(file);
      setSelectedFile(file);
      setPreviewUrl(nextUrl);
      setFormattedBanner(null);
      runOcrOnFile(file);
    },
    [previewUrl, runOcrOnFile]
  );

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    handleFileSelected(file);
    event.target.value = '';
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0] ?? null;
    handleFileSelected(file);
  };

  // Allow pasting a screenshot directly while in OCR mode
  useEffect(() => {
    if (mode !== 'ocr') return;
    const handlePaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            event.preventDefault();
            handleFileSelected(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [handleFileSelected, mode]);

  const handleFormatIntoFields = () => {
    const trimmed = rawOcrText.trim();
    if (!trimmed) {
      setOcrError('Scan an image or enter raw note text first before formatting.');
      return;
    }

    const parsed = parseRawOcrText(trimmed);
    if (!title.trim() && parsed.suggestedTitle) {
      setTitle(parsed.suggestedTitle);
    }
    setDefinition(parsed.definition);
    setKeyPoints(parsed.keyPoints.length > 0 ? parsed.keyPoints : ['']);
    setError(null);
    setOcrError(null);

    const pointCount = parsed.keyPoints.filter((kp) => kp.trim()).length;
    setFormattedBanner(
      `Split into Definition and ${pointCount} editable ${
        pointCount === 1 ? 'key point' : 'key points'
      }. Fix any OCR typos below before saving.`
    );
    setMode('manual');
  };

  const handleKeyPointChange = (index: number, value: string) => {
    setKeyPoints((prev) => prev.map((item, i) => (i === index ? value : item)));
  };

  const handleAddKeyPoint = () => {
    setKeyPoints((prev) => [...prev, '']);
  };

  const handleRemoveKeyPoint = (index: number) => {
    setKeyPoints((prev) => {
      if (prev.length <= 1) return [''];
      return prev.filter((_, i) => i !== index);
    });
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const cleanTitle = title.trim();
    const cleanCategory = category.trim() || 'General';
    const cleanDefinition = definition.trim();
    const cleanPoints = keyPoints.map((kp) => kp.trim()).filter(Boolean);

    if (!cleanTitle) {
      setError('Enter a topic title.');
      return;
    }
    if (!cleanDefinition) {
      setError('Enter the saved definition so active recall can compare against it.');
      return;
    }
    if (cleanPoints.length === 0) {
      setError('Add at least one key point for recall verification.');
      return;
    }

    onSave(
      {
        title: cleanTitle,
        category: cleanCategory,
        definition: cleanDefinition,
        keyPoints: cleanPoints,
      },
      initialTopic?.id
    );
  };

  const rawWordCount = rawOcrText.trim() ? rawOcrText.trim().split(/\s+/).length : 0;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={initialTopic ? 'Edit topic' : 'Add topic'}
    >
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 14, scale: 0.98 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className="w-full sm:max-w-2xl bg-[#0A0A0C] border-t sm:border border-[#1C1C22] rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-[#2A2A32]" />
        </div>

        {/* Modal Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-[#1C1C22] flex items-center justify-between gap-4 shrink-0">
          <h2 className="text-base sm:text-lg font-semibold text-[#F4F4F6]">
            {initialTopic ? 'Edit Topic' : 'New Topic'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] -mr-2 inline-flex items-center justify-center text-[#8E8E93] hover:text-[#F4F4F6] transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Input Mode Switch: Manual Input vs Scan Note Photo (OCR) */}
        <div className="px-5 sm:px-6 pt-3.5 pb-3 border-b border-[#1C1C22] shrink-0">
          <div
            className="grid grid-cols-2 p-1 bg-black border border-[#1C1C22] rounded-xl"
            role="tablist"
            aria-label="Topic input mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'manual'}
              onClick={() => setMode('manual')}
              className={`min-h-[38px] px-3 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'manual'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[#8E8E93] hover:text-[#F4F4F6]'
              }`}
            >
              <PenLine className="w-4 h-4 shrink-0" />
              <span>Manual Input</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={mode === 'ocr'}
              onClick={() => setMode('ocr')}
              className={`min-h-[38px] px-3 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'ocr'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[#8E8E93] hover:text-[#F4F4F6]'
              }`}
            >
              <ScanText className="w-4 h-4 shrink-0" />
              <span>Scan Note Photo (OCR)</span>
            </button>
          </div>
        </div>

        {/* Hidden file inputs: camera (environment capture) + gallery picker */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleInputChange}
          className="hidden"
          aria-hidden="true"
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          onChange={handleInputChange}
          className="hidden"
          aria-hidden="true"
        />

        {mode === 'ocr' ? (
          <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5">
            {/* Image Picker & Camera Capture Zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`rounded-xl border border-dashed p-5 transition-colors ${
                isDragging
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[#2A2A32] bg-black'
              }`}
            >
              {previewUrl ? (
                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="w-full sm:w-28 h-28 rounded-xl overflow-hidden bg-[#141418] border border-[#1C1C22] shrink-0 flex items-center justify-center">
                    <img
                      src={previewUrl}
                      alt="Selected note preview"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0 space-y-2.5">
                    <div>
                      <p className="text-sm font-medium text-[#F4F4F6] truncate">
                        {selectedFile?.name || 'Captured note image'}
                      </p>
                      <p className="text-xs text-[#8E8E93] font-mono tabular-nums mt-0.5">
                        On-device Tesseract OCR
                        {ocrConfidence !== null && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="text-[var(--accent)]">{ocrConfidence}% confidence</span>
                          </>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCameraModalOpen(true)}
                        disabled={isScanning}
                        className="min-h-[38px] px-3 rounded-lg border border-[#1C1C22] hover:border-[var(--accent-border)] text-xs font-medium text-[#C7C7CC] hover:text-[#F4F4F6] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Camera className="w-3.5 h-3.5 opacity-80" />
                        <span>Retake Photo</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => galleryInputRef.current?.click()}
                        disabled={isScanning}
                        className="min-h-[38px] px-3 rounded-lg border border-[#1C1C22] hover:border-[var(--accent-border)] text-xs font-medium text-[#C7C7CC] hover:text-[#F4F4F6] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <ImageIcon className="w-3.5 h-3.5 opacity-80" />
                        <span>Pick Image</span>
                      </button>

                      {selectedFile && !isScanning && (
                        <button
                          type="button"
                          onClick={() => runOcrOnFile(selectedFile)}
                          className="min-h-[38px] px-3 rounded-lg text-xs font-medium text-[#8E8E93] hover:text-[#F4F4F6] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Re-scan</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center space-y-4 py-2">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[#F4F4F6]">
                      Scan handwritten or printed study notes
                    </p>
                    <p className="text-xs text-[#8E8E93]">
                      Runs 100% locally in your browser with Tesseract.js — drag, paste, or pick an image.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-md mx-auto">
                    <button
                      type="button"
                      onClick={() => setCameraModalOpen(true)}
                      className="min-h-[44px] px-4 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 hover:bg-[var(--accent-hover)] shadow-[0_0_16px_var(--accent-glow)] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                    >
                      <Camera className="w-4 h-4 shrink-0" />
                      <span>Take Photo</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="min-h-[44px] px-4 rounded-xl border border-[#1C1C22] hover:border-[var(--accent-border)] bg-[#0A0A0C] text-[#F4F4F6] font-medium text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <ImageIcon className="w-4 h-4 opacity-80 shrink-0" />
                      <span>Choose from Gallery</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Live OCR Loading Progress Bar */}
              {isScanning && (
                <div className="mt-4 pt-4 border-t border-[#1C1C22] space-y-2" aria-live="polite">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#C7C7CC] font-medium">{ocrStatus || 'Running OCR…'}</span>
                    <span className="font-mono tabular-nums text-[var(--accent)] font-semibold">
                      {ocrProgress}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-[#141418] rounded-full overflow-hidden">
                    <motion.div
                      className="h-full bg-[var(--accent)] shadow-[0_0_10px_var(--accent-glow)] rounded-full"
                      initial={{ width: 0 }}
                      animate={{ width: `${ocrProgress}%` }}
                      transition={{ duration: 0.2 }}
                    />
                  </div>
                </div>
              )}
            </div>

            {ocrError && (
              <div className="p-3.5 rounded-xl bg-[#140B0E] border border-[#3E1B26] text-xs text-[#FF8097]">
                {ocrError}
              </div>
            )}

            {/* Editable Extracted Raw Text Preview */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="ocr-raw-preview" className="text-xs font-medium text-[#8E8E93]">
                  Extracted Raw Text (Editable)
                </label>
                <span className="text-xs font-mono tabular-nums text-[#6E6E76]">
                  {rawWordCount} {rawWordCount === 1 ? 'word' : 'words'}
                </span>
              </div>

              <textarea
                id="ocr-raw-preview"
                rows={7}
                value={rawOcrText}
                onChange={(e) => {
                  setRawOcrText(e.target.value);
                  if (ocrError) setOcrError(null);
                }}
                placeholder={
                  isScanning
                    ? 'Extracting text from your image…'
                    : 'Extracted note text will appear here. You can fix quick OCR typos before formatting into Definition & Key Points.'
                }
                className="w-full bg-black border border-[#1C1C22] focus:border-[var(--accent)] rounded-xl p-3.5 text-sm leading-relaxed text-[#F4F4F6] placeholder:text-[#5A5A63] outline-none resize-y transition-colors"
              />
            </div>

            {/* Format Helper Footer */}
            <div className="pt-4 border-t border-[#1C1C22] flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pb-safe">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-4 rounded-xl text-sm font-medium text-[#8E8E93] hover:text-[#F4F4F6] transition-colors cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleFormatIntoFields}
                disabled={isScanning || !rawOcrText.trim()}
                className="min-h-[44px] px-5 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-[var(--accent-hover)] shadow-[0_0_16px_var(--accent-glow)] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Wand2 className="w-4 h-4 shrink-0" />
                <span>Format into Definition & Key Points</span>
              </button>
            </div>
          </div>
        ) : (
          /* Manual Entry / Formatted OCR Review Form */
          <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5">
            {formattedBanner && (
              <div className="p-3.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs text-[#F4F4F6] leading-relaxed">
                  <CheckCircle2 className="w-4 h-4 opacity-85 shrink-0 mt-0.5" />
                  <span>{formattedBanner}</span>
                </div>
                {previewUrl && (
                  <button
                    type="button"
                    onClick={() => setMode('ocr')}
                    className="text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    View scan
                  </button>
                )}
              </div>
            )}

            {error && (
              <div className="p-3.5 rounded-xl bg-[#140B0E] border border-[#3E1B26] text-xs text-[#FF8097]">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="topic-title" className="block text-xs font-medium text-[#8E8E93] mb-1.5">
                  Topic Title
                </label>
                <input
                  id="topic-title"
                  type="text"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="e.g., Consistent Hashing"
                  className="w-full min-h-[42px] bg-black border border-[#1C1C22] focus:border-[var(--accent)] rounded-xl px-3.5 text-sm text-[#F4F4F6] placeholder:text-[#5A5A63] outline-none transition-colors"
                  autoFocus
                />
              </div>

              <div>
                <label htmlFor="topic-category" className="block text-xs font-medium text-[#8E8E93] mb-1.5">
                  Category
                </label>
                <input
                  id="topic-category"
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="e.g., Distributed Systems"
                  className="w-full min-h-[42px] bg-black border border-[#1C1C22] focus:border-[var(--accent)] rounded-xl px-3.5 text-sm text-[#F4F4F6] placeholder:text-[#5A5A63] outline-none transition-colors"
                />
                {existingCategories.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {existingCategories.slice(0, 5).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`px-2.5 py-1 rounded-md text-xs transition-colors cursor-pointer whitespace-nowrap ${
                          category === cat
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'bg-[#141418] text-[#8E8E93] hover:text-[#F4F4F6]'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="topic-definition" className="block text-xs font-medium text-[#8E8E93] mb-1.5">
                Core Definition
              </label>
              <textarea
                id="topic-definition"
                rows={3}
                value={definition}
                onChange={(e) => {
                  setDefinition(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Write a crisp, high-signal definition you want to recall accurately."
                className="w-full bg-black border border-[#1C1C22] focus:border-[var(--accent)] rounded-xl p-3.5 text-sm leading-relaxed text-[#F4F4F6] placeholder:text-[#5A5A63] outline-none resize-y transition-colors"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <label className="text-xs font-medium text-[#8E8E93]">
                  Key Points ({keyPoints.filter((kp) => kp.trim()).length})
                </label>
                <button
                  type="button"
                  onClick={handleAddKeyPoint}
                  className="text-xs font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add key point
                </button>
              </div>

              <div className="space-y-2.5">
                {keyPoints.map((point, index) => (
                  <div key={index} className="flex items-start gap-2">
                    <span className="font-mono text-xs tabular-nums text-[#6E6E76] pt-3 w-5 shrink-0">
                      {String(index + 1).padStart(2, '0')}.
                    </span>
                    <input
                      type="text"
                      value={point}
                      onChange={(e) => {
                        handleKeyPointChange(index, e.target.value);
                        if (error) setError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddKeyPoint();
                        }
                      }}
                      placeholder={`Key mechanism or takeaway #${index + 1}`}
                      className="flex-1 min-h-[42px] bg-black border border-[#1C1C22] focus:border-[var(--accent)] rounded-xl px-3.5 text-sm text-[#F4F4F6] placeholder:text-[#5A5A63] outline-none transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveKeyPoint(index)}
                      className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center text-[#8E8E93] hover:text-[#FF4D6D] transition-colors cursor-pointer shrink-0"
                      aria-label={`Remove key point ${index + 1}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Bottom Submit Row */}
            <div className="pt-4 border-t border-[#1C1C22] flex items-center justify-end gap-3 pb-safe">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-4 rounded-xl text-sm font-medium text-[#8E8E93] hover:text-[#F4F4F6] transition-colors cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[42px] px-6 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] font-semibold text-sm hover:bg-[var(--accent-hover)] shadow-[0_0_16px_var(--accent-glow)] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
              >
                {initialTopic ? 'Save Changes' : 'Save Topic'}
              </button>
            </div>
          </form>
        )}
      </motion.div>

      <AnimatePresence>
        {cameraModalOpen && (
          <CameraCaptureModal
            title="Capture Study Note (OCR)"
            onCapture={handleFileSelected}
            onFallbackFileInput={() => cameraInputRef.current?.click()}
            onClose={() => setCameraModalOpen(false)}
          />
        )}
      </AnimatePresence>
    </motion.div>
  );
}
