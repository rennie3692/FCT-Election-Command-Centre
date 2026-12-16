import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Send } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { submitIncidentReportRpc } from '../lib/api';
import { formatUserFriendlyError } from '../lib/feedback';
import type { DashboardSnapshot } from '../types/election';

interface IncidentReportPanelProps {
  snapshot: DashboardSnapshot;
  onDataMutated: () => Promise<void>;
}

export const IncidentReportPanel: React.FC<IncidentReportPanelProps> = ({ snapshot, onDataMutated }) => {
  const { canSubmitForCouncil } = useAuth();
  const env = snapshot.environment;

  const authorisedCouncils = useMemo(
    () =>
      snapshot.areaCouncils
        .filter((ac) => ac.is_active && canSubmitForCouncil(env, ac.id))
        .sort((a, b) => a.display_order - b.display_order),
    [snapshot.areaCouncils, canSubmitForCouncil, env]
  );

  const categories = snapshot.settings.incident_categories;
  const [areaCouncilId, setAreaCouncilId] = useState(authorisedCouncils[0]?.id ?? '');
  const [contestId, setContestId] = useState('');
  const [category, setCategory] = useState(categories[0] ?? 'Accreditation issues');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const chosenCouncil = areaCouncilId || authorisedCouncils[0]?.id;
    if (!chosenCouncil || !description.trim()) return;

    setSubmitting(true);
    try {
      await submitIncidentReportRpc({
        environment: env,
        areaCouncilId: chosenCouncil,
        category,
        description: description.trim(),
        contestId: contestId || null,
      });
      setDescription('');
      await onDataMutated();
      setFeedback({
        type: 'success',
        text: 'Incident report submitted successfully. Personal contact details are automatically hidden from public view.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: formatUserFriendlyError(err, 'Unable to submit your incident report right now. Please try again.'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 lg:col-span-5">
        <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
          Report an Incident
        </h1>
        <p className="mt-1.5 text-sm text-[var(--text-muted)]">
          Report delays, accreditation issues, disruptions, equipment problems, or cancellations. Time is recorded automatically.
        </p>

        {authorisedCouncils.length === 0 ? (
          <div className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            Your account is not assigned to an Area Council yet. Please ask an administrator to assign your council.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="incident-council"
                className="block text-sm font-semibold text-[var(--text-primary)]"
              >
                Area Council
              </label>
              <select
                id="incident-council"
                value={areaCouncilId || authorisedCouncils[0]?.id || ''}
                onChange={(e) => setAreaCouncilId(e.target.value)}
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-base text-[var(--text-primary)]"
              >
                {authorisedCouncils.map((ac) => (
                  <option key={ac.id} value={ac.id}>
                    {ac.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="incident-category"
                className="block text-sm font-semibold text-[var(--text-primary)]"
              >
                Type of Incident
              </label>
              <select
                id="incident-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-base text-[var(--text-primary)]"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="incident-contest"
                className="block text-sm font-semibold text-[var(--text-primary)]"
              >
                Related Election (optional)
              </label>
              <select
                id="incident-contest"
                value={contestId}
                onChange={(e) => setContestId(e.target.value)}
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-base text-[var(--text-primary)]"
              >
                <option value="">General / All elections in this council</option>
                {snapshot.contests
                  .filter((c) => c.is_enabled)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="incident-desc"
                className="block text-sm font-semibold text-[var(--text-primary)]"
              >
                What happened?
              </label>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Describe the location and impact clearly. Do not include private phone numbers.
              </p>
              <textarea
                id="incident-desc"
                rows={4}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Write a brief, factual summary..."
                className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 py-2.5 text-base text-[var(--text-primary)]"
              />
            </div>

            {feedback && (
              <div
                role="status"
                className={`rounded-xl border px-4 py-3 text-sm font-medium ${
                  feedback.type === 'error'
                    ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200'
                    : 'border-[#008753]/35 bg-[#008753]/10 text-[#064E3B] dark:text-[#6EE7B7]'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !description.trim()}
              className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#008753] px-5 text-base font-semibold text-white hover:bg-[#064E3B] disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              {submitting ? 'Submitting Report...' : 'Submit Incident Report'}
            </button>
          </form>
        )}
      </section>

      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 lg:col-span-7">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">
          Recent Incidents ({snapshot.incidents.length})
        </h2>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Confirmed findings have been verified by administrators.
        </p>

        {snapshot.incidents.length === 0 ? (
          <p className="mt-6 text-sm text-[var(--text-muted)]">No incidents have been reported yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-[var(--border-subtle)]">
            {snapshot.incidents.map((inc) => {
              const council = snapshot.areaCouncils.find((c) => c.id === inc.area_council_id);
              const isConfirmed = inc.confirmation_status === 'confirmed';
              return (
                <li key={inc.id} className="py-4">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)]">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {council?.name ?? 'Area Council'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{inc.category}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        isConfirmed
                          ? 'text-[#008753] dark:text-[#34D399]'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {isConfirmed ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
                      {isConfirmed ? 'Confirmed' : 'Reported'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <time className="font-data">{new Date(inc.reported_at).toLocaleString('en-NG')}</time>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--text-primary)]">
                    {inc.sanitised_public_description}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
