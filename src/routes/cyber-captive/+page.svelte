<script lang="ts">
	import { enhance } from '$app/forms';
	import type { ActionData } from './$types';
	import AuditDropzone from '$lib/components/AuditDropzone.svelte';
	import ReserveContractDemo from '$lib/components/ReserveContractDemo.svelte';
	import {
		ShieldCheck,
		Lock,
		TrendingUp,
		Coins,
		ArrowRight,
		AlertCircle,
		CheckCircle2,
		Cpu,
		Landmark,
		Scale,
		Sparkles,
		Building2,
		Layers
	} from 'lucide-svelte';

	let { form }: { form: ActionData } = $props();

	let isSubmittingCapital = $state(false);
</script>

<svelte:head>
	<title>Cyber &amp; Tech Group Captive | Standby Stablecoin LOC Reserve | CaptiveStack</title>
	<meta
		name="description"
		content="Escape 25-40% commercial cyber insurance renewal hikes and ransomware sub-limits. Form a member-owned Cyber Captive backed by an accredited stablecoin Standby LOC reserve."
	/>
	<meta property="og:title" content="Cyber & Tech Group Captive | CaptiveStack" />
	<meta
		property="og:description"
		content="Member-owned Cyber Captives for SaaS, MSP, and tech companies, backed by a smart-contract Standby LOC Capital Reserve."
	/>
	<meta property="og:image" content="https://www.captivestack.com/og-image.svg" />
	<meta name="twitter:card" content="summary_large_image" />
</svelte:head>

