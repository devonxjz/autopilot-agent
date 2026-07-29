"use client";

import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import type { DashboardRun } from "@/src/run/demo-dashboard";
import { getDemoDashboardRun, isValidPullRequestUrl } from "@/src/run/demo-dashboard";

export default function AssuranceDashboard() {
  const [run, setRun] = useState<DashboardRun>(() => getDemoDashboardRun());
  const [prUrl, setPrUrl] = useState(run.change.pullRequestUrl);
  const [objective, setObjective] = useState(run.objective);
  const [pollCount, setPollCount] = useState(0);
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function refresh() {
      const response = await fetch("/api/runs/demo", { cache: "no-store" });
      const next = (await response.json()) as DashboardRun;
      if (!cancelled) {
        setRun((current) => (next.version >= current.version ? next : current));
        setPollCount((value) => value + 1);
      }
    }

    refresh();
    const interval = window.setInterval(refresh, 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, []);

  const validPrUrl = isValidPullRequestUrl(prUrl);
  const validObjective = objective.trim().length >= 20;
  const proposalVerified = run.remediationProposal.status === "VERIFIED";
  const proposalStale = run.approval.status === "INVALIDATED" || run.state === "STALE";
  const approveDisabled =
    !proposalVerified ||
    proposalStale ||
    run.approval.status !== "PENDING" ||
    !validPrUrl ||
    !validObjective;
  const duration = useMemo(() => formatDuration(run.durationMs), [run.durationMs]);

  async function postAction(action: Record<string, string>) {
    setActionError("");
    const response = await fetch("/api/runs/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action),
    });
    if (!response.ok) {
      const body = (await response.json()) as { error?: string };
      setActionError(body.error ?? "Dashboard action failed.");
      return;
    }
    setRun((await response.json()) as DashboardRun);
  }

  function startRun() {
    void postAction({ type: "start", prUrl, objective });
  }

  function rejectPublication() {
    void postAction({ type: "reject" });
  }

  function approvePublication() {
    if (!approveDisabled) {
      void postAction({ type: "approve" });
    }
  }

  function invalidateProposal() {
    void postAction({ type: "invalidate" });
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto flex w-full max-w-[1700px] flex-col gap-5 px-4 py-5 sm:px-6 lg:px-8">
        <header className="flex flex-col gap-4 border-b border-zinc-800 pb-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-sm font-medium uppercase tracking-wide text-cyan-300">
              Autopilot Agent
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-normal text-white sm:text-4xl">
              Assurance Run dashboard
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-zinc-300">
              Judge-facing run state for the checkout regression, verified remediation proposal,
              and exact Draft PR action.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm sm:flex">
            <Metric label="Run" value={run.runId} />
            <Metric label="Version" value={`v${run.version}`} />
            <Metric label="Duration" value={duration} />
          </div>
        </header>

        <section className="grid overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/70 xl:grid-cols-[minmax(0,1.55fr)_minmax(420px,0.75fr)]">
          <Panel title="Start Run" seamless>
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <label className="space-y-2">
                  <span className="text-xs font-medium uppercase tracking-wide text-zinc-400">
                    Pull request URL
                  </span>
                  <input
                    className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-300"
                    value={prUrl}
                    onChange={(event) => setPrUrl(event.target.value)}
                    aria-invalid={!validPrUrl}
                  />
                  <span className={validPrUrl ? "text-xs text-emerald-300" : "text-xs text-amber-300"}>
                    {validPrUrl ? "Valid GitHub PR URL" : "Use a GitHub pull request URL"}
                  </span>
                </label>
                <label className="space-y-2">
                  <span className="text-xs font-medium uppercase tracking-wide text-zinc-400">
                    Objective
                  </span>
                  <textarea
                    className="min-h-24 w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-300"
                    value={objective}
                    onChange={(event) => setObjective(event.target.value)}
                    aria-invalid={!validObjective}
                  />
                  <span className={validObjective ? "text-xs text-emerald-300" : "text-xs text-amber-300"}>
                    {validObjective ? "Objective is specific enough" : "Add a specific release objective"}
                  </span>
                </label>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className="cursor-pointer rounded-md bg-cyan-300 px-4 py-2 text-sm font-semibold text-zinc-950 disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400"
                  onClick={startRun}
                  disabled={!validPrUrl || !validObjective}
                >
                  Start Assurance Run
                </button>
                {actionError ? <span className="text-sm text-amber-300">{actionError}</span> : null}
              </div>
            </Panel>

          <div className="border-t border-zinc-800 xl:border-l xl:border-t-0">
            <Panel title="Run State" seamless>
              <div className="flex items-center justify-between gap-3">
                <span
                  className="rounded-md bg-emerald-400 px-3 py-1 text-sm font-semibold text-zinc-950"
                  data-testid="run-state"
                >
                  {run.state}
                </span>
                <span className="text-xs text-zinc-400">polls: {pollCount}</span>
              </div>
              <dl className="mt-4 grid gap-3 text-sm">
                <KeyValue label="Repository" value={run.change.repository} />
                <KeyValue label="Objective" value={run.objective} testId="run-objective" />
                <KeyValue label="Change" value={run.change.title} />
                <KeyValue label="PR" value={run.change.pullRequestUrl} />
                <KeyValue label="Base" value={`${run.change.baseBranch} @ ${shortSha(run.change.baseSha)}`} />
                <KeyValue label="Head" value={shortSha(run.change.headSha)} />
              </dl>
              <div className="mt-4 grid grid-cols-2 gap-2">
                {(["FAILED", "INCONCLUSIVE", "STALE", "CLEANUP_REQUIRED"] as const).map((state) => (
                  <button
                    key={state}
                    type="button"
                    className="rounded-md border border-zinc-700 px-2 py-2 text-xs font-semibold text-zinc-200"
                    onClick={() => void postAction({ type: "state", state })}
                  >
                    Show {state}
                  </button>
                ))}
              </div>
            </Panel>
          </div>
        </section>

        <section className="grid overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/60 xl:grid-cols-[minmax(0,1.7fr)_minmax(420px,0.8fr)]">
          <div className="divide-y divide-zinc-800">
            <Panel title="Criteria" seamless>
              <div className="grid gap-3 md:grid-cols-3">
                {run.criteria.map((criterion) => (
                  <div key={criterion.id} className="rounded-md border border-zinc-800 bg-zinc-900 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-zinc-500">{criterion.id}</span>
                      <span className="rounded bg-zinc-800 px-2 py-1 text-xs font-semibold text-zinc-100">
                        {criterion.status}
                      </span>
                    </div>
                    <p className="mt-3 text-sm text-zinc-200">{criterion.description}</p>
                  </div>
                ))}
              </div>
            </Panel>

            <Panel title="Run Timeline" seamless>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {run.tasks.map((task) => (
                  <div
                    key={task.id}
                    className="min-h-36 rounded-md border border-zinc-800 bg-zinc-900/80 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <StatusBadge status={task.status} />
                      <span className="text-xs text-zinc-500">{task.criterion}</span>
                    </div>
                    <h3 className="mt-3 text-sm font-medium text-white">{task.title}</h3>
                    <p className="mt-2 text-xs text-zinc-400">
                      Evidence: {task.evidenceIds.length === 0 ? "policy result" : task.evidenceIds.join(", ")}
                    </p>
                  </div>
                ))}
              </div>
            </Panel>

            <Panel title="Evidence" seamless>
              <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
                {run.evidence.map((evidence) => (
                  <a
                    key={evidence.id}
                    href={evidence.uri}
                    className="grid min-h-28 grid-cols-[4.5rem_minmax(0,1fr)] gap-3 rounded-md border border-zinc-800 bg-zinc-900/80 p-3"
                  >
                    <span className="flex h-16 w-16 items-center justify-center rounded border border-zinc-700 bg-zinc-950 text-xs font-semibold text-cyan-300">
                      {evidence.thumbnail ?? evidence.kind.toUpperCase().slice(0, 3)}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-white">{evidence.label}</span>
                      <span className="mt-1 block truncate text-xs text-zinc-400">{evidence.uri}</span>
                      <span className="mt-2 block text-xs text-zinc-500">
                        {evidence.checksum.slice(0, 12)} · {evidence.createdAt}
                      </span>
                    </span>
                  </a>
                ))}
              </div>
            </Panel>
          </div>

          <aside className="divide-y divide-zinc-800 border-t border-zinc-800 xl:border-l xl:border-t-0">
            <Panel title="Recommendation" seamless>
              <div className="space-y-4">
                <div className="rounded-xl border border-rose-500/40 bg-gradient-to-br from-rose-500/20 to-rose-950/20 p-4">
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-rose-200/80">
                    Release recommendation
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <p className="text-2xl font-bold tracking-tight text-rose-200">
                      {run.recommendation.decision}
                    </p>
                    <span className="rounded-full border border-rose-300/30 bg-rose-300/15 px-2.5 py-1 text-xs font-semibold text-rose-100">
                      {run.finding.severity} risk
                    </span>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-rose-100/90">
                    Hold this release until the blocking checkout finding is resolved and verified again.
                  </p>
                </div>
                <Finding finding={run.finding} />
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    What needs attention
                  </p>
                  <ul className="space-y-2 text-sm text-zinc-200">
                    {run.recommendation.unresolvedRisks.map((risk) => (
                      <li key={risk} className="flex gap-2 rounded-lg border border-rose-900/60 bg-rose-950/20 p-3">
                        <span className="mt-0.5 text-rose-300">•</span>
                        <span>{risk}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/80 px-3 py-2.5">
                  <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Evidence status</p>
                  <p className="mt-1 text-xs leading-5 text-zinc-300">{run.recommendation.confidence}</p>
                </div>
              </div>
            </Panel>

            <Panel title="Approval Request" seamless>
              <div className="space-y-3 text-sm">
                <KeyValue label="Repository" value={run.remediationProposal.repository} />
                <KeyValue label="Branch" value={run.remediationProposal.branch} />
                <KeyValue label="Base commit" value={shortSha(run.remediationProposal.baseCommit)} />
                <KeyValue label="Diff summary" value={run.remediationProposal.diffSummary} />
                <KeyValue label="Diff checksum" value={run.remediationProposal.diffChecksum.slice(0, 16)} />
                <KeyValue label="Verification" value={run.remediationProposal.status} />
                <KeyValue label="Evidence" value={run.remediationProposal.verificationEvidenceIds.join(", ")} />
                <KeyValue label="Risk" value={run.approval.risk} />
                <KeyValue label="Expires" value={run.approval.expiresAt} />
                <p className="rounded-md border border-zinc-800 bg-zinc-900 p-3 text-zinc-300">
                  {run.approval.expectedEffect}
                </p>
                {proposalStale ? (
                  <p className="rounded-md border border-amber-800 bg-amber-950/40 p-3 text-amber-200">
                    Proposal changed after verification. Prior approval snapshot invalidated.
                  </p>
                ) : null}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className="rounded-md border border-zinc-700 px-3 py-2 text-sm font-semibold text-zinc-100 disabled:cursor-not-allowed disabled:opacity-50"
                    onClick={rejectPublication}
                    disabled={run.approval.status !== "PENDING"}
                  >
                    Reject Draft PR
                  </button>
                  <button
                    type="button"
                    className="rounded-md bg-cyan-300 px-3 py-2 text-sm font-semibold text-zinc-950 disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400"
                    onClick={approvePublication}
                    disabled={approveDisabled}
                  >
                    Approve Draft PR
                  </button>
                </div>
                <button
                  type="button"
                  className="w-full rounded-md border border-amber-700 px-3 py-2 text-sm font-semibold text-amber-200"
                  onClick={invalidateProposal}
                >
                  Simulate proposal change
                </button>
                <button
                  type="button"
                  className="w-full rounded-md border border-zinc-700 px-3 py-2 text-sm font-semibold text-zinc-200"
                  onClick={() => void postAction({ type: "expire" })}
                >
                  Simulate expiry
                </button>
              </div>
            </Panel>

            <Panel title="Publication Result" seamless>
              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <ResultStatus label="Approval" value={run.approval.status} testId="approval-status" />
                  <ResultStatus label="Publication" value={run.publication.status} testId="publication-status" />
                </div>
                {run.publication.status === "IDLE" ? (
                  <p className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3 text-sm leading-6 text-zinc-300">
                    No publication action has been taken. Review the recommendation and approve or reject the exact Draft PR request.
                  </p>
                ) : null}
                {run.publication.status === "PUBLISHED" && run.publication.draftPrUrl ? (
                  <a
                    className="block rounded-lg border border-emerald-700 bg-emerald-950/40 p-3 font-medium text-emerald-200"
                    href={run.publication.draftPrUrl}
                  >
                    Canonical Draft PR: {run.publication.draftPrUrl}
                  </a>
                ) : null}
                {run.publication.status === "REJECTED" ? (
                  <p className="rounded-md border border-zinc-700 bg-zinc-900 p-3 text-zinc-300">
                    {run.approval.status === "EXPIRED"
                      ? "Expired. No branch or Draft PR was published."
                      : "Rejected. No branch or Draft PR was published."}
                  </p>
                ) : null}
                {run.publication.status === "INVALIDATED" ? (
                  <p className="rounded-md border border-amber-800 bg-amber-950/40 p-3 text-amber-200">
                    Input changed. Approve control remains disabled until re-verification.
                  </p>
                ) : null}
              </div>
            </Panel>

          </aside>
        </section>

        <Panel title="Gate Comment">
          <div
            className="grid gap-4 text-sm lg:grid-cols-[minmax(0,1.35fr)_minmax(360px,0.65fr)]"
            data-testid="gate-comment"
          >
            <p className="whitespace-pre-wrap break-all rounded-lg border border-zinc-800 bg-zinc-900 p-4 leading-6 text-zinc-300">
              {run.gateComment.body}
            </p>
            <div className="grid min-w-0 content-start gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
              <a className="min-w-0 break-all text-cyan-300" href={run.gateComment.runUrl}>
                Demo Run: {run.gateComment.runUrl}
              </a>
              {run.gateComment.evidenceUrls.slice(0, 2).map((url) => (
                <a key={url} className="min-w-0 break-all text-cyan-300" href={url}>
                  Evidence: {url}
                </a>
              ))}
              <a className="min-w-0 break-all text-cyan-300" href={run.gateComment.slsUrl}>
                SLS: {run.gateComment.slsUrl}
              </a>
              <a className="min-w-0 break-all text-cyan-300" href={run.gateComment.draftPrUrl}>
                Draft PR: {run.gateComment.draftPrUrl}
              </a>
            </div>
          </div>
        </Panel>

        <section className="grid gap-3 md:grid-cols-4">
          {run.states.map((state) => (
            <div key={state.state} className="rounded-md border border-zinc-800 bg-zinc-900 p-4">
              <p className="text-sm font-semibold text-white">{state.label}</p>
              <p className="mt-2 text-xs leading-5 text-zinc-400">{state.description}</p>
            </div>
          ))}
        </section>

        <section className="grid gap-3 md:grid-cols-2">
          <Panel title="Model Metadata">
            <dl className="grid gap-3 text-sm">
              <KeyValue label="Provider" value={run.modelMetadata.provider} />
              <KeyValue label="Model" value={run.modelMetadata.model} />
              <KeyValue label="Latency" value={`${run.modelMetadata.latencyMs}ms`} />
              <KeyValue label="Summary" value={run.modelMetadata.decisionSummary} />
            </dl>
          </Panel>
          <Panel title="Tool Metadata">
            <div className="grid gap-2">
              {run.toolMetadata.map((tool) => (
                <div
                  key={`${tool.tool}-${tool.status}-${tool.durationMs}`}
                  className="grid grid-cols-[1fr_auto] gap-3 rounded-md border border-zinc-800 bg-zinc-900 p-3 text-sm"
                >
                  <span>
                    <span className="block font-medium text-white">{tool.tool}</span>
                    <span className="text-xs text-zinc-400">{tool.evidence} evidence records</span>
                  </span>
                  <span className="text-right text-xs text-zinc-400">
                    {tool.status}
                    <br />
                    {formatDuration(tool.durationMs)}
                  </span>
                </div>
              ))}
            </div>
          </Panel>
        </section>
      </div>
    </main>
  );
}

function Panel({
  title,
  children,
  seamless = false,
}: {
  title: string;
  children: ReactNode;
  seamless?: boolean;
}) {
  return (
    <section
      className={
        seamless
          ? "p-5 sm:p-6"
          : "rounded-xl border border-zinc-800 bg-zinc-950/70 p-5 shadow-sm"
      }
    >
      <h2 className="mb-4 text-xs font-semibold uppercase tracking-[0.16em] text-zinc-400">{title}</h2>
      {children}
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="truncate text-sm font-medium text-white">{value}</p>
    </div>
  );
}

function KeyValue({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="min-w-0 truncate text-zinc-200" title={value} data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

function ResultStatus({ label, value, testId }: { label: string; value: string; testId?: string }) {
  const tone =
    value === "PUBLISHED" || value === "APPROVED"
      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
      : value === "REJECTED" || value === "INVALIDATED"
        ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
        : "border-amber-500/40 bg-amber-500/10 text-amber-100";
  return (
    <div className={`rounded-lg border p-3 ${tone}`}>
      <p className="text-xs font-medium uppercase tracking-wide opacity-70">{label}</p>
      <p className="mt-1 text-sm font-semibold" data-testid={testId}>
        {value}
      </p>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const tone =
    status === "PASSED"
      ? "bg-emerald-400 text-zinc-950"
      : status === "FAILED"
        ? "bg-rose-400 text-zinc-950"
        : "bg-amber-300 text-zinc-950";
  return <span className={`rounded px-2 py-1 text-xs font-semibold ${tone}`}>{status}</span>;
}

function Finding({ finding }: { finding: DashboardRun["finding"] }) {
  return (
    <div className="rounded-md border border-rose-900/60 bg-rose-950/30 p-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-rose-200">{finding.title}</p>
        <span className="rounded bg-rose-300 px-2 py-1 text-xs font-semibold text-zinc-950">
          {finding.severity}
        </span>
      </div>
      <p className="mt-2 text-xs text-rose-100/80">{finding.scope}</p>
      <p className="mt-2 text-sm leading-6 text-zinc-300">{finding.rationale}</p>
    </div>
  );
}

function shortSha(value: string) {
  return value.slice(0, 12);
}

function formatDuration(ms: number) {
  if (ms < 1_000) {
    return `${ms}ms`;
  }
  const seconds = Math.round(ms / 1_000);
  if (seconds < 60) {
    return `${seconds}s`;
  }
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
