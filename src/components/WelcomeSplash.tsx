import React, { useEffect } from 'react';
import { motion } from 'motion/react';
import {
  getMasteryLevelInfo,
  type AvatarId,
  type RankTitleValue,
} from '../lib/achievements';
import { AvatarBadge } from './AvatarBadge';

interface WelcomeSplashProps {
  equippedAvatar: AvatarId;
  equippedTitle: RankTitleValue;
  streakDays: number;
  xp: number;
  onComplete: () => void;
}

export function WelcomeSplash({
  equippedAvatar,
  equippedTitle,
  streakDays,
  xp,
  onComplete,
}: WelcomeSplashProps) {
  const levelInfo = getMasteryLevelInfo(xp);

  useEffect(() => {
    const timer = window.setTimeout(onComplete, 1200);
    return () => window.clearTimeout(timer);
  }, [onComplete]);

  return (
    <motion.div
      initial={{ opacity: 1 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.02 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      onClick={onComplete}
      className="fixed inset-0 z-[60] bg-black flex items-center justify-center p-6 cursor-pointer select-none"
      role="status"
      aria-label={`Welcome back, ${equippedTitle}`}
    >
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.94 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -10, scale: 0.96 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-xs flex flex-col items-center text-center space-y-4"
      >
        <motion.div
          initial={{ scale: 0.82, rotate: -6 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: 'spring', stiffness: 420, damping: 24 }}
        >
          <AvatarBadge avatarId={equippedAvatar} size="lg" />
        </motion.div>

        <div className="space-y-1">
          <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#8E8E93]">
            Welcome back
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F4F6]">
            {equippedTitle}
          </h1>
        </div>

        {/* Streak & Level Row */}
        <div className="flex items-center justify-center gap-2.5 text-xs font-mono tabular-nums">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0A0A0C] border border-[#1C1C22] text-[#F4F4F6]">
            <span className="emoji-natural text-sm leading-none" aria-hidden="true">
              🔥
            </span>
            <span>
              {streakDays} {streakDays === 1 ? 'Day' : 'Days'} Streak
            </span>
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[var(--secondary-soft)] border border-[var(--secondary-border)] text-[var(--secondary)]">
            Lv.{levelInfo.level}
          </span>
        </div>

        {/* Level Progress Bar */}
        <div className="w-full space-y-1.5 pt-1">
          <div className="h-1.5 w-full bg-[#141418] rounded-full overflow-hidden">
            <motion.div
              className="h-full bg-[var(--accent)] shadow-[0_0_12px_var(--accent-glow)] rounded-full"
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(8, levelInfo.progressPercent)}%` }}
              transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[#8E8E93]">
            <span>RecallForge</span>
            <span>
              {levelInfo.currentLevelXp}/{levelInfo.nextLevelXp} XP
            </span>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
