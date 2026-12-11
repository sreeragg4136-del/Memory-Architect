import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { formatIntervalLabel, formatShortDate } from '../lib/srs';
import type { GradeRating, ReviewHistoryEntry, TopicCard } from '../types/topic';

interface HistoryViewProps {
  topics: TopicCard[];
  onReviewTopic: (topicId: string) => void;
}

interface FlattenedHistoryItem {
  topicId: string;
  topicTitle: string;
  category: string;
  entry: ReviewHistoryEntry;
}

const RATING_META: Record<GradeRating, { label: string; colorClass: string }> = {
  again: { label: 'Again', colorClass: 'text-[#FF4D6D]' },
  hard: { label: 'Hard', colorClass: 'text-[#8E8E93]' },
  good: { label: 'Good', colorClass: 'text-[#F4F4F6]' },
  easy: { label: 'Easy', colorClass: 'text-[var(--accent)]' },
};

export function HistoryView({ topics, onReviewTopic }: HistoryViewProps) {
  const [ratingFilter, setRatingFilter] = useState<'all' | GradeRating>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const allEntries = useMemo<FlattenedHistoryItem[]>(() => {
    const items: FlattenedHistoryItem[] = [];
    for (const topic of topics) {
      for (const entry of topic.history) {
        items.push({
          topicId: topic.id,
          topicTitle: topic.title,
          category: topic.category,
          entry,
        });
      }
    }
    return items.sort(
      (a, b) =>
        new Date(b.entry.reviewedAt).getTime() - new Date(a.entry.reviewedAt).getTime()
    );
  }, [topics]);

  const filteredEntries = useMemo(() => {
    if (ratingFilter === 'all') return allEntries;
    return allEntries.filter((item) => item.entry.rating === ratingFilter);
  }, [allEntries, ratingFilter]);

  const avgMatch = useMemo(() => {
    if (allEntries.length === 0) return 0;
    const total = allEntries.reduce((sum, item) => sum + item.entry.matchPercent, 0);
    return Math.round(total / allEntries.length);
  }, [allEntries]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-[#F4F4F6] whitespace-nowrap">
            Recall History
          </h1>
          <span className="text-xs text-[#8E8E93] font-mono tabular-nums truncate">
            {allEntries.length} {allEntries.length === 1 ? 'session' : 'sessions'} · {avgMatch}% avg
          </span>
        </div>

        <div
          className="inline-flex items-center gap-0.5 p-0.5 bg-[#0A0A0C] border border-[#1C1C22] rounded-lg overflow-x-auto self-start sm:self-auto"
          role="tablist"
          aria-label="Filter history by rating"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'again', label: 'Again' },
              { id: 'hard', label: 'Hard' },
              { id: 'good', label: 'Good' },
              { id: 'easy', label: 'Easy' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={ratingFilter === tab.id}
              onClick={() => setRatingFilter(tab.id)}
              className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                ratingFilter === tab.id
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[#8E8E93] hover:text-[#F4F4F6]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filteredEntries.length === 0 ? (
        <div className="bg-[#0A0A0C] border border-[#1C1C22] rounded-xl p-8 text-center">
          <p className="text-sm font-medium text-[#F4F4F6]">No recalls yet</p>
          <p className="text-xs text-[#8E8E93] mt-1">
            Complete a recall session to log your progress.
          </p>
        </div>
      ) : (
        <div className="bg-[#0A0A0C] border border-[#1C1C22] rounded-xl divide-y divide-[#1C1C22] overflow-hidden">
          {filteredEntries.map(({ topicId, topicTitle, category, entry }) => {
            const meta = RATING_META[entry.rating];
            const isExpanded = expandedId === entry.id;
            return (
              <div key={entry.id} className="px-4 py-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onReviewTopic(topicId)}
                      className="text-sm font-semibold text-[#F4F4F6] hover:text-[var(--accent)] transition-colors text-left cursor-pointer truncate block max-w-full"
                    >
                      {topicTitle}
                    </button>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#8E8E93] mt-0.5">
                      <span className={`font-semibold ${meta.colorClass}`}>{meta.label}</span>
                      <span aria-hidden="true">·</span>
                      <span>{category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatShortDate(entry.reviewedAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="text-xs font-mono tabular-nums text-[#8E8E93] text-left sm:text-right">
                      <p>
                        S{entry.previousStage}→S{entry.newStage}
                        <span aria-hidden="true"> · </span>
                        {formatIntervalLabel(entry.previousIntervalDays)}→
                        {formatIntervalLabel(entry.newIntervalDays)}
                      </p>
                      <p className="text-[var(--secondary)] mt-0.5">
                        {entry.matchedKeywords}/{entry.totalKeywords} ({entry.matchPercent}%)
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#8E8E93] hover:text-[#F4F4F6] hover:bg-[#141418] transition-colors cursor-pointer"
                      aria-expanded={isExpanded}
                      aria-label={isExpanded ? 'Hide recall attempt' : 'Show recall attempt'}
                    >
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-2.5 pt-2.5 border-t border-[#1C1C22]">
                    <p className="text-xs leading-relaxed text-[#C7C7CC] whitespace-pre-wrap bg-black border border-[#1C1C22] rounded-lg p-3">
                      {entry.typedAttempt || 'No text entered.'}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
