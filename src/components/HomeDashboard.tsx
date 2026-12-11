import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Edit3,
  ListChecks,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatRelativeDueLabel,
  getDaysDeltaFromToday,
  getStageDayLabel,
  isTopicDue,
  sortDueTopics,
} from '../lib/srs';
import type { TopicCard } from '../types/topic';
import { HeatmapCard } from './HeatmapCard';

interface HomeDashboardProps {
  topics: TopicCard[];
  activityLog: Record<string, number>;
  streakDays: number;
  coveredCount: number;
  virtualToday: Date;
  onStartRecallSession: () => void;
  onRecallTopic: (topicId: string) => void;
  onOpenNewTopic: () => void;
  onEditTopic: (topic: TopicCard) => void;
  onDeleteTopic: (topicId: string) => void;
  onOpenSyllabus: () => void;
}

type TopicFilter = 'due' | 'all' | 'mastered';

const PAGE_SIZE = 15;

export function HomeDashboard({
  topics,
  activityLog,
  streakDays,
  coveredCount,
  virtualToday,
  onStartRecallSession,
  onRecallTopic,
  onOpenNewTopic,
  onEditTopic,
  onDeleteTopic,
  onOpenSyllabus,
}: HomeDashboardProps) {
  // Default to Due (Today) Only to keep Home focused even with 100+ topics
  const [filter, setFilter] = useState<TopicFilter>('due');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const dueTopics = useMemo(
    () => sortDueTopics(topics, virtualToday),
    [topics, virtualToday]
  );

  const masteredCount = useMemo(
    () => topics.filter((t) => t.stage >= 5).length,
    [topics]
  );

  const filteredTopics = useMemo(() => {
    const q = filter === 'due' ? '' : searchQuery.trim().toLowerCase();
    const list = topics.filter((topic) => {
      if (filter === 'due' && !isTopicDue(topic, virtualToday)) return false;
      if (filter === 'mastered' && topic.stage < 5) return false;
      if (
        q &&
        !topic.title.toLowerCase().includes(q) &&
        !topic.category.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    return list.sort((a, b) => {
      const dueA = isTopicDue(a, virtualToday) ? 0 : 1;
      const dueB = isTopicDue(b, virtualToday) ? 0 : 1;
      if (dueA !== dueB) return dueA - dueB;
      return a.nextReviewDate.localeCompare(b.nextReviewDate);
    });
  }, [filter, searchQuery, topics, virtualToday]);

  const paginatedTopics = useMemo(
    () => filteredTopics.slice(0, visibleCount),
    [filteredTopics, visibleCount]
  );
  const remainingCount = Math.max(0, filteredTopics.length - paginatedTopics.length);

  const handleSelectFilter = (nextFilter: TopicFilter) => {
    setFilter(nextFilter);
    setVisibleCount(PAGE_SIZE);
    if (nextFilter === 'due') {
      setSearchQuery('');
    }
  };

  const nextDueTopic = dueTopics[0] ?? null;

  return (
    <div className="space-y-3">
      {/* 1. Unified Command Surface: Focus Status + 3-Metric Strip + 90-Day Heatmap */}
      <section
        aria-label="Today's Recall Overview"
        className="bg-[#0A0A0C] border border-[#1C1C22] rounded-xl divide-y divide-[#1C1C22] overflow-hidden"
      >
        {/* Top Row: Primary Focus Status & Action */}
        <div className="px-3.5 sm:px-4 py-3">
          {dueTopics.length > 0 ? (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h1 className="text-sm sm:text-[15px] font-semibold tracking-tight text-[#F4F4F6] truncate">
                  <span>{dueTopics.length} Due Today</span>
                  {nextDueTopic && (
                    <>
                      <span aria-hidden="true" className="mx-1.5 text-[#3C3C44]">
                        ·
                      </span>
                      <span className="text-xs sm:text-sm font-medium text-[var(--secondary)]">
                        {nextDueTopic.title}
                      </span>
                    </>
                  )}
                </h1>
              </div>

              <button
                type="button"
                onClick={onStartRecallSession}
                className="h-8 px-3 sm:px-3.5 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] font-semibold text-xs inline-flex items-center justify-center gap-1.5 hover:bg-[var(--accent-hover)] shadow-[0_0_16px_var(--accent-glow)] active:scale-[0.97] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>Start Recall</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <h1 className="text-sm sm:text-[15px] font-semibold tracking-tight text-[#F4F4F6] inline-flex items-center gap-2 min-w-0 truncate">
                <CheckCircle2 className="w-4 h-4 opacity-75 shrink-0" />
                <span className="truncate">All Caught Up Today</span>
              </h1>

              <button
                type="button"
                onClick={onOpenNewTopic}
                className="h-8 px-3 rounded-lg border border-[#24242C] hover:border-[var(--accent)] bg-[#141418] text-xs font-semibold text-[#F4F4F6] hover:text-[var(--accent)] inline-flex items-center justify-center gap-1 transition-all active:scale-[0.97] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          )}
        </div>

        {/* Middle Row: Compact Unified 3-Metric Bar */}
        <div className="grid grid-cols-3 divide-x divide-[#1C1C22]">
          <div className="px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-[#8E8E93] leading-tight truncate">Streak</p>
              <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-[#F4F4F6] leading-tight mt-0.5">
                {streakDays}
                <span className="text-[11px] font-semibold text-[var(--secondary)] ml-0.5">d</span>
              </p>
            </div>
            <span className="emoji-natural text-sm leading-none shrink-0" aria-hidden="true">
              🔥
            </span>
          </div>

          <div className="px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-[#8E8E93] leading-tight truncate">Mastered</p>
              <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-[var(--secondary)] leading-tight mt-0.5">
                {masteredCount}
              </p>
            </div>
            <span className="emoji-natural text-sm leading-none shrink-0" aria-hidden="true">
              🏆
            </span>
          </div>

          <div className="px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-[#8E8E93] leading-tight truncate">Topics</p>
              <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-white leading-tight mt-0.5">
                {topics.length}
              </p>
            </div>
            <span className="emoji-natural text-sm leading-none shrink-0" aria-hidden="true">
              🎯
            </span>
          </div>
        </div>

        {/* Bottom Row: Seamless Theme-Tinted 90-Day Heatmap */}
        <HeatmapCard activityLog={activityLog} virtualToday={virtualToday} embedded />
      </section>

      {/* 2. Due-First Scannable Topic List + Syllabus Map Button */}
      <section aria-label="Topics" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm font-semibold text-[#F4F4F6] whitespace-nowrap">Topics</h2>
            <button
              type="button"
              onClick={onOpenSyllabus}
              className="h-7 px-2.5 rounded-lg bg-[#0A0A0C] border border-[#1C1C22] hover:border-[var(--accent-border)] text-[11px] font-medium text-[#C7C7CC] hover:text-[var(--accent)] inline-flex items-center gap-1.5 transition-all active:scale-95 whitespace-nowrap cursor-pointer"
              title="Open Syllabus & Covered Topics Checklist"
            >
              <ListChecks className="w-3.5 h-3.5 opacity-80 shrink-0" />
              <span>Syllabus</span>
              <span className="font-mono tabular-nums text-[#8E8E93]">
                {coveredCount}/{topics.length}
              </span>
            </button>
          </div>

          <div
            className="inline-flex items-center gap-0.5 p-0.5 bg-[#0A0A0C] border border-[#1C1C22] rounded-lg"
            role="tablist"
            aria-label="Filter topics"
          >
            {(
              [
                { id: 'due', label: `Due (${dueTopics.length})` },
                { id: 'all', label: `All (${topics.length})` },
                { id: 'mastered', label: 'Mastered' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                onClick={() => handleSelectFilter(tab.id)}
                className={`h-7 px-2.5 rounded-md text-[11px] font-medium transition-all active:scale-95 whitespace-nowrap cursor-pointer ${
                  filter === tab.id
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[#8E8E93] hover:text-[#F4F4F6]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Search bar when viewing All or Mastered so 100+ topics stay effortless */}
        {filter !== 'due' && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#8E8E93] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder="Search topics or categories..."
              className="w-full h-9 pl-8 pr-8 rounded-lg bg-[#0A0A0C] border border-[#1C1C22] focus:border-[var(--accent)] text-xs text-[#F4F4F6] placeholder:text-[#63636B] outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setVisibleCount(PAGE_SIZE);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#8E8E93] hover:text-[#F4F4F6] cursor-pointer"
                aria-label="Clear topic search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {filteredTopics.length === 0 ? (
          <div className="bg-[#0A0A0C] border border-[#1C1C22] rounded-xl p-6 text-center space-y-2">
            <p className="text-xs text-[#8E8E93]">
              {filter === 'due'
                ? 'All caught up for today.'
                : searchQuery
                  ? `No matches for "${searchQuery}".`
                  : 'No topics yet.'}
            </p>
            <div className="flex items-center justify-center gap-3">
              {filter === 'due' && topics.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleSelectFilter('all')}
                  className="text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                >
                  Browse All ({topics.length})
                </button>
              )}
              <button
                type="button"
                onClick={onOpenNewTopic}
                className="text-xs font-semibold text-[#F4F4F6] hover:text-[var(--accent)] hover:underline cursor-pointer"
              >
                + Add Topic
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="bg-[#0A0A0C] border border-[#1C1C22] rounded-xl divide-y divide-[#1C1C22] overflow-hidden">
              {paginatedTopics.map((topic) => {
                const delta = getDaysDeltaFromToday(topic.nextReviewDate, virtualToday);
                const due = delta <= 0;
                const isMastered = topic.stage >= 5;
                const isConfirming = confirmDeleteId === topic.id;

                return (
                  <div
                    key={topic.id}
                    className="px-3.5 sm:px-4 py-2.5 hover:bg-[#141418] transition-colors flex items-center justify-between gap-2.5 min-h-[52px]"
                  >
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-semibold text-[#F4F4F6] truncate">
                        {topic.title}
                      </h3>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#8E8E93] mt-0.5">
                        <span className="truncate">{topic.category}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-mono tabular-nums ${
                            isMastered ? 'text-[var(--secondary)]' : 'text-[#C7C7CC]'
                          }`}
                        >
                          {getStageDayLabel(topic.stage)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-mono tabular-nums ${
                            due ? 'text-[var(--secondary)] font-medium' : 'text-[#6E6E76]'
                          }`}
                        >
                          {formatRelativeDueLabel(topic.nextReviewDate, virtualToday)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onRecallTopic(topic.id)}
                        className={`h-8 px-3 rounded-lg text-xs font-semibold transition-all active:scale-[0.96] cursor-pointer whitespace-nowrap ${
                          due
                            ? 'bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] shadow-[0_0_12px_var(--accent-glow)]'
                            : 'bg-[#141418] border border-[#1C1C22] text-[#F4F4F6] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                        }`}
                      >
                        Recall
                      </button>

                      <button
                        type="button"
                        onClick={() => onEditTopic(topic)}
                        className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#8E8E93] hover:text-[#F4F4F6] transition-all active:scale-95 cursor-pointer"
                        aria-label={`Edit ${topic.title}`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>

                      {isConfirming ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteTopic(topic.id);
                              setConfirmDeleteId(null);
                            }}
                            className="h-7 px-2 rounded-md bg-[#2A1118] text-[#FF4D6D] text-[11px] font-medium cursor-pointer whitespace-nowrap active:scale-95 transition-transform"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-7 px-1.5 text-[11px] text-[#8E8E93] hover:text-[#F4F4F6] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(topic.id)}
                          className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#63636B] hover:text-[#FF4D6D] transition-all active:scale-95 cursor-pointer"
                          aria-label={`Delete ${topic.title}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {remainingCount > 0 && (
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                className="w-full h-9 rounded-xl bg-[#0A0A0C] border border-[#1C1C22] hover:border-[var(--accent-border)] text-xs font-medium text-[#C7C7CC] hover:text-[var(--accent)] inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.99] cursor-pointer"
              >
                <ChevronDown className="w-3.5 h-3.5" />
                <span>
                  Show {Math.min(PAGE_SIZE, remainingCount)} more ({remainingCount} left)
                </span>
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
