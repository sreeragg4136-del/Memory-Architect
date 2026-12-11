import React from 'react';
import { motion } from 'motion/react';
import { Lock } from 'lucide-react';
import type { AvatarId } from '../lib/achievements';

interface AvatarBadgeProps {
  avatarId: AvatarId;
  size?: 'sm' | 'md' | 'lg';
  locked?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', { box: string; emoji: string }> = {
  sm: { box: 'w-7 h-7 rounded-lg', emoji: 'text-[15px] leading-none' },
  md: { box: 'w-10 h-10 rounded-xl', emoji: 'text-xl leading-none' },
  lg: { box: 'w-14 h-14 rounded-2xl', emoji: 'text-[28px] leading-none' },
};

export function AvatarBadge({
  avatarId,
  size = 'md',
  locked = false,
  className = '',
}: AvatarBadgeProps) {
  const dims = SIZE_CLASSES[size];

  if (locked) {
    return (
      <div
        className={`${dims.box} bg-[#0A0A0C] border border-[#1C1C22] inline-flex items-center justify-center text-[#5A5A63] shrink-0 ${className}`}
        aria-hidden="true"
      >
        <Lock className={size === 'lg' ? 'w-5 h-5' : 'w-3.5 h-3.5'} />
      </div>
    );
  }

  const baseFrame = `${dims.box} relative bg-[#141418] border border-[var(--secondary-border)] inline-flex items-center justify-center shrink-0 overflow-hidden ${className}`;

  if (avatarId === 'flame') {
    return (
      <div className={baseFrame} aria-hidden="true">
        <motion.span
          animate={{ scale: [1, 1.12, 0.98, 1.08, 1], rotate: [-2.5, 2.5, -1.5, 1.5, -2.5] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
          className={`emoji-natural inline-flex items-center justify-center select-none ${dims.emoji}`}
        >
          🔥
        </motion.span>
      </div>
    );
  }

  if (avatarId === 'sharp_mind') {
    return (
      <div className={baseFrame} aria-hidden="true">
        <motion.span
          animate={{ scale: [1, 1.06, 1], opacity: [0.92, 1, 0.92] }}
          transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
          className={`emoji-natural inline-flex items-center justify-center select-none ${dims.emoji}`}
        >
          🧠
        </motion.span>
      </div>
    );
  }

  if (avatarId === 'neural_crown') {
    return (
      <div className={baseFrame} aria-hidden="true">
        <motion.span
          animate={{ y: [0, -1.5, 0], scale: [1, 1.07, 1] }}
          transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
          className={`emoji-natural inline-flex items-center justify-center select-none ${dims.emoji}`}
        >
          👑
        </motion.span>
      </div>
    );
  }

  if (avatarId === 'mythic_core') {
    return (
      <div
        className={`${dims.box} relative bg-[#141418] border border-[var(--accent-border)] shadow-[0_0_12px_var(--accent-glow)] inline-flex items-center justify-center shrink-0 overflow-hidden ${className}`}
        aria-hidden="true"
      >
        <motion.span
          animate={{ scale: [1, 1.12, 1], rotate: [0, 8, -8, 0] }}
          transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
          className={`emoji-natural inline-flex items-center justify-center select-none ${dims.emoji}`}
        >
          💠
        </motion.span>
      </div>
    );
  }

  return (
    <div className={baseFrame} aria-hidden="true">
      <span className={`emoji-natural inline-flex items-center justify-center select-none ${dims.emoji}`}>
        ⚡
      </span>
    </div>
  );
}
