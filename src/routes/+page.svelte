<script lang="ts">
	import type { PageData } from './$types';
	import {
		AlertCircle,
		ArrowRight,
		Building2,
		Check,
		Compass,
		Landmark,
		Layers,
		ShieldCheck,
		Sliders,
		Sparkles,
		TrendingUp,
		Users
	} from 'lucide-svelte';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head>
	<title>CaptiveStack | Member-Owned Group Captive Formation Platform</title>
	<meta
		name="description"
		content="CaptiveStack helps trade associations and mid-market businesses pool predictable risk, model feasibility, and launch member-owned group captives."
	/>
</svelte:head>

<div class="space-y-14 sm:space-y-20 py-8 sm:py-14">
	<!-- =========================================================================
	     1. CRISP HERO + DUAL-AUDIENCE ROUTER (Above the Fold)
	     ========================================================================= -->
	<section class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center flex flex-col items-center">
		<!-- Eyebrow Pill -->
		<div class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold mb-5 shadow-2xs">
			<span class="w-2 h-2 rounded-full bg-blue-600 animate-pulse"></span>
			<span>Member-Owned Group Captive Formation Platform</span>
		</div>

		<!-- Display Headline -->
		<h1 class="text-3xl sm:text-5xl lg:text-6xl font-extrabold text-slate-900 tracking-tight max-w-4xl leading-[1.12] mb-5">
			Take back control from the <span class="text-blue-600">commercial insurance market.</span>
		</h1>

		<!-- Single-Sentence Subheadline (~18-22 words) -->
		<p class="text-base sm:text-lg text-slate-600 max-w-2xl leading-relaxed mb-10">
			CaptiveStack helps trade associations and mid-market businesses pool predictable risk, model feasibility, and launch member-owned group captives.
		</p>

		<!-- Dual-Audience Pathway Cards -->
		<div class="grid grid-cols-1 md:grid-cols-2 gap-6 w-full max-w-5xl text-left">
			<!-- Card A: For Association Leaders -->
			<div class="pro-card p-6 sm:p-8 rounded-3xl border-2 border-blue-600 shadow-md hover:shadow-lg transition-all flex flex-col justify-between space-y-6 group">
				<div class="space-y-4">
					<div class="flex items-center justify-between gap-2">
						<div class="w-11 h-11 rounded-2xl bg-blue-50 text-blue-700 flex items-center justify-center">
							<Building2 class="w-5 h-5" />
						</div>
						<span class="text-[10px] font-mono font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
							For Association Leaders
						</span>
					</div>

					<div>
						<h2 class="text-xl font-bold text-slate-900 group-hover:text-blue-600 transition-colors">
							Turn Insurance Into a Flagship Member Benefit
						</h2>
						<p class="text-xs sm:text-sm text-slate-600 mt-2 leading-relaxed">
							Launch a member-owned group captive that strengthens retention and unlocks potential non-dues revenue.
						</p>
					</div>

					<ul class="space-y-2 text-xs sm:text-sm text-slate-700 pt-3 border-t border-slate-100">
						<li class="flex items-center gap-2">
							<Check class="w-4 h-4 text-emerald-600 flex-shrink-0" />
							<span>High-retention member benefit &amp; non-dues revenue driver</span>
						</li>
						<li class="flex items-center gap-2">
							<Check class="w-4 h-4 text-emerald-600 flex-shrink-0" />
							<span>1-click member risk surveys &amp; automated group feasibility</span>
						</li>
					</ul>
				</div>

				<div class="pt-2 flex flex-col sm:flex-row sm:items-center gap-3">
					<a
						href="/for-associations"
						class="w-full sm:w-auto px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors flex items-center justify-center gap-1.5"
					>
						<span>Explore Association Track</span>
						<ArrowRight class="w-4 h-4" />
					</a>
					<a
						href="/readiness?role=association"
						class="text-xs font-semibold text-blue-700 hover:text-blue-800 underline underline-offset-4 text-center sm:text-left"
					>
						Take 2-Min Readiness Quiz
					</a>
				</div>
			</div>

			<!-- Card B: For Commercial Business Owners -->
			<div class="pro-card p-6 sm:p-8 rounded-3xl hover:border-emerald-500 shadow-sm hover:shadow-lg transition-all flex flex-col justify-between space-y-6 group">
				<div class="space-y-4">
					<div class="flex items-center justify-between gap-2">
						<div class="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
							<Users class="w-5 h-5" />
						</div>
						<span class="text-[10px] font-mono font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
							For Commercial Business Owners
						</span>
					</div>

					<div>
						<h2 class="text-xl font-bold text-slate-900 group-hover:text-emerald-600 transition-colors">
							Escape Commercial Rate Hikes With Peers
						</h2>
						<p class="text-xs sm:text-sm text-slate-600 mt-2 leading-relaxed">
							Join an active industry cohort—even without an existing association—or get a free renewal second opinion.
						</p>
					</div>

					<ul class="space-y-2 text-xs sm:text-sm text-slate-700 pt-3 border-t border-slate-100">
						<li class="flex items-center gap-2">
							<Check class="w-4 h-4 text-emerald-600 flex-shrink-0" />
							<span>Band together in an active industry cohort with vetted peers</span>
						</li>
						<li class="flex items-center gap-2">
							<Check class="w-4 h-4 text-emerald-600 flex-shrink-0" />
							<span>Free renewal second opinion via Ocean Falls Insurance</span>
						</li>
					</ul>
				</div>

				<div class="pt-2 flex flex-col sm:flex-row sm:items-center gap-3">
					<a
						href="/for-business-owners"
						class="w-full sm:w-auto px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors flex items-center justify-center gap-1.5"
					>
						<span>Explore Business Owner Track</span>
						<ArrowRight class="w-4 h-4" />
					</a>
					<a
						href="/readiness?role=business"
						class="text-xs font-semibold text-emerald-700 hover:text-emerald-800 underline underline-offset-4 text-center sm:text-left"
					>
						Check Your Readiness Score
					</a>
				</div>
			</div>
		</div>
	</section>

	<!-- =========================================================================
	     2. TRADITIONAL INSURANCE VS. THE CAPTIVESTACK WAY (Side-by-Side Contrast)
	     ========================================================================= -->
	<section id="comparison" class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 scroll-mt-20">
		<div class="text-center max-w-2xl mx-auto mb-10">
			<div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold mb-3">
				<ShieldCheck class="w-3.5 h-3.5" />
				<span>Why Group Captives</span>
			</div>
			<h2 class="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
				Traditional Insurance vs. The CaptiveStack Way
			</h2>
		</div>

		<!-- Side-by-Side Comparison Panel -->
		<div class="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-5xl mx-auto mb-6">
			<!-- Traditional Commercial Market -->
			<div class="pro-card p-6 sm:p-8 rounded-2xl border-rose-200 flex flex-col justify-between">
				<div>
					<div class="flex items-center gap-2 text-rose-700 font-bold text-xs uppercase tracking-wider mb-4">
						<span class="w-2 h-2 rounded-full bg-rose-500"></span>
						<span>Traditional Commercial Market</span>
					</div>
					<ul class="space-y-3 text-xs sm:text-sm text-slate-700">
						<li class="flex items-start gap-2.5">
							<span class="text-rose-500 font-bold leading-5">✕</span>
							<span><strong>Rate Hikes Regardless of Loss History:</strong> Safe operators subsidize poor commercial pools.</span>
						</li>
						<li class="flex items-start gap-2.5">
							<span class="text-rose-500 font-bold leading-5">✕</span>
							<span><strong>Forfeited Premiums:</strong> Unspent dollars become commercial carrier profit, never yours.</span>
						</li>
						<li class="flex items-start gap-2.5">
							<span class="text-rose-500 font-bold leading-5">✕</span>
							<span><strong>Shrinking Coverage:</strong> Carriers add exclusions, raise deductibles, or drop niche trades.</span>
						</li>
						<li class="flex items-start gap-2.5">
							<span class="text-rose-500 font-bold leading-5">✕</span>
							<span><strong>Adversarial Claims:</strong> Outside adjusters focused on minimizing carrier payouts.</span>
						</li>
					</ul>
				</div>
				<div class="mt-6 pt-4 border-t border-rose-100 text-xs text-rose-700 font-medium">
					Outcome: <strong>Zero surplus return &amp; full market dependency</strong>
				</div>
			</div>

			<!-- The CaptiveStack Group Captive Model -->
			<div class="pro-card p-6 sm:p-8 rounded-2xl border-2 border-blue-600 shadow-md flex flex-col justify-between relative overflow-hidden">
				<div class="absolute top-0 right-0 px-3 py-1 bg-blue-600 text-[10px] font-bold text-white uppercase tracking-wider rounded-bl-xl">
					Recommended Model
				</div>
				<div>
					<div class="flex items-center gap-2 text-blue-700 font-bold text-xs uppercase tracking-wider mb-4">
						<span class="w-2 h-2 rounded-full bg-blue-600"></span>
						<span>The CaptiveStack Group Captive Model</span>
					</div>
					<ul class="space-y-3 text-xs sm:text-sm text-slate-800">
						<li class="flex items-start gap-2.5">
							<Check class="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
							<span><strong>Profit Participation:</strong> Retained underwriting surplus and investment income stay with members.</span>
						</li>
						<li class="flex items-start gap-2.5">
							<Check class="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
							<span><strong>Tailored Coverage &amp; Pricing:</strong> Customize terms around your trade's actual risk profile.</span>
						</li>
						<li class="flex items-start gap-2.5">
							<Check class="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
							<span><strong>Wholesale Reinsurance Access:</strong> Pool primary risk and buy catastrophic protection together.</span>
						</li>
						<li class="flex items-start gap-2.5">
							<Check class="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
							<span><strong>Member-Aligned Claims:</strong> Establish fair, transparent claims governance for your peers.</span>
						</li>
					</ul>
				</div>
				<div class="mt-6 pt-4 border-t border-slate-100 text-xs text-blue-700 font-semibold">
					Outcome: <strong>Underwriting surplus &amp; governance owned by members</strong>
				</div>
			</div>
		</div>

		<!-- 3 Concise Outcome Cards Underneath -->
		<div class="grid grid-cols-1 md:grid-cols-3 gap-4 max-w-5xl mx-auto">
			<div class="pro-card p-5 rounded-2xl space-y-1.5">
				<div class="flex items-center gap-2 text-emerald-700 text-xs font-bold">
					<TrendingUp class="w-4 h-4 text-emerald-600 flex-shrink-0" />
					<span>Underwriting Profit Retention</span>
				</div>
				<p class="text-xs text-slate-600 leading-relaxed">
					Good claims experience builds member surplus instead of carrier margins.
				</p>
			</div>

			<div class="pro-card p-5 rounded-2xl space-y-1.5">
				<div class="flex items-center gap-2 text-blue-700 text-xs font-bold">
					<Sliders class="w-4 h-4 text-blue-600 flex-shrink-0" />
					<span>Wholesale Reinsurance &amp; Custom Terms</span>
				</div>
				<p class="text-xs text-slate-600 leading-relaxed">
					Access wholesale markets and tailor coverage to your industry's actual loss profile.
				</p>
			</div>

			<div class="pro-card p-5 rounded-2xl space-y-1.5">
				<div class="flex items-center gap-2 text-indigo-700 text-xs font-bold">
					<Landmark class="w-4 h-4 text-indigo-600 flex-shrink-0" />
					<span>Turnkey Formation &amp; Capital Matching</span>
				</div>
				<p class="text-xs text-slate-600 leading-relaxed">
					Replace fragmented 6-month consulting cycles with unified feasibility, actuarial, and reserve-matching workflows.
				</p>
			</div>
		</div>

		<!-- Concise Compliance Inline Note -->
		<div class="max-w-5xl mx-auto mt-4 flex items-start gap-2 text-[11px] text-slate-500 px-1">
			<AlertCircle class="w-3.5 h-3.5 text-slate-400 flex-shrink-0 mt-0.5" />
			<span>
				CaptiveStack is an educational modeling and formation platform—not an insurer or licensed broker. All captive structures are subject to domicile regulatory approval, fronting/reinsurance terms, and actuarial feasibility.
			</span>
		</div>
	</section>

	<!-- =========================================================================
	     3. HOW CAPTIVESTACK WORKS (3-Step Horizontal Pipeline)
	     ========================================================================= -->
	<section class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
		<div class="pro-card p-8 sm:p-10 rounded-3xl">
			<div class="text-center max-w-2xl mx-auto mb-8">
				<div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold mb-3">
					<Layers class="w-3.5 h-3.5" />
					<span>How CaptiveStack Works</span>
				</div>
				<h2 class="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
					From Loss History to Member Surplus in Three Steps
				</h2>
			</div>

			<div class="grid grid-cols-1 md:grid-cols-3 gap-5">
				<div class="p-6 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
					<div class="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-sm shadow-2xs">
						1
					</div>
					<h3 class="text-base font-bold text-slate-900">1. Evaluate Feasibility &amp; Pool Risk</h3>
					<p class="text-xs sm:text-sm text-slate-600 leading-relaxed">
						Input 5-year loss histories and member data to model group feasibility and projected surplus.
					</p>
				</div>

				<div class="p-6 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
					<div class="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-sm shadow-2xs">
						2
					</div>
					<h3 class="text-base font-bold text-slate-900">2. Structure Capital &amp; Domicile</h3>
					<p class="text-xs sm:text-sm text-slate-600 leading-relaxed">
						Select an optimal domicile and model standby collateral to minimize traditional bank LOCs.
					</p>
				</div>

				<div class="p-6 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
					<div class="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-sm shadow-2xs">
						3
					</div>
					<h3 class="text-base font-bold text-slate-900">3. Launch &amp; Retain Surplus</h3>
					<p class="text-xs sm:text-sm text-slate-600 leading-relaxed">
						Issue tailored member policies, govern claims fairly, and retain underwriting profits for members.
					</p>
				</div>
			</div>

			<div class="mt-7 pt-6 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-center gap-4 sm:gap-8 text-xs sm:text-sm font-semibold">
				<a href="/feasibility" class="text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 transition-colors">
					<span>Explore Interactive Feasibility Model &rarr;</span>
				</a>
				<a href="/domiciles" class="text-slate-700 hover:text-blue-600 inline-flex items-center gap-1 transition-colors">
					<span>View Supported Domiciles &rarr;</span>
				</a>
			</div>
		</div>
	</section>

	<!-- =========================================================================
	     4. COMPACT CREDIBILITY STRIP + FINAL CONVERSION BANNER
	     ========================================================================= -->
	<section class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
		<!-- Credibility & Ecosystem Strip -->
		<div class="pro-card px-6 py-5 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
			<div class="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6 text-xs sm:text-sm text-slate-700">
				<div class="flex items-center gap-2 font-medium">
					<ShieldCheck class="w-4 h-4 text-emerald-600 flex-shrink-0" />
					<span>Built by captive &amp; P&amp;C veterans (<strong>Ocean Falls Insurance</strong> &amp; <strong>CanadianCaptive.com</strong>)</span>
				</div>
				<span class="hidden sm:inline text-slate-300">|</span>
				<div class="flex items-center gap-2 font-medium">
					<Compass class="w-4 h-4 text-blue-600 flex-shrink-0" />
					<span>Supporting <strong>8 US, Canadian &amp; Offshore</strong> domiciles</span>
				</div>
			</div>

			<a
				href="/about"
				class="text-xs sm:text-sm font-semibold text-blue-600 hover:text-blue-700 whitespace-nowrap transition-colors"
			>
				Meet the Team &amp; Formation Model &rarr;
			</a>
		</div>

		<!-- Closing Conversion Banner -->
		<div class="relative overflow-hidden rounded-3xl bg-gradient-to-br from-blue-600 via-blue-700 to-indigo-800 text-white p-8 sm:p-12 text-center shadow-lg">
			<div class="absolute top-0 right-0 -mt-12 -mr-12 w-80 h-80 bg-white/10 rounded-full blur-3xl pointer-events-none"></div>

			<div class="relative z-10 max-w-2xl mx-auto space-y-5">
				<div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm border border-white/20 text-white text-xs font-semibold">
					<Sparkles class="w-3.5 h-3.5 text-blue-200" />
					<span>2-Minute Captive Readiness Assessment</span>
				</div>

				<h2 class="text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight">
					Ready to see if a group captive fits your organization?
				</h2>

				<p class="text-sm sm:text-base text-blue-100 leading-relaxed">
					Benchmark your loss ratio, explore potential underwriting surplus, and find the right domicile in minutes.
				</p>

				<div class="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
					<a
						href="/readiness"
						class="w-full sm:w-auto px-6 py-3.5 rounded-xl bg-white hover:bg-slate-100 text-blue-700 font-bold text-sm shadow-md transition-all flex items-center justify-center gap-2"
					>
						<span>Take the 2-Minute Readiness Quiz</span>
						<ArrowRight class="w-4 h-4" />
					</a>

					<a
						href="/feasibility"
						class="w-full sm:w-auto px-6 py-3.5 rounded-xl bg-blue-500/30 hover:bg-blue-500/40 text-white font-semibold text-sm border border-white/20 transition-all flex items-center justify-center gap-2"
					>
						<span>Run Feasibility Calculator</span>
					</a>
				</div>
			</div>
		</div>
	</section>
</div>
