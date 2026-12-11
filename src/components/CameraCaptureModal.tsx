import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Camera, RefreshCw, SwitchCamera, Upload, X } from 'lucide-react';

interface CameraCaptureModalProps {
  title?: string;
  onCapture: (file: File) => void;
  onFallbackFileInput: () => void;
  onClose: () => void;
}

export function CameraCaptureModal({
  title = 'Capture Study Note',
  onCapture,
  onFallbackFileInput,
  onClose,
}: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [status, setStatus] = useState<'requesting' | 'live' | 'error'>('requesting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isCapturing, setIsCapturing] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      setStatus('requesting');
      setErrorMessage(null);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setStatus('error');
        setErrorMessage(
          typeof window !== 'undefined' && !window.isSecureContext
            ? 'Live camera requires HTTPS. Use the system photo picker below instead.'
            : 'Live browser camera is unavailable in this context. Use the system photo picker below.'
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: mode },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            audio: false,
          });
        } catch (err) {
          const errName = err instanceof DOMException || err instanceof Error ? err.name : '';
          if (errName === 'OverconstrainedError' || errName === 'ConstraintNotSatisfiedError') {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } else {
            throw err;
          }
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setStatus('live');
      } catch (err) {
        const name = err instanceof DOMException || err instanceof Error ? err.name : '';
        const message = err instanceof Error ? err.message : '';
        setStatus('error');

        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          if (/permissions policy|feature policy|disallowed/i.test(message)) {
            setErrorMessage(
              'Camera permission is blocked by the host frame. Open RecallForge in a standalone tab or use the system camera picker below.'
            );
          } else {
            setErrorMessage(
              'Camera permission was denied. Allow camera access in your browser settings and tap Retry.'
            );
          }
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setErrorMessage('No camera detected on this device. Choose an image from files instead.');
        } else if (name === 'NotReadableError') {
          setErrorMessage('Camera is busy in another app. Close it and tap Retry.');
        } else {
          setErrorMessage(
            'Could not open live camera. Allow camera access or use the system camera/file picker below.'
          );
        }
      }
    },
    [stopStream]
  );

  useEffect(() => {
    void startCamera(facingMode);
    return () => {
      stopStream();
    };
  }, [facingMode, startCamera, stopStream]);

  useEffect(() => {
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        stopStream();
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose, stopStream]);

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || status !== 'live' || isCapturing) return;

    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    if (width === 0 || height === 0) return;

    setIsCapturing(true);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setIsCapturing(false);
      return;
    }

    ctx.drawImage(video, 0, 0, width, height);
    canvas.toBlob(
      (blob) => {
        setIsCapturing(false);
        if (!blob) {
          setErrorMessage('Failed to capture photo frame. Please try again.');
          return;
        }
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const file = new File([blob], `recall-note-${timestamp}.jpg`, {
          type: 'image/jpeg',
        });
        stopStream();
        onCapture(file);
        onClose();
      },
      'image/jpeg',
      0.92
    );
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="fixed inset-0 z-[70] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-lg bg-[#0A0A0C] border border-[#1C1C22] rounded-2xl overflow-hidden shadow-2xl"
      >
        <div className="px-4 py-3 border-b border-[#1C1C22] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Camera className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <h3 className="text-sm font-semibold text-[#F4F4F6] truncate">{title}</h3>
          </div>
          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
            }}
            className="h-8 w-8 rounded-lg text-[#8E8E93] hover:text-[#F4F4F6] hover:bg-[#141418] inline-flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Close camera"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative bg-black aspect-[4/3] w-full flex items-center justify-center overflow-hidden">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover ${status === 'live' ? 'opacity-100' : 'opacity-0'}`}
          />

          {status === 'requesting' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 px-6 text-center">
              <div className="w-9 h-9 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin" />
              <p className="text-xs font-medium text-[#F4F4F6]">Requesting camera permission…</p>
              <p className="text-[11px] text-[#8E8E93]">
                Approve the browser prompt to scan your handwritten notes.
              </p>
            </div>
          )}

          {status === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
              <Camera className="w-7 h-7 text-[#8E8E93]" />
              <p className="text-xs text-[#C7C7CC] max-w-sm leading-relaxed">{errorMessage}</p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    void startCamera(facingMode);
                  }}
                  className="h-9 px-3.5 rounded-lg bg-[#141418] border border-[#1C1C22] hover:border-[var(--accent-border)] text-xs font-medium text-[#F4F4F6] hover:text-[var(--accent)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry Camera</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopStream();
                    onClose();
                    onFallbackFileInput();
                  }}
                  className="h-9 px-3.5 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>System Camera / File</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="px-4 py-3.5 border-t border-[#1C1C22] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() =>
              setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
            }
            disabled={status !== 'live'}
            className="h-10 px-3 rounded-xl bg-[#141418] border border-[#1C1C22] hover:border-[var(--accent-border)] text-xs font-medium text-[#C7C7CC] hover:text-[#F4F4F6] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
          >
            <SwitchCamera className="w-4 h-4" />
            <span>Flip</span>
          </button>

          <button
            type="button"
            onClick={handleCaptureFrame}
            disabled={status !== 'live' || isCapturing}
            className="h-10 px-5 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] font-semibold text-xs sm:text-sm inline-flex items-center gap-2 hover:bg-[var(--accent-hover)] shadow-[0_0_16px_var(--accent-glow)] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-45"
          >
            <Camera className="w-4 h-4" />
            <span>{isCapturing ? 'Capturing…' : 'Capture Photo'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
              onFallbackFileInput();
            }}
            className="h-10 px-3 rounded-xl bg-[#141418] border border-[#1C1C22] hover:border-[var(--accent-border)] text-xs font-medium text-[#8E8E93] hover:text-[#F4F4F6] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>File</span>
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
