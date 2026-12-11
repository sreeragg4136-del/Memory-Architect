import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => {
          void install();
        }}
        className={
          compact
            ? 'min-h-[38px] px-2.5 sm:px-3 rounded-lg bg-[#0A0A0C] border border-[#1C1C22] hover:border-[var(--accent-border)] text-xs font-medium text-[#C7C7CC] hover:text-[var(--accent)] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer'
            : 'w-full min-h-[42px] px-4 rounded-xl bg-black border border-[#1C1C22] hover:border-[var(--accent-border)] text-xs font-semibold text-[#F4F4F6] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer'
        }
        title="Install RecallForge for instant offline access"
      >
        <Download className="w-3.5 h-3.5 opacity-80 shrink-0" />
        <span className={compact ? 'hidden md:inline' : ''}>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'min-h-[38px] px-2.5 rounded-lg bg-[#0A0A0C] border border-[#1C1C22] hover:border-[var(--accent-border)] text-xs font-medium text-[#C7C7CC] hover:text-[var(--accent)] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer'
              : 'w-full min-h-[42px] px-4 rounded-xl bg-black border border-[#1C1C22] hover:border-[var(--accent-border)] text-xs font-semibold text-[#F4F4F6] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer'
          }
        >
          <Share className="w-3.5 h-3.5 opacity-80 shrink-0" />
          <span className={compact ? 'hidden sm:inline' : ''}>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Install RecallForge on iOS"
          >
            <div className="w-full max-w-sm rounded-2xl bg-[#0A0A0C] border border-[#1C1C22] p-5 shadow-2xl space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-[#F4F4F6]">Install on iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="min-h-[36px] min-w-[36px] -mr-1 inline-flex items-center justify-center text-[#8E8E93] hover:text-[#F4F4F6] cursor-pointer"
                  aria-label="Close iOS install instructions"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-xs text-[#C7C7CC] space-y-2 list-decimal list-inside leading-relaxed">
                <li>
                  Tap the <strong className="text-[#F4F4F6]">Share</strong> button in Safari&apos;s toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-[#F4F4F6]">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="text-[#F4F4F6]">Add</strong> to launch RecallForge full-screen offline.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[40px] rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-semibold hover:bg-[var(--accent-hover)] shadow-[0_0_14px_var(--accent-glow)] transition-all cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
