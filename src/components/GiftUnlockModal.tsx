import React, { useEffect } from 'react';
import { motion } from 'motion/react';
import { Check, Sparkles, X } from 'lucide-react';
import type { AchievementDefinition } from '../lib/achievements';

interface GiftUnlockModalProps {
  milestone: AchievementDefinition;
  onEquipNow: (milestone: AchievementDefinition) => void;
  onClose: () => void;
}

const CELEBRATION_SPARKS = [
  { x: 0, y: -110, color: 'bg-[var(--accent)]' },
  { x: 74, y: -84, color: 'bg-[var(--secondary)]' },
  { x: 112, y: -18, color: 'bg-[#F4F4F6]' },
  { x: 96, y: 66, color: 'bg-[var(--accent)]' },
  { x: 34, y: 108, color: 'bg-[var(--secondary)]' },
  { x: -38, y: 106, color: 'bg-[var(--accent)]' },
  { x: -96, y: 64, color: 'bg-[#F4F4F6]' },
  { x: -112, y: -18, color: 'bg-[var(--secondary)]' },
  { x: -72, y: -86, color: 'bg-[var(--accent)]' },
];

export function GiftUnlockModal({
  milestone,
  onEquipNow,
  onClose,
}: GiftUnlockModalProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const hasEquippable = Boolean(
    milestone.gift.themeId || milestone.gift.avatarId || milestone.gift.rankTitle
  );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[55] bg-black/82 backdrop-blur-md flex items-center justify-center p-5 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={`Milestone unlocked: ${milestone.title}`}
    >
      {/* Radial celebration sparks tinted to active theme */}
      <div
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
        aria-hidden="true"
      >
        {CELEBRATION_SPARKS.map((spark, idx) => (
          <motion.span
            key={idx}
            initial={{ x: 0, y: 0, scale: 0.3, opacity: 1 }}
            animate={{ x: spark.x, y: spark.y, scale: [0.7, 1.35, 0], opacity: [1, 1, 0] }}
            transition={{ duration: 0.78, ease: [0.16, 1, 0.3, 1] }}
            className={`absolute w-2.5 h-2.5 rounded-full ${spark.color}`}
          />
        ))}
      </div>

      <motion.div
        initial={{ opacity: 0, scale: 0.92, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full max-w-sm bg-[#0A0A0C] border border-[var(--accent-border)] rounded-2xl p-6 text-center shadow-2xl space-y-4"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3.5 right-3.5 h-8 w-8 rounded-lg inline-flex items-center justify-center text-[#8E8E93] hover:text-[#F4F4F6] hover:bg-[#141418] transition-colors cursor-pointer"
          aria-label="Close celebration"
        >
          <X className="w-4 h-4" />
        </button>

        <motion.div
          initial={{ scale: 0.72, rotate: -8 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1], delay: 0.04 }}
          className="w-14 h-14 mx-auto rounded-2xl bg-[#141418] border border-[var(--secondary-border)] inline-flex items-center justify-center"
        >
          <span className="emoji-natural text-[28px] leading-none" aria-hidden="true">
            🎁
          </span>
        </motion.div>

        <div className="space-y-1">
          <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-[var(--secondary)] inline-flex items-center justify-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 opacity-85" />
            <span>Milestone {milestone.milestoneNumber} Unlocked · +{milestone.xpBonus} XP</span>
          </p>
          <h2 className="font-display text-2xl font-bold text-[#F4F4F6] tracking-tight">
            {milestone.title}
          </h2>
          <p className="text-xs text-[#8E8E93]">{milestone.description}</p>
        </div>

        <div className="rounded-xl bg-black border border-[#1C1C22] p-3.5 text-left space-y-1">
          <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--secondary)]">
            Gift Revealed & Saved to Cloud
          </p>
          <p className="text-xs sm:text-sm font-semibold text-[#F4F4F6]">{milestone.gift.summary}</p>
        </div>

        <div className="flex items-center gap-2 pt-1">
          {hasEquippable && (
            <button
              type="button"
              onClick={() => {
                onEquipNow(milestone);
                onClose();
              }}
              className="flex-1 h-10 px-4 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] shadow-[0_0_16px_var(--accent-glow)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Equip Now</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className={`${
              hasEquippable ? 'h-10 px-4' : 'w-full h-10 px-4'
            } rounded-xl bg-black border border-[#1C1C22] hover:border-[#2A2A32] text-xs font-semibold text-[#F4F4F6] transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap`}
          >
            {hasEquippable ? 'Later' : 'Continue'}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
