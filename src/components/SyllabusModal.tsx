import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Check, ListChecks, Play, Search, X } from 'lucide-react';
import { getStageDayLabel, isTopicDue } from '../lib/srs';
import type { TopicCard } from '../types/topic';

interface SyllabusModalProps {
  topics: TopicCard[];
  coveredTopicIds: string[];
  virtualToday: Date;
  onToggleCovered: (topicId: string) => void;
  onRecallTopic: (topicId: string) => void;
  onClose: () => void;
}

type CoverageFilter = 'all' | 'remaining' | 'covered';

export function SyllabusModal({
  topics,
  coveredTopicIds,
  virtualToday,
  onToggleCovered,
  onRecallTopic,
  onClose,
}: SyllabusModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [coverageFilter, setCoverageFilter] = useState<CoverageFilter>('all');

  const coveredSet = useMemo(() => new Set(coveredTopicIds), [coveredTopicIds]);

  const totalTopics = topics.length;
  const coveredCount = useMemo(
    () => topics.filter((t) => coveredSet.has(t.id)).length,
    [coveredSet, topics]
  );
  const completionPercent =
    totalTopics > 0 ? Math.round((coveredCount / totalTopics) * 100) : 0;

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

  const groupedCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const map = new Map<string, TopicCard[]>();

    for (const topic of topics) {
      const isCovered = coveredSet.has(topic.id);
      if (coverageFilter === 'covered' && !isCovered) continue;
      if (coverageFilter === 'remaining' && isCovered) continue;
      if (
        q &&
        !topic.title.toLowerCase().includes(q) &&
        !topic.category.toLowerCase().includes(q)
      ) {
        continue;
      }

      const category = topic.category.trim() || 'General';
      const existing = map.get(category);
      if (existing) {
        existing.push(topic);
      } else {
        map.set(category, [topic]);
      }
    }

    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([category, items]) => ({
        category,
        items: items.sort((a, b) => a.title.localeCompare(b.title)),
        coveredInCategory: items.filter((t) => coveredSet.has(t.id)).length,
      }));
  }, [coverageFilter, coveredSet, searchQuery, topics]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Syllabus & Covered Topics Map"
    >
      <motion.div
        initial={{ opacity: 0, y: 32, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 20, scale: 0.98 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="w-full sm:max-w-2xl h-[90dvh] sm:h-auto sm:max-h-[85vh] bg-[#0A0A0C] border-t sm:border border-[#1C1C22] rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Header */}
        <header className="shrink-0 px-4 sm:px-5 pt-4 pb-3.5 border-b border-[#1C1C22] space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#141418] border border-[#1C1C22] inline-flex items-center justify-center text-[#F4F4F6] shrink-0">
                <ListChecks className="w-4 h-4 opacity-85" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-[#F4F4F6] truncate">
                  Syllabus & Covered Map
                </h2>
                <p className="text-[11px] font-mono tabular-nums text-[#8E8E93]">
                  {coveredCount}/{totalTopics} topics covered · {completionPercent}% complete
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="h-9 w-9 -mr-1 inline-flex items-center justify-center rounded-lg text-[#8E8E93] hover:text-[#F4F4F6] hover:bg-[#141418] transition-colors cursor-pointer shrink-0"
              aria-label="Close syllabus map"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Completion Progress Bar */}
          <div className="space-y-1">
            <div className="h-1.5 w-full bg-[#141418] rounded-full overflow-hidden">
              <motion.div
                className="h-full rounded-full bg-[var(--accent)] shadow-[0_0_12px_var(--accent-glow)]"
                initial={{ width: 0 }}
                animate={{ width: `${completionPercent}%` }}
                transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
          </div>

          {/* Search & Coverage Filter */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[#8E8E93] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search topics or categories..."
                className="w-full h-9 pl-8 pr-8 rounded-lg bg-black border border-[#1C1C22] focus:border-[var(--accent)] text-xs text-[#F4F4F6] placeholder:text-[#63636B] outline-none transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#8E8E93] hover:text-[#F4F4F6] cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div
              className="inline-flex items-center gap-0.5 p-0.5 bg-black border border-[#1C1C22] rounded-lg self-start sm:self-auto"
              role="tablist"
              aria-label="Filter syllabus coverage"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'remaining', label: 'Remaining' },
                  { id: 'covered', label: 'Covered' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={coverageFilter === tab.id}
                  onClick={() => setCoverageFilter(tab.id)}
                  className={`h-8 px-2.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    coverageFilter === tab.id
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[#8E8E93] hover:text-[#F4F4F6]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </header>

        {/* Grouped Checklist Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {groupedCategories.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-xs text-[#8E8E93]">No matching topics in your syllabus.</p>
            </div>
          ) : (
            groupedCategories.map((group) => (
              <div key={group.category} className="space-y-1.5">
                <div className="flex items-center justify-between px-1">
                  <h3 className="text-xs font-semibold text-[#C7C7CC] tracking-tight truncate">
                    {group.category}
                  </h3>
                  <span className="text-[11px] font-mono tabular-nums text-[#8E8E93] shrink-0">
                    {group.coveredInCategory}/{group.items.length}
                  </span>
                </div>

                <div className="bg-black border border-[#1C1C22] rounded-xl divide-y divide-[#1C1C22] overflow-hidden">
                  {group.items.map((topic) => {
                    const checked = coveredSet.has(topic.id);
                    const due = isTopicDue(topic, virtualToday);
                    const mastered = topic.stage >= 5;

                    return (
                      <div
                        key={topic.id}
                        className="px-3 py-2.5 flex items-center justify-between gap-2.5 hover:bg-[#141418] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => onToggleCovered(topic.id)}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer group"
                          role="checkbox"
                          aria-checked={checked}
                        >
                          <span
                            className={`w-5 h-5 rounded-md border inline-flex items-center justify-center transition-all shrink-0 ${
                              checked
                                ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-ink)]'
                                : 'bg-[#0A0A0C] border-[#2A2A32] group-hover:border-[var(--accent)] text-transparent'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </span>

                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-sm font-medium truncate transition-colors ${
                                checked ? 'text-[#C7C7CC]' : 'text-[#F4F4F6]'
                              }`}
                            >
                              {topic.title}
                            </p>
                            <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums mt-0.5">
                              <span
                                className={
                                  mastered || due ? 'text-[var(--secondary)]' : 'text-[#8E8E93]'
                                }
                              >
                                {mastered ? 'Mastered' : getStageDayLabel(topic.stage)}
                              </span>
                              {due && !mastered && (
                                <>
                                  <span className="text-[#3C3C44]" aria-hidden="true">
                                    ·
                                  </span>
                                  <span className="text-[var(--secondary)]">Due</span>
                                </>
                              )}
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onRecallTopic(topic.id);
                          }}
                          className="h-7 px-2.5 rounded-lg border border-[#1C1C22] hover:border-[var(--accent-border)] text-[11px] font-semibold text-[#C7C7CC] hover:text-[var(--accent)] inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Play className="w-2.5 h-2.5 fill-current" />
                          <span>Recall</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
