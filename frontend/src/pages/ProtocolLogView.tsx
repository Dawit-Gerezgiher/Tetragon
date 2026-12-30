import { useMemo, useState } from 'react';
import { ArrowLeft, Check, Copy, Search, Trash2 } from 'lucide-react';
import type { ProtocolLogEntry } from '../game/types';

interface ProtocolLogViewProps {
  logs: ProtocolLogEntry[];
  title?: string;
  subtitle?: string;
  movesCount?: number;
  onBack?: () => void;
  onClear?: () => void;
}

type FilterKey = 'ALL' | 'MOVES' | 'POWERUPS' | 'ERRORS' | 'LIFECYCLE';

const FILTER_TABS: Array<{ id: FilterKey; label: string }> = [
  { id: 'ALL', label: 'All Events' },
  { id: 'MOVES', label: 'Moves' },
  { id: 'POWERUPS', label: 'Power-Ups' },
  { id: 'ERRORS', label: 'Rejected' },
  { id: 'LIFECYCLE', label: 'Match Events' },
];

function matchesFilter(entry: ProtocolLogEntry, filter: FilterKey): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'MOVES') {
    return entry.type === 'DRAW_LINE' || entry.type === 'MOVE_ACCEPTED' || entry.type === 'TURN_CHANGED';
  }
  if (filter === 'POWERUPS') {
    return entry.type === 'USE_POWERUP' || entry.type === 'POWERUP_ACTIVATED';
  }
  if (filter === 'ERRORS') {
    return entry.type === 'MOVE_REJECTED' || Boolean(entry.errorCode);
  }
  return (
    entry.type === 'STATE_PATCH' ||
    entry.type === 'SUDDEN_DEATH_START' ||
    entry.type === 'MATCH_ENDED' ||
    entry.type === 'EMOTE'
  );
}

export function ProtocolLogView({
  logs,
  title = 'Match Protocol Log',
  subtitle = 'Authoritative record of moves, power-up activations, server patches, and rule rejections.',
  movesCount,
  onBack,
  onClear,
}: ProtocolLogViewProps) {
  const [filter, setFilter] = useState<FilterKey>('ALL');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const stats = useMemo(() => {
    let outbound = 0;
    let inbound = 0;
    let powerUps = 0;
    let rejected = 0;
    for (const e of logs) {
      if (e.direction === 'C->S') outbound += 1;
      else inbound += 1;
      if (e.type === 'POWERUP_ACTIVATED' || e.type === 'USE_POWERUP') powerUps += 1;
      if (e.type === 'MOVE_REJECTED' || e.errorCode) rejected += 1;
    }
    return { total: logs.length, outbound, inbound, powerUps, rejected };
  }, [logs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((e) => {
      if (!matchesFilter(e, filter)) return false;
      if (!q) return true;
      return (
        e.type.toLowerCase().includes(q) ||
        e.summary.toLowerCase().includes(q) ||
        (e.errorCode ?? '').toLowerCase().includes(q)
      );
    });
  }, [logs, filter, query]);

  const handleCopyJson = () => {
    const json = JSON.stringify(filtered, null, 2);
    void navigator.clipboard?.writeText(json).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.1] text-xs font-medium text-slate-300 hover:text-white hover:border-teal-400/50 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Board
              </button>
            )}
            <h2 className="font-display text-xl font-bold text-white">{title}</h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">{subtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleCopyJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.1] text-xs font-medium text-slate-200 hover:border-teal-400/50 disabled:opacity-40 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-teal-300" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy JSON'}
          </button>
          {onClear && (
            <button
              type="button"
              disabled={logs.length === 0}
              onClick={onClear}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.1] text-xs font-medium text-slate-300 hover:text-rose-300 hover:border-rose-400/40 disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Clear
            </button>
          )}
        </div>
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-[#121B2E] border border-white/[0.08] rounded-xl px-4 py-3">
          <div className="text-xs text-slate-400">Logged Events</div>
          <div className="text-xl font-bold font-mono tabular-nums text-white mt-0.5">{stats.total}</div>
        </div>
        <div className="bg-[#121B2E] border border-white/[0.08] rounded-xl px-4 py-3">
          <div className="text-xs text-slate-400">Moves Recorded</div>
          <div className="text-xl font-bold font-mono tabular-nums text-teal-300 mt-0.5">
            {movesCount !== undefined ? movesCount : stats.outbound}
          </div>
        </div>
        <div className="bg-[#121B2E] border border-white/[0.08] rounded-xl px-4 py-3">
          <div className="text-xs text-slate-400">Power-Up Events</div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-300 mt-0.5">{stats.powerUps}</div>
        </div>
        <div className="bg-[#121B2E] border border-white/[0.08] rounded-xl px-4 py-3">
          <div className="text-xs text-slate-400">Rejected Actions</div>
          <div className="text-xl font-bold font-mono tabular-nums text-rose-400 mt-0.5">{stats.rejected}</div>
        </div>
      </div>

      {/* Filters & search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#121B2E] border border-white/[0.08] rounded-lg overflow-x-auto w-fit">
          {FILTER_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer ${
                filter === t.id ? 'bg-[#1D2A44] text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <label className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by message or error…"
            className="w-full pl-8 pr-3 py-2 rounded-lg bg-[#121B2E] border border-white/[0.08] text-xs text-white placeholder:text-slate-500 outline-none focus:border-teal-400"
          />
        </label>
      </div>

      {/* Log entries table */}
      <div className="bg-[#121B2E] border border-white/[0.08] rounded-2xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No protocol entries match this filter yet. Play a move or activate a power-up to inspect events.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06] max-h-[60vh] overflow-y-auto thin-scroll">
            {filtered.map((entry) => {
              const isExpanded = expandedId === entry.id;
              const typeColor =
                entry.type === 'MOVE_REJECTED' || entry.errorCode
                  ? 'text-rose-400'
                  : entry.type === 'SUDDEN_DEATH_START' || entry.type === 'POWERUP_ACTIVATED' || entry.type === 'USE_POWERUP'
                  ? 'text-amber-300'
                  : entry.direction === 'C->S'
                  ? 'text-teal-300'
                  : 'text-slate-200';
              return (
                <div key={entry.id} className="px-4 sm:px-5 py-3">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                    className="w-full text-left flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0 flex flex-col gap-0.5">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-[11px] font-mono text-slate-500">{entry.direction}</span>
                        <span className={`text-xs font-mono font-semibold ${typeColor}`}>{entry.type}</span>
                        {entry.errorCode && (
                          <span className="text-[11px] font-mono text-rose-300">{entry.errorCode}</span>
                        )}
                      </div>
                      <span className="text-xs text-slate-300 break-words">{entry.summary}</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[11px] font-mono tabular-nums text-slate-500">{entry.timestamp}</span>
                      <span className="text-[11px] text-slate-400">{isExpanded ? 'Hide' : 'Payload'}</span>
                    </div>
                  </button>

                  {isExpanded && (
                    <pre className="mt-2.5 p-3 rounded-lg bg-[#0B1220] border border-white/[0.06] text-[11px] font-mono text-slate-300 overflow-x-auto">
                      {JSON.stringify(entry.payload, null, 2)}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
