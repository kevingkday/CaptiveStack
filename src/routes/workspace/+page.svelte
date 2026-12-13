<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageData, ActionData } from './$types';
	import {
		Building2,
		FileText,
		PlusCircle,
		ShieldCheck,
		AlertCircle,
		ArrowRight,
		Sparkles,
		FolderOpen
	} from 'lucide-svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	let creating = $state(false);
</script>

<svelte:head>
	<title>Client Workspace | CaptiveStack</title>
</svelte:head>

<div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
	<div class="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
		<div>
			<div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold mb-2">
				<Sparkles class="w-3.5 h-3.5" />
				<span>Phase 1 • Client Intake &amp; AI Insurance Program Analysis</span>
			</div>
			<h1 class="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
				Client Engagements
			</h1>
			<p class="text-sm text-slate-600 mt-1">
				Upload client insurance policies, endorsements, and loss runs to extract structured coverage programs and dynamic missing-information checklists.
			</p>
		</div>

		<div class="flex items-center gap-2 text-xs">
			<span class="px-3 py-1.5 rounded-xl border {data.hasOpenAiKey ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-amber-50 border-amber-200 text-amber-800'} font-semibold">
				{data.hasOpenAiKey ? 'OpenAI Responses API Ready (GPT-6.3 Astra)' : 'OPENAI_API_KEY not configured on this environment'}
			</span>
		</div>
	</div>

	<div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
		<!-- Create New Client Engagement -->
		<div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
			<div class="flex items-center gap-2 text-slate-900 font-bold text-base">
				<PlusCircle class="w-5 h-5 text-blue-600" />
				<h2>New Client Engagement</h2>
			</div>

			{#if form?.error}
				<div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
					<AlertCircle class="w-4 h-4 shrink-0" />
					<span>{form.error}</span>
				</div>
			{/if}

			<form
				method="POST"
				action="?/createEngagement"
				use:enhance={() => {
					creating = true;
					return async ({ update }) => {
						creating = false;
						await update();
					};
				}}
				class="space-y-3 text-xs"
			>
				<div>
					<label for="clientName" class="block font-semibold text-slate-700 mb-1">Business / Client Name *</label>
					<input
						id="clientName"
						name="clientName"
						required
						placeholder="e.g. Pacific Rim Contractors Ltd."
						class="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
					/>
				</div>

				<div>
					<label for="title" class="block font-semibold text-slate-700 mb-1">Engagement Title</label>
					<input
						id="title"
						name="title"
						placeholder="2027 Captive Suitability & Program Review"
						class="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
					/>
				</div>

				<div class="grid grid-cols-2 gap-3">
					<div>
						<label for="industrySlug" class="block font-semibold text-slate-700 mb-1">Industry</label>
						<select
							id="industrySlug"
							name="industrySlug"
							class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
						>
							{#each data.industryOptions as slug}
								<option value={slug}>{slug}</option>
							{/each}
						</select>
					</div>
					<div>
						<label for="jurisdiction" class="block font-semibold text-slate-700 mb-1">Jurisdiction</label>
						<select
							id="jurisdiction"
							name="jurisdiction"
							class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
						>
							{#each data.jurisdictionOptions as jur}
								<option value={jur}>{jur}</option>
							{/each}
						</select>
					</div>
				</div>

				<div class="grid grid-cols-2 gap-3">
					<div>
						<label for="primaryContactName" class="block font-semibold text-slate-700 mb-1">Contact Name</label>
						<input
							id="primaryContactName"
							name="primaryContactName"
							placeholder="CFO / Risk Manager"
							class="w-full px-3 py-2 rounded-xl border border-slate-300"
						/>
					</div>
					<div>
						<label for="primaryContactEmail" class="block font-semibold text-slate-700 mb-1">Contact Email</label>
						<input
							id="primaryContactEmail"
							name="primaryContactEmail"
							type="email"
							placeholder="cfo@client.com"
							class="w-full px-3 py-2 rounded-xl border border-slate-300"
						/>
					</div>
				</div>

				<div>
					<label for="summaryNotes" class="block font-semibold text-slate-700 mb-1">Scope Notes</label>
					<textarea
						id="summaryNotes"
						name="summaryNotes"
						rows="2"
						placeholder="Evaluating whether GL, Auto, or Property layers fit a group or single-parent captive."
						class="w-full px-3 py-2 rounded-xl border border-slate-300"
					></textarea>
				</div>

				<button
					type="submit"
					disabled={creating}
					class="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold transition-colors"
				>
					{creating ? 'Creating Workspace...' : 'Create Client Workspace'}
				</button>
			</form>
		</div>

		<!-- Engagements List -->
		<div class="lg:col-span-2 space-y-4">
			{#if data.engagements.length === 0}
				<div class="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3">
					<FolderOpen class="w-10 h-10 text-slate-400 mx-auto" />
					<h3 class="font-bold text-slate-800 text-base">No client engagements yet</h3>
					<p class="text-xs text-slate-500 max-w-md mx-auto">
						Create your first client workspace on the left to upload commercial policies, endorsements, and loss runs for AI-assisted program analysis.
					</p>
				</div>
			{:else}
				<div class="space-y-3">
					{#each data.engagements as eng}
						<a
							href={`/workspace/${eng.id}`}
							class="block bg-white rounded-2xl border border-slate-200 hover:border-blue-400 shadow-2xs hover:shadow-sm p-5 transition-all"
						>
							<div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
								<div class="space-y-1">
									<div class="flex items-center gap-2">
										<Building2 class="w-4 h-4 text-blue-600" />
										<span class="font-bold text-slate-900 text-sm">{eng.client?.name || 'Client'}</span>
										<span class="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
											{eng.status}
										</span>
									</div>
									<p class="text-xs text-slate-600">{eng.title}</p>
								</div>

								<div class="flex items-center gap-4 text-xs text-slate-600">
									<div class="flex items-center gap-1">
										<FileText class="w-3.5 h-3.5 text-slate-400" />
										<span>{eng.documents?.length || 0} docs</span>
									</div>
									<div class="flex items-center gap-1">
										<ShieldCheck class="w-3.5 h-3.5 text-emerald-600" />
										<span>{eng.policies?.length || 0} policies</span>
									</div>
									<ArrowRight class="w-4 h-4 text-blue-600" />
								</div>
							</div>
						</a>
					{/each}
				</div>
			{/if}
		</div>
	</div>
</div>
