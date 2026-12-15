<script lang="ts">
	import { onDestroy } from 'svelte';
	import { enhance } from '$app/forms';
	import { SvelteFlow, Background, Controls, MiniMap, type Node, type Edge } from '@xyflow/svelte';
	import '@xyflow/svelte/dist/style.css';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	type AdminTab = 'graph' | 'config' | 'lab' | 'research';
	let activeTab = $state<AdminTab>('graph');

	// Live Graph & Replay State
	let graphNodes = $state<Node[]>([]);
	let graphEdges = $state<Edge[]>([]);
	let graphEvents = $state<any[]>([]);
	let maxAvailableSeq = $state(0);
	let replaySeq = $state(0);
	let livePolling = $state(false);
	let pollTimer: ReturnType<typeof setInterval> | null = null;

	// Selection Inspector (Node or Edge)
	let selectedAgentId = $state<string | null>('lead_captive_consultant');
	let selectedEdgeData = $state<any | null>(null);

	// Agent Configuration Tab state
	let configAgentId = $state<string>('actuarial_research');
	let compareVersionA = $state<string>('');
	let compareVersionB = $state<string>('');

	// Agent Testing Lab state
	let labAgentId = $state<string>('actuarial_research');
	let labDatasetPreset = $state<string>('custom_assignment');
	let labCustomAssignment = $state<string>('');
	let labUseAuthorizedTools = $state<boolean>(true);
	let labProvider = $state<'openai' | 'gemini' | 'ollama'>('openai');
	let labModel = $state<string>('gpt-6.3-astra');
	let labReasoning = $state<'low' | 'medium' | 'high'>('high');
	let labInstructions = $state<string>('');
	let labInputJson = $state<string>('');
	let labRunning = $state(false);
	let labStatusText = $state<string>('');
	let labResult = $state<any | null>(null);
	let labError = $state<string | null>(null);

	const LAB_PRESETS: Record<string, { label: string; json: string }> = {
		prize_indemnity: {
			label: 'New Product — Hole-in-One Prize Indemnity ($50k, 2,000 shots)',
			json: JSON.stringify(
				{
					productName: 'Cascade Charity Golf Classic — Hole-in-One Prize Indemnity',
					exposureUnits: 2000,
					holeDistanceYards: 165,
					prizeAmountUsd: 50000,
					exactBinomialExpectedLoss: 8000,
					probAtLeastOne: 0.1479
				},
				null,
				2
			)
		},
		pacific_ridge_auto: {
			label: 'Existing Program — Pacific Ridge Commercial Auto (7 yrs, 75 vehicles)',
			json: JSON.stringify(
				{
					client: 'Pacific Ridge Civil Infrastructure Ltd. (Synthetic)',
					lineOfBusiness: 'Commercial Automobile',
					annualPremium: 285000,
					historicalClaims: 118,
					prospectiveExpectedRetained100k: 138447.67,
					retainedP95: 245717.21
				},
				null,
				2
			)
		},
		boreal_holdout: {
			label: 'Independent Holdout — Boreal Cold-Chain Logistics (128 claims)',
			json: JSON.stringify(
				{
					client: 'Boreal Regional Cold-Chain Logistics Ltd. (Holdout)',
					lineOfBusiness: 'Refrigerated Cargo & Fleet Physical Damage',
					claimCount: 128,
					prospectiveExpectedRetained: 535806.42,
					retainedP95: 716312.3
				},
				null,
				2
			)
		}
	};

	function statusNodeStyle(status: string, operational: boolean, roleTier: string): string {
		if (!operational) {
			return 'background:#f8fafc;border:2px dashed #cbd5e1;color:#64748b;border-radius:12px;padding:8px 10px;font-size:12px;width:190px;';
		}
		const palette: Record<string, { bg: string; border: string; color: string }> = {
			idle: { bg: '#ffffff', border: '#94a3b8', color: '#0f172a' },
			working: { bg: '#eff6ff', border: '#2563eb', color: '#1e3a8a' },
			researching: { bg: '#ecfeff', border: '#0891b2', color: '#164e63' },
			calculating: { bg: '#f5f3ff', border: '#7c3aed', color: '#4c1d95' },
			awaiting_information: { bg: '#fffbeb', border: '#d97706', color: '#78350f' },
			awaiting_review: { bg: '#eef2ff', border: '#4f46e5', color: '#312e81' },
			revising: { bg: '#fff7ed', border: '#ea580c', color: '#7c2d12' },
			completed: { bg: '#ecfdf5', border: '#059669', color: '#064e3b' },
			blocked: { bg: '#fef2f2', border: '#dc2626', color: '#7f1d1d' },
			failed: { bg: '#fef2f2', border: '#991b1b', color: '#7f1d1d' }
		};
		const c = palette[status] || palette.idle;
		const weight = roleTier === 'orchestrator' ? 'box-shadow:0 4px 12px rgba(37,99,235,0.18);' : '';
		return `background:${c.bg};border:2px solid ${c.border};color:${c.color};border-radius:12px;padding:8px 10px;font-size:12px;width:205px;${weight}`;
	}

	function hydrateGraph(snap: any) {
		graphNodes = (snap.nodes || []).map((n: any) => ({
			id: n.id,
			position: n.position,
			style: statusNodeStyle(n.data.status, n.data.operational, n.data.roleTier),
			data: {
				...n.data,
				label: `${n.data.label}\n[${n.data.operational ? n.data.status.toUpperCase() : 'PLANNED'}]`
			}
		}));
		graphEdges = (snap.edges || []).map((e: any) => ({
			id: e.id,
			source: e.source,
			target: e.target,
			label: e.label,
			animated: e.animated,
			style: e.animated ? 'stroke:#2563eb;stroke-width:2.2px;' : 'stroke:#94a3b8;stroke-width:1.4px;',
			data: e.data
		}));
		graphEvents = snap.events || [];
		maxAvailableSeq = snap.maxAvailableSeq || 0;
	}

	$effect(() => {
		hydrateGraph(data.graphSnapshot);
		replaySeq = data.graphSnapshot?.maxAvailableSeq || 0;
	});

	$effect(() => {
		const def = (data.agentCatalog as Record<string, any>)[labAgentId];
		if (def && !labInstructions) {
			labInstructions = def.defaultSystemPrompt;
		}
		if (!labInputJson && labDatasetPreset !== 'custom_assignment' && LAB_PRESETS[labDatasetPreset]) {
			labInputJson = LAB_PRESETS[labDatasetPreset].json;
		}
	});

	async function refreshGraph(seqOverride?: number | null) {
		const params = new URLSearchParams();
		if (data.selectedEngagementId) params.set('engagementId', data.selectedEngagementId);
		if (data.selectedStudyRunId) params.set('studyRunId', data.selectedStudyRunId);
		if (seqOverride !== undefined && seqOverride !== null) {
			params.set('maxSeq', String(seqOverride));
		}
		const res = await fetch(`/api/admin/control-centre/graph?${params.toString()}`);
		if (res.ok) {
			const snap = await res.json();
			hydrateGraph(snap);
			if (seqOverride === undefined || seqOverride === null) {
				replaySeq = snap.maxAvailableSeq || 0;
			}
		}
	}

	function toggleLivePolling() {
		livePolling = !livePolling;
		if (livePolling) {
			pollTimer = setInterval(() => refreshGraph(null), 4000);
		} else if (pollTimer) {
			clearInterval(pollTimer);
			pollTimer = null;
		}
	}

	onDestroy(() => {
		if (pollTimer) clearInterval(pollTimer);
	});

	const selectedNode = $derived(
		graphNodes.find((n) => n.id === selectedAgentId)?.data as any
	);
	const selectedAgentEvents = $derived(
		graphEvents.filter(
			(ev) => ev.fromAgent === selectedAgentId || ev.toAgent === selectedAgentId
		)
	);
	const versionsForConfigAgent = $derived(
		(data.configVersions || []).filter((v) => v.agentId === configAgentId)
	);
	const activePublishedConfig = $derived(
		versionsForConfigAgent.find((v) => v.status === 'Published') || versionsForConfigAgent[0]
	);
	const versionObjA = $derived(versionsForConfigAgent.find((v) => v.id === compareVersionA));
	const versionObjB = $derived(versionsForConfigAgent.find((v) => v.id === compareVersionB));

	function monitorLabInGraph() {
		selectedAgentId = labAgentId;
		selectedEdgeData = null;
		activeTab = 'graph';
		if (!livePolling) toggleLivePolling();
		refreshGraph(null);
	}

	async function runIsolatedLabTest() {
		labRunning = true;
		labError = null;
		labResult = null;
		const isCustom = labDatasetPreset === 'custom_assignment';
		labStatusText = isCustom
			? 'Agent is planning authorized research/calculation tools, searching Knowledge Library, SERPAPI, and Firecrawl…'
			: 'Executing isolated benchmark run…';
		// Poll live graph events while the agent works so live activity appears in real time
		const labPoll = setInterval(() => refreshGraph(null), 2500);
		try {
			const res = await fetch('/api/admin/control-centre/lab', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					agentId: labAgentId,
					mode: isCustom ? 'custom_assignment' : 'benchmark',
					customAssignment: isCustom ? labCustomAssignment : undefined,
					useAuthorizedTools: labUseAuthorizedTools,
					datasetLabel: isCustom
						? 'Custom Assignment'
						: LAB_PRESETS[labDatasetPreset]?.label || 'Custom Snapshot',
					provider: labProvider,
					model: labModel,
					reasoningEffort: labReasoning,
					draftInstructions: labInstructions,
					inputSnapshotJson: labInputJson || '{}',
					engagementId: data.selectedEngagementId
				})
			});
			const body = await res.json();
			if (!res.ok) {
				labError = body.error || 'Agent execution failed.';
			} else {
				labResult = body;
			}
			await refreshGraph(null);
		} catch {
			labError = 'Network error running agent.';
		} finally {
			clearInterval(labPoll);
			labRunning = false;
			labStatusText = '';
		}
	}
