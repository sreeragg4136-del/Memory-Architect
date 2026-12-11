import React, { useMemo, useRef, useState } from 'react';
import { ChevronRight, Download, Upload } from 'lucide-react';
import {
  formatIntervalLabel,
  formatRelativeDueLabel,
  getDaysDeltaFromToday,
  getStageLabel,
} from '../lib/srs';
import { toSupabaseRow } from '../lib/storage';
import type { TopicCard } from '../types/topic';

interface ScheduleViewProps {
  topics: TopicCard[];
  virtualToday: Date;
  onReviewTopic: (topicId: string) => void;
  onImportTopics: (imported: TopicCard[]) => void;
}

export function ScheduleView({
  topics,
  virtualToday,
  onReviewTopic,
  onImportTopics,
}: ScheduleViewProps) {
  const [selectedOffset, setSelectedOffset] = useState<number | null>(null);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const calendarDays = useMemo(() => {
    const today = virtualToday;
    return Array.from({ length: 14 }, (_, offset) => {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
      const matching = topics.filter((topic) => {
        const delta = getDaysDeltaFromToday(topic.nextReviewDate, today);
        return offset === 0 ? delta <= 0 : delta === offset;
      });
      return {
        offset,
        weekday:
          offset === 0
            ? 'Today'
            : date.toLocaleDateString(undefined, { weekday: 'short' }),
        dayNum: date.getDate(),
        monthShort: date.toLocaleDateString(undefined, { month: 'short' }),
        count: matching.length,
        topics: matching,
      };
    });
  }, [topics, virtualToday]);

  const dueTodayCount = calendarDays[0]?.count ?? 0;

  const visibleTopics = useMemo(() => {
    if (selectedOffset !== null) {
      return calendarDays[selectedOffset]?.topics ?? [];
    }
    return [...topics].sort(
      (a, b) =>
        new Date(a.nextReviewDate).getTime() - new Date(b.nextReviewDate).getTime()
    );
  }, [calendarDays, selectedOffset, topics]);

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      schemaVersion: 1,
      topics,
      supabaseRows: topics.map((t) => toSupabaseRow(t)),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `recallforge-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const list = Array.isArray(parsed) ? parsed : parsed?.topics;
        if (!Array.isArray(list) || list.length === 0) {
          setImportMessage('No valid topics found.');
          return;
        }
        const valid = list.filter(
          (item) =>
            item &&
            typeof item.id === 'string' &&
            typeof item.title === 'string' &&
            typeof item.definition === 'string'
        ) as TopicCard[];
        if (valid.length === 0) {
          setImportMessage('Invalid topic format.');
          return;
        }
        onImportTopics(valid);
        setImportMessage(`Imported ${valid.length} topics.`);
      } catch {
        setImportMessage('Could not parse JSON file.');
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-4">
      {/* Concise Header */}
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="text-xl font-bold tracking-tight text-[#F4F4F6]">Review Schedule</h1>
        <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#8E8E93] whitespace-nowrap">
          <span className="text-[var(--secondary)] font-medium">{dueTodayCount} due</span>
          <span aria-hidden="true" className="text-[#3C3C44]">·</span>
          <span>{topics.length} total</span>
          {selectedOffset !== null && (
            <>
              <span aria-hidden="true" className="text-[#3C3C44]">·</span>
              <button
                type="button"
                onClick={() => setSelectedOffset(null)}
                className="text-[var(--accent)] hover:underline cursor-pointer"
              >
                All dates
              </button>
            </>
          )}
        </div>
      </div>

      {/* 14-Day Interactive Date Strip */}
      <section aria-label="14-day schedule">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {calendarDays.map((day) => {
            const isSelected = selectedOffset === day.offset;
            const hasDue = day.count > 0;
            return (
              <button
                key={day.offset}
                type="button"
                onClick={() =>
                  setSelectedOffset((prev) => (prev === day.offset ? null : day.offset))
                }
                className={`min-w-[64px] min-h-[70px] px-2 py-2 rounded-xl border flex flex-col items-center justify-between transition-all active:scale-[0.97] shrink-0 cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)] shadow-[0_0_14px_var(--accent-glow)]'
                    : 'bg-[#0A0A0C] border-[#1C1C22] hover:border-[#2A2A34] text-[#F4F4F6]'
                }`}
              >
                <span
                  className={`text-[11px] font-medium ${
                    isSelected ? 'opacity-80' : 'text-[#8E8E93]'
                  }`}
                >
                  {day.weekday}
                </span>
                <span className="font-mono text-base font-semibold tabular-nums">
                  {day.dayNum}
                </span>
                <span
                  className={`text-[10px] font-mono tabular-nums ${
                    isSelected
                      ? 'font-semibold'
                      : hasDue
                        ? 'text-[var(--secondary)]'
                        : 'text-[#5A5A63]'
                  }`}
                >
                  {day.count} due
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Scheduled Topics + Compact Backup Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <section className="lg:col-span-8">
          <div className="flex items-center justify-between gap-2 mb-2 px-0.5">
            <h2 className="text-sm font-semibold text-[#F4F4F6]">
              {selectedOffset === null
                ? 'Upcoming Reviews'
                : `${calendarDays[selectedOffset].weekday}, ${calendarDays[selectedOffset].monthShort} ${calendarDays[selectedOffset].dayNum}`}
            </h2>
            <span className="text-xs font-mono tabular-nums text-[#8E8E93]">
              {visibleTopics.length}
            </span>
          </div>

          {visibleTopics.length === 0 ? (
            <div className="bg-[#0A0A0C] border border-[#1C1C22] rounded-xl p-7 text-center">
              <p className="text-xs text-[#8E8E93]">No reviews scheduled.</p>
            </div>
          ) : (
            <div className="bg-[#0A0A0C] border border-[#1C1C22] rounded-xl divide-y divide-[#1C1C22] overflow-hidden">
              {visibleTopics.map((topic) => (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => onReviewTopic(topic.id)}
                  className="w-full px-4 py-3 hover:bg-[#141418] transition-colors flex items-center justify-between gap-4 text-left cursor-pointer min-h-[54px]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#F4F4F6] truncate">{topic.title}</p>
                    <div className="flex items-center gap-1.5 text-[11px] text-[#8E8E93] mt-0.5 truncate">
                      <span className="text-[var(--secondary)] font-medium truncate">
                        {topic.category}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums shrink-0">
                        {getStageLabel(topic.stage)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums shrink-0">
                        {formatIntervalLabel(topic.intervalDays)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs font-mono tabular-nums text-[#C7C7CC]">
                      {formatRelativeDueLabel(topic.nextReviewDate, virtualToday)}
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#63636B]" />
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Minimal Backup Panel */}
        <aside className="lg:col-span-4">
          <section className="bg-[#0A0A0C] border border-[#1C1C22] rounded-xl p-4 space-y-3">
            <h2 className="text-sm font-semibold text-[#F4F4F6]">Backup</h2>

            {importMessage && (
              <p className="text-xs text-[var(--accent)] font-medium">{importMessage}</p>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleExportJson}
                className="h-9 px-3 rounded-lg border border-[#1C1C22] hover:border-[var(--accent-border)] bg-[#141418] text-xs font-medium text-[#F4F4F6] hover:text-[var(--accent)] inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 opacity-80 shrink-0" />
                <span>Export</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-9 px-3 rounded-lg border border-[#1C1C22] hover:border-[var(--accent-border)] bg-[#141418] text-xs font-medium text-[#F4F4F6] hover:text-[var(--accent)] inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5 opacity-80 shrink-0" />
                <span>Import</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
