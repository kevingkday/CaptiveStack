<script lang="ts">
	import { untrack } from 'svelte';
	import {
		UploadCloud,
		FileSpreadsheet,
		CheckCircle2,
		Clock,
		AlertCircle,
		Sparkles,
		ShieldCheck,
		Users,
		ArrowRight,
		Loader2
	} from 'lucide-svelte';

	export interface ExtractionAuditResponse {
		success: boolean;
		leadId: string;
		extractionId: string;
		usedAi: boolean;
		extracted: {
			namedInsured: string;
			industrySlug: string;
			jurisdiction: string;
			currentCarrier: string;
			policyExpirationDate: string;
			coverageLines: string[];
			annualPremium: number;
			fiveYearClaimsCount: number;
			fiveYearTotalIncurred: number;
			largestSingleClaim: number;
			extractionConfidence: number;
			extractionNotes: string;
		};
		metrics: {
			daysToRenewal: number | null;
			brokerageOpportunity: boolean;
			cohortKey: string;
			cohortLabel: string;
			calculatedLossRatio: number;
			calculatedLossRatioPercent: number;
			illustrative5YrRetainedSurplus: number;
			illustrativeAnnualLocSavings: number;
			illustrative5YrLocSavings: number;
			readinessScore: {
				score: number;
				tier: 'Optimal' | 'Favorable' | 'Developing';
				tierTitle: string;
				tierSummary: string;
				approxAnnualSpend: number;
				projectedLossRatioPercent: number;
				illustrative5YrSurplusMin: number;
				illustrative5YrSurplusMax: number;
				illustrativeAnnualLocSavings: number;
				illustrative5YrLocSavings: number;
				disclaimerNotice: string;
			};
			disclaimerNotice: string;
		};
		cohortStatus: {
			cohortKey: string;
			cohortLabel: string;
			memberCount: number;
			targetMembers: number;
			message: string;
		};
	}

	interface Props {
		title?: string;
		subtitle?: string;
		leadId?: string;
		defaultIndustrySlug?: string;
		defaultJurisdiction?: string;
		defaultCompanyName?: string;
		defaultEmail?: string;
		compact?: boolean;
		onExtracted?: (result: ExtractionAuditResponse) => void;
	}

	let {
		title = 'Free 48-Hour Renewal & Captive Leverage Audit',
		subtitle = "Don't have an association yet? Upload your current Policy Declarations Page or 5-Year Loss Runs (PDF/CSV). Our AI benchmarks your renewal pricing for Ocean Falls Insurance and checks if you qualify for an active CaptiveStack industry cohort.",
		leadId = '',
		defaultIndustrySlug = '',
		defaultJurisdiction = '',
		defaultCompanyName = '',
		defaultEmail = '',
		compact = false,
		onExtracted
	}: Props = $props();

	const initialProps = untrack(() => ({
		companyName: defaultCompanyName,
		email: defaultEmail
	}));

	let emailInput = $state(initialProps.email);
	let companyInput = $state(initialProps.companyName);
	let isDragging = $state(false);
	let isUploading = $state(false);
	let errorMessage = $state('');
	let auditResult = $state<ExtractionAuditResponse | null>(null);
	let fileInputEl = $state<HTMLInputElement | null>(null);

	function formatCurrency(val: number) {
		return new Intl.NumberFormat('en-US', {
			style: 'currency',
			currency: 'USD',
			maximumFractionDigits: 0
		}).format(val);
	}

	async function processFile(file: File) {
		errorMessage = '';
		if (file.size > 5 * 1024 * 1024) {
			errorMessage = 'File exceeds 5MB limit. Please upload a smaller PDF or CSV.';
			return;
		}

		isUploading = true;
		try {
			const formData = new FormData();
			formData.append('file', file);
			if (leadId) formData.append('leadId', leadId);
			if (emailInput.trim()) formData.append('email', emailInput.trim());
			if (companyInput.trim()) formData.append('companyName', companyInput.trim());
			if (defaultIndustrySlug) formData.append('industrySlug', defaultIndustrySlug);
			if (defaultJurisdiction) formData.append('jurisdiction', defaultJurisdiction);

			const res = await fetch('/api/extract-document', {
				method: 'POST',
				body: formData
			});

			const data = await res.json();
			if (!res.ok || !data.success) {
				errorMessage = data.error || 'Could not extract document metrics. Please try another file.';
				return;
			}

			auditResult = data as ExtractionAuditResponse;
			if (onExtracted) {
				onExtracted(auditResult);
			}
		} catch (err: any) {
			errorMessage = err?.message || 'Network error during document extraction.';
		} finally {
			isUploading = false;
		}
	}

	function handleDrop(e: DragEvent) {
		e.preventDefault();
		isDragging = false;
		const file = e.dataTransfer?.files?.[0];
		if (file) {
			processFile(file);
		}
	}

	function handleFileChange(e: Event) {
		const target = e.currentTarget as HTMLInputElement;
		const file = target.files?.[0];
		if (file) {
			processFile(file);
		}
	}

	async function runSampleAudit() {
		const sampleCsv = [
			'PolicyYear,Carrier,AnnualPremium,ClaimNumber,IncurredLoss,Jurisdiction',
			'2022,Intact Commercial,485000,CLM-2201,42000,BC Contractors',
			'2023,Intact Commercial,485000,CLM-2304,118000,BC Contractors',
			'2024,Intact Commercial,510000,CLM-2409,64500,BC Contractors',
			'2025,Intact Commercial,540000,CLM-2502,92000,BC Contractors',
			`2026,Intact Commercial,565000,CLM-2601,38000,BC Contractors Exp ${new Date(Date.now() + 42 * 86400000).toISOString().slice(0, 10)}`
		].join('\n');
		const sampleFile = new File([sampleCsv], 'pacific-rim-contractors-5yr-loss-run.csv', {
			type: 'text/csv'
		});
		await processFile(sampleFile);
	}
