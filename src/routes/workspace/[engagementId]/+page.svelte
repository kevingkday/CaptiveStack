<script lang="ts">
	import { enhance } from '$app/forms';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	type TabKey =
		| 'overview'
		| 'questions'
		| 'program'
		| 'claims'
		| 'suitability'
		| 'retention'
		| 'report'
		| 'consultant'
		| 'reviewer';

	let activeTab = $state<TabKey>('overview');
	let runningAction = $state<string | null>(null);
	let expandedCoverage = $state<Record<string, boolean>>({});
	let expandedPolicy = $state<Record<string, boolean>>({});
	let showUploadPanel = $state(false);
	let reportPreviewText = $state<string | null>(null);
	let loadingReport = $state(false);
	let durableRunOverride = $state<typeof data.latestStudyRun | undefined>(undefined);
	const durableRunState = $derived(durableRunOverride !== undefined ? durableRunOverride : data.latestStudyRun);
	let durableActionBusy = $state(false);
	let durableMessage = $state<string | null>(null);
	let showPathwayModal = $state(false);
	let selectedPathway = $state<'existing_program' | 'new_program'>('existing_program');

	const engagement = $derived(data.engagement);
	const actuarialRuns = $derived(engagement.actuarialCalculationRuns || []);
	const researchFindings = $derived(engagement.researchArtifacts || []);
	const methodologyReviewsList = $derived(engagement.methodologyReviews || []);

	async function startDurableFeasibility() {
		durableActionBusy = true;
		durableMessage = null;
		try {
			const res = await fetch(`/api/engagements/${engagement.id}/feasibility/start`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ engagementType: selectedPathway })
			});
			const body = await res.json();
			if (res.ok) {
				durableRunOverride = {
					id: body.studyRunId,
					status: body.status,
					engagementType: body.engagementType,
					currentStepLabel: body.currentStepLabel,
					waitingReason: null,
					checkpointSeq: 0,
					startedAt: new Date().toISOString(),
					lastHeartbeatAt: new Date().toISOString(),
					completedAt: null
				};
				showPathwayModal = false;
				durableMessage =
					'Feasibility study started in the background. You can safely close this page and return later.';
			} else {
				durableMessage = body.error || 'Unable to start feasibility study.';
			}
		} catch {
			durableMessage = 'Network error starting feasibility study.';
		} finally {
			durableActionBusy = false;
		}
	}

	async function controlDurableRun(action: 'pause' | 'resume' | 'cancel') {
		if (!durableRunState) return;
		durableActionBusy = true;
		try {
			const res = await fetch(`/api/engagements/${engagement.id}/feasibility/status`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action, studyRunId: durableRunState.id })
			});
			if (res.ok) {
				durableRunOverride = {
					...durableRunState,
					status: action === 'pause' ? 'Paused' : action === 'resume' ? 'Queued' : 'Cancelled'
				};
			}
		} finally {
			durableActionBusy = false;
		}
	}
	const client = $derived(engagement.client);
	const policies = $derived(engagement.policies || []);
	const endorsements = $derived(engagement.endorsements || []);
	const conflicts = $derived(engagement.reconciliationConflicts || []);
	const openConflicts = $derived(conflicts.filter((c) => c.status === 'Open'));
	const documents = $derived(engagement.documents || []);
	const questions = $derived(engagement.missingInfoRequests || []);
	const openQuestions = $derived(questions.filter((q) => q.status === 'Open'));
	const activityEvents = $derived(engagement.activityEvents || []);
	const claimsMetrics = $derived(data.latestClaimsMetrics);
	const layers = $derived(engagement.riskLayerAssessments || []);
	const suitability = $derived(data.latestSuitability);
	const recStruct = $derived(data.parsedRecommendationStructure);
	const retentionScenarios = $derived(data.parsedRetentionScenarios || []);
	const professionalReviews = $derived(engagement.professionalReviews || []);
	const studyAssumptions = $derived(engagement.studyAssumptions || []);
	const studyTaskNodes = $derived(data.studyTaskNodes || []);

	const totalAnnualPremium = $derived(
		policies.reduce((sum, p) => sum + (p.annualPremium || 0), 0)
	);

	// Default tab aligns with active role view when switching views
	$effect(() => {
		if (data.activeView === 'reviewer' && activeTab === 'consultant') {
			activeTab = 'reviewer';
		} else if (data.activeView === 'client' && (activeTab === 'consultant' || activeTab === 'reviewer')) {
			activeTab = 'overview';
		}
	});

	function fmtMoney(val: number | null | undefined): string {
		if (val === null || val === undefined || !Number.isFinite(val)) return '—';
		return new Intl.NumberFormat('en-US', {
			style: 'currency',
			currency: 'USD',
			maximumFractionDigits: 0
		}).format(val);
	}

	function fmtMoneyExact(val: number | null | undefined): string {
		if (val === null || val === undefined || !Number.isFinite(val)) return '—';
		return new Intl.NumberFormat('en-US', {
			style: 'currency',
			currency: 'USD',
			minimumFractionDigits: 2,
			maximumFractionDigits: 2
		}).format(val);
	}

	function fmtPct(val: number | null | undefined): string {
		if (val === null || val === undefined || !Number.isFinite(val)) return 'Unavailable';
		return `${(val * 100).toFixed(1)}%`;
	}

	function suitabilityPlainLabel(cat: string): string {
		switch (cat) {
			case 'SUITABLE':
				return 'Potentially suitable for further captive analysis';
			case 'PARTIAL':
				return 'Potentially suitable for partial retention';
			case 'TRADITIONAL':
				return 'Recommended to remain traditionally insured';
			case 'INSUFFICIENT_INFO':
			default:
				return 'Insufficient information';
		}
	}

	function suitabilityBadgeClass(cat: string): string {
		switch (cat) {
			case 'SUITABLE':
				return 'bg-emerald-50 text-emerald-800 border-emerald-200';
			case 'PARTIAL':
				return 'bg-blue-50 text-blue-800 border-blue-200';
			case 'TRADITIONAL':
				return 'bg-slate-100 text-slate-700 border-slate-200';
			case 'INSUFFICIENT_INFO':
			default:
				return 'bg-amber-50 text-amber-800 border-amber-200';
		}
	}

	function stageBadgeClass(status: string): string {
		switch (status) {
			case 'complete':
				return 'bg-emerald-100 text-emerald-800 border-emerald-200';
			case 'qualified':
				return 'bg-blue-100 text-blue-800 border-blue-200';
			case 'in_progress':
				return 'bg-indigo-100 text-indigo-800 border-indigo-200';
			case 'awaiting_information':
				return 'bg-amber-100 text-amber-800 border-amber-200';
			case 'blocked':
				return 'bg-rose-100 text-rose-800 border-rose-200';
			case 'upcoming':
				return 'bg-slate-100 text-slate-500 border-slate-200 border-dashed';
			default:
				return 'bg-slate-50 text-slate-600 border-slate-200';
		}
	}

	function activityDotClass(severity: string): string {
		switch (severity) {
			case 'success':
				return 'bg-emerald-500';
			case 'warning':
				return 'bg-amber-500';
			case 'action_required':
				return 'bg-rose-500';
			default:
				return 'bg-blue-500';
		}
	}

	function maxYearIncurred(): number {
		const years = claimsMetrics?.byPolicyYear || [];
		if (years.length === 0) return 1;
		return Math.max(1, ...years.map((y: any) => Number(y.totalIncurred || 0)));
	}

	function maxLobIncurred(): number {
		const lobs = claimsMetrics?.byLineOfBusiness || [];
		if (lobs.length === 0) return 1;
		return Math.max(1, ...lobs.map((l: any) => Number(l.totalIncurred || 0)));
	}

	async function loadReportPreview() {
		loadingReport = true;
		try {
			const res = await fetch(`/api/engagements/${engagement.id}/report`);
			if (res.ok) {
				reportPreviewText = await res.text();
			} else {
				reportPreviewText = 'Unable to load report preview at this time.';
			}
		} catch {
			reportPreviewText = 'Unable to load report preview at this time.';
		} finally {
			loadingReport = false;
		}
	}

	function selectTab(tab: TabKey) {
		activeTab = tab;
		if (tab === 'report' && !reportPreviewText) {
			loadReportPreview();
		}
	}
</script>

<svelte:head>
	<title>{client?.name || 'Client Workspace'} — CaptiveStack</title>
</svelte:head>

