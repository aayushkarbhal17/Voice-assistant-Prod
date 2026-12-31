import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award } from 'lucide-react';
import { api } from '../api/client';
import type { CallQualityReview } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';
import { AlertBanner, EmptyState, PageHeader, Panel } from '../components/ui';

export function QualityReviewPage() {
  const [reviews, setReviews] = useState<CallQualityReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .listQualityReviews()
      .then(setReviews)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'Failed to load quality reviews.'),
      )
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Option C • Evidence-Based QA"
        title="Call Quality Review"
        description="Deterministic scoring across Factual Accuracy, Policy Compliance, Verification, Tool Execution, and Communication. Every deduction cites exact transcript evidence."
      />

      {error && <AlertBanner tone="error">{error}</AlertBanner>}

      {loading ? (
        <Panel className="p-8 text-sm text-[#5E5C54]">Loading quality evaluations...</Panel>
      ) : reviews.length === 0 ? (
        <EmptyState
          icon={<Award className="h-7 w-7" />}
          title="No Evaluated Calls Yet"
          description="Completed voice calls are automatically audited here without inventing arbitrary scores."
        />
      ) : (
        <div className="space-y-4">
          {reviews.map((rev) => (
            <Panel key={rev.id} className="space-y-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD1C2] pb-3.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Link
                    to={`/dashboard/calls/${rev.call_id}`}
                    className="font-mono text-sm font-semibold text-[#24221F] transition-colors hover:text-[#A34B3D]"
                  >
                    {rev.call_id}
                  </Link>
                  <StatusBadge value={rev.status} />
                </div>

                <div className="text-right">
                  {rev.overall_score !== null ? (
                    <span className="font-serif text-3xl font-semibold text-[#24221F] tabular-nums">
                      {rev.overall_score} <span className="text-base text-[#5E5C54]">/ 100</span>
                    </span>
                  ) : (
                    <span className="font-mono text-xs text-[#5E5C54]">
                      Insufficient transcript to score
                    </span>
                  )}
                </div>
              </div>

              {rev.status === 'scored' && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs">
                  <ScoreBox label="Factual Accuracy" score={rev.factual_accuracy_score} />
                  <ScoreBox label="Policy Compliance" score={rev.policy_compliance_score} />
                  <ScoreBox label="Verification" score={rev.verification_compliance_score} />
                  <ScoreBox label="Tool Execution" score={rev.tool_execution_score} />
                  <ScoreBox label="Communication" score={rev.communication_score} />
                </div>
              )}

              {rev.deductions.length > 0 ? (
                <div className="space-y-2.5">
                  <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#A34B3D]">
                    Transcript Evidence for Deductions
                  </p>
                  {rev.deductions.map((d, idx) => (
                    <div
                      key={idx}
                      className="rounded-[4px] border border-[#A34B3D]/40 bg-[#F7F4EE] p-3 text-xs"
                    >
                      <div className="flex justify-between gap-2 font-mono text-[10px] uppercase text-[#A34B3D]">
                        <span>{d.category.replace(/_/g, ' ')}</span>
                        <span className="shrink-0 tabular-nums">-{d.points_deducted} pts</span>
                      </div>
                      <p className="mt-1 text-[#24221F]">{d.reason}</p>
                      {d.evidence_quote && (
                        <p className="mt-1 break-words font-mono text-[11px] text-[#5E5C54]">
                          Entry #{d.transcript_entry_id ?? '—'}: &ldquo;{d.evidence_quote}&rdquo;
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                rev.status === 'scored' && (
                  <p className="text-xs text-[#5E5C54]">
                    No policy, verification, or tool execution deductions detected in transcript.
                  </p>
                )
              )}
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}

function ScoreBox({ label, score }: { label: string; score: number | null }) {
  return (
    <div className="rounded-[4px] border border-[#DDD1C2] bg-[#F7F4EE] p-3">
      <p className="font-mono text-[10px] uppercase tracking-wider text-[#5E5C54]">{label}</p>
      <p className="mt-1 font-serif text-xl font-semibold text-[#24221F] tabular-nums">
        {score !== null ? `${score} / 20` : '—'}
      </p>
    </div>
  );
}
