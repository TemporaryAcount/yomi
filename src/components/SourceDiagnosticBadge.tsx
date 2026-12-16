import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  Wrench,
  X,
} from 'lucide-react';
import { type SourceIssueItem, useAiStore } from '../store/aiStore';

interface SourceDiagnosticBadgeProps {
  sourceName?: string;
  onRetry?: () => void;
  compact?: boolean;
}

export const SourceDiagnosticBadge: React.FC<SourceDiagnosticBadgeProps> = ({
  sourceName,
  onRetry,
  compact = false,
}) => {
  const enabled = useAiStore((s) => s.features.sourceDiagnostics);
  const sourceIssues = useAiStore((s) => s.sourceIssues);
  const diagnoseIssueNow = useAiStore((s) => s.diagnoseIssueNow);
  const dismissSourceIssue = useAiStore((s) => s.dismissSourceIssue);

  const [expanded, setExpanded] = useState(!compact);

  const activeIssue: SourceIssueItem | null = useMemo(() => {
    if (!enabled) return null;
    if (sourceName) {
      return sourceIssues[sourceName] ?? null;
    }
    const all = Object.values(sourceIssues).sort(
      (a, b) => b.occurredAt - a.occurredAt
    );
    return all[0] ?? null;
  }, [enabled, sourceIssues, sourceName]);

  if (!enabled || !activeIssue) return null;

  const diag = activeIssue.diagnosis;
  const severityColor =
    diag?.severity === 'critical'
      ? 'text-rose-400 border-rose-500/35 bg-rose-500/10'
      : diag?.severity === 'info'
        ? 'text-sky-400 border-sky-500/35 bg-sky-500/10'
        : 'text-amber-400 border-amber-500/35 bg-amber-500/10';

  return (
    <div className="yomi-card rounded-2xl p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-2 text-left min-w-0 flex-1"
        >
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border shrink-0 ${severityColor}`}
          >
            {activeIssue.diagnosing ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <AlertTriangle className="w-3 h-3" />
            )}
            {activeIssue.diagnosing
              ? `Diagnosing ${activeIssue.sourceName}...`
              : diag?.badgeLabel || `${activeIssue.sourceName} Alert`}
          </span>

          <span
            className="text-xs font-medium truncate"
            style={{ color: 'var(--text-secondary)' }}
          >
            {diag?.friendlySummary || activeIssue.rawError}
          </span>

          {expanded ? (
            <ChevronUp
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: 'var(--text-muted)' }}
            />
          ) : (
            <ChevronDown
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: 'var(--text-muted)' }}
            />
          )}
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-white"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              <RefreshCw className="w-3 h-3" />
              Retry
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss source alert"
            onClick={() => dismissSourceIssue(activeIssue.sourceName)}
            className="p-1 rounded-lg hover:opacity-80"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {expanded && diag && (
        <div
          className="rounded-xl p-3 border space-y-2 text-xs"
          style={{
            backgroundColor: 'var(--bg-primary)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-start gap-2">
            <Wrench
              className="w-3.5 h-3.5 mt-0.5 shrink-0"
              style={{ color: 'var(--accent-primary)' }}
            />
            <div className="space-y-1 flex-1">
              <div className="font-bold">Suggested Fix</div>
              <p style={{ color: 'var(--text-secondary)' }}>
                {diag.suggestedFix}
              </p>
            </div>
          </div>

          {diag.actionSteps.length > 0 && (
            <ul
              className="space-y-1 pl-5 list-disc text-[11px]"
              style={{ color: 'var(--text-muted)' }}
            >
              {diag.actionSteps.map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ul>
          )}

          <div className="flex items-center justify-between pt-1">
            <span
              className="text-[10px]"
              style={{ color: 'var(--text-muted)' }}
            >
              {diag.statusNote || 'Workers AI Source Diagnostics'}
            </span>
            <button
              type="button"
              disabled={activeIssue.diagnosing}
              onClick={() => void diagnoseIssueNow(activeIssue.sourceName)}
              className="text-[11px] font-semibold"
              style={{ color: 'var(--accent-primary)' }}
            >
              Re-analyze
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
