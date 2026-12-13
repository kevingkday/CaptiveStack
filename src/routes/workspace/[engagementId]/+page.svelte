<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageData, ActionData } from './$types';
	import {
		ArrowLeft,
		UploadCloud,
		FileText,
		ShieldCheck,
		AlertTriangle,
		HelpCircle,
		Sparkles,
		Download,
		CheckCircle2,
		AlertCircle,
		Cpu
	} from 'lucide-svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	let activeTab = $state<'documents' | 'program' | 'missing' | 'claims' | 'suitability'>('documents');
	let uploading = $state(false);
	let analyzingDocId = $state<string | null>(null);
	let normalizingDocId = $state<string | null>(null);
	let runningSuitability = $state(false);

	function badgeForSuitability(cat: string) {
		if (cat === 'SUITABLE') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
		if (cat === 'PARTIAL') return 'bg-blue-50 text-blue-700 border-blue-200';
		if (cat === 'TRADITIONAL') return 'bg-slate-100 text-slate-700 border-slate-300';
		return 'bg-amber-50 text-amber-800 border-amber-200';
	}

	function parseJsonArray(raw: string | null | undefined): string[] {
		if (!raw) return [];
		try {
			const parsed = JSON.parse(raw);
			return Array.isArray(parsed) ? parsed : [];
		} catch {
			return [];
		}
	}

	function formatCurrency(val: number | null | undefined, currency = 'USD') {
		if (val === null || val === undefined) return '—';
		return new Intl.NumberFormat('en-US', {
			style: 'currency',
			currency,
			maximumFractionDigits: 0
		}).format(val);
	}

	function badgeForVerification(status: string) {
		if (status === 'VERIFIED_PROVISION') {
			return 'bg-emerald-50 text-emerald-700 border-emerald-200';
		}
		if (status === 'NEEDS_BROKER_REVIEW') {
			return 'bg-amber-50 text-amber-800 border-amber-200';
		}
		return 'bg-blue-50 text-blue-700 border-blue-200';
	}

	const openMissingCount = $derived(
		(data.engagement.missingInfoRequests || []).filter((r: any) => r.status === 'Open').length
	);
</script>

<svelte:head>
	<title>{data.engagement.client?.name || 'Engagement'} | CaptiveStack Workspace</title>
</svelte:head>

