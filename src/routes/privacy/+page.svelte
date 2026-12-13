<script lang="ts">
	import { Shield, Lock, Database, FileCheck, Mail } from 'lucide-svelte';
</script>

<svelte:head>
	<title>Privacy Policy | CaptiveStack</title>
	<meta
		name="description"
		content="CaptiveStack Privacy Policy detailing how we collect, protect, and isolate client insurance documents, loss runs, and account information."
	/>
</svelte:head>

<div class="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
	<div class="space-y-3 border-b border-slate-200 pb-6">
		<div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold">
			<Lock class="w-3.5 h-3.5" />
			<span>Data Governance &amp; Confidentiality</span>
		</div>
		<h1 class="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">Privacy Policy</h1>
		<p class="text-xs text-slate-500">Effective Date: December 13, 2026 • CaptiveStack Inc.</p>
	</div>

	<div class="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6 text-sm text-slate-700 leading-relaxed">
		<section class="space-y-2">
			<h2 class="text-lg font-bold text-slate-900">1. Overview</h2>
			<p>
				CaptiveStack Inc. (“CaptiveStack”, “we”, “our”) provides captive insurance consulting software, preliminary suitability assessments, feasibility modeling, and client document workspaces at <strong>www.captivestack.com</strong>. This Privacy Policy explains how we collect, use, store, and safeguard personal and commercial insurance information.
			</p>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold text-slate-900">2. Information We Collect</h2>
			<ul class="list-disc pl-5 space-y-1.5">
				<li><strong>Account &amp; Authentication Information:</strong> Name, business email address, role, and authentication identifiers (including when you sign in via Google OAuth, limited to your basic profile and verified email address).</li>
				<li><strong>Business &amp; Insurance Intake Information:</strong> Organization details, commercial insurance policies, schedules, endorsements, historical loss runs, exposure schedules, quotations, and financial data voluntarily uploaded or submitted to a client workspace or readiness assessment.</li>
				<li><strong>Usage &amp; Audit Logs:</strong> Security access logs, document upload/download audit records, and aggregated analytics used to maintain platform integrity.</li>
			</ul>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold text-slate-900">3. How We Use Information</h2>
			<ul class="list-disc pl-5 space-y-1.5">
				<li>To authenticate users, enforce role-based access control (RBAC), and isolate tenant workspaces.</li>
				<li>To analyze uploaded commercial insurance programs, normalize historical claims data, and generate preliminary captive suitability and feasibility workpapers for the authorized client and their designated advisers.</li>
				<li>To respond to consultation, feasibility review, or brokerage second-opinion requests.</li>
				<li>To maintain security, prevent unauthorized access, and comply with legal or regulatory obligations.</li>
			</ul>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold text-slate-900">4. Confidentiality, Tenant Isolation &amp; AI Processing</h2>
			<p>
				Confidential client policies, loss runs, and financial statements are stored in tenant-scoped encrypted object storage (Cloudflare R2) and isolated relational records (Cloudflare D1). We do <strong>not</strong> sell client insurance data or redistribute confidential actuarial or claims records to unrelated third parties.
			</p>
			<p>
				Where AI models are used to extract structured policy provisions or assist with suitability analysis, processing is performed solely to deliver the requested analysis for that engagement. Confidential client documents are never added to reusable cross-client benchmarks or used for external model training without explicit written authorization and anonymization.
			</p>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold text-slate-900">5. Google User Data Disclosure</h2>
			<p>
				If you choose to sign in with Google, CaptiveStack requests only your basic identity scopes (email address and display name) to authenticate your account and associate you with your authorized organization. We do not access your Gmail, Google Drive, Calendar, or other Google Workspace data.
			</p>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold text-slate-900">6. Data Retention &amp; Deletion</h2>
			<p>
				We retain account and engagement records only for as long as necessary to provide services, maintain professional audit trails, or satisfy legal obligations. Authorized account holders may request access to, correction of, or deletion of their workspace data at any time.
			</p>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold text-slate-900">7. Contact</h2>
			<p>
				For privacy inquiries, data access requests, or security disclosures, contact us at <a href="mailto:privacy@oceanfallsinsurance.com" class="text-blue-600 hover:underline font-medium">privacy@oceanfallsinsurance.com</a>.
			</p>
		</section>
	</div>
</div>