<div class="bg-[#F8FAFC]">
	<div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-16">
		<!-- HERO SECTION -->
		<section class="relative overflow-hidden rounded-3xl bg-white border border-slate-200 p-8 sm:p-12 shadow-xs">
			<div class="max-w-4xl space-y-6">
				<div class="flex flex-wrap items-center gap-2.5">
					<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200">
						<Cpu class="w-3.5 h-3.5 text-blue-600" />
						<span>Cyber, SaaS &amp; MSP Captive Program</span>
					</span>
					<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
						<ShieldCheck class="w-3.5 h-3.5 text-emerald-600" />
						<span>Smart-Contract Standby LOC Reserve</span>
					</span>
				</div>

				<h1 class="text-3xl sm:text-5xl font-extrabold text-slate-900 tracking-tight leading-[1.12]">
					Escape <span class="text-blue-600">25–40% Cyber Renewal Hikes</span> &amp; Ransomware Sub-Limits
				</h1>

				<p class="text-base sm:text-lg text-slate-600 leading-relaxed max-w-3xl">
					Mid-market SaaS, MSP, and technology companies with strong SOC 2 / MFA controls are tired of subsidizing unpatched peers in commercial cyber pools. A member-owned <strong class="text-slate-900">Cyber Captive</strong> lets disciplined tech firms retain underwriting surplus—without locking up operating cash—by pairing with an accredited stablecoin <strong class="text-slate-900">Standby LOC facility (7–8% fixed yield)</strong>.
				</p>

				<div class="flex flex-wrap items-center gap-3 pt-2">
					<a
						href="#cyber-audit"
						class="px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold shadow-xs transition-all inline-flex items-center gap-2"
					>
						<span>Benchmark Your Cyber Policy</span>
						<ArrowRight class="w-4 h-4" />
					</a>
					<a
						href="#reserve-contract"
						class="px-5 py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-sm font-semibold transition-all inline-flex items-center gap-2"
					>
						<Coins class="w-4 h-4 text-blue-600" />
						<span>Test Standby LOC Contract</span>
					</a>
				</div>
			</div>

			<!-- Key Metrics Strip -->
			<div class="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-10 pt-8 border-t border-slate-200">
				<div class="space-y-1">
					<span class="text-xs font-medium text-slate-500 block">Commercial Cyber Hikes</span>
					<span class="text-2xl font-extrabold text-slate-900 font-mono">25% – 40%</span>
					<span class="text-[11px] text-slate-500 block">Typical annual renewal pressure</span>
				</div>
				<div class="space-y-1">
					<span class="text-xs font-medium text-slate-500 block">Standby LOC Fixed Yield</span>
					<span class="text-2xl font-extrabold text-emerald-600 font-mono">7.0% – 8.0%</span>
					<span class="text-[11px] text-slate-500 block">Illustrative accredited USDC target</span>
				</div>
				<div class="space-y-1">
					<span class="text-xs font-medium text-slate-500 block">Operating Cash Locked</span>
					<span class="text-2xl font-extrabold text-blue-600 font-mono">$0</span>
					<span class="text-[11px] text-slate-500 block">Funded by external standby capital</span>
				</div>
				<div class="space-y-1">
					<span class="text-xs font-medium text-slate-500 block">Solvency Guardrail</span>
					<span class="text-2xl font-extrabold text-slate-900 font-mono">On-Chain</span>
					<span class="text-[11px] text-slate-500 block">Statutory floor + regulator key</span>
				</div>
			</div>
		</section>

		<!-- VALUE PROP: WHY CYBER CAPTIVE + STANDBY LOC -->
		<section class="grid grid-cols-1 md:grid-cols-3 gap-6">
			<div class="pro-card rounded-2xl p-6 space-y-3">
				<div class="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600">
					<TrendingUp class="w-5 h-5" />
				</div>
				<h2 class="text-lg font-bold text-slate-900">Retain Underwriting Surplus</h2>
				<p class="text-xs text-slate-600 leading-relaxed">
					In commercial cyber policies, 100% of unused premium stays with the carrier even when your security posture produces zero claims. In a member-owned captive, disciplined underwriting surplus compounds inside the group structure.
				</p>
			</div>

			<div class="pro-card rounded-2xl p-6 space-y-3">
				<div class="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
					<Coins class="w-5 h-5" />
				</div>
				<h2 class="text-lg font-bold text-slate-900">Preserve Operating Runway</h2>
				<p class="text-xs text-slate-600 leading-relaxed">
					Instead of tying up growth capital in trapped bank Letters of Credit, accredited lenders post USDC into a <code class="font-mono text-[11px] bg-slate-100 px-1 rounded">CapitalReserve</code> contract for a 7–8% fixed yield—subject to domicile regulator and fronting approval.
				</p>
			</div>

			<div class="pro-card rounded-2xl p-6 space-y-3">
				<div class="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700">
					<Scale class="w-5 h-5" />
				</div>
				<h2 class="text-lg font-bold text-slate-900">Statutory Solvency Built In</h2>
				<p class="text-xs text-slate-600 leading-relaxed">
					Redemptions are gated by an immutable statutory reserve floor and FIFO replacement-investor queue, while a single-purpose regulator seizure key enforces statutory policyholder protection.
				</p>
			</div>
		</section>

		<!-- INTERACTIVE SMART-CONTRACT RESERVE SHOWCASE -->
		<section id="reserve-contract" class="space-y-4 scroll-mt-24">
			<div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
				<div class="space-y-1">
					<span class="text-xs font-bold uppercase tracking-wider text-blue-600">
						Live Protocol Architecture
					</span>
					<h2 class="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
						Interactive Standby LOC Capital Reserve
					</h2>
					<p class="text-sm text-slate-600 max-w-2xl">
						Explore our Ethereum testnet <code class="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">CapitalReserve</code> contract in the guided sandbox below, or connect MetaMask to inspect on-chain state directly.
					</p>
				</div>
			</div>

			<ReserveContractDemo />
		</section>

		<!-- LEAD CAPTURE: DUAL TRACK (CYBER POLICY AUDIT + ACCREDITED CAPITAL PARTNER) -->
		<section id="cyber-audit" class="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start scroll-mt-24">
			<!-- Primary: AI Policy & Loss-Run Dropzone -->
			<div class="lg:col-span-7 space-y-4">
				<AuditDropzone
					title="Free Cyber Renewal &amp; Captive Leverage Audit"
					subtitle="Drop your current Cyber / Tech E&O Policy Declarations Page or 5-Year Loss Runs (PDF/CSV). Our AI benchmarks your renewal pricing and checks eligibility for our active IT/MSP &amp; Cyber Captive cohort."
					defaultIndustrySlug="it-msp"
				/>
			</div>

			<!-- Secondary: Accredited Stablecoin Capital Partner Form -->
			<div class="lg:col-span-5 pro-card rounded-2xl p-6 sm:p-8 space-y-5">
				<div class="space-y-2">
					<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
						<Landmark class="w-3.5 h-3.5" />
						<span>Accredited Capital Partners</span>
					</span>
					<h3 class="text-xl font-extrabold text-slate-900">
						Provide Standby USDC Collateral
					</h3>
					<p class="text-xs text-slate-600 leading-relaxed">
						Interested in participating as an accredited stablecoin lender in upcoming cyber captive Standby LOC pools (7–8% fixed yield target)? Request the technical memo and domicile term sheet.
					</p>
				</div>

				{#if form?.capitalSuccess}
					<div class="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs space-y-1.5">
						<div class="flex items-center gap-2 font-bold">
							<CheckCircle2 class="w-4 h-4 text-emerald-600" />
							<span>Capital Partner Inquiry Received</span>
						</div>
						<p class="text-emerald-800 leading-relaxed">
							Thank you. We logged your indicative interest ({form.allocationRange}) for <strong>{form.email}</strong>. Our capital formation team will follow up directly.
						</p>
					</div>
				{:else}
					{#if form?.capitalError}
						<div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
							<AlertCircle class="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
							<span>{form.capitalError}</span>
						</div>
					{/if}

					<form
						method="POST"
						action="?/submitCapitalPartner"
						use:enhance={() => {
							isSubmittingCapital = true;
							return async ({ update }) => {
								await update();
								isSubmittingCapital = false;
							};
						}}
						class="space-y-4 text-xs"
					>
						<div class="space-y-1.5">
							<label for="cap-name" class="font-semibold text-slate-700 block">Full Name</label>
							<input
								id="cap-name"
								name="name"
								type="text"
								required
								placeholder="Alex Rivera"
								class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
							/>
						</div>

						<div class="space-y-1.5">
							<label for="cap-email" class="font-semibold text-slate-700 block">Work / Fund Email</label>
							<input
								id="cap-email"
								name="email"
								type="email"
								required
								placeholder="alex@fund.io"
								class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
							/>
						</div>

						<div class="space-y-1.5">
							<label for="cap-org" class="font-semibold text-slate-700 block">Fund / Family Office / Entity</label>
							<input
								id="cap-org"
								name="organization"
								type="text"
								placeholder="Horizon Credit Partners"
								class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
							/>
						</div>

						<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
							<div class="space-y-1.5">
								<label for="cap-range" class="font-semibold text-slate-700 block">Indicative Allocation</label>
								<select
									id="cap-range"
									name="allocationRange"
									class="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
								>
									<option value="$50k – $250k USDC">$50k – $250k USDC</option>
									<option value="$250k – $1M USDC" selected>$250k – $1M USDC</option>
									<option value="$1M – $5M USDC">$1M – $5M USDC</option>
									<option value="$5M+ USDC">$5M+ USDC</option>
								</select>
							</div>

							<div class="space-y-1.5">
								<label for="cap-accred" class="font-semibold text-slate-700 block">Qualification</label>
								<select
									id="cap-accred"
									name="accreditation"
									class="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
								>
									<option value="Accredited Investor">Accredited Investor</option>
									<option value="Qualified Purchaser">Qualified Purchaser</option>
									<option value="Institutional / Fund">Institutional / Fund</option>
								</select>
							</div>
						</div>

						<div class="space-y-1.5">
							<label for="cap-notes" class="font-semibold text-slate-700 block">Notes (Optional)</label>
							<textarea
								id="cap-notes"
								name="notes"
								rows="2"
								placeholder="Preferred chain, custody requirements, or domicile questions..."
								class="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
							></textarea>
						</div>

						<button
							type="submit"
							disabled={isSubmittingCapital}
							class="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-xs transition-all cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
						>
							<span>{isSubmittingCapital ? 'Submitting...' : 'Request Capital Partner Memo'}</span>
							<ArrowRight class="w-4 h-4" />
						</button>
					</form>
				{/if}

				<p class="text-[11px] text-slate-500 leading-relaxed pt-2 border-t border-slate-100">
					For informational and exploratory purposes only. Not an offer to sell or a solicitation of an offer to buy any security. Participation is restricted to verified accredited/institutional counterparties subject to definitive documentation and regulatory approval.
				</p>
			</div>
		</section>

		<!-- ILLUSTRATIVE DISCLAIMER BANNER -->
		<section class="p-5 rounded-2xl bg-slate-100 border border-slate-200 text-slate-600 text-xs flex items-start gap-3">
			<AlertCircle class="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
			<div class="space-y-1">
				<strong class="font-bold text-slate-900">Illustrative estimates, not an actuarial opinion or offer</strong>
				<p class="leading-relaxed text-[11px]">
					Cyber captive surplus retention, Standby LOC yield targets, and smart-contract reserve simulations are illustrative models only. Captive formation, collateral acceptance, and policy issuance are strictly subject to formal actuarial feasibility, fronting carrier underwriting, and Department of Insurance approval in the selected domicile.
				</p>
			</div>
		</section>
	</div>
</div>
