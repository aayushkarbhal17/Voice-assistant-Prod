import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award } from 'lucide-react';
import { api } from '../api/client';
import type { CallQualityReview } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';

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
      <div className="border-b border-[#D7C7B5] pb-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#A34B3D]">
          Option C • Evidence-Based QA
        </p>
        <h1 className="mt-1 font-serif text-3xl font-semibold text-[#24221F]">
          Call Quality Review
        </h1>
        <p className="mt-1 text-sm text-[#9A9A8A]">
          Deterministic scoring across Factual Accuracy, Policy Compliance, Verification, Tool
          Execution, and Communication. Every deduction cites exact transcript evidence.
        </p>
      </div>

      {error && (
        <div className="border border-[#A34B3D] bg-[#A34B3D]/10 px-4 py-3 text-xs text-[#A34B3D]">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-[#9A9A8A]">Loading quality evaluations...</p>
      ) : reviews.length === 0 ? (
        <div className="border border-dashed border-[#D7C7B5] bg-[#FFFFFF] p-12 text-center">
          <Award className="mx-auto h-7 w-7 text-[#9A9A8A]" />
          <p className="mt-3 font-serif text-xl font-semibold text-[#24221F]">
            No Evaluated Calls Yet
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#9A9A8A]">
            Completed voice calls are automatically audited here without inventing arbitrary scores.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {reviews.map((rev) => (
            <div key={rev.id} className="border border-[#D7C7B5] bg-[#FFFFFF] p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D7C7B5] pb-3">
                <div className="flex items-center gap-3">
                  <Link
                    to={`/dashboard/calls/${rev.call_id}`}
                    className="font-mono text-sm font-semibold text-[#24221F] hover:text-[#A34B3D]"
                  >
                    {rev.call_id}
                  </Link>
                  <StatusBadge value={rev.status} />
                </div>

                <div className="text-right">
                  {rev.overall_score !== null ? (
                    <span className="font-serif text-3xl font-semibold text-[#24221F]">
                      {rev.overall_score} <span className="text-base text-[#9A9A8A]">/ 100</span>
                    </span>
                  ) : (
                    <span className="font-mono text-xs text-[#9A9A8A]">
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
                <div className="space-y-2">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#A34B3D]">
                    Transcript Evidence for Deductions
                  </p>
                  {rev.deductions.map((d, idx) => (
                    <div key={idx} className="border border-[#A34B3D]/40 bg-[#F1EDE5]/60 p-3 text-xs">
                      <div className="flex justify-between font-mono text-[10px] uppercase text-[#A34B3D]">
                        <span>{d.category.replace(/_/g, ' ')}</span>
                        <span>-{d.points_deducted} pts</span>
                      </div>
                      <p className="mt-1 text-[#24221F]">{d.reason}</p>
                      {d.evidence_quote && (
                        <p className="mt-1 font-mono text-[11px] text-[#9A9A8A]">
                          Entry #{d.transcript_entry_id ?? '—'}: &ldquo;{d.evidence_quote}&rdquo;
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                rev.status === 'scored' && (
                  <p className="text-xs text-[#9A9A8A]">
                    No policy, verification, or tool execution deductions detected in transcript.
                  </p>
                )
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ScoreBox({ label, score }: { label: string; score: number | null }) {
  return (
    <div className="border border-[#D7C7B5] bg-[#F1EDE5]/40 p-3">
      <p className="font-mono text-[10px] uppercase text-[#9A9A8A]">{label}</p>
      <p className="mt-1 font-serif text-xl font-semibold text-[#24221F]">
        {score !== null ? `${score} / 20` : '—'}
      </p>
    </div>
  );
}
