import React, { useMemo, useState } from 'react';
import { formatLocalDateKey } from '../lib/srs';

interface HeatmapCardProps {
  activityLog: Record<string, number>;
  virtualToday: Date;
  embedded?: boolean;
}

export function HeatmapCard({
  activityLog,
  virtualToday,
  embedded = false,
}: HeatmapCardProps) {
  const [hoveredInfo, setHoveredInfo] = useState<string | null>(null);

  const { cells, startLabel, endLabel, totalReviews } = useMemo(() => {
    const daysToShow = 90; // Evenly fills 15x6 (mobile), 18x5 (tablet), 30x3 (desktop)
    const startDate = new Date(
      virtualToday.getFullYear(),
      virtualToday.getMonth(),
      virtualToday.getDate() - (daysToShow - 1)
    );

    let total = 0;
    const generated = Array.from({ length: daysToShow }, (_, i) => {
      const cellDate = new Date(
        startDate.getFullYear(),
        startDate.getMonth(),
        startDate.getDate() + i
      );
      const dateStr = formatLocalDateKey(cellDate);
      const count = activityLog[dateStr] || 0;
      total += count;
      return { dateStr, count, isToday: i === daysToShow - 1 };
    });

    return {
      cells: generated,
      startLabel: formatLocalDateKey(startDate),
      endLabel: formatLocalDateKey(virtualToday),
      totalReviews: total,
    };
  }, [activityLog, virtualToday]);

  const getCellStyle = (count: number, isToday: boolean) => {
    const todayRing = isToday
      ? 'ring-1 ring-[var(--accent)] ring-offset-1 ring-offset-[#0A0A0C]'
      : '';
    if (count === 0) return `bg-[#141418] border-[#1E1E26] ${todayRing}`;
    if (count === 1) return `bg-[var(--accent-heat-1)] border-transparent ${todayRing}`;
    if (count === 2) return `bg-[var(--accent-heat-2)] border-transparent ${todayRing}`;
    if (count <= 4) return `bg-[var(--accent-heat-3)] border-transparent ${todayRing}`;
    return `bg-[var(--accent-heat-4)] border-transparent shadow-[0_0_8px_var(--accent-glow)] ${todayRing}`;
  };

  return (
    <section
      aria-label="90-Day Recall Consistency"
      className={
        embedded
          ? 'w-full px-3.5 sm:px-4 py-3'
          : 'w-full bg-[#0A0A0C] border border-[#1C1C22] rounded-xl p-3.5 sm:p-4'
      }
    >
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-1.5 text-xs min-w-0">
          <h2 className="font-semibold text-[#F4F4F6] truncate">90-Day Activity</h2>
          <span aria-hidden="true" className="text-[#3C3C44]">
            ·
          </span>
          <span className="font-mono text-[11px] tabular-nums text-[#8E8E93] whitespace-nowrap">
            {totalReviews} {totalReviews === 1 ? 'recall' : 'recalls'}
          </span>
        </div>

        <div className="flex items-center gap-1 text-[10px] text-[#8E8E93] shrink-0">
          <span>Less</span>
          <span className="w-2 h-2 rounded-[2px] bg-[#141418] border border-[#1E1E26]" />
          <span className="w-2 h-2 rounded-[2px] bg-[var(--accent-heat-1)]" />
          <span className="w-2 h-2 rounded-[2px] bg-[var(--accent-heat-2)]" />
          <span className="w-2 h-2 rounded-[2px] bg-[var(--accent-heat-3)]" />
          <span className="w-2 h-2 rounded-[2px] bg-[var(--accent-heat-4)]" />
          <span>More</span>
        </div>
      </div>

      {/* Full-width dynamic 90-day grid (15x6 mobile, 18x5 tablet, 30x3 desktop) */}
      <div className="w-full grid grid-cols-[repeat(15,minmax(0,1fr))] sm:grid-cols-[repeat(18,minmax(0,1fr))] lg:grid-cols-[repeat(30,minmax(0,1fr))] gap-1">
        {cells.map((cell) => {
          const label = `${cell.dateStr} · ${cell.count} ${
            cell.count === 1 ? 'recall' : 'recalls'
          }`;
          return (
            <button
              key={cell.dateStr}
              type="button"
              title={label}
              aria-label={label}
              onMouseEnter={() => setHoveredInfo(label)}
              onFocus={() => setHoveredInfo(label)}
              onClick={() => setHoveredInfo(label)}
              className={`w-full aspect-square rounded-[3px] border ${getCellStyle(
                cell.count,
                cell.isToday
              )} transition-transform duration-150 hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer`}
            />
          );
        })}
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-[#6E6E76] font-mono tabular-nums">
        <span>{startLabel}</span>
        {hoveredInfo && <span className="text-[#8E8E93] truncate">{hoveredInfo}</span>}
        <span>{endLabel}</span>
      </div>
    </section>
  );
}