<div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
	<!-- Header -->
	<div class="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
		<div class="space-y-1">
			<a href="/workspace" class="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700">
				<ArrowLeft class="w-3.5 h-3.5" />
				<span>All Client Engagements</span>
			</a>
			<div class="flex flex-wrap items-center gap-2.5">
				<h1 class="text-2xl font-extrabold text-slate-900 tracking-tight">
					{data.engagement.client?.name}
				</h1>
				<span class="text-xs font-mono px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-semibold">
					{data.engagement.status}
				</span>
			</div>
			<p class="text-xs text-slate-600">{data.engagement.title}</p>
		</div>

		<div class="flex flex-wrap items-center gap-2 text-xs">
			<span class="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-mono">
				{data.engagement.client?.industrySlug} • {data.engagement.client?.jurisdiction}
			</span>
			<span class="px-2.5 py-1 rounded-lg border {data.hasOpenAiKey ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-amber-50 border-amber-200 text-amber-800'} font-semibold">
				{data.hasOpenAiKey ? 'GPT-6.3 Astra Ready' : 'Set OPENAI_API_KEY in Cloudflare'}
			</span>
		</div>
	</div>

	{#if form?.error}
		<div class="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
			<AlertCircle class="w-4 h-4 shrink-0" />
			<span>{form.error}</span>
		</div>
	{/if}

	{#if form?.analysisSuccess}
		<div class="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
			<CheckCircle2 class="w-4 h-4 shrink-0" />
			<span>
				Extraction completed via <strong>{form.modelUsed}</strong>: {form.policiesExtracted} policy record(s) and {form.missingInfoCreated} dynamic follow-up item(s) persisted.
			</span>
		</div>
	{/if}

	{#if form?.claimsSuccess}
		<div class="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
			<CheckCircle2 class="w-4 h-4 shrink-0" />
			<span>
				Loss run normalized via <strong>{form.claimsMethod}</strong>: {form.claimsNormalized} claim record(s) persisted and deterministic analytics updated.
			</span>
		</div>
	{/if}

	{#if form?.suitabilitySuccess}
		<div class="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
			<CheckCircle2 class="w-4 h-4 shrink-0" />
			<span>
				Preliminary Suitability Assessment completed (<strong>{form.structuringModel}</strong> → <strong>{form.leadModel}</strong>): {form.layersEvaluated} risk layer(s) classified.
			</span>
		</div>
	{/if}

	{#if form?.decisionRecorded}
		<div class="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-xs flex items-center gap-2">
			<CheckCircle2 class="w-4 h-4 shrink-0" />
			<span>Decision Gate recorded: <strong class="font-mono">{form.decisionRecorded}</strong>.</span>
		</div>
	{/if}

	<!-- Tabs -->
	<div class="border-b border-slate-200 flex items-center gap-2 overflow-x-auto">
		<button
			type="button"
			onclick={() => (activeTab = 'documents')}
			class="px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap {activeTab === 'documents' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-600 hover:text-slate-900'}"
		>
			1. Intake &amp; Documents ({data.engagement.documents?.length || 0})
		</button>
		<button
			type="button"
			onclick={() => (activeTab = 'program')}
			class="px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap {activeTab === 'program' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-600 hover:text-slate-900'}"
		>
			2. Insurance Program ({data.engagement.policies?.length || 0} Policies)
		</button>
		<button
			type="button"
			onclick={() => (activeTab = 'missing')}
			class="px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap {activeTab === 'missing' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-600 hover:text-slate-900'}"
		>
			3. Missing Info ({openMissingCount} Open)
		</button>
		<button
			type="button"
			onclick={() => (activeTab = 'claims')}
			class="px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap {activeTab === 'claims' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-600 hover:text-slate-900'}"
		>
			4. Claims &amp; Loss History ({data.engagement.claims?.length || 0})
		</button>
		<button
			type="button"
			onclick={() => (activeTab = 'suitability')}
			class="px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap {activeTab === 'suitability' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-600 hover:text-slate-900'}"
		>
			5. Suitability &amp; Decision Gate
		</button>
	</div>

	<!-- TAB 1: Documents -->
	{#if activeTab === 'documents'}
		<div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
			<div class="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
				<div class="flex items-center gap-2 font-bold text-slate-900 text-sm">
					<UploadCloud class="w-4 h-4 text-blue-600" />
					<h2>Upload Client Document (R2 Vault)</h2>
				</div>
				<form
					method="POST"
					action="?/uploadDocument"
					enctype="multipart/form-data"
					use:enhance={() => {
						uploading = true;
						return async ({ update }) => {
							uploading = false;
							await update();
						};
					}}
					class="space-y-3 text-xs"
				>
					<div>
						<label for="documentCategory" class="block font-semibold text-slate-700 mb-1">Document Category</label>
						<select
							id="documentCategory"
							name="documentCategory"
							class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
						>
							{#each data.documentCategories as cat}
								<option value={cat}>{cat.replace(/_/g, ' ')}</option>
							{/each}
						</select>
					</div>

					<div>
						<label for="file" class="block font-semibold text-slate-700 mb-1">File (PDF, CSV, XLSX, DOCX)</label>
						<input
							id="file"
							name="file"
							type="file"
							required
							accept=".pdf,.csv,.xlsx,.xls,.docx,.txt"
							class="w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-blue-50 file:text-blue-700 file:font-semibold"
						/>
					</div>

					<button
						type="submit"
						disabled={uploading}
						class="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold transition-colors"
					>
						{uploading ? 'Uploading to R2...' : 'Upload to Encrypted Vault'}
					</button>
				</form>
			</div>

			<div class="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
				<h2 class="font-bold text-slate-900 text-sm">Uploaded Engagement Packet</h2>

				{#if !data.engagement.documents || data.engagement.documents.length === 0}
					<p class="text-xs text-slate-500 py-6 text-center">
						No documents uploaded yet. Upload policy declarations, endorsements, schedules, or loss runs to begin.
					</p>
				{:else}
					<div class="divide-y divide-slate-100">
						{#each data.engagement.documents as doc}
							<div class="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
								<div class="space-y-1">
									<div class="flex items-center gap-2">
										<FileText class="w-4 h-4 text-blue-600 shrink-0" />
										<span class="font-semibold text-xs text-slate-900">{doc.fileName}</span>
										<span class="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
											{doc.documentCategory}
										</span>
										<span class="text-[10px] font-mono px-2 py-0.5 rounded {doc.parseStatus === 'Parsed' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : doc.parseStatus === 'Failed' ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}">
											{doc.parseStatus}
										</span>
									</div>
									{#if doc.extractedSummary}
										<p class="text-xs text-slate-600 pl-6">{doc.extractedSummary}</p>
									{/if}
								</div>

								<div class="flex items-center gap-2 shrink-0">
									{#if doc.documentRecordId}
										<a
											href={`/api/documents/download?docId=${encodeURIComponent(doc.documentRecordId)}`}
											class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold"
										>
											<Download class="w-3.5 h-3.5" />
											<span>Download</span>
										</a>
									{/if}

									<form
										method="POST"
										action="?/analyzeDocument"
										use:enhance={() => {
											analyzingDocId = doc.id;
											return async ({ update }) => {
												analyzingDocId = null;
												await update();
											};
										}}
									>
										<input type="hidden" name="documentId" value={doc.id} />
										<button
											type="submit"
											disabled={analyzingDocId === doc.id}
											class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold"
										>
											<Sparkles class="w-3.5 h-3.5" />
											<span>{analyzingDocId === doc.id ? 'Analyzing...' : 'Extract Program'}</span>
										</button>
									</form>

									{#if doc.documentCategory === 'loss_run' || doc.fileName.toLowerCase().endsWith('.csv')}
										<form
											method="POST"
											action="?/normalizeLossRun"
											use:enhance={() => {
												normalizingDocId = doc.id;
												return async ({ update }) => {
													normalizingDocId = null;
													await update();
												};
											}}
										>
											<input type="hidden" name="documentId" value={doc.id} />
											<button
												type="submit"
												disabled={normalizingDocId === doc.id}
												class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
											>
												<span>{normalizingDocId === doc.id ? 'Normalizing...' : 'Normalize Loss Run'}</span>
											</button>
										</form>
									{/if}
								</div>
							</div>
						{/each}
					</div>
				{/if}

				{#if data.usageLogs.length > 0}
					<div class="pt-4 border-t border-slate-100">
						<div class="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
							<Cpu class="w-3.5 h-3.5" />
							<span>Recent AI Execution Telemetry</span>
						</div>
						<div class="space-y-1 text-[11px] font-mono text-slate-600">
							{#each data.usageLogs.slice(0, 5) as log}
								<div class="flex items-center justify-between">
									<span>{log.provider}/{log.model} ({log.taskType})</span>
									<span>{log.inputTokens} in / {log.outputTokens} out • {log.latencyMs}ms • {log.status}</span>
								</div>
							{/each}
						</div>
					</div>
				{/if}
			</div>
		</div>
	{/if}

	<!-- TAB 2: Structured Insurance Program -->
	{#if activeTab === 'program'}
		<div class="space-y-6">
			{#if !data.engagement.policies || data.engagement.policies.length === 0}
				<div class="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-xs text-slate-500">
					No policies extracted yet. Upload a policy declarations PDF or schedule in Tab 1 and click <strong>Extract Program</strong>.
				</div>
			{:else}
				{#each data.engagement.policies as pol}
					<div class="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
						<div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
							<div>
								<div class="flex flex-wrap items-center gap-2">
									<ShieldCheck class="w-4 h-4 text-blue-600" />
									<h3 class="font-bold text-slate-900 text-sm">{pol.lineOfBusiness} — {pol.carrierName}</h3>
									<span class="text-[10px] font-mono px-2 py-0.5 rounded border {badgeForVerification(pol.verificationStatus)}">
										{pol.verificationStatus}
									</span>
								</div>
								<p class="text-xs text-slate-600 mt-1">
									Policy #{pol.policyNumber || 'N/A'} • Period: {pol.policyPeriodStart || '?'} to {pol.policyPeriodEnd || '?'} • Trigger: {pol.coverageTrigger} • Source: {pol.sourcePageRef || 'Unspecified'}
								</p>
							</div>
							<div class="text-right">
								<div class="text-sm font-extrabold text-slate-900">{formatCurrency(pol.annualPremium, pol.currency)}</div>
								<div class="text-[11px] text-slate-500">Annual Premium</div>
							</div>
						</div>

						{#if pol.coverages && pol.coverages.length > 0}
							<div class="overflow-x-auto">
								<table class="w-full text-left text-xs border-t border-slate-100">
									<thead>
										<tr class="text-[11px] text-slate-500 uppercase border-b border-slate-100">
											<th class="py-2 pr-3">Coverage</th>
											<th class="py-2 pr-3">Limit</th>
											<th class="py-2 pr-3">Aggregate</th>
											<th class="py-2 pr-3">Deductible / SIR</th>
											<th class="py-2 pr-3">Status &amp; Source</th>
										</tr>
									</thead>
									<tbody class="divide-y divide-slate-100">
										{#each pol.coverages as cov}
											<tr>
												<td class="py-2 pr-3 font-semibold text-slate-800">{cov.coverageName}</td>
												<td class="py-2 pr-3">{formatCurrency(cov.limitAmount, pol.currency)}</td>
												<td class="py-2 pr-3">{formatCurrency(cov.aggregateLimit, pol.currency)}</td>
												<td class="py-2 pr-3">
													{formatCurrency(cov.deductibleAmount ?? cov.sirAmount, pol.currency)}
													{#if cov.sirAmount}
														<span class="text-[10px] text-slate-500">(SIR)</span>
													{/if}
												</td>
												<td class="py-2 pr-3">
													<span class="text-[10px] font-mono px-1.5 py-0.5 rounded border {badgeForVerification(cov.verificationStatus)}">
														{cov.verificationStatus}
													</span>
													{#if cov.sourcePageRef}
														<span class="text-[11px] text-slate-500 ml-1">({cov.sourcePageRef})</span>
													{/if}
												</td>
											</tr>
										{/each}
									</tbody>
								</table>
							</div>
						{/if}

						{#if pol.provisions && pol.provisions.length > 0}
							<div class="space-y-2 pt-2 border-t border-slate-100">
								<h4 class="text-xs font-bold text-slate-700">Exclusions, Endorsements &amp; Provisions</h4>
								<div class="grid grid-cols-1 md:grid-cols-2 gap-3">
									{#each pol.provisions as prov}
										<div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
											<div class="flex items-center justify-between gap-2">
												<span class="font-bold text-slate-800">{prov.provisionType}: {prov.title}</span>
												<span class="text-[10px] font-mono px-1.5 py-0.5 rounded border {badgeForVerification(prov.verificationStatus)}">
													{prov.verificationStatus}
												</span>
											</div>
											<p class="text-slate-600">{prov.summary}</p>
											{#if prov.sourcePageRef}
												<p class="text-[11px] text-slate-500 font-mono">Source: {prov.sourcePageRef}</p>
											{/if}
										</div>
									{/each}
								</div>
							</div>
						{/if}
					</div>
				{/each}
			{/if}

			{#if data.programWideFindings.length > 0}
				<div class="bg-amber-50/70 rounded-2xl border border-amber-200 p-6 space-y-3">
					<div class="flex items-center gap-2 font-bold text-amber-900 text-sm">
						<AlertTriangle class="w-4 h-4 text-amber-600" />
						<h3>Program-Wide Gaps, Overlaps &amp; Broker Review Flags</h3>
					</div>
					<div class="space-y-2">
						{#each data.programWideFindings as finding}
							<div class="p-3 rounded-xl bg-white border border-amber-200 text-xs space-y-1">
								<div class="flex items-center justify-between">
									<span class="font-bold text-slate-900">{finding.provisionType}: {finding.title}</span>
									<span class="text-[10px] font-mono px-2 py-0.5 rounded border {badgeForVerification(finding.verificationStatus)}">
										{finding.verificationStatus}
									</span>
								</div>
								<p class="text-slate-600">{finding.summary}</p>
							</div>
						{/each}
					</div>
				</div>
			{/if}
		</div>
	{/if}

	<!-- TAB 3: Dynamic Missing Information Requests -->
	{#if activeTab === 'missing'}
		<div class="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
			<div class="flex items-center gap-2 font-bold text-slate-900 text-sm">
				<HelpCircle class="w-4 h-4 text-blue-600" />
				<h2>Dynamic Missing Information Requests</h2>
			</div>

			{#if !data.engagement.missingInfoRequests || data.engagement.missingInfoRequests.length === 0}
				<p class="text-xs text-slate-500 py-6 text-center">
					No open information requests yet. Run program extraction on uploaded documents to automatically identify missing underwriting and claims data.
				</p>
			{:else}
				<div class="space-y-3">
					{#each data.engagement.missingInfoRequests as item}
						<div class="p-4 rounded-xl border border-slate-200 space-y-2 text-xs">
							<div class="flex items-center justify-between gap-2">
								<div class="flex items-center gap-2">
									<span class="font-bold text-slate-900">{item.category}</span>
									<span class="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
										{item.priority}
									</span>
								</div>
								<span class="text-[10px] font-mono px-2 py-0.5 rounded {item.status === 'Open' ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'}">
									{item.status}
								</span>
							</div>
							<p class="font-medium text-slate-800">{item.question}</p>
							<p class="text-slate-500">{item.rationale}</p>

							{#if item.status === 'Open'}
								<form method="POST" action="?/respondMissingInfo" use:enhance class="flex flex-col sm:flex-row gap-2 pt-2">
									<input type="hidden" name="requestId" value={item.id} />
									<input
										name="clientResponse"
										placeholder="Enter client / broker answer or note..."
										class="flex-1 px-3 py-1.5 rounded-lg border border-slate-300"
									/>
									<button
										type="submit"
										name="status"
										value="Answered"
										class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
									>
										Save Answer
									</button>
									<button
										type="submit"
										name="status"
										value="Dismissed"
										class="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 font-semibold"
									>
										Dismiss
									</button>
								</form>
							{:else if item.clientResponse}
								<div class="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200 text-emerald-900">
									<strong>Response:</strong> {item.clientResponse}
								</div>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</div>
	{/if}

	<!-- TAB 4: Deterministic Claims & Loss History -->
	{#if activeTab === 'claims'}
		<div class="space-y-6">
			{#if !data.latestClaimsSnapshot}
				<div class="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-xs text-slate-500">
					No loss runs normalized yet. Upload a CSV or PDF loss run under Tab 1 (category: <strong>loss run</strong>) and click <strong>Normalize Loss Run</strong>.
				</div>
			{:else}
				<div class="grid grid-cols-2 md:grid-cols-4 gap-4">
					<div class="bg-white rounded-2xl border border-slate-200 p-4">
						<div class="text-[11px] text-slate-500 uppercase font-semibold">Total Claims</div>
						<div class="text-xl font-extrabold text-slate-900 mt-1">{data.latestClaimsSnapshot.totalClaims}</div>
						<div class="text-[11px] text-slate-500">{data.latestClaimsSnapshot.openClaims} Open • {data.latestClaimsSnapshot.yearsAnalyzed} yr(s)</div>
					</div>
					<div class="bg-white rounded-2xl border border-slate-200 p-4">
						<div class="text-[11px] text-slate-500 uppercase font-semibold">Total Incurred</div>
						<div class="text-xl font-extrabold text-slate-900 mt-1">{formatCurrency(data.latestClaimsSnapshot.totalIncurred)}</div>
						<div class="text-[11px] text-slate-500">Paid {formatCurrency(data.latestClaimsSnapshot.totalPaid)} • Res {formatCurrency(data.latestClaimsSnapshot.totalReserve)}</div>
					</div>
					<div class="bg-white rounded-2xl border border-slate-200 p-4">
						<div class="text-[11px] text-slate-500 uppercase font-semibold">Avg / Median Severity</div>
						<div class="text-xl font-extrabold text-slate-900 mt-1">{formatCurrency(data.latestClaimsSnapshot.averageSeverity)}</div>
						<div class="text-[11px] text-slate-500">Median {formatCurrency(data.latestClaimsSnapshot.medianSeverity)} • Max {formatCurrency(data.latestClaimsSnapshot.largestClaim)}</div>
					</div>
					<div class="bg-white rounded-2xl border border-slate-200 p-4">
						<div class="text-[11px] text-slate-500 uppercase font-semibold">Credibility &amp; Loss Ratio</div>
						<div class="text-xl font-extrabold text-slate-900 mt-1">
							{data.latestClaimsSnapshot.historicalLossRatio !== null ? `${Math.round(data.latestClaimsSnapshot.historicalLossRatio * 100)}%` : 'N/A'}
						</div>
						<div class="text-[11px] text-slate-500">Credibility: {data.latestClaimsSnapshot.credibilityLevel} • Top 3: {data.latestClaimsSnapshot.top3ConcentrationPct}%</div>
					</div>
				</div>

				{#if data.latestClaimsMetrics?.dataQualityWarnings?.length > 0}
					<div class="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
						<div class="font-bold">Deterministic Data Completeness &amp; Credibility Notices ({data.latestClaimsSnapshot.engineVersion})</div>
						<ul class="list-disc pl-5 space-y-0.5">
							{#each data.latestClaimsMetrics.dataQualityWarnings as warn}
								<li>{warn}</li>
							{/each}
						</ul>
					</div>
				{/if}

				{#if data.engagement.claims && data.engagement.claims.length > 0}
					<div class="bg-white rounded-2xl border border-slate-200 p-6 overflow-x-auto">
						<h3 class="font-bold text-slate-900 text-sm mb-3">Normalized Claim-Level Ledger</h3>
						<table class="w-full text-left text-xs">
							<thead>
								<tr class="text-[11px] uppercase text-slate-500 border-b border-slate-200">
									<th class="py-2 pr-3">Claim #</th>
									<th class="py-2 pr-3">Loss Date</th>
									<th class="py-2 pr-3">Line</th>
									<th class="py-2 pr-3">Status</th>
									<th class="py-2 pr-3">Paid</th>
									<th class="py-2 pr-3">Reserve</th>
									<th class="py-2 pr-3">Incurred</th>
									<th class="py-2 pr-3">Source</th>
								</tr>
							</thead>
							<tbody class="divide-y divide-slate-100">
								{#each data.engagement.claims.slice(0, 100) as c}
									<tr>
										<td class="py-2 pr-3 font-mono">{c.claimNumber || '—'}</td>
										<td class="py-2 pr-3">{c.lossDate || c.policyYear || '—'}</td>
										<td class="py-2 pr-3">{c.lineOfBusiness}</td>
										<td class="py-2 pr-3">{c.claimStatus}</td>
										<td class="py-2 pr-3">{formatCurrency(c.paidLoss)}</td>
										<td class="py-2 pr-3">{formatCurrency(c.outstandingReserve)}</td>
										<td class="py-2 pr-3 font-semibold">{formatCurrency(c.incurredLoss)}</td>
										<td class="py-2 pr-3 text-slate-500 font-mono text-[11px]">{c.sourcePageRef || '—'}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			{/if}
		</div>
	{/if}

	<!-- TAB 5: Preliminary Captive Suitability & Decision Gate -->
	{#if activeTab === 'suitability'}
		<div class="space-y-6">
			<div class="p-4 rounded-2xl bg-slate-100 border border-slate-300 text-xs text-slate-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
				<div>
					<strong class="text-slate-900 uppercase tracking-wider">AI-Assisted Preliminary Assessment — Not an Actuarial Opinion</strong>
					<p class="mt-0.5">
						Generated by the Captive Structuring Agent and Lead Captive Consultant Agent (GPT-6.3 Astra) grounded in extracted policy provisions and deterministic claims analytics. Subject to professional actuarial, broker, and domicile regulatory review.
					</p>
				</div>

				<div class="flex items-center gap-2 shrink-0">
					<form
						method="POST"
						action="?/runSuitability"
						use:enhance={() => {
							runningSuitability = true;
							return async ({ update }) => {
								runningSuitability = false;
								await update();
							};
						}}
					>
						<button
							type="submit"
							disabled={runningSuitability}
							class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold"
						>
							<Sparkles class="w-3.5 h-3.5" />
							<span>{runningSuitability ? 'Running Multi-Agent Analysis...' : 'Run Preliminary Suitability'}</span>
						</button>
					</form>

					{#if data.latestSuitability}
						<button
							type="button"
							onclick={() => window.print()}
							class="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
						>
							Print / PDF
						</button>
					{/if}
				</div>
			</div>

			{#if !data.latestSuitability}
				<div class="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-xs text-slate-500">
					Click <strong>Run Preliminary Suitability</strong> above to invoke the Captive Structuring Agent and Lead Captive Consultant Agent (GPT-6.3 Astra) on this engagement's insurance program and deterministic claims data.
				</div>
			{:else}
				<div class="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
					<div class="flex flex-wrap items-center justify-between gap-3">
						<div class="flex items-center gap-2">
							<h2 class="font-bold text-slate-900 text-base">Preliminary Suitability Summary</h2>
							<span class="text-xs font-mono px-2.5 py-0.5 rounded-full border font-bold {badgeForSuitability(data.latestSuitability.overallRecommendation)}">
								{data.latestSuitability.overallRecommendation}
							</span>
						</div>
						<span class="text-xs font-mono px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700">
							Decision Gate: {data.latestSuitability.decisionStatus}
						</span>
					</div>

					<p class="text-sm text-slate-700 leading-relaxed">{data.latestSuitability.executiveSummary}</p>

					{#if data.latestSuitability.structureComparisonNotes}
						<div class="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
							<div class="font-bold text-slate-900">Alternative Risk Financing Comparison</div>
							<p>{data.latestSuitability.structureComparisonNotes}</p>
						</div>
					{/if}

					{#if data.engagement.riskLayerAssessments && data.engagement.riskLayerAssessments.length > 0}
						<div class="overflow-x-auto pt-2">
							<h3 class="font-bold text-slate-900 text-xs uppercase tracking-wider mb-2">Layer-by-Layer Suitability Classification</h3>
							<table class="w-full text-left text-xs">
								<thead>
									<tr class="text-[11px] uppercase text-slate-500 border-b border-slate-200">
										<th class="py-2 pr-3">Line of Business</th>
										<th class="py-2 pr-3">Evaluated Risk Layer</th>
										<th class="py-2 pr-3">Classification</th>
										<th class="py-2 pr-3">Structure Hint</th>
										<th class="py-2 pr-3">Rationale &amp; Key Risks</th>
									</tr>
								</thead>
								<tbody class="divide-y divide-slate-100">
									{#each data.engagement.riskLayerAssessments as layer}
										<tr>
											<td class="py-2.5 pr-3 font-semibold text-slate-900">{layer.lineOfBusiness}</td>
											<td class="py-2.5 pr-3 font-mono text-[11px]">{layer.proposedLayerDescription}</td>
											<td class="py-2.5 pr-3">
												<span class="text-[10px] font-mono px-2 py-0.5 rounded border font-bold {badgeForSuitability(layer.suitabilityCategory)}">
													{layer.suitabilityCategory}
												</span>
											</td>
											<td class="py-2.5 pr-3">{layer.recommendedStructureHint || '—'}</td>
											<td class="py-2.5 pr-3 text-slate-600">{layer.rationale}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/if}

					{#if parseJsonArray(data.latestSuitability.unresolvedIssuesJson).length > 0}
						<div class="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
							<div class="font-bold">Unresolved Issues &amp; Information Gaps</div>
							<ul class="list-disc pl-5 space-y-0.5">
								{#each parseJsonArray(data.latestSuitability.unresolvedIssuesJson) as issue}
									<li>{issue}</li>
								{/each}
							</ul>
						</div>
					{/if}

					<!-- Formal Decision Gate -->
					<div class="pt-4 border-t border-slate-200 space-y-3">
						<h3 class="font-bold text-slate-900 text-sm">Stage 4 Decision Gate</h3>
						<form method="POST" action="?/recordDecisionGate" use:enhance class="space-y-3 text-xs">
							<input type="hidden" name="decisionId" value={data.latestSuitability.id} />
							<textarea
								name="decisionRationale"
								rows="2"
								placeholder="Record client / consultant rationale for proceeding, requesting additional data, or concluding a captive is not appropriate..."
								class="w-full px-3 py-2 rounded-xl border border-slate-300"
							>{data.latestSuitability.decisionRationale || ''}</textarea>
							<div class="flex flex-wrap gap-2">
								<button
									type="submit"
									name="decisionStatus"
									value="PROCEED_TO_FEASIBILITY"
									class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
								>
									Proceed to Full Feasibility Study
								</button>
								<button
									type="submit"
									name="decisionStatus"
									value="REQUEST_MORE_INFO"
									class="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-semibold"
								>
									Request Additional Information
								</button>
								<button
									type="submit"
									name="decisionStatus"
									value="NOT_APPROPRIATE"
									class="px-4 py-2 rounded-xl bg-slate-700 hover:bg-slate-800 text-white font-semibold"
								>
									Conclude Captive Not Appropriate
								</button>
							</div>
						</form>
					</div>
				</div>
			{/if}
		</div>
	{/if}
</div>