</script>

<div class="pro-card rounded-3xl {compact ? 'p-6' : 'p-6 sm:p-8'} text-left space-y-5">
	<!-- Header -->
	<div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
		<div class="space-y-1.5">
			<div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-[11px] font-bold">
				<Sparkles class="w-3.5 h-3.5 text-blue-600" />
				<span>AI Policy &amp; Loss-Run Extractor</span>
			</div>
			<h3 class="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
				{title}
			</h3>
			<p class="text-xs text-slate-600 leading-relaxed max-w-2xl">
				{subtitle}
			</p>
		</div>

		{#if !auditResult}
			<button
				type="button"
				onclick={runSampleAudit}
				disabled={isUploading}
				class="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold border border-slate-200 transition-colors cursor-pointer disabled:opacity-50"
			>
				<FileSpreadsheet class="w-3.5 h-3.5 text-blue-600" />
				<span>Try Sample Loss Run</span>
			</button>
		{/if}
	</div>

	{#if !auditResult}
		<!-- Optional Quick Context Inputs -->
		<div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
			<input
				type="text"
				bind:value={companyInput}
				placeholder="Company name (optional — or auto-detected)"
				class="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
			/>
			<input
				type="email"
				bind:value={emailInput}
				placeholder="Work email for Ocean Falls audit copy (optional)"
				class="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
			/>
		</div>

		<!-- Drag and Drop Zone -->
		<div
			role="button"
			tabindex="0"
			ondragover={(e) => {
				e.preventDefault();
				isDragging = true;
			}}
			ondragleave={() => {
				isDragging = false;
			}}
			ondrop={handleDrop}
			onclick={() => fileInputEl?.click()}
			onkeydown={(e) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					fileInputEl?.click();
				}
			}}
			class="rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center transition-all cursor-pointer {isDragging
				? 'border-blue-600 bg-blue-50/70'
				: 'border-slate-300 hover:border-blue-500 bg-slate-50/70 hover:bg-blue-50/30'}"
		>
			<input
				bind:this={fileInputEl}
				type="file"
				accept=".pdf,.csv,.xls,.xlsx,.txt"
				onchange={handleFileChange}
				class="hidden"
			/>

			{#if isUploading}
				<div class="flex flex-col items-center justify-center space-y-2.5 py-2">
					<Loader2 class="w-8 h-8 text-blue-600 animate-spin" />
					<p class="text-xs font-bold text-slate-900">
						Extracting policy terms, 5-year loss ratio &amp; cohort fit...
					</p>
					<p class="text-[11px] text-slate-500">
						Benchmarking against CaptiveStack industry pools &amp; Ocean Falls underwriting guidelines
					</p>
				</div>
			{:else}
				<div class="flex flex-col items-center justify-center space-y-2.5">
					<div class="w-11 h-11 rounded-2xl bg-white border border-slate-200 shadow-2xs flex items-center justify-center text-blue-600">
						<UploadCloud class="w-5 h-5" />
					</div>
					<div class="space-y-1">
						<p class="text-xs sm:text-sm font-bold text-slate-900">
							Drag &amp; drop Policy Dec Page or 5-Year Loss Runs, or <span class="text-blue-600 underline">browse files</span>
						</p>
						<p class="text-[11px] text-slate-500">
							Supports PDF, CSV, Excel (.xlsx/.xls) up to 5MB &bull; Confidential edge processing
						</p>
					</div>
				</div>
			{/if}
		</div>

		{#if errorMessage}
			<div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
				<AlertCircle class="w-4 h-4 text-rose-600 shrink-0" />
				<span>{errorMessage}</span>
			</div>
		{/if}
	{:else}
		<!-- Live Extraction Preview Card -->
		<div class="rounded-2xl bg-slate-50 border border-slate-200 p-5 sm:p-6 space-y-5">
			<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
				<div class="space-y-1">
					<div class="flex flex-wrap items-center gap-2">
						<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
							<CheckCircle2 class="w-3.5 h-3.5" />
							<span>Audit Extracted</span>
						</span>
						{#if auditResult.metrics.daysToRenewal !== null}
							<span
								class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border {auditResult.metrics.brokerageOpportunity
									? 'bg-amber-50 text-amber-800 border-amber-300'
									: 'bg-blue-50 text-blue-700 border-blue-200'}"
							>
								<Clock class="w-3 h-3" />
								<span>
									{auditResult.metrics.daysToRenewal >= 0
										? `${auditResult.metrics.daysToRenewal} days to renewal`
										: 'Renewal window active'}
								</span>
							</span>
						{/if}
					</div>
					<h4 class="text-base font-extrabold text-slate-900">
						{auditResult.extracted.namedInsured} &bull; {auditResult.extracted.currentCarrier}
					</h4>
					<p class="text-[11px] text-slate-500">
						Lines: {auditResult.extracted.coverageLines.join(', ')} &bull; Expires: {auditResult.extracted.policyExpirationDate || 'Pending'}
					</p>
				</div>

				<button
					type="button"
					onclick={() => {
						auditResult = null;
						errorMessage = '';
					}}
					class="self-start text-[11px] font-semibold text-blue-600 hover:text-blue-800 underline cursor-pointer"
				>
					Upload Another Document
				</button>
			</div>

			<!-- 4 Key Audit Metrics -->
			<div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
				<div class="p-3.5 rounded-xl bg-white border border-slate-200 space-y-1">
					<span class="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Annual Premium</span>
					<span class="text-base sm:text-lg font-extrabold font-mono text-slate-900 block">
						{formatCurrency(auditResult.extracted.annualPremium)}
					</span>
				</div>

				<div class="p-3.5 rounded-xl bg-white border border-slate-200 space-y-1">
					<span class="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">5-Yr Loss Ratio</span>
					<span
						class="text-base sm:text-lg font-extrabold font-mono block {auditResult.metrics.calculatedLossRatioPercent < 55
							? 'text-emerald-700'
							: auditResult.metrics.calculatedLossRatioPercent <= 70
								? 'text-amber-700'
								: 'text-rose-700'}"
					>
						{auditResult.metrics.calculatedLossRatioPercent}%
					</span>
				</div>

				<div class="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1">
					<span class="text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">Illustrative 5-Yr Surplus</span>
					<span class="text-base sm:text-lg font-extrabold font-mono text-emerald-700 block">
						{formatCurrency(auditResult.metrics.illustrative5YrRetainedSurplus)}
					</span>
				</div>

				<div class="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 space-y-1">
					<span class="text-[10px] font-bold uppercase tracking-wider text-blue-800 block">5-Yr LOC Savings</span>
					<span class="text-base sm:text-lg font-extrabold font-mono text-blue-700 block">
						{formatCurrency(auditResult.metrics.illustrative5YrLocSavings)}
					</span>
				</div>
			</div>

			<!-- Cohort Status Banner -->
			<div class="p-4 rounded-xl bg-white border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
				<div class="flex items-start gap-3">
					<div class="w-9 h-9 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
						<Users class="w-4 h-4" />
					</div>
					<div class="space-y-0.5">
						<span class="text-[10px] font-bold uppercase tracking-wider text-blue-700 block">
							Active CaptiveStack Cohort Match
						</span>
						<p class="text-xs font-bold text-slate-900">
							{auditResult.cohortStatus.message}
						</p>
						{#if auditResult.metrics.brokerageOpportunity}
							<p class="text-[11px] text-amber-700 font-medium flex items-center gap-1 pt-0.5">
								<ShieldCheck class="w-3.5 h-3.5 shrink-0" />
								<span>Renewal within 90 days — flagged for Ocean Falls Insurance immediate benchmarking.</span>
							</p>
						{/if}
					</div>
				</div>

				<a
					href="#second-opinion"
					class="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
				>
					<span>Review With Ocean Falls</span>
					<ArrowRight class="w-3.5 h-3.5" />
				</a>
			</div>

			<p class="text-[10px] text-slate-500 leading-relaxed">
				<strong>Notice:</strong> {auditResult.metrics.disclaimerNotice}
			</p>
		</div>
	{/if}
</div>