<div class="min-h-screen bg-slate-50 text-slate-900">
	<!-- Top Navigation Header -->
	<header class="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
		<div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
			<div class="flex items-center gap-3">
				<a
					href="/workspace"
					class="text-sm font-medium text-slate-500 hover:text-slate-900"
				>
					← Engagements
				</a>
				<span class="text-slate-300">/</span>
				<div>
					<div class="flex flex-wrap items-center gap-2">
						<h1 class="text-lg font-semibold text-slate-900">
							{client?.name || 'Prospective Client'}
						</h1>
						<span
							class="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700"
						>
							{data.reportStatusLabel}
						</span>
					</div>
					<p class="text-xs text-slate-500">
						{engagement.title} · {client?.jurisdiction || 'Jurisdiction pending'}
					</p>
				</div>
			</div>

			<div class="flex flex-wrap items-center gap-2">
				<!-- Role View Switcher (only shown to users authorized for multiple views) -->
				{#if data.permissions.allowedViews.length > 1}
					<div
						class="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-medium"
						role="group"
						aria-label="Workspace view mode"
					>
						{#each data.permissions.allowedViews as viewMode}
							<a
								href="?view={viewMode}"
								class="rounded-md px-2.5 py-1 capitalize transition {data.activeView === viewMode
									? 'bg-white text-slate-900 shadow-sm'
									: 'text-slate-600 hover:text-slate-900'}"
							>
								{viewMode === 'reviewer' ? 'Professional Reviewer' : `${viewMode} View`}
							</a>
						{/each}
					</div>
				{/if}

				<!-- Primary Automated Start Assessment Action -->
				{#if data.permissions.canRunAutomatedAssessment}
					{#if data.latestRunStatus === 'Running'}
						<form
							method="POST"
							action="?/pauseAssessment"
							use:enhance={() => {
								runningAction = 'pause';
								return async ({ update }) => {
									runningAction = null;
									await update();
								};
							}}
						>
							<button
								type="submit"
								disabled={runningAction !== null}
								class="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
							>
								{runningAction === 'pause' ? 'Pausing…' : 'Pause Assessment'}
							</button>
						</form>
					{:else}
						<form
							method="POST"
							action="?/startAssessment"
							use:enhance={() => {
								runningAction = 'start';
								return async ({ update }) => {
									runningAction = null;
									await update();
								};
							}}
						>
							<button
								type="submit"
								disabled={runningAction !== null}
								class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-60"
							>
								{#if runningAction === 'start'}
									Running Assessment…
								{:else if data.latestRunStatus === 'Failed' || data.latestRunStatus === 'Paused'}
									Resume / Retry Assessment
								{:else if suitability}
									Refresh Assessment
								{:else}
									Start Assessment
								{/if}
							</button>
						</form>
					{/if}
				{/if}

				<a
					href="/api/engagements/{engagement.id}/report?download=1"
					class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
				>
					Download Report
				</a>

				{#if data.permissions.canRunAutomatedAssessment}
					<button
						type="button"
						onclick={() => (showPathwayModal = !showPathwayModal)}
						class="rounded-lg border border-blue-300 bg-blue-50 px-3.5 py-2 text-sm font-semibold text-blue-900 hover:bg-blue-100"
					>
						Start Feasibility Study
					</button>
				{/if}

				{#if data.permissions.canAccessAdminAgents && data.activeView === 'consultant'}
					<a
						href="/admin/control-centre?engagementId={engagement.id}"
						class="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
					>
						Agent Control Centre
					</a>
					<a
						href="/admin/agents"
						class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
					>
						Admin Settings
					</a>
				{/if}
			</div>
		</div>

		<!-- Primary Section Tabs -->
		<div class="mx-auto max-w-7xl overflow-x-auto px-4 sm:px-6">
			<nav class="-mb-px flex gap-5 border-t border-slate-100 text-sm font-medium" aria-label="Workspace sections">
				<button
					type="button"
					onclick={() => selectTab('overview')}
					class="whitespace-nowrap border-b-2 py-3 transition {activeTab === 'overview'
						? 'border-slate-900 text-slate-900'
						: 'border-transparent text-slate-500 hover:text-slate-800'}"
				>
					Overview
				</button>
				<button
					type="button"
					onclick={() => selectTab('questions')}
					class="flex items-center gap-1.5 whitespace-nowrap border-b-2 py-3 transition {activeTab === 'questions'
						? 'border-slate-900 text-slate-900'
						: 'border-transparent text-slate-500 hover:text-slate-800'}"
				>
					Questions
					{#if openQuestions.length > 0}
						<span class="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
							{openQuestions.length}
						</span>
					{/if}
				</button>
				<button
					type="button"
					onclick={() => selectTab('program')}
					class="whitespace-nowrap border-b-2 py-3 transition {activeTab === 'program'
						? 'border-slate-900 text-slate-900'
						: 'border-transparent text-slate-500 hover:text-slate-800'}"
				>
					Insurance Program
				</button>
				<button
					type="button"
					onclick={() => selectTab('claims')}
					class="whitespace-nowrap border-b-2 py-3 transition {activeTab === 'claims'
						? 'border-slate-900 text-slate-900'
						: 'border-transparent text-slate-500 hover:text-slate-800'}"
				>
					Claims Experience
				</button>
				<button
					type="button"
					onclick={() => selectTab('suitability')}
					class="whitespace-nowrap border-b-2 py-3 transition {activeTab === 'suitability'
						? 'border-slate-900 text-slate-900'
						: 'border-transparent text-slate-500 hover:text-slate-800'}"
				>
					Captive Suitability
				</button>
				<button
					type="button"
					onclick={() => selectTab('retention')}
					class="whitespace-nowrap border-b-2 py-3 transition {activeTab === 'retention'
						? 'border-slate-900 text-slate-900'
						: 'border-transparent text-slate-500 hover:text-slate-800'}"
				>
					Risk Retention
				</button>
				<button
					type="button"
					onclick={() => selectTab('report')}
					class="whitespace-nowrap border-b-2 py-3 transition {activeTab === 'report'
						? 'border-slate-900 text-slate-900'
						: 'border-transparent text-slate-500 hover:text-slate-800'}"
				>
					Report
				</button>

				{#if data.activeView === 'consultant' && data.permissions.canManageReconciliation}
					<button
						type="button"
						onclick={() => selectTab('consultant')}
						class="flex items-center gap-1.5 whitespace-nowrap border-b-2 py-3 transition {activeTab === 'consultant'
							? 'border-indigo-700 text-indigo-900'
							: 'border-transparent text-indigo-600 hover:text-indigo-900'}"
					>
						Consultant Workbench
						{#if openConflicts.length > 0}
							<span class="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800">
								{openConflicts.length}
							</span>
						{/if}
					</button>
				{/if}

				{#if (data.activeView === 'reviewer' || data.activeView === 'consultant') && data.permissions.canSubmitProfessionalReview}
					<button
						type="button"
						onclick={() => selectTab('reviewer')}
						class="whitespace-nowrap border-b-2 py-3 transition {activeTab === 'reviewer'
							? 'border-emerald-700 text-emerald-900'
							: 'border-transparent text-emerald-700 hover:text-emerald-900'}"
					>
						Professional Review
					</button>
				{/if}
			</nav>
		</div>
	</header>

	<main class="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
		<!-- Feedback Banners -->
		{#if showPathwayModal}
			<div class="rounded-2xl border border-blue-200 bg-white p-5 shadow-sm">
				<div class="flex flex-wrap items-start justify-between gap-3">
					<div>
						<h3 class="text-base font-semibold text-slate-900">Start Autonomous Feasibility Study</h3>
						<p class="mt-1 text-xs text-slate-600">
							Runs durably in the background with checkpointing — you can close your browser and return later without losing progress.
						</p>
					</div>
					<button
						type="button"
						onclick={() => (showPathwayModal = false)}
						class="text-xs font-medium text-slate-500 hover:text-slate-900"
					>
						Close
					</button>
				</div>
				<div class="mt-4 grid gap-3 sm:grid-cols-2">
					<label class="flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 {selectedPathway === 'existing_program' ? 'border-slate-900 bg-slate-50' : 'border-slate-200'}">
						<input type="radio" name="pathway" value="existing_program" bind:group={selectedPathway} class="mt-0.5" />
						<div class="text-xs">
							<p class="font-semibold text-slate-900">Existing Insurance Program</p>
							<p class="mt-0.5 text-slate-600">Uses your historical policies, premiums, exposures, and loss runs to model prospective losses and alternative retentions.</p>
						</div>
					</label>
					<label class="flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 {selectedPathway === 'new_program' ? 'border-slate-900 bg-slate-50' : 'border-slate-200'}">
						<input type="radio" name="pathway" value="new_program" bind:group={selectedPathway} class="mt-0.5" />
						<div class="text-xs">
							<p class="font-semibold text-slate-900">New Insurance Program</p>
							<p class="mt-0.5 text-slate-600">Researches comparable risks and establishes defensible probability &amp; severity models without requiring historical policies or loss runs.</p>
						</div>
					</label>
				</div>
				<div class="mt-4 flex justify-end">
					<button
						type="button"
						disabled={durableActionBusy}
						onclick={startDurableFeasibility}
						class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
					>
						{durableActionBusy ? 'Starting…' : 'Launch Background Feasibility Study'}
					</button>
				</div>
			</div>
		{/if}

		{#if durableMessage}
			<div class="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
				{durableMessage}
			</div>
		{/if}

		{#if durableRunState && ['Queued', 'Running', 'Paused', 'WaitingForClient'].includes(durableRunState.status)}
			<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-950">
				<div>
					<span class="font-semibold">
						Background Feasibility Study ({durableRunState.engagementType === 'new_program' ? 'New Program' : 'Existing Program'}): {durableRunState.status}
					</span>
					<p class="mt-0.5 text-indigo-900">
						{durableRunState.currentStepLabel || 'Preparing specialist analysis'} · {durableRunState.checkpointSeq} saved checkpoint(s). Safe to close browser.
					</p>
				</div>
				<div class="flex gap-2">
					{#if durableRunState.status === 'Paused'}
						<button type="button" onclick={() => controlDurableRun('resume')} class="rounded-lg bg-indigo-700 px-3 py-1.5 font-semibold text-white">Resume</button>
					{:else}
						<button type="button" onclick={() => controlDurableRun('pause')} class="rounded-lg border border-indigo-300 bg-white px-3 py-1.5 font-medium text-indigo-900">Pause</button>
					{/if}
					<button type="button" onclick={() => controlDurableRun('cancel')} class="rounded-lg border border-rose-200 bg-white px-3 py-1.5 font-medium text-rose-700">Cancel</button>
				</div>
			</div>
		{/if}

		{#if form?.error}
			<div class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
				{form.error}
			</div>
		{/if}
		{#if form?.assessmentStartedSuccess}
			<div class="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
				Assessment completed. Review the updated findings in Captive Suitability and Report.
			</div>
		{/if}
		{#if form?.questionUpdated}
			<div class="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
				Your response has been saved.
			</div>
		{/if}
		{#if form?.retentionScenarioSaved}
			<div class="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
				Retrospective retention scenario "{form.scenarioName}" calculated and added to the comparison table.
			</div>
		{/if}
		{#if form?.professionalReviewSaved}
			<div class="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
				Professional review record saved.
			</div>
		{/if}
		{#if form?.assumptionSaved}
			<div class="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
				Study assumption saved.
				{#if form.invalidatedReviewsCount && form.invalidatedReviewsCount > 0}
					<strong>{form.invalidatedReviewsCount} prior professional approval(s) were automatically invalidated</strong> due to this material change and now require re-review.
				{/if}
			</div>
		{/if}

		<!-- ========================================================= -->
		<!-- TAB 1: OVERVIEW                                           -->
		<!-- ========================================================= -->
		{#if activeTab === 'overview'}
			<!-- Top Summary Banner -->
			<section class="grid gap-4 lg:grid-cols-3">
				<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
					<div class="flex flex-wrap items-start justify-between gap-3">
						<div>
							<p class="text-xs font-semibold uppercase tracking-wide text-slate-500">
								Current Stage
							</p>
							<h2 class="mt-1 text-xl font-semibold text-slate-900">
								{data.progression.currentStageLabel}
							</h2>
						</div>
						<div class="text-right">
							<p class="text-xs font-medium text-slate-500">Overall Progress</p>
							<p class="text-2xl font-bold text-slate-900">{data.progression.overallProgressPct}%</p>
						</div>
					</div>
					<div class="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
						<div
							class="h-full rounded-full bg-slate-900 transition-all"
							style="width: {data.progression.overallProgressPct}%"
						></div>
					</div>
					<div class="mt-4 rounded-xl border border-blue-100 bg-blue-50/70 p-3.5">
						<p class="text-xs font-semibold uppercase tracking-wide text-blue-800">
							Recommended Next Action
						</p>
						<p class="mt-1 text-sm text-blue-950">{data.progression.recommendedNextAction}</p>
					</div>

					<!-- Key Engagement Snapshot Metrics -->
					<div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
						<div class="rounded-xl border border-slate-100 bg-slate-50 p-3">
							<p class="text-xs text-slate-500">Current Annual Premium</p>
							<p class="mt-1 text-base font-semibold text-slate-900">
								{fmtMoney(totalAnnualPremium)}
							</p>
						</div>
						<div class="rounded-xl border border-slate-100 bg-slate-50 p-3">
							<p class="text-xs text-slate-500">Coverages Reviewed</p>
							<p class="mt-1 text-base font-semibold text-slate-900">{policies.length}</p>
						</div>
						<div class="rounded-xl border border-slate-100 bg-slate-50 p-3">
							<p class="text-xs text-slate-500">Historical Claims</p>
							<p class="mt-1 text-base font-semibold text-slate-900">
								{claimsMetrics?.totalClaims ?? 0}
							</p>
						</div>
						<div class="rounded-xl border border-slate-100 bg-slate-50 p-3">
							<p class="text-xs text-slate-500">Open Questions</p>
							<p class="mt-1 text-base font-semibold text-amber-700">{openQuestions.length}</p>
						</div>
					</div>
				</div>

				<!-- Material Issues Requiring Attention -->
				<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<h3 class="text-sm font-semibold text-slate-900">Items Requiring Attention</h3>
					<div class="mt-3 space-y-2.5 text-sm">
						{#if openConflicts.length > 0}
							<div class="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-900">
								<p class="font-medium">{openConflicts.length} document discrepancy(ies) detected</p>
								<p class="mt-0.5 text-xs text-rose-800">
									Conflicting figures were found between insurance documents and are held for verification.
								</p>
							</div>
						{/if}
						{#if openQuestions.length > 0}
							<div class="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
								<p class="font-medium">{openQuestions.length} outstanding question(s)</p>
								<button
									type="button"
									onclick={() => selectTab('questions')}
									class="mt-1 text-xs font-semibold underline"
								>
									Answer questions →
								</button>
							</div>
						{/if}
						{#if data.dataQualityGate.conditionalLimitations.length > 0}
							<div class="rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-700">
								<p class="font-medium">Assessment qualifications</p>
								<ul class="mt-1 list-disc space-y-1 pl-4 text-xs">
									{#each data.dataQualityGate.conditionalLimitations.slice(0, 3) as lim}
										<li>{lim.message}</li>
									{/each}
								</ul>
							</div>
						{/if}
						{#if openConflicts.length === 0 && openQuestions.length === 0 && data.dataQualityGate.conditionalLimitations.length === 0}
							<p class="text-xs text-slate-500">
								No blocking issues identified. All uploaded records are reconciled.
							</p>
						{/if}
					</div>
				</div>
			</section>

			<!-- 9-Stage Engagement Progression -->
			<section class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div>
						<h3 class="text-base font-semibold text-slate-900">Engagement Roadmap</h3>
						<p class="text-xs text-slate-500">
							Clear step-by-step status from initial document review through professional sign-off.
						</p>
					</div>
				</div>
				<div class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{#each data.progression.stages as st}
						<div
							class="rounded-xl border p-3.5 transition {st.operational
								? 'border-slate-200 bg-white'
								: 'border-dashed border-slate-200 bg-slate-50/80 opacity-85'}"
						>
							<div class="flex items-center justify-between gap-2">
								<span class="text-xs font-semibold text-slate-400">
									Stage {st.stepNumber}
								</span>
								<span
									class="rounded-full border px-2 py-0.5 text-[11px] font-medium {stageBadgeClass(st.status)}"
								>
									{st.statusLabel}
								</span>
							</div>
							<p class="mt-1.5 text-sm font-semibold text-slate-900">{st.label}</p>
							<p class="mt-1 text-xs leading-relaxed text-slate-600">{st.summary}</p>
						</div>
					{/each}
				</div>
			</section>

			<!-- Key Findings & Live Human-Readable Activity Feed -->
			<section class="grid gap-6 lg:grid-cols-2">
				<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<div class="flex items-center justify-between">
						<h3 class="text-base font-semibold text-slate-900">Key Preliminary Findings</h3>
						{#if suitability}
							<button
								type="button"
								onclick={() => selectTab('suitability')}
								class="text-xs font-semibold text-slate-700 hover:underline"
							>
								View full breakdown →
							</button>
						{/if}
					</div>
					{#if suitability}
						<p class="mt-3 text-sm leading-relaxed text-slate-700">
							{suitability.executiveSummary}
						</p>
						{#if recStruct}
							<div class="mt-4 space-y-2 rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-xs">
								<p>
									<span class="font-semibold text-slate-800">Current Arrangement Guidance:</span>
									<span class="text-slate-700"> {recStruct.currentRecommendedArrangement}</span>
								</p>
								<p>
									<span class="font-semibold text-slate-800">Further Feasibility Analysis:</span>
									<span class="font-medium text-slate-900"> {recStruct.furtherFeasibilityRecommended}</span>
								</p>
							</div>
						{/if}
					{:else}
						<p class="mt-3 text-sm text-slate-500">
							Preliminary findings will appear here once documents are reviewed and the assessment completes.
						</p>
					{/if}
				</div>

				<!-- Real Persisted Live Activity Feed -->
				<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<h3 class="text-base font-semibold text-slate-900">Recent Activity</h3>
					<p class="text-xs text-slate-500">
						Actual work completed on your engagement, updated automatically.
					</p>
					{#if activityEvents.length > 0}
						<ol class="mt-4 space-y-3">
							{#each activityEvents.slice(0, 8) as ev}
								<li class="flex items-start gap-3">
									<span
										class="mt-1.5 h-2 w-2 shrink-0 rounded-full {activityDotClass(ev.severity)}"
									></span>
									<div class="min-w-0 flex-1">
										<p class="text-sm font-medium text-slate-800">{ev.headline}</p>
										{#if ev.detail}
											<p class="text-xs text-slate-500">{ev.detail}</p>
										{/if}
										<p class="mt-0.5 text-[11px] text-slate-400">
											{ev.createdAt.slice(0, 16).replace('T', ' ')}
										</p>
									</div>
								</li>
							{/each}
						</ol>
					{:else}
						<p class="mt-4 text-sm text-slate-500">
							No assessment activity recorded yet. Upload your documents or click Start Assessment to begin.
						</p>
					{/if}
				</div>
			</section>
		{/if}

		<!-- ========================================================= -->
		<!-- TAB 2: OUTSTANDING QUESTIONS                              -->
		<!-- ========================================================= -->
		{#if activeTab === 'questions'}
			<section class="space-y-4">
				<div class="flex flex-wrap items-center justify-between gap-3">
					<div>
						<h2 class="text-lg font-semibold text-slate-900">Outstanding Questions</h2>
						<p class="text-sm text-slate-500">
							Answering these questions helps resolve data gaps and improve coverage recommendations.
						</p>
					</div>
					<button
						type="button"
						onclick={() => (showUploadPanel = !showUploadPanel)}
						class="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
					>
						{showUploadPanel ? 'Hide Document Upload' : 'Upload Supporting Document'}
					</button>
				</div>

				{#if showUploadPanel}
					<form
						method="POST"
						action="?/uploadDocument"
						enctype="multipart/form-data"
						class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
					>
						<h3 class="text-sm font-semibold text-slate-900">Upload Supporting Document</h3>
						<div class="mt-3 grid gap-3 sm:grid-cols-3">
							<select
								name="documentCategory"
								class="rounded-lg border border-slate-300 px-3 py-2 text-sm"
							>
								{#each data.documentCategories as cat}
									<option value={cat}>{cat.replace(/_/g, ' ')}</option>
								{/each}
							</select>
							<input
								type="file"
								name="file"
								required
								class="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
							/>
							<button
								type="submit"
								class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
							>
								Upload File
							</button>
						</div>
					</form>
				{/if}

				{#if questions.length === 0}
					<div class="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
						No outstanding questions at this time.
					</div>
				{:else}
					<div class="space-y-3">
						{#each questions as q}
							<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
								<div class="flex flex-wrap items-start justify-between gap-2">
									<div>
										<div class="flex flex-wrap items-center gap-2">
											<span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
												{q.category}
											</span>
											<span
												class="rounded-full px-2.5 py-0.5 text-xs font-medium {q.priority === 'Required'
													? 'bg-rose-50 text-rose-700'
													: 'bg-blue-50 text-blue-700'}"
											>
												{q.priority === 'Required' ? 'Required for full assessment' : 'Helpful context'}
											</span>
											<span class="text-xs text-slate-500">
												{q.canContinueWithout === false
													? 'Blocks affected coverage until answered'
													: 'You can continue with a qualified assessment'}
											</span>
										</div>
										<h3 class="mt-2 text-base font-semibold text-slate-900">{q.question}</h3>
										<p class="mt-1 text-sm text-slate-600">
											<span class="font-medium text-slate-800">Why this is needed:</span> {q.rationale}
										</p>
										{#if q.affectedArea}
											<p class="mt-1 text-xs text-slate-500">
												Affects: {q.affectedArea}
											</p>
										{/if}
									</div>
									<span
										class="rounded-full border px-2.5 py-0.5 text-xs font-semibold {q.status === 'Answered'
											? 'border-emerald-200 bg-emerald-50 text-emerald-700'
											: q.status === 'Unavailable'
												? 'border-slate-200 bg-slate-100 text-slate-600'
												: 'border-amber-200 bg-amber-50 text-amber-800'}"
									>
										{q.status}
									</span>
								</div>

								{#if q.status === 'Open'}
									<form
										method="POST"
										action="?/answerQuestion"
										use:enhance
										class="mt-4 space-y-2 border-t border-slate-100 pt-4"
									>
										<input type="hidden" name="questionId" value={q.id} />
										<textarea
											name="clientResponse"
											rows="2"
											placeholder="Enter the requested information or explain why it is unavailable..."
											class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
										></textarea>
										<div class="flex flex-wrap items-center gap-2">
											<button
												type="submit"
												name="actionMode"
												value="answer"
												class="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
											>
												Save Answer
											</button>
											<button
												type="submit"
												name="actionMode"
												value="unavailable"
												class="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
											>
												Mark Information Unavailable
											</button>
										</div>
									</form>
								{:else if q.clientResponse || q.unavailableReason}
									<div class="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
										<span class="font-medium text-slate-900">Recorded response:</span>
										{q.clientResponse || q.unavailableReason}
									</div>
								{/if}
							</div>
						{/each}
					</div>
				{/if}
			</section>
		{/if}

		<!-- ========================================================= -->
		<!-- TAB 3: INSURANCE PROGRAM                                  -->
		<!-- ========================================================= -->
		{#if activeTab === 'program'}
			<section class="space-y-5">
				<div class="flex flex-wrap items-center justify-between gap-3">
					<div>
						<h2 class="text-lg font-semibold text-slate-900">Reconciled Insurance Program</h2>
						<p class="text-sm text-slate-500">
							Total current annual premium: <strong class="text-slate-900">{fmtMoney(totalAnnualPremium)}</strong> across {policies.length} coverage line(s).
						</p>
					</div>
					<button
						type="button"
						onclick={() => (showUploadPanel = !showUploadPanel)}
						class="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
					>
						{showUploadPanel ? 'Close Upload' : '+ Upload Insurance Document'}
					</button>
				</div>

				{#if showUploadPanel}
					<form
						method="POST"
						action="?/uploadDocument"
						enctype="multipart/form-data"
						class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
					>
						<div class="grid gap-3 sm:grid-cols-3">
							<select name="documentCategory" class="rounded-lg border border-slate-300 px-3 py-2 text-sm">
								{#each data.documentCategories as cat}
									<option value={cat}>{cat.replace(/_/g, ' ')}</option>
								{/each}
							</select>
							<input type="file" name="file" required class="rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
							<button type="submit" class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">
								Upload Document
							</button>
						</div>
					</form>
				{/if}

				<div class="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
					<table class="min-w-full divide-y divide-slate-200 text-left text-sm">
						<thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
							<tr>
								<th class="px-4 py-3">Coverage</th>
								<th class="px-4 py-3">Insurer</th>
								<th class="px-4 py-3">Policy Period</th>
								<th class="px-4 py-3 text-right">Annual Premium</th>
								<th class="px-4 py-3 text-right">Primary Limit</th>
								<th class="px-4 py-3 text-right">Effective Deductible</th>
								<th class="px-4 py-3">Details</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-slate-100">
							{#each policies as pol}
								{@const primaryCov = pol.coverages?.[0]}
								{@const lineConflicts = openConflicts.filter(
									(c) => (c.lineOfBusiness || '').toLowerCase().includes(pol.lineOfBusiness.toLowerCase())
								)}
								<tr class="hover:bg-slate-50/70">
									<td class="px-4 py-3.5 font-medium text-slate-900">
										{pol.lineOfBusiness}
										{#if pol.premiumAllocationType === 'package_total'}
											<span class="ml-1.5 rounded bg-blue-50 px-1.5 py-0.5 text-[11px] text-blue-700">
												Package Total
											</span>
										{:else if pol.premiumAllocationType === 'unallocated'}
											<span class="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-800">
												Allocation Pending
											</span>
										{/if}
										{#if lineConflicts.length > 0}
											<span class="ml-1.5 rounded bg-rose-50 px-1.5 py-0.5 text-[11px] text-rose-700">
												Discrepancy
											</span>
										{/if}
									</td>
									<td class="px-4 py-3.5 text-slate-700">{pol.carrierName}</td>
									<td class="px-4 py-3.5 text-slate-600">
										{pol.policyPeriodStart || '—'} to {pol.policyPeriodEnd || '—'}
									</td>
									<td class="px-4 py-3.5 text-right font-medium text-slate-900">
										{fmtMoney(pol.annualPremium)}
									</td>
									<td class="px-4 py-3.5 text-right text-slate-700">
										{fmtMoney(primaryCov?.limitAmount)}
									</td>
									<td class="px-4 py-3.5 text-right text-slate-700">
										{fmtMoney(primaryCov?.deductibleAmount)}
									</td>
									<td class="px-4 py-3.5">
										<button
											type="button"
											onclick={() => (expandedPolicy[pol.id] = !expandedPolicy[pol.id])}
											class="text-xs font-semibold text-slate-700 hover:underline"
										>
											{expandedPolicy[pol.id] ? 'Hide' : 'Inspect'}
										</button>
									</td>
								</tr>
								{#if expandedPolicy[pol.id]}
									<tr class="bg-slate-50/80">
										<td colspan="7" class="px-6 py-4 text-xs text-slate-700">
											<div class="grid gap-4 sm:grid-cols-2">
												<div>
													<p class="font-semibold text-slate-900">Policy & Source Reference</p>
													<p class="mt-1">Policy #: {pol.policyNumber || 'Not specified'} · Trigger: {pol.coverageTrigger}</p>
													<p>Source citation: {pol.sourcePageRef || 'Policy declarations'}</p>
												</div>
												<div>
													<p class="font-semibold text-slate-900">Key Coverages & Provisions</p>
													<ul class="mt-1 list-disc space-y-1 pl-4">
														{#each pol.coverages || [] as c}
															<li>
																{c.coverageName}: Limit {fmtMoney(c.limitAmount)}, Deductible {fmtMoney(c.deductibleAmount)}
															</li>
														{/each}
													</ul>
												</div>
											</div>
										</td>
									</tr>
								{/if}
							{/each}
						</tbody>
					</table>
				</div>

				{#if endorsements.length > 0}
					<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
						<h3 class="text-sm font-semibold text-slate-900">Material Policy Endorsements</h3>
						<ul class="mt-3 space-y-2 text-sm">
							{#each endorsements as end}
								<li class="rounded-lg border border-slate-100 bg-slate-50 p-3">
									<div class="flex flex-wrap items-center justify-between gap-2">
										<span class="font-medium text-slate-900">
											{end.endorsementNumber} · {end.lineOfBusiness} — {end.title}
										</span>
										<span class="text-xs text-slate-500">
											{end.appliedToCanonical ? 'Applied to current terms' : 'Recorded for reference'}
										</span>
									</div>
									<p class="mt-1 text-xs text-slate-600">{end.effectSummary}</p>
								</li>
							{/each}
						</ul>
					</div>
				{/if}

				<!-- Supporting Documents Inventory -->
				<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<h3 class="text-sm font-semibold text-slate-900">Uploaded Documents ({documents.length})</h3>
					<div class="mt-3 grid gap-2 sm:grid-cols-2">
						{#each documents as doc}
							<div class="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs">
								<div class="min-w-0">
									<p class="truncate font-medium text-slate-800">{doc.fileName}</p>
									<p class="text-slate-500">{doc.documentCategory.replace(/_/g, ' ')}</p>
								</div>
								<span
									class="ml-2 shrink-0 rounded-full px-2 py-0.5 font-medium {doc.parseStatus === 'Parsed'
										? 'bg-emerald-50 text-emerald-700'
										: doc.parseStatus === 'Failed'
											? 'bg-rose-50 text-rose-700'
											: 'bg-slate-200 text-slate-700'}"
								>
									{doc.parseStatus === 'Parsed' ? 'Reviewed' : doc.parseStatus}
								</span>
							</div>
						{/each}
					</div>
				</div>
			</section>
		{/if}

		<!-- ========================================================= -->
		<!-- TAB 4: CLAIMS EXPERIENCE                                  -->
		<!-- ========================================================= -->
		{#if activeTab === 'claims'}
			<section class="space-y-6">
				<div>
					<h2 class="text-lg font-semibold text-slate-900">Historical Claims Experience</h2>
					<p class="text-sm text-slate-500">
						Deterministic summary of verified claims, reserves, and matched historical premiums.
					</p>
				</div>

				{#if !claimsMetrics}
					<div class="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
						Upload historical loss runs and click Start Assessment to generate claims analytics.
					</div>
				{:else}
					<!-- KPI Strip -->
					<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
						<div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
							<p class="text-xs font-medium text-slate-500">Total Net Incurred</p>
							<p class="mt-1 text-2xl font-bold text-slate-900">
								{fmtMoneyExact(claimsMetrics.totalIncurred)}
							</p>
							<p class="mt-1 text-xs text-slate-500">
								{claimsMetrics.totalClaims} claims across {claimsMetrics.yearsAnalyzed} years
							</p>
						</div>
						<div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
							<p class="text-xs font-medium text-slate-500">Outstanding Reserves</p>
							<p class="mt-1 text-2xl font-bold text-slate-900">
								{fmtMoneyExact(claimsMetrics.totalReserve)}
							</p>
							<p class="mt-1 text-xs text-slate-500">
								{claimsMetrics.openClaims} open claims ({claimsMetrics.openReserveRatioPct}% of incurred)
							</p>
						</div>
						<div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
							<p class="text-xs font-medium text-slate-500">Historical Loss Ratio</p>
							{#if claimsMetrics.completeHistoricalLossRatio !== null}
								<p class="mt-1 text-2xl font-bold text-slate-900">
									{fmtPct(claimsMetrics.completeHistoricalLossRatio)}
								</p>
								<p class="mt-1 text-xs text-emerald-700">
									Complete matched basis (100% premium coverage)
								</p>
							{:else}
								<p class="mt-1 text-2xl font-bold text-amber-800">
									{fmtPct(claimsMetrics.matchedPeriodHistoricalLossRatio)}
								</p>
								<p class="mt-1 text-xs text-amber-700">
									Matched-period only ({claimsMetrics.premiumCompletenessPct}% premium completeness — complete ratio unavailable)
								</p>
							{/if}
						</div>
						<div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
							<p class="text-xs font-medium text-slate-500">Large-Loss Concentration</p>
							<p class="mt-1 text-2xl font-bold text-slate-900">
								{claimsMetrics.top3ConcentrationPct}%
							</p>
							<p class="mt-1 text-xs text-slate-500">
								Top 3 claims · Largest: {fmtMoney(claimsMetrics.largestClaim)}
							</p>
						</div>
					</div>

					<!-- Visual Charts (Policy Year & Coverage Line) -->
					<div class="grid gap-6 lg:grid-cols-2">
						<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
							<h3 class="text-sm font-semibold text-slate-900">Incurred Losses by Policy Year</h3>
							<div class="mt-4 space-y-3">
								{#each claimsMetrics.byPolicyYear || [] as yr}
									{@const widthPct = Math.max(2, Math.round((yr.totalIncurred / maxYearIncurred()) * 100))}
									<div>
										<div class="flex justify-between text-xs">
											<span class="font-medium text-slate-700">PY {yr.policyYear} ({yr.claimCount} claims)</span>
											<span class="font-semibold text-slate-900">
												{fmtMoney(yr.totalIncurred)} · LR {fmtPct(yr.lossRatio)}
											</span>
										</div>
										<div class="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
											<div class="h-full rounded-full bg-slate-800" style="width: {widthPct}%"></div>
										</div>
									</div>
								{/each}
							</div>
						</div>

						<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
							<h3 class="text-sm font-semibold text-slate-900">Incurred Losses by Coverage Line</h3>
							<div class="mt-4 space-y-3">
								{#each claimsMetrics.byLineOfBusiness || [] as lob}
									{@const widthPct = Math.max(2, Math.round((lob.totalIncurred / maxLobIncurred()) * 100))}
									<div>
										<div class="flex justify-between text-xs">
											<span class="font-medium text-slate-700">{lob.lineOfBusiness} ({lob.claimCount})</span>
											<span class="font-semibold text-slate-900">
												{fmtMoney(lob.totalIncurred)} · Avg {fmtMoney(lob.averageSeverity)}
											</span>
										</div>
										<div class="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
											<div class="h-full rounded-full bg-blue-600" style="width: {widthPct}%"></div>
										</div>
									</div>
								{/each}
							</div>
						</div>
					</div>

					<!-- Data Limitations Callout -->
					<div class="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950">
						<p class="font-semibold">Calculation Basis & Data Limitations</p>
						<p class="mt-1">
							Loss ratios include allocated loss adjustment expenses (LAE) and are net of recoveries.
							{#if claimsMetrics.confirmedDuplicateCount > 0}
								{claimsMetrics.confirmedDuplicateCount} duplicate claim record(s) were automatically excluded from totals.
							{/if}
							{#if claimsMetrics.excludedPeriodsAndLines?.length > 0}
								Complete historical loss ratio is marked unavailable because {claimsMetrics.excludedPeriodsAndLines.length} policy-year/coverage cells are missing historical premium figures.
							{/if}
						</p>
					</div>
				{/if}
			</section>
		{/if}

		<!-- ========================================================= -->
		<!-- TAB 5: CAPTIVE SUITABILITY                                -->
		<!-- ========================================================= -->
		{#if activeTab === 'suitability'}
			<section class="space-y-5">
				<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<p class="text-xs font-semibold uppercase tracking-wide text-slate-500">
						Preliminary Captive Suitability Assessment
					</p>
					<p class="mt-1 text-xs text-slate-500">
						This is an AI-assisted preliminary assessment for discussion only — not a signed actuarial opinion or completed feasibility study.
					</p>
					{#if suitability}
						<p class="mt-3 text-sm leading-relaxed text-slate-800">{suitability.executiveSummary}</p>
						{#if recStruct}
							<div class="mt-4 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
								<div>
									<p class="text-xs font-semibold uppercase text-slate-500">Current Recommended Arrangement</p>
									<p class="mt-1 text-sm text-slate-800">{recStruct.currentRecommendedArrangement}</p>
								</div>
								<div>
									<p class="text-xs font-semibold uppercase text-slate-500">Further Feasibility Analysis</p>
									<p class="mt-1 text-sm font-semibold text-slate-900">
										{recStruct.furtherFeasibilityRecommended}
									</p>
									{#if recStruct.conditionsBeforeProceeding?.length > 0}
										<ul class="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-600">
											{#each recStruct.conditionsBeforeProceeding as cond}
												<li>{cond}</li>
											{/each}
										</ul>
									{/if}
								</div>
							</div>
						{/if}
					{:else}
						<p class="mt-3 text-sm text-slate-500">
							Click Start Assessment to evaluate each coverage line.
						</p>
					{/if}
				</div>

				<!-- Coverage-by-Coverage Plain-English Cards -->
				<div class="grid gap-4 md:grid-cols-2">
					{#each layers as layer}
						{@const isExpanded = Boolean(expandedCoverage[layer.id])}
						<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
							<div class="flex flex-wrap items-start justify-between gap-2">
								<h3 class="text-base font-semibold text-slate-900">{layer.lineOfBusiness}</h3>
								<span
									class="rounded-full border px-2.5 py-0.5 text-xs font-medium {suitabilityBadgeClass(layer.suitabilityCategory)}"
								>
									{suitabilityPlainLabel(layer.suitabilityCategory)}
								</span>
							</div>
							<p class="mt-2.5 text-sm leading-relaxed text-slate-700">{layer.rationale}</p>
							{#if layer.recommendedStructureHint}
								<p class="mt-2 text-xs font-medium text-slate-600">
									Suggested pathway to explore: <span class="text-slate-900">{layer.recommendedStructureHint}</span>
								</p>
							{/if}

							<button
								type="button"
								onclick={() => (expandedCoverage[layer.id] = !isExpanded)}
								class="mt-3 text-xs font-semibold text-slate-700 hover:underline"
							>
								{isExpanded ? 'Hide supporting details' : 'Show candidate retention & risks'}
							</button>

							{#if isExpanded}
								<div class="mt-3 space-y-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
									<p>
										<span class="font-semibold text-slate-800">Preliminary retention hypothesis:</span>
										{layer.proposedLayerDescription}
									</p>
									{#if layer.keyRisks}
										<p><span class="font-semibold text-slate-800">Key risks:</span> {layer.keyRisks}</p>
									{/if}
									{#if layer.missingDataFlags}
										<p class="text-amber-800">
											<span class="font-semibold">Data limitations:</span> {layer.missingDataFlags}
										</p>
									{/if}
								</div>
							{/if}
						</div>
					{/each}
				</div>
			</section>
		{/if}

		<!-- ========================================================= -->
		<!-- TAB 6: INTERACTIVE RISK RETENTION MODELLING (PHASE 5)     -->
		<!-- ========================================================= -->
		{#if activeTab === 'retention'}
			<section class="space-y-6">
				<div class="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
					<p class="font-semibold">Retrospective Historical Loss Slicing Only</p>
					<p class="mt-1">
						This interactive tool evaluates how alternative deductibles, attachment points, layer limits, and annual aggregate caps would have behaved on your <strong>reported historical claims</strong>. It does not invent ground-up losses where historical claims are net of deductibles, and does not include prospective loss development (IBNR), trend, stochastic simulation, or reinsurance pricing.
					</p>
				</div>

				<form
					method="POST"
					action="?/runRetentionScenario"
					use:enhance={() => {
						runningAction = 'retention';
						return async ({ update }) => {
							runningAction = null;
							await update();
						};
					}}
					class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
				>
					<h3 class="text-base font-semibold text-slate-900">Evaluate a Retention Scenario</h3>
					<div class="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
						<div>
							<label for="scenarioName" class="block text-xs font-medium text-slate-600">Scenario Name</label>
							<input
								id="scenarioName"
								name="scenarioName"
								type="text"
								required
								value="Working Layer $10k–$100k ($350k Agg)"
								class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
							/>
						</div>
						<div>
							<label for="lineOfBusiness" class="block text-xs font-medium text-slate-600">Coverage Line</label>
							<select
								id="lineOfBusiness"
								name="lineOfBusiness"
								class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
							>
								<option value="ALL">All Normalized Lines</option>
								{#each policies as pol}
									<option value={pol.lineOfBusiness}>{pol.lineOfBusiness}</option>
								{/each}
							</select>
						</div>
						<div>
							<label for="basis" class="block text-xs font-medium text-slate-600">Retention Basis</label>
							<select id="basis" name="basis" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
								<option value="per_claim">Per Claim</option>
								<option value="per_occurrence">Per Occurrence (date-grouped)</option>
							</select>
						</div>
						<div>
							<label for="existingDeductible" class="block text-xs font-medium text-slate-600">Existing Deductible ($)</label>
							<input
								id="existingDeductible"
								name="existingDeductible"
								type="number"
								min="0"
								value="10000"
								class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
							/>
						</div>
						<div>
							<label for="proposedDeductible" class="block text-xs font-medium text-slate-600">Proposed Client Deductible ($)</label>
							<input
								id="proposedDeductible"
								name="proposedDeductible"
								type="number"
								min="0"
								value="10000"
								class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
							/>
						</div>
						<div>
							<label for="attachmentPoint" class="block text-xs font-medium text-slate-600">Layer Attachment ($)</label>
							<input
								id="attachmentPoint"
								name="attachmentPoint"
								type="number"
								min="0"
								value="10000"
								class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
							/>
						</div>
						<div>
							<label for="layerLimit" class="block text-xs font-medium text-slate-600">Layer Limit ($ · blank = unlimited)</label>
							<input
								id="layerLimit"
								name="layerLimit"
								type="number"
								min="0"
								value="90000"
								class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
							/>
						</div>
						<div>
							<label for="aggregateRetentionLimit" class="block text-xs font-medium text-slate-600">Annual Aggregate Cap ($ · optional)</label>
							<input
								id="aggregateRetentionLimit"
								name="aggregateRetentionLimit"
								type="number"
								min="0"
								value="350000"
								class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
							/>
						</div>
					</div>
					<div class="mt-4 flex flex-wrap items-center justify-between gap-3">
						<input
							name="coverageRestrictions"
							type="text"
							placeholder="Optional excluded keywords (comma-separated, e.g. flood, cyber)"
							class="w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-xs"
						/>
						<button
							type="submit"
							disabled={runningAction !== null}
							class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
						>
							{runningAction === 'retention' ? 'Calculating…' : 'Calculate Historical Effect'}
						</button>
					</div>
				</form>

				<!-- Scenario Comparison Results -->
				{#if retentionScenarios.length > 0}
					<div class="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
						<table class="min-w-full divide-y divide-slate-200 text-left text-sm">
							<thead class="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
								<tr>
									<th class="px-4 py-3">Scenario</th>
									<th class="px-4 py-3">Coverage</th>
									<th class="px-4 py-3 text-right">Hist. Retained</th>
									<th class="px-4 py-3 text-right">Hist. Transferred</th>
									<th class="px-4 py-3 text-right">Avg / Yr Retained</th>
									<th class="px-4 py-3 text-right">Worst Yr Retained</th>
									<th class="px-4 py-3">Data Suitability</th>
								</tr>
							</thead>
							<tbody class="divide-y divide-slate-100">
								{#each retentionScenarios as sc}
									{@const r = sc.parsedResult}
									<tr>
										<td class="px-4 py-3 font-medium text-slate-900">
											{sc.scenarioName}
											<p class="text-[11px] font-normal text-slate-500">
												{sc.retentionBasis === 'per_occurrence' ? 'Per Occurrence' : 'Per Claim'} · Attach {fmtMoney(sc.attachmentPoint)} · Limit {fmtMoney(sc.layerLimit)} · Agg {fmtMoney(sc.aggregateRetentionLimit)}
											</p>
										</td>
										<td class="px-4 py-3 text-slate-700">{sc.lineOfBusiness}</td>
										<td class="px-4 py-3 text-right font-semibold text-slate-900">
											{fmtMoney(r.totals.totalRetainedByClientAndLayer)}
											<span class="block text-[11px] font-normal text-slate-500">
												({r.totals.retainedSharePct}%)
											</span>
										</td>
										<td class="px-4 py-3 text-right text-slate-700">
											{fmtMoney(r.totals.totalTransferred)}
										</td>
										<td class="px-4 py-3 text-right text-slate-700">
											{fmtMoney(r.totals.averageAnnualTotalRetained)}
										</td>
										<td class="px-4 py-3 text-right font-medium text-slate-900">
											{fmtMoney(r.totals.maxSingleYearTotalRetained)}
										</td>
										<td class="px-4 py-3 text-xs">
											<span
												class="rounded-full px-2 py-0.5 font-medium {sc.dataSuitabilityStatus === 'SUITABLE_FOR_RETROSPECTIVE_ONLY'
													? 'bg-emerald-50 text-emerald-700'
													: 'bg-amber-50 text-amber-800'}"
											>
												{sc.dataSuitabilityStatus === 'SUITABLE_FOR_RETROSPECTIVE_ONLY'
													? 'Retrospective OK'
													: 'Qualified / Censored'}
											</span>
											{#if r.dataFlags?.length > 0}
												<p class="mt-1 text-[11px] text-slate-500">{r.dataFlags[0].message}</p>
											{/if}
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			</section>
		{/if}

		<!-- ========================================================= -->
		<!-- TAB 7: REPORT ACCESS                                      -->
		<!-- ========================================================= -->
		{#if activeTab === 'report'}
			<section class="space-y-4">
				<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<div>
						<span class="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
							{data.reportStatusLabel}
						</span>
						<h2 class="mt-2 text-lg font-semibold text-slate-900">
							Preliminary Captive Suitability Report
						</h2>
						<p class="text-xs text-slate-500">
							AI-assisted preliminary assessment for review and discussion — not a signed actuarial opinion.
						</p>
					</div>
					<div class="flex gap-2">
						<a
							href="/api/engagements/{engagement.id}/report?download=1"
							class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
						>
							Download Markdown Report
						</a>
						<button
							type="button"
							onclick={() => window.print()}
							class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
						>
							Print / Save PDF
						</button>
					</div>
				</div>

				<div class="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
					{#if loadingReport}
						<p class="text-sm text-slate-500">Loading readable report…</p>
					{:else if reportPreviewText}
						<pre class="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-800">{reportPreviewText}</pre>
					{:else}
						<button
							type="button"
							onclick={loadReportPreview}
							class="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700"
						>
							Load Report Preview
						</button>
					{/if}
				</div>
			</section>
		{/if}

		<!-- ========================================================= -->
		<!-- TAB 8: CONSULTANT WORKBENCH (ROLE-GATED)                  -->
		<!-- ========================================================= -->
		{#if activeTab === 'consultant' && data.activeView === 'consultant' && data.permissions.canManageReconciliation}
			<section class="space-y-6">
				<div>
					<h2 class="text-lg font-semibold text-slate-900">Consultant Workbench</h2>
					<p class="text-sm text-slate-500">
						Reconciliation discrepancies, study assumptions, feasibility task graph, and manual controls.
					</p>
				</div>

				<!-- Reconciliation Discrepancies -->
				<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<h3 class="text-sm font-semibold text-slate-900">
						Document Reconciliation Conflicts ({conflicts.length})
					</h3>
					{#if conflicts.length === 0}
						<p class="mt-2 text-xs text-slate-500">No reconciliation conflicts detected.</p>
					{:else}
						<div class="mt-3 space-y-3">
							{#each conflicts as c}
								<div class="rounded-xl border border-slate-200 p-4 text-xs">
									<div class="flex flex-wrap items-center justify-between gap-2">
										<span class="font-semibold text-slate-900">
											{c.conflictType} · {c.lineOfBusiness || 'Engagement-wide'}
										</span>
										<span
											class="rounded-full px-2 py-0.5 font-medium {c.status === 'Open'
												? 'bg-rose-50 text-rose-700'
												: 'bg-emerald-50 text-emerald-700'}"
										>
											{c.severity} · {c.status}
										</span>
									</div>
									<p class="mt-1.5 text-slate-700">{c.description}</p>
									{#if c.status === 'Open'}
										<form method="POST" action="?/resolveConflict" use:enhance class="mt-3 flex gap-2">
											<input type="hidden" name="conflictId" value={c.id} />
											<input
												name="resolutionNotes"
												type="text"
												required
												placeholder="Document authoritative resolution and broker confirmation..."
												class="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
											/>
											<button
												type="submit"
												class="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
											>
												Mark Resolved
											</button>
										</form>
									{:else if c.resolutionNotes}
										<p class="mt-2 text-emerald-800">Resolution: {c.resolutionNotes}</p>
									{/if}
								</div>
							{/each}
						</div>
					{/if}
				</div>

				<!-- Study Assumptions Registry -->
				<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<h3 class="text-sm font-semibold text-slate-900">Study Assumptions Registry</h3>
					<p class="text-xs text-slate-500">
						Updating a material assumption automatically invalidates prior professional review approvals.
					</p>
					<form method="POST" action="?/saveAssumption" use:enhance class="mt-3 grid gap-3 sm:grid-cols-4">
						<input name="category" placeholder="Category (e.g. Retention)" required class="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
						<input name="title" placeholder="Assumption title" required class="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
						<input name="valueText" placeholder="Value / parameter" required class="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
						<input name="rationale" placeholder="Evidence / rationale" required class="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
						<div class="sm:col-span-4 flex items-center justify-between">
							<label class="flex items-center gap-2 text-xs text-slate-700">
								<input type="checkbox" name="isMaterial" value="true" checked />
								Material assumption (triggers review invalidation on change)
							</label>
							<button type="submit" class="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white">
								Record Assumption
							</button>
						</div>
					</form>
					{#if studyAssumptions.length > 0}
						<ul class="mt-4 space-y-2 text-xs">
							{#each studyAssumptions as a}
								<li class="rounded-lg border border-slate-100 bg-slate-50 p-3">
									<span class="font-semibold text-slate-900">[{a.category}] {a.title}:</span> {a.valueText}
									<p class="mt-0.5 text-slate-600">{a.rationale}</p>
								</li>
							{/each}
						</ul>
					{/if}
				</div>

				<!-- Feasibility Study 12-Specialist Task Graph -->
				{#if studyTaskNodes.length > 0}
					<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
						<h3 class="text-sm font-semibold text-slate-900">
							Feasibility Study Specialist Task Graph ({studyTaskNodes.length} roles)
						</h3>
						<div class="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
							{#each studyTaskNodes as node}
								<div class="rounded-xl border border-slate-200 p-3 text-xs">
									<div class="flex items-center justify-between gap-2">
										<span class="font-semibold text-slate-900">{node.title}</span>
										<span class="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
											{node.status}
										</span>
									</div>
									{#if node.revisionCount > 0}
										<p class="mt-1 text-amber-700">Revisions: {node.revisionCount}</p>
									{/if}
								</div>
							{/each}
						</div>
					</div>
				{/if}

				<!-- Actuarial Calculations & External Research Audit (Consultant/Reviewer Technical Disclosure) -->
				{#if actuarialRuns.length > 0 || researchFindings.length > 0 || methodologyReviewsList.length > 0}
					<div class="grid gap-4 lg:grid-cols-2">
						<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
							<h3 class="text-sm font-semibold text-slate-900">
								Validated Actuarial Calculations ({actuarialRuns.length})
							</h3>
							<div class="mt-3 space-y-2 text-xs">
								{#each actuarialRuns.slice(0, 6) as run}
									<div class="rounded-lg border border-slate-100 bg-slate-50 p-3">
										<p class="font-semibold text-slate-900">{run.toolName} · {run.status}</p>
										<p class="text-slate-600">{run.methodology} ({run.engineVersion})</p>
									</div>
								{/each}
							</div>
						</div>
						<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
							<h3 class="text-sm font-semibold text-slate-900">
								External Research &amp; Methodology Review ({researchFindings.length} sources · {methodologyReviewsList.length} audits)
							</h3>
							<div class="mt-3 space-y-2 text-xs">
								{#each methodologyReviewsList as mr}
									<div class="rounded-lg border border-amber-200 bg-amber-50/70 p-3">
										<p class="font-semibold text-amber-950">AI Methodology Audit Verdict: {mr.verdict}</p>
										<p class="text-amber-900">Separate from human actuarial sign-off · Revision requested: {mr.revisionRequested ? 'Yes' : 'No'}</p>
									</div>
								{/each}
								{#each researchFindings.slice(0, 4) as rf}
									<div class="rounded-lg border border-slate-100 bg-slate-50 p-3">
										<p class="font-semibold text-slate-900">{rf.sourceTitle} ({rf.credibilityRating})</p>
										<p class="text-slate-600">{rf.supportingExcerpt}</p>
									</div>
								{/each}
							</div>
						</div>
					</div>
				{/if}
			</section>
		{/if}

		<!-- ========================================================= -->
		<!-- TAB 9: PROFESSIONAL REVIEWER INTERFACE (ROLE-GATED)       -->
		<!-- ========================================================= -->
		{#if activeTab === 'reviewer' && data.permissions.canSubmitProfessionalReview}
			<section class="space-y-6">
				<div class="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950">
					<p class="font-semibold">Independent Professional Review & Approval Governance</p>
					<p class="mt-1">
						Professional review records are strictly controlled by authorized human reviewers and kept completely separate from AI-generated independent review notes. Any material change to an approved assumption or study version automatically invalidates prior approvals.
					</p>
				</div>

				{#if data.independentReviewOutput}
					<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
						<h3 class="text-sm font-semibold text-slate-900">
							AI Independent Quality Check (Advisory Only — Not Professional Approval)
						</h3>
						<p class="mt-2 text-sm text-slate-700">{data.independentReviewOutput.executiveCritique}</p>
						{#if data.independentReviewOutput.unsupportedAssumptionsChallenged?.length > 0}
							<ul class="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-600">
								{#each data.independentReviewOutput.unsupportedAssumptionsChallenged as ch}
									<li>{ch}</li>
								{/each}
							</ul>
						{/if}
					</div>
				{/if}

				<!-- Submit Authorized Professional Review Form -->
				<form
					method="POST"
					action="?/submitProfessionalReview"
					use:enhance
					class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
				>
					<h3 class="text-base font-semibold text-slate-900">Record Professional Review Decision</h3>
					<div class="mt-4 grid gap-4 sm:grid-cols-3">
						<div>
							<label for="professionalRole" class="block text-xs font-medium text-slate-600">Professional Role</label>
							<select id="professionalRole" name="professionalRole" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
								{#each data.professionalRoles as pr}
									<option value={pr}>{pr}</option>
								{/each}
							</select>
						</div>
						<div>
							<label for="reviewStatus" class="block text-xs font-medium text-slate-600">Review Determination</label>
							<select id="reviewStatus" name="reviewStatus" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
								<option value="InProgress">In Progress</option>
								<option value="RevisionsRequested">Revisions Requested</option>
								<option value="ApprovedWithQualifications">Approved With Qualifications</option>
								<option value="Approved">Approved</option>
								<option value="Rejected">Rejected</option>
							</select>
						</div>
						<div>
							<label for="reviewedStudyVersion" class="block text-xs font-medium text-slate-600">Study Version</label>
							<input
								id="reviewedStudyVersion"
								name="reviewedStudyVersion"
								type="text"
								value={suitability?.studyVersion || 'v1'}
								class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
							/>
						</div>
						<div class="sm:col-span-3">
							<label for="scopeOfReview" class="block text-xs font-medium text-slate-600">Scope of Review</label>
							<input
								id="scopeOfReview"
								name="scopeOfReview"
								type="text"
								required
								value="Preliminary Captive Suitability & Historical Claims Reconciliation"
								class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
							/>
						</div>
						<div class="sm:col-span-2">
							<label for="reviewerComments" class="block text-xs font-medium text-slate-600">Review Comments / Qualifications</label>
							<textarea
								id="reviewerComments"
								name="reviewerComments"
								rows="3"
								placeholder="Document findings, qualifications, or requested revisions..."
								class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
							></textarea>
						</div>
						<div>
							<label for="supportingOpinionRef" class="block text-xs font-medium text-slate-600">Signed Opinion / Memo Reference</label>
							<input
								id="supportingOpinionRef"
								name="supportingOpinionRef"
								type="text"
								placeholder="Optional signed document reference"
								class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
							/>
						</div>
					</div>
					<div class="mt-4 flex justify-end">
						<button
							type="submit"
							class="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
						>
							Record Authorized Review
						</button>
					</div>
				</form>

				<!-- Recorded Professional Reviews History -->
				<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<h3 class="text-sm font-semibold text-slate-900">Professional Review Audit Trail</h3>
					{#if professionalReviews.length === 0}
						<p class="mt-2 text-xs text-slate-500">No professional reviews recorded yet.</p>
					{:else}
						<div class="mt-3 space-y-3">
							{#each professionalReviews as rev}
								<div class="rounded-xl border border-slate-200 p-4 text-xs">
									<div class="flex flex-wrap items-center justify-between gap-2">
										<span class="font-semibold text-slate-900">
											{rev.reviewerName} ({rev.professionalRole}) · Version {rev.reviewedStudyVersion}
										</span>
										<span
											class="rounded-full px-2.5 py-0.5 font-semibold {rev.reviewStatus === 'Approved' ||
											rev.reviewStatus === 'ApprovedWithQualifications'
												? 'bg-emerald-50 text-emerald-700'
												: rev.reviewStatus === 'Invalidated'
													? 'bg-amber-50 text-amber-800'
													: 'bg-slate-100 text-slate-700'}"
										>
											{rev.reviewStatus}
										</span>
									</div>
									<p class="mt-1 text-slate-600">Scope: {rev.scopeOfReview} · Date: {rev.reviewDate || '—'}</p>
									{#if rev.reviewerComments}
										<p class="mt-1.5 text-slate-800">{rev.reviewerComments}</p>
									{/if}
									{#if rev.invalidationReason}
										<p class="mt-2 rounded bg-amber-50 px-2.5 py-1.5 text-amber-900">
											<strong>Invalidated ({rev.invalidatedAt?.slice(0, 10)}):</strong> {rev.invalidationReason}
										</p>
									{/if}
								</div>
							{/each}
						</div>
					{/if}
				</div>
			</section>
		{/if}
	</main>
</div>
