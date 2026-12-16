# FCT Election Command Centre (FCT-ECC) — Functional & Security Testing Checklist

Run the automated core calculation & integrity test suite first:
```bash
npx tsx scripts/verify-calculations.ts
```

Then execute the end-to-end verification checklist against your configured Supabase environment (using **Demo Mode** so no test data ever touches Production):

| # | Test Area | Verification Steps | Expected Result |
|---|-----------|--------------------|-----------------|
| 1 | Account Registration & Approval | Self-register a new account via Staff Sign In modal. | Profile created with `role_code = 'public_viewer'`, `approval_status = 'pending'`, `is_active = false`. Zero staff privileges granted until Admin approves. |
| 2 | Authentication & Immediate Deactivation | Sign in as Officer, then deactivate account from Admin Console in another browser. | Next RPC or write from Officer's existing session is rejected by PostgreSQL RLS/RPC immediately. |
| 3 | User Permissions & Anti-Escalation | Attempt as Administrator to verify results, reopen declarations, export DB backup, or grant Super Admin permissions. | Blocked in both UI and PostgreSQL `SECURITY DEFINER` RPCs. |
| 4 | Officer Assignments | Assign Officer A to AMAC only; attempt submission for Bwari. | Rejected by `can_submit_for_council` server check. |
| 5 | Backup Officer Activation | Assign Officer B as Backup for AMAC. Attempt submission before activation, then activate via Primary Officer or Admin and retry. | Blocked prior to activation; accepted after activation with audit entry & notification. |
| 6 | Manual Result Submission | Submit single-contest and multi-contest results; save a draft. | Draft remains private in IndexedDB (invisible on public dashboard); submitted consistent results publish immediately. |
| 7 | Cumulative Result Replacement | Submit 5,000 → 12,000 → 21,000 valid votes for AMAC Presidential. | Current total is strictly 21,000 (never 38,000). All 3 versions appear in Admin historical revisions. |
| 8 | Vote Calculations | Verify valid votes, total cast, aggregate turnout, vote share, vote margin, ties, and council contribution %. | Aggregate percentages calculated from aggregate numerators/denominators; zero denominators display `—`; ties display `Tied Lead`. |
| 9 | Numerical Discrepancy Detection | Submit votes where candidate sum ≠ manual valid votes or cast > accredited. | Recorded with `flagged_inconsistent`, clear discrepancy messages shown, excluded from all aggregates, previous valid total preserved. |
| 10 | Downward Correction Approval | Submit 19,000 valid votes after 21,000 accepted. | Requires mandatory correction reason; held in `pending_correction_approval`; previous 21,000 preserved until Admin approves. |
| 11 | Conflicting Submissions | Open two sessions at v1; Session 1 submits v2; Session 2 submits stale base v1. | Session 2 routed to `conflict_pending`; v2 preserved (no last-write-wins) until Admin resolves. |
| 12 | Offline Synchronisation | Disconnect network; view cached public dashboard; queue result in IndexedDB; reconnect. | Shows Offline + cached timestamp; queued entry labelled `Pending synchronisation` (never published); syncs on reconnect after revalidating auth/permissions. |
| 13 | Duplicate Submission Prevention | Replay identical `client_submission_id` RPC payload. | Server returns `{ duplicate: true }` with existing submission ID; no duplicate row or double count. |
| 14 | Official Result Locking & Reopening | Record Official Declaration as Admin; attempt new submission; reopen as Super Admin with reason. | Submissions blocked while locked; Admin cannot reopen; Super Admin reopen unlocks with mandatory reason & permanent audit log. |
| 15 | Demo & Production Isolation | Submit results and incidents in Demo Mode; view Production Public Dashboard in incognito window. | Zero demo records visible on Production; Reset Demo leaves Production untouched. |
| 16 | Public Dashboard & Realtime Updates | Keep Public Dashboard open while submitting an accepted result. | Dashboard KPIs, party bars, council card, and Activity Feed update via Supabase Realtime with zero staff PII exposed. |
| 17 | Report Generation | Export Excel (`.xlsx`), CSV, PDF, and Print view with contest/council/party/status filters. | Files include generation timestamp, reporting coverage, provisional notices, and zero staff PII in public scope. |
| 18 | Final Results Mode | Mark all councils `complete` (no declarations) → still Live Mode; declare all enabled contests → switches to Final Mode; reopen one → reverts to Live Mode. | Automatic Final Mode strictly tracks active official declarations across all enabled contests. |
| 19 | Mobile Responsiveness & TV Mode | Test Result Entry on 375px mobile viewport and TV Presentation Mode on 1920x1080 desktop. | All mobile form controls >= 44px touch target with no horizontal overflow; TV Mode rotates cleanly with large readable tabular numbers. |
