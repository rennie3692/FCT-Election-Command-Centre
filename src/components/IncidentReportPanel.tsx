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
        .sort((a, b) => a.short_name.localeCompare(b.short_name)),
    [snapshot.areaCouncils, canSubmitForCouncil, env]
  );

  const categories = snapshot.settings.incident_categories;
  const [contestId, setContestId] = useState('');
  const [areaCouncilId, setAreaCouncilId] = useState(authorisedCouncils[0]?.id ?? '');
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
        text: 'Incident submitted. Personal contact details are stripped from public view.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: formatUserFriendlyError(err, 'Could not submit incident report. Please try again.'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <section className="rounded-[10px] border border-[#DEE7E2] bg-white p-4 lg:col-span-5">
        <h1 className="text-[17px] font-semibold text-[#14251F]">Report incident</h1>

        {authorisedCouncils.length === 0 ? (
          <p className="mt-3 text-[13px] text-[#64766D]">
            No Area Council assigned to your account yet. Ask an administrator to assign your council.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="mt-3 space-y-3">
            <div>
              <label htmlFor="incident-contest" className="block text-[12px] font-medium text-[#64766D]">
                Election
              </label>
              <select
                id="incident-contest"
                value={contestId}
                onChange={(e) => setContestId(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-lg border border-[#DEE7E2] bg-white px-3 text-[14px] text-[#14251F] focus:border-[#075B43] focus:outline-none"
              >
                <option value="">General (all elections)</option>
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
              <label htmlFor="incident-council" className="block text-[12px] font-medium text-[#64766D]">
                Area council
              </label>
              <select
                id="incident-council"
                value={areaCouncilId || authorisedCouncils[0]?.id || ''}
                onChange={(e) => setAreaCouncilId(e.target.value)}
                disabled={authorisedCouncils.length <= 1}
                className="mt-1 min-h-[40px] w-full rounded-lg border border-[#DEE7E2] bg-white px-3 text-[14px] text-[#14251F] focus:border-[#075B43] focus:outline-none disabled:bg-[#F6F8F7]"
              >
                {authorisedCouncils.map((ac) => (
                  <option key={ac.id} value={ac.id}>
                    {ac.short_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="incident-category" className="block text-[12px] font-medium text-[#64766D]">
                Incident category
              </label>
              <select
                id="incident-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-lg border border-[#DEE7E2] bg-white px-3 text-[14px] text-[#14251F] focus:border-[#075B43] focus:outline-none"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="incident-desc" className="block text-[12px] font-medium text-[#64766D]">
                Short description
              </label>
              <textarea
                id="incident-desc"
                rows={3}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief factual summary (avoid personal phone numbers or emails)"
                className="mt-1 w-full rounded-lg border border-[#DEE7E2] bg-white px-3 py-2 text-[14px] text-[#14251F] focus:border-[#075B43] focus:outline-none"
              />
            </div>

            {feedback && (
              <div
                role="status"
                className={`rounded-lg border px-3 py-2 text-[13px] font-medium ${
                  feedback.type === 'error'
                    ? 'border-[#DC2626]/30 bg-red-50 text-[#DC2626]'
                    : 'border-[#16845B]/30 bg-[#F6F8F7] text-[#075B43]'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !description.trim()}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#075B43] px-4 text-[14px] font-medium text-white hover:bg-[#054533] disabled:opacity-50"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>{submitting ? 'Submitting...' : 'Submit'}</span>
            </button>
          </form>
        )}
      </section>

      <section className="rounded-[10px] border border-[#DEE7E2] bg-white p-4 lg:col-span-7">
        <h2 className="text-[15px] font-semibold text-[#14251F]">
          Recent incidents {snapshot.incidents.length > 0 ? `(${snapshot.incidents.length})` : ''}
        </h2>

        {snapshot.incidents.length === 0 ? (
          <p className="mt-3 text-[13px] text-[#64766D]">No incidents reported yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-[#DEE7E2]">
            {snapshot.incidents.map((inc) => {
              const council = snapshot.areaCouncils.find((c) => c.id === inc.area_council_id);
              const isConfirmed = inc.confirmation_status === 'confirmed';
              return (
                <li key={inc.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[12px] text-[#64766D]">
                    <div className="flex flex-wrap items-center gap-x-1.5">
                      <span className="font-semibold text-[#14251F]">
                        {council?.short_name ?? 'Council'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{inc.category}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          isConfirmed ? 'text-[#16845B]' : 'text-[#D97706]'
                        }`}
                      >
                        {isConfirmed ? (
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {isConfirmed ? 'Confirmed' : 'Reported'}
                      </span>
                    </div>
                    <time className="font-data text-[11px]">
                      {new Date(inc.reported_at).toLocaleString('en-NG')}
                    </time>
                  </div>
                  <p className="mt-1 text-[13px] text-[#14251F]">{inc.sanitised_public_description}</p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