</script>

<svelte:head>
	<title>Agent Control Centre — CaptiveStack Admin</title>
</svelte:head>

<div class="min-h-screen bg-slate-50 text-slate-900">
	<header class="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
		<div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
			<div>
				<div class="flex items-center gap-2">
					<a href="/workspace" class="text-xs font-medium text-slate-500 hover:text-slate-900">
						← Workspaces
					</a>
					<span class="text-slate-300">/</span>
					<h1 class="text-lg font-bold text-slate-900">Agent Control Centre</h1>
					<span class="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">
						Admin / Developer
					</span>
				</div>
				<p class="text-xs text-slate-500">
					Live multi-agent observability, immutable configuration versioning, isolated Testing Laboratory &amp; Research Monitor.
				</p>
			</div>

			<div class="flex flex-wrap items-center gap-2 text-xs">
				<span class="rounded-full px-2.5 py-1 font-medium {data.integrations.hasOpenAi ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}">
					OpenAI {data.integrations.hasOpenAi ? '✓' : '✗'}
				</span>
				<span class="rounded-full px-2.5 py-1 font-medium {data.integrations.hasGemini ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}">
					Gemini {data.integrations.hasGemini ? '✓' : '✗'}
				</span>
				<span class="rounded-full px-2.5 py-1 font-medium {data.integrations.hasSerpApi ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}">
					SERPAPI {data.integrations.hasSerpApi ? '✓' : 'Missing'}
				</span>
				<span class="rounded-full px-2.5 py-1 font-medium {data.integrations.hasFirecrawl ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}">
					Firecrawl {data.integrations.hasFirecrawl ? '✓' : 'Missing'}
				</span>
			</div>
		</div>

		<div class="mx-auto max-w-7xl overflow-x-auto px-4 sm:px-6">
			<nav class="-mb-px flex gap-6 border-t border-slate-100 text-sm font-medium">
				<button
					type="button"
					onclick={() => (activeTab = 'graph')}
					class="whitespace-nowrap border-b-2 py-3 {activeTab === 'graph'
						? 'border-indigo-700 text-indigo-900'
						: 'border-transparent text-slate-500 hover:text-slate-900'}"
				>
					Live Agent Graph
				</button>
				<button
					type="button"
					onclick={() => (activeTab = 'config')}
					class="whitespace-nowrap border-b-2 py-3 {activeTab === 'config'
						? 'border-indigo-700 text-indigo-900'
						: 'border-transparent text-slate-500 hover:text-slate-900'}"
				>
					Agent Configuration &amp; Versions
				</button>
				<button
					type="button"
					onclick={() => (activeTab = 'lab')}
					class="whitespace-nowrap border-b-2 py-3 {activeTab === 'lab'
						? 'border-indigo-700 text-indigo-900'
						: 'border-transparent text-slate-500 hover:text-slate-900'}"
				>
					Agent Testing Laboratory
				</button>
				<button
					type="button"
					onclick={() => (activeTab = 'research')}
					class="whitespace-nowrap border-b-2 py-3 {activeTab === 'research'
						? 'border-indigo-700 text-indigo-900'
						: 'border-transparent text-slate-500 hover:text-slate-900'}"
				>
					Research Monitor &amp; Knowledge Library
				</button>
			</nav>
		</div>
	</header>

	<main class="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
		{#if form?.error}
			<div class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
				{form.error}
			</div>
		{/if}
		{#if form?.draftCreated}
			<div class="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
				Created immutable draft configuration <strong>{form.draftCreated}</strong>. Test it in the Lab before publishing.
			</div>
		{/if}
		{#if form?.publishedVersion}
			<div class="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
				Published configuration <strong>{form.publishedVersion}</strong> for new studies (active studies remain pinned to their original version).
			</div>
		{/if}

		<!-- ========================================================= -->
		<!-- TAB 1: LIVE AGENT GRAPH (SVELTE FLOW) + INSPECTOR         -->
		<!-- ========================================================= -->
		{#if activeTab === 'graph'}
			<section class="space-y-4">
				<!-- Toolbar: Engagement Picker, Live Polling, Replay Slider -->
				<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
					<div class="flex flex-wrap items-center gap-3 text-xs">
						<label class="font-semibold text-slate-700">
							Engagement:
							<select
								onchange={(e) => {
									const val = (e.target as HTMLSelectElement).value;
									window.location.href = `?engagementId=${encodeURIComponent(val)}`;
								}}
								class="ml-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
							>
								{#each data.engagements as eng}
									<option value={eng.id} selected={eng.id === data.selectedEngagementId}>
										{eng.client?.name || eng.title}
									</option>
								{/each}
							</select>
						</label>

						<button
							type="button"
							onclick={toggleLivePolling}
							class="rounded-lg px-3 py-1.5 font-semibold {livePolling
								? 'bg-emerald-600 text-white'
								: 'border border-slate-300 bg-white text-slate-700'}"
						>
							{livePolling ? '● Live Updates On (4s)' : 'Enable Live Polling'}
						</button>
						<button
							type="button"
							onclick={() => refreshGraph(null)}
							class="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
						>
							Refresh Now
						</button>
					</div>

					<!-- Historical Execution Replay Slider -->
					<div class="flex items-center gap-2 text-xs">
						<span class="font-semibold text-slate-600">Replay Seq:</span>
						<input
							type="range"
							min="0"
							max={Math.max(1, maxAvailableSeq)}
							bind:value={replaySeq}
							onchange={() => refreshGraph(replaySeq)}
							class="w-32"
						/>
						<span class="font-mono text-slate-700">{replaySeq} / {maxAvailableSeq}</span>
					</div>
				</div>

				<!-- Status Legend -->
				<div class="flex flex-wrap gap-2 text-[11px] text-slate-600">
					<span class="rounded border border-slate-300 bg-white px-2 py-0.5">Idle</span>
					<span class="rounded border border-blue-500 bg-blue-50 px-2 py-0.5 text-blue-900">Working</span>
					<span class="rounded border border-cyan-600 bg-cyan-50 px-2 py-0.5 text-cyan-900">Researching</span>
					<span class="rounded border border-violet-600 bg-violet-50 px-2 py-0.5 text-violet-900">Calculating</span>
					<span class="rounded border border-orange-500 bg-orange-50 px-2 py-0.5 text-orange-900">Revising</span>
					<span class="rounded border border-emerald-600 bg-emerald-50 px-2 py-0.5 text-emerald-900">Completed</span>
					<span class="rounded border border-rose-600 bg-rose-50 px-2 py-0.5 text-rose-900">Blocked / Failed</span>
					<span class="rounded border border-dashed border-slate-400 bg-slate-50 px-2 py-0.5">Planned (Not Yet Operational)</span>
				</div>

				<!-- Main Split: Interactive Svelte Flow Canvas + Side Inspector -->
				<div class="grid gap-4 lg:grid-cols-3">
					<div class="h-[600px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-2">
						<SvelteFlow
							bind:nodes={graphNodes}
							bind:edges={graphEdges}
							fitView
							onnodeclick={({ node }) => {
								selectedAgentId = node.id;
								selectedEdgeData = null;
							}}
							onedgeclick={({ edge }) => {
								selectedEdgeData = edge.data || null;
							}}
						>
							<Background />
							<Controls />
							<MiniMap />
						</SvelteFlow>
					</div>

					<!-- Phase 2 & 3 Side Inspector (Agent Node or Edge Communication) -->
					<div class="h-[600px] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
						{#if selectedEdgeData}
							<div class="flex items-center justify-between">
								<h3 class="text-sm font-bold text-slate-900">Recorded Exchange</h3>
								<button
									type="button"
									onclick={() => (selectedEdgeData = null)}
									class="text-xs text-slate-500 hover:text-slate-900"
								>
									Back to Agent
								</button>
							</div>
							<div class="mt-3 space-y-2 text-xs">
								<p><span class="font-semibold">Event:</span> {selectedEdgeData.eventType}</p>
								<p><span class="font-semibold">Route:</span> {selectedEdgeData.source} → {selectedEdgeData.target}</p>
								<p><span class="font-semibold">Correlation ID:</span> <code class="text-[11px]">{selectedEdgeData.correlationId}</code></p>
								<p><span class="font-semibold">Summary:</span> {selectedEdgeData.summary}</p>
								{#if selectedEdgeData.payloadJson}
									<pre class="max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] text-slate-100">{selectedEdgeData.payloadJson}</pre>
								{/if}
							</div>
						{:else if selectedNode}
							<h3 class="text-sm font-bold text-slate-900">{selectedNode.agentId}</h3>
							<p class="mt-0.5 text-xs text-slate-500">
								{selectedNode.operational ? 'Operational Agent / Service' : 'Planned Capability (Not Yet Operational)'}
							</p>
							<div class="mt-3 grid grid-cols-2 gap-2 text-xs">
								<div class="rounded-lg bg-slate-50 p-2.5">
									<span class="text-slate-500">Status</span>
									<p class="font-semibold uppercase text-slate-900">{selectedNode.status}</p>
								</div>
								<div class="rounded-lg bg-slate-50 p-2.5">
									<span class="text-slate-500">Config Version</span>
									<p class="font-semibold text-slate-900">{selectedNode.configVersion}</p>
								</div>
								<div class="rounded-lg bg-slate-50 p-2.5">
									<span class="text-slate-500">Provider / Model</span>
									<p class="font-semibold text-slate-900">{selectedNode.provider}/{selectedNode.model}</p>
								</div>
								<div class="rounded-lg bg-slate-50 p-2.5">
									<span class="text-slate-500">Reasoning</span>
									<p class="font-semibold text-slate-900">{selectedNode.reasoningEffort}</p>
								</div>
								<div class="rounded-lg bg-slate-50 p-2.5">
									<span class="text-slate-500">Tokens / Cost</span>
									<p class="font-semibold text-slate-900">
										{selectedNode.totalTokens.toLocaleString()} · ${selectedNode.totalCostUsd.toFixed(4)}
									</p>
								</div>
								<div class="rounded-lg bg-slate-50 p-2.5">
									<span class="text-slate-500">Duration / Objections</span>
									<p class="font-semibold text-slate-900">
										{(selectedNode.totalDurationMs / 1000).toFixed(1)}s · {selectedNode.objectionCount} obj
									</p>
								</div>
							</div>

							<div class="mt-4">
								<h4 class="text-xs font-semibold uppercase text-slate-500">
									Observable Activity ({selectedAgentEvents.length})
								</h4>
								{#if selectedAgentEvents.length === 0}
									<p class="mt-2 text-xs text-slate-500">No execution events recorded for this node yet.</p>
								{:else}
									<div class="mt-2 space-y-2">
										{#each selectedAgentEvents.slice(-10).reverse() as ev}
											<div class="rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-xs">
												<div class="flex justify-between text-[11px] text-slate-500">
													<span class="font-semibold text-slate-800">#{ev.seq} {ev.eventType}</span>
													<span>{ev.createdAt.slice(11, 19)}</span>
												</div>
												<p class="mt-1 text-slate-700">{ev.summary}</p>
											</div>
										{/each}
									</div>
								{/if}
							</div>
						{/if}
					</div>
				</div>
			</section>
		{/if}

		<!-- ========================================================= -->
		<!-- TAB 2: INDEPENDENT AGENT CONFIGURATION & VERSIONING       -->
		<!-- ========================================================= -->
		{#if activeTab === 'config'}
			<section class="grid gap-6 lg:grid-cols-3">
				<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<h2 class="text-base font-semibold text-slate-900">Create Immutable Draft Configuration</h2>
						<select
							bind:value={configAgentId}
							class="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium"
						>
							{#each data.agentIds as aid}
								<option value={aid}>{aid}</option>
							{/each}
						</select>
					</div>
					<p class="mt-1 text-xs text-slate-500">
						Application-level security, deterministic calculations, schema validation, and credentialed actuarial approval cannot be bypassed by instructions.
					</p>

					{#if activePublishedConfig}
						<form method="POST" action="?/createDraftVersion" use:enhance class="mt-4 space-y-3 text-xs">
							<input type="hidden" name="agentId" value={configAgentId} />
							<div class="grid gap-3 sm:grid-cols-3">
								<div>
									<label class="font-medium text-slate-700">Primary Provider
										<select name="primaryProvider" value={activePublishedConfig.primaryProvider} class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5">
											<option value="openai">openai</option>
											<option value="gemini">gemini</option>
											<option value="ollama">ollama (local)</option>
										</select>
									</label>
								</div>
								<div>
									<label class="font-medium text-slate-700">Primary Model
										<input name="primaryModel" value={activePublishedConfig.primaryModel} required class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5" />
									</label>
								</div>
								<div>
									<label class="font-medium text-slate-700">Reasoning Effort
										<select name="reasoningEffort" value={activePublishedConfig.reasoningEffort || 'high'} class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5">
											<option value="low">low</option>
											<option value="medium">medium</option>
											<option value="high">high</option>
										</select>
									</label>
								</div>
								<div>
									<label class="font-medium text-slate-700">Execution Mode
										<select name="executionMode" value={activePublishedConfig.executionMode} class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5">
											<option value="cloud">cloud</option>
											<option value="local">local</option>
											<option value="hybrid">hybrid</option>
										</select>
									</label>
								</div>
								<div>
									<label class="font-medium text-slate-700">Max Iterations / Budget ($)
										<div class="mt-1 flex gap-1.5">
											<input name="maxIterations" type="number" value={activePublishedConfig.maxIterations} class="w-1/2 rounded-lg border border-slate-300 px-2 py-1.5" />
											<input name="budgetUsd" type="number" step="0.1" value={activePublishedConfig.budgetUsd} class="w-1/2 rounded-lg border border-slate-300 px-2 py-1.5" />
										</div>
									</label>
								</div>
								<div>
									<label class="font-medium text-slate-700">Max Duration (sec)
										<input name="maxDurationSec" type="number" value={activePublishedConfig.maxDurationSec} class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5" />
									</label>
								</div>
							</div>
							<div>
								<label class="font-medium text-slate-700">Description &amp; Responsibilities
									<input name="description" value={activePublishedConfig.description} required class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5" />
								</label>
							</div>
							<div>
								<label class="font-medium text-slate-700">System Instructions
									<textarea name="systemInstructions" rows="5" required class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-[11px]">{activePublishedConfig.systemInstructions}</textarea>
								</label>
							</div>
							<div class="grid gap-3 sm:grid-cols-2">
								<label class="font-medium text-slate-700">Authorized Research Tools (comma-separated)
									<input name="authorizedResearchTools" value={JSON.parse(activePublishedConfig.authorizedResearchToolsJson || '[]').join(', ')} class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5" />
								</label>
								<label class="font-medium text-slate-700">Authorized Calculation Tools
									<input name="authorizedCalculationTools" value={JSON.parse(activePublishedConfig.authorizedCalculationToolsJson || '[]').join(', ')} class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5" />
								</label>
							</div>
							<div class="flex justify-end">
								<button type="submit" class="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800">
									Save New Draft Version
								</button>
							</div>
						</form>
					{/if}
				</div>

				<!-- Version History, Comparison & Rollback -->
				<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<h3 class="text-sm font-semibold text-slate-900">
						Version History ({versionsForConfigAgent.length})
					</h3>
					<div class="mt-3 space-y-2.5 text-xs">
						{#each versionsForConfigAgent as ver}
							<div class="rounded-xl border border-slate-200 p-3">
								<div class="flex items-center justify-between">
									<span class="font-bold text-slate-900">{ver.versionLabel}</span>
									<span class="rounded-full px-2 py-0.5 text-[10px] font-semibold {ver.status === 'Published' ? 'bg-emerald-50 text-emerald-700' : ver.status === 'Draft' ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-600'}">
										{ver.status}
									</span>
								</div>
								<p class="mt-1 text-slate-600">{ver.primaryProvider}/{ver.primaryModel} ({ver.reasoningEffort})</p>
								<div class="mt-2 flex gap-2">
									{#if ver.status === 'Draft'}
										<form method="POST" action="?/publishVersion" use:enhance>
											<input type="hidden" name="versionId" value={ver.id} />
											<button type="submit" class="rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white">
												Publish
											</button>
										</form>
									{:else if ver.status === 'Archived'}
										<form method="POST" action="?/rollbackVersion" use:enhance>
											<input type="hidden" name="versionId" value={ver.id} />
											<button type="submit" class="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700">
												Rollback to {ver.versionLabel}
											</button>
										</form>
									{/if}
								</div>
							</div>
						{/each}
					</div>
				</div>
			</section>
		{/if}

		<!-- ========================================================= -->
		<!-- TAB 3: INDIVIDUAL AGENT TESTING LABORATORY (ISOLATED)     -->
		<!-- ========================================================= -->
		{#if activeTab === 'lab'}
			<section class="grid gap-6 lg:grid-cols-2">
				<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 text-xs">
					<div class="flex flex-wrap items-start justify-between gap-2">
						<div>
							<h2 class="text-base font-semibold text-slate-900">Agent Testing Laboratory</h2>
							<p class="mt-0.5 text-slate-500">
								Assign a plain-English task or run a synthetic benchmark independently without modifying permanent instructions or active client records.
							</p>
						</div>
						<button
							type="button"
							onclick={monitorLabInGraph}
							class="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-800 hover:bg-indigo-100"
						>
							Monitor in Live Agent Graph
						</button>
					</div>

					<div class="grid gap-3 sm:grid-cols-2">
						<label class="font-medium text-slate-700">Agent
							<select
								bind:value={labAgentId}
								onchange={() => {
									const def = (data.agentCatalog as Record<string, any>)[labAgentId];
									if (def) labInstructions = def.defaultSystemPrompt;
								}}
								class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
							>
								{#each data.agentIds as aid}
									<option value={aid}>{aid}</option>
								{/each}
							</select>
						</label>
						<label class="font-medium text-slate-700">Benchmark / Mode
							<select
								bind:value={labDatasetPreset}
								onchange={() => {
									if (labDatasetPreset !== 'custom_assignment' && LAB_PRESETS[labDatasetPreset]) {
										labInputJson = LAB_PRESETS[labDatasetPreset].json;
									}
								}}
								class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
							>
								<option value="custom_assignment">Custom Assignment</option>
								{#each Object.entries(LAB_PRESETS) as [key, p]}
									<option value={key}>{p.label}</option>
								{/each}
							</select>
						</label>
					</div>

					{#if labDatasetPreset === 'custom_assignment'}
						<div>
							<label for="labCustomAssignment" class="block text-sm font-semibold text-slate-900">
								Task / Assignment
							</label>
							<p class="mt-0.5 text-[11px] text-slate-500">
								Enter a plain-English assignment for the selected agent. Kept separate from permanent system instructions.
							</p>
							<textarea
								id="labCustomAssignment"
								bind:value={labCustomAssignment}
								rows="6"
								placeholder="Example: Research current British Columbia captive insurance licensing minimum capital requirements and evaluate whether a $950k premium civil contractor should consider a BC single-parent captive vs. a group captive."
								class="mt-2 w-full rounded-xl border border-slate-300 p-3 text-sm leading-relaxed text-slate-900 focus:border-indigo-600 focus:outline-none"
							></textarea>
							<label class="mt-2 flex items-center gap-2 text-xs text-slate-700">
								<input type="checkbox" bind:checked={labUseAuthorizedTools} />
								Allow agent to use its authorized tools (Insurance Knowledge Library, SERPAPI, Firecrawl, and Python Actuarial Engine)
							</label>
						</div>
					{/if}

					<!-- Collapsible Advanced Settings (Draft Instructions, Model & JSON Input) -->
					<details class="rounded-xl border border-slate-200 bg-slate-50 p-3">
						<summary class="cursor-pointer font-semibold text-slate-800">
							Advanced Settings (Model, Draft System Instructions &amp; JSON Input)
						</summary>
						<div class="mt-3 space-y-3">
							<div class="grid gap-3 sm:grid-cols-3">
								<label class="font-medium text-slate-700">Provider
									<select bind:value={labProvider} class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
										<option value="openai">openai (frontier)</option>
										<option value="gemini">gemini (frontier)</option>
										<option value="ollama">ollama (local)</option>
									</select>
								</label>
								<label class="font-medium text-slate-700">Model
									<input bind:value={labModel} class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5" />
								</label>
								<label class="font-medium text-slate-700">Reasoning
									<select bind:value={labReasoning} class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
										<option value="low">low</option>
										<option value="medium">medium</option>
										<option value="high">high</option>
									</select>
								</label>
							</div>
							<label class="block font-medium text-slate-700">Draft System Instructions (optional override — does not alter permanent config)
								<textarea bind:value={labInstructions} rows="4" class="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 font-mono text-[11px]"></textarea>
							</label>
							<label class="block font-medium text-slate-700">JSON Input Snapshot {labDatasetPreset === 'custom_assignment' ? '(optional supplemental context)' : '(benchmark input)'}
								<textarea bind:value={labInputJson} rows="5" class="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 font-mono text-[11px]"></textarea>
							</label>
						</div>
					</details>

					<div class="flex flex-wrap items-center gap-2">
						<button
							type="button"
							disabled={labRunning}
							onclick={runIsolatedLabTest}
							class="flex-1 rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-800 disabled:opacity-60"
						>
							{labRunning ? 'Running Agent…' : 'Run Agent'}
						</button>
					</div>

					{#if labError}
						<p class="rounded-lg bg-rose-50 p-3 text-rose-800">{labError}</p>
					{/if}
				</div>

				<!-- Live Activity, Tool Calls, Sources & Findings Panel -->
				<div class="space-y-4">
					{#if labRunning}
						<div class="rounded-2xl border border-blue-200 bg-blue-50/70 p-5 shadow-sm text-xs">
							<div class="flex items-center gap-2">
								<span class="h-2.5 w-2.5 animate-pulse rounded-full bg-blue-600"></span>
								<h3 class="text-sm font-bold text-blue-950">Live Agent Execution ({labAgentId})</h3>
							</div>
							<p class="mt-1.5 text-blue-900">{labStatusText}</p>
							{#if graphEvents.filter((e) => e.fromAgent === labAgentId || e.toAgent === labAgentId).length > 0}
								<div class="mt-3 space-y-1.5 border-t border-blue-200 pt-3">
									<p class="font-semibold text-blue-950">Live Events:</p>
									{#each graphEvents.filter((e) => e.fromAgent === labAgentId || e.toAgent === labAgentId).slice(-5).reverse() as ev}
										<p class="text-blue-900">• [{ev.eventType}] {ev.summary}</p>
									{/each}
								</div>
							{/if}
						</div>
					{/if}

					{#if labResult}
						<div class="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm space-y-4 text-xs">
							<div class="flex flex-wrap items-center justify-between gap-2">
								<h3 class="text-sm font-bold text-slate-900">
									Execution Complete ({labResult.evaluation.completenessScore})
								</h3>
								<span class="font-mono text-slate-600">
									{labResult.provider}/{labResult.model} · {(labResult.durationMs / 1000).toFixed(1)}s · ${labResult.costUsd.toFixed(4)}
								</span>
							</div>

							<div>
								<p class="font-semibold text-slate-900">Summary</p>
								<p class="mt-1 leading-relaxed text-slate-700">{labResult.output.summary}</p>
							</div>

							{#if labResult.output.statedRationale || labResult.planRationale}
								<div class="rounded-xl bg-slate-50 p-3">
									<p class="font-semibold text-slate-900">Decisions &amp; Stated Rationale</p>
									<p class="mt-1 text-slate-700">{labResult.output.statedRationale || labResult.planRationale}</p>
								</div>
							{/if}

							{#if labResult.executedQueries?.length > 0}
								<div>
									<p class="font-semibold text-slate-900">Search Queries Executed ({labResult.executedQueries.length})</p>
									<ul class="mt-1 list-disc space-y-0.5 pl-4 text-slate-700">
										{#each labResult.executedQueries as q}
											<li>{q}</li>
										{/each}
									</ul>
								</div>
							{/if}

							{#if labResult.toolCalls?.length > 0}
								<div>
									<p class="font-semibold text-slate-900">Tool Calls &amp; Activity ({labResult.toolCalls.length})</p>
									<div class="mt-1.5 space-y-1.5">
										{#each labResult.toolCalls as tc}
											<div class="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
												<span class="font-semibold text-slate-900">{tc.step}. {tc.tool}</span>
												<span class="ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold {tc.status === 'Success' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}">{tc.status}</span>
												<p class="mt-0.5 text-slate-600">{tc.summary}</p>
											</div>
										{/each}
									</div>
								</div>
							{/if}

							{#if labResult.retrievedSources?.length > 0}
								<div>
									<p class="font-semibold text-slate-900">Retrieved Sources ({labResult.retrievedSources.length})</p>
									<div class="mt-1.5 space-y-1.5">
										{#each labResult.retrievedSources as src}
											<div class="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
												<div class="flex items-center justify-between gap-2">
													<a href={src.url} target="_blank" rel="noreferrer" class="font-semibold text-blue-700 hover:underline">
														{src.title}
													</a>
													<span class="rounded bg-slate-200 px-1.5 py-0.5 text-[10px]">{src.sourceType}</span>
												</div>
												{#if src.excerpt}
													<p class="mt-1 text-slate-600">{src.excerpt}</p>
												{/if}
											</div>
										{/each}
									</div>
								</div>
							{/if}

							<div>
								<p class="font-semibold text-slate-900">Key Findings</p>
								<ul class="mt-1 list-disc space-y-1 pl-4 text-slate-700">
									{#each labResult.output.keyFindings || [] as f}
										<li>{f}</li>
									{/each}
								</ul>
							</div>

							{#if labResult.output.limitations?.length > 0}
								<div class="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-amber-950">
									<p class="font-semibold">Limitations &amp; Caveats</p>
									<ul class="mt-1 list-disc space-y-0.5 pl-4">
										{#each labResult.output.limitations as l}
											<li>{l}</li>
										{/each}
									</ul>
								</div>
							{/if}
						</div>
					{/if}

					<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm text-xs">
						<h3 class="text-sm font-semibold text-slate-900">Recent Preserved Lab Runs ({data.recentLabRuns.length})</h3>
						<div class="mt-3 space-y-2">
							{#each data.recentLabRuns as lr}
								<div class="rounded-lg border border-slate-100 bg-slate-50 p-3">
									<div class="flex justify-between font-semibold text-slate-900">
										<span>{lr.agentId} · {lr.provider}/{lr.model}</span>
										<span>{lr.status} · ${lr.costUsd.toFixed(4)}</span>
									</div>
									<p class="mt-0.5 text-slate-600">{lr.datasetLabel} · {(lr.durationMs / 1000).toFixed(1)}s</p>
								</div>
							{/each}
						</div>
					</div>
				</div>
			</section>
		{/if}

		<!-- ========================================================= -->
		<!-- TAB 4: RESEARCH MONITOR & INSURANCE KNOWLEDGE LIBRARY     -->
		<!-- ========================================================= -->
		{#if activeTab === 'research'}
			<section class="space-y-6">
				<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 text-xs">
					<div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
						<p class="text-slate-500">SERPAPI Queries</p>
						<p class="mt-1 text-xl font-bold text-slate-900">{data.researchMetrics.totalSearches}</p>
					</div>
					<div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
						<p class="text-slate-500">Firecrawl Pages</p>
						<p class="mt-1 text-xl font-bold text-slate-900">{data.researchMetrics.totalWebsitesRetrieved}</p>
					</div>
					<div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
						<p class="text-slate-500">Approved Evidence</p>
						<p class="mt-1 text-xl font-bold text-emerald-700">{data.researchMetrics.evidenceApproved}</p>
					</div>
					<div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
						<p class="text-slate-500">Pending Review</p>
						<p class="mt-1 text-xl font-bold text-amber-700">{data.researchMetrics.evidencePending}</p>
					</div>
					<div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
						<p class="text-slate-500">Research Spend</p>
						<p class="mt-1 text-xl font-bold text-slate-900">${data.researchMetrics.totalCostUsd.toFixed(4)}</p>
					</div>
				</div>

				<!-- Persistent Reusable Insurance Knowledge Library -->
				<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<h3 class="text-sm font-semibold text-slate-900">
						Reusable Insurance Knowledge Library ({data.knowledgeEntries.length} entries)
					</h3>
					<p class="text-xs text-slate-500">
						Strictly separated from confidential engagement records. Agents search this library before executing external web searches.
					</p>
					<div class="mt-3 space-y-3 text-xs">
						{#each data.knowledgeEntries as entry}
							<div class="rounded-xl border border-slate-200 p-4">
								<div class="flex flex-wrap items-center justify-between gap-2">
									<div>
										<span class="font-bold text-slate-900">{entry.sourceTitle}</span>
										<span class="ml-2 rounded bg-slate-100 px-2 py-0.5 text-[11px]">{entry.insuranceCategory} · {entry.jurisdiction}</span>
									</div>
									<span class="rounded-full px-2.5 py-0.5 font-semibold {entry.verificationStatus === 'Approved' ? 'bg-emerald-50 text-emerald-700' : entry.verificationStatus === 'Archived' ? 'bg-slate-100 text-slate-600' : 'bg-amber-50 text-amber-800'}">
										{entry.verificationStatus} (v{entry.versionNumber})
									</span>
								</div>
								<p class="mt-1 text-[11px] text-blue-700 break-all">{entry.sourceUrl}</p>
								<p class="mt-1 text-slate-600">
									Credibility: {entry.credibilityRating} · Retrieved: {entry.retrievalDate} · Freshness due: {entry.freshnessReviewDue || '—'}
								</p>
								<div class="mt-2.5 flex gap-2">
									<form method="POST" action="?/reviewKnowledgeEntry" use:enhance class="flex gap-1.5">
										<input type="hidden" name="entryId" value={entry.id} />
										<button type="submit" name="status" value="Approved" class="rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white">Approve</button>
										<button type="submit" name="status" value="NeedsCorrection" class="rounded border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-900">Needs Correction</button>
										<button type="submit" name="status" value="Archived" class="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700">Archive</button>
									</form>
								</div>
							</div>
						{/each}
					</div>
				</div>

				<!-- Search & Retrieval Query Log -->
				<div class="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<h3 class="text-sm font-semibold text-slate-900">External Search &amp; Retrieval Activity Log</h3>
					<table class="mt-3 min-w-full divide-y divide-slate-200 text-left text-xs">
						<thead class="bg-slate-50 text-[11px] uppercase text-slate-500">
							<tr>
								<th class="px-3 py-2">Tool / Provider</th>
								<th class="px-3 py-2">Agent</th>
								<th class="px-3 py-2">Sanitized Query / URL</th>
								<th class="px-3 py-2">Status</th>
								<th class="px-3 py-2 text-right">Duration</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-slate-100">
							{#each data.researchLogs as log}
								<tr>
									<td class="px-3 py-2 font-medium">{log.toolName} ({log.provider})</td>
									<td class="px-3 py-2">{log.agentId}</td>
									<td class="px-3 py-2 max-w-md truncate">{log.sanitizedQueryOrUrl}</td>
									<td class="px-3 py-2">{log.status}</td>
									<td class="px-3 py-2 text-right">{log.durationMs}ms</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</section>
		{/if}
	</main>
</div>
