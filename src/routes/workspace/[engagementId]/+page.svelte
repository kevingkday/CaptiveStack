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
	let activeTab = $state<'documents' | 'program' | 'missing'>('documents');
	let uploading = $state(false);
	let analyzingDocId = $state<string | null>(null);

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
			3. Missing Information ({openMissingCount} Open)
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
</div>
