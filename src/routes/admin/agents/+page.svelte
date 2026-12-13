<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageData, ActionData } from './$types';
	import { Cpu, CheckCircle2, AlertCircle, RotateCcw, Save, Activity } from 'lucide-svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<svelte:head>
	<title>AI Agent Configuration | CaptiveStack Admin</title>
</svelte:head>

<div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
	<div class="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
		<div>
			<div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-semibold mb-2">
				<Cpu class="w-3.5 h-3.5" />
				<span>Independent Multi-Agent Control Plane</span>
			</div>
			<h1 class="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
				Specialist Agent Models &amp; Instructions
			</h1>
			<p class="text-sm text-slate-600 mt-1">
				Tune each specialist agent independently—swap providers or models (e.g. <code class="font-mono">gpt-6.3-astra</code>, <code class="font-mono">gpt-6.2-sol</code>, <code class="font-mono">gemini-3.1-pro</code>, <code class="font-mono">claude-fable-5-2</code>, Ollama), adjust reasoning effort, or refine system instructions without redeploying.
			</p>
		</div>

		<div class="flex flex-wrap gap-2 text-xs">
			<span class="px-2.5 py-1 rounded-lg border {data.configuredProviders.openai ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-100 border-slate-200 text-slate-500'} font-semibold">
				OpenAI {data.configuredProviders.openai ? 'Connected' : 'Unset'}
			</span>
			<span class="px-2.5 py-1 rounded-lg border {data.configuredProviders.gemini ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-100 border-slate-200 text-slate-500'} font-semibold">
				Gemini {data.configuredProviders.gemini ? 'Connected' : 'Unset'}
			</span>
			<span class="px-2.5 py-1 rounded-lg border {data.configuredProviders.anthropic ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-100 border-slate-200 text-slate-500'} font-semibold">
				Anthropic {data.configuredProviders.anthropic ? 'Connected' : 'Unset'}
			</span>
			<span class="px-2.5 py-1 rounded-lg border {data.configuredProviders.ollama ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-100 border-slate-200 text-slate-500'} font-semibold">
				Ollama {data.configuredProviders.ollama ? 'Connected' : 'Unset'}
			</span>
		</div>
	</div>

	{#if form?.error}
		<div class="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
			<AlertCircle class="w-4 h-4 shrink-0" />
			<span>{form.error}</span>
		</div>
	{/if}

	{#if form?.savedAgentId}
		<div class="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
			<CheckCircle2 class="w-4 h-4 shrink-0" />
			<span>Saved live configuration override for <strong class="font-mono">{form.savedAgentId}</strong>.</span>
		</div>
	{/if}

	{#if form?.resetAgentId}
		<div class="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-xs flex items-center gap-2">
			<RotateCcw class="w-4 h-4 shrink-0" />
			<span>Reset <strong class="font-mono">{form.resetAgentId}</strong> back to code defaults.</span>
		</div>
	{/if}

	<div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
		{#each data.agents as agent}
			<div class="bg-white rounded-2xl border border-slate-200 shadow-2xs p-6 space-y-4">
				<div class="flex items-start justify-between gap-3">
					<div>
						<div class="flex flex-wrap items-center gap-2">
							<h2 class="font-bold text-slate-900 text-sm">{agent.displayName}</h2>
							<span class="text-[10px] font-mono px-2 py-0.5 rounded-full {agent.phase.includes('Active') ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-600 border border-slate-200'}">
								{agent.phase}
							</span>
							{#if agent.hasDbOverride}
								<span class="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
									DB Override ({agent.promptVersion})
								</span>
							{/if}
						</div>
						<p class="text-xs text-slate-500 mt-1">{agent.description}</p>
					</div>
				</div>

				<form method="POST" action="?/saveConfig" use:enhance class="space-y-3 text-xs">
					<input type="hidden" name="agentId" value={agent.agentId} />

					<div class="grid grid-cols-3 gap-2.5">
						<div>
							<label for={`provider-${agent.agentId}`} class="block font-semibold text-slate-700 mb-1">Provider</label>
							<select
								id={`provider-${agent.agentId}`}
								name="provider"
								value={agent.provider}
								class="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
							>
								<option value="openai">openai</option>
								<option value="gemini">gemini</option>
								<option value="anthropic">anthropic</option>
								<option value="ollama">ollama</option>
							</select>
						</div>

						<div>
							<label for={`model-${agent.agentId}`} class="block font-semibold text-slate-700 mb-1">Model String</label>
							<input
								id={`model-${agent.agentId}`}
								name="model"
								value={agent.model}
								required
								class="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono"
							/>
						</div>

						<div>
							<label for={`effort-${agent.agentId}`} class="block font-semibold text-slate-700 mb-1">Reasoning</label>
							<select
								id={`effort-${agent.agentId}`}
								name="reasoningEffort"
								value={agent.reasoningEffort || ''}
								class="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
							>
								<option value="">default</option>
								<option value="low">low</option>
								<option value="medium">medium</option>
								<option value="high">high</option>
							</select>
						</div>
					</div>

					<div class="grid grid-cols-3 gap-2.5 items-end">
						<div>
							<label for={`version-${agent.agentId}`} class="block font-semibold text-slate-700 mb-1">Prompt Version</label>
							<input
								id={`version-${agent.agentId}`}
								name="promptVersion"
								value={agent.promptVersion}
								class="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono"
							/>
						</div>
						<div class="col-span-2 flex items-center gap-2 pb-1.5">
							<input
								id={`enabled-${agent.agentId}`}
								type="checkbox"
								name="enabled"
								checked={agent.enabled}
								class="rounded border-slate-300 text-blue-600"
							/>
							<label for={`enabled-${agent.agentId}`} class="font-semibold text-slate-700">Agent Enabled</label>
						</div>
					</div>

					<div>
						<label for={`prompt-${agent.agentId}`} class="block font-semibold text-slate-700 mb-1">
							System Instructions (leave unchanged or customize)
						</label>
						<textarea
							id={`prompt-${agent.agentId}`}
							name="systemPromptOverride"
							rows="4"
							class="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-[11px] leading-relaxed"
						>{agent.systemPrompt}</textarea>
					</div>

					<div class="flex items-center justify-between gap-2 pt-1">
						<button
							type="submit"
							class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold"
						>
							<Save class="w-3.5 h-3.5" />
							<span>Save Agent Config</span>
						</button>

						{#if agent.hasDbOverride}
							<button
								type="submit"
								formaction="?/resetConfig"
								class="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 font-semibold"
							>
								<RotateCcw class="w-3.5 h-3.5" />
								<span>Reset Default</span>
							</button>
						{/if}
					</div>
				</form>
			</div>
		{/each}
	</div>

	{#if data.recentTasks.length > 0}
		<div class="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
			<div class="flex items-center gap-2 font-bold text-slate-900 text-sm">
				<Activity class="w-4 h-4 text-blue-600" />
				<h2>Recent Agent Execution Log (Compare Prompt Versions &amp; Models)</h2>
			</div>
			<div class="overflow-x-auto">
				<table class="w-full text-left text-xs">
					<thead>
						<tr class="text-[11px] uppercase text-slate-500 border-b border-slate-200">
							<th class="py-2 pr-3">Agent</th>
							<th class="py-2 pr-3">Model</th>
							<th class="py-2 pr-3">Version</th>
							<th class="py-2 pr-3">Tokens</th>
							<th class="py-2 pr-3">Latency</th>
							<th class="py-2 pr-3">Status</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-slate-100 font-mono text-[11px]">
						{#each data.recentTasks as t}
							<tr>
								<td class="py-2 pr-3 font-semibold text-slate-800">{t.agentId}</td>
								<td class="py-2 pr-3">{t.provider}/{t.model}</td>
								<td class="py-2 pr-3">{t.promptVersion}</td>
								<td class="py-2 pr-3">{t.inputTokens} in / {t.outputTokens} out</td>
								<td class="py-2 pr-3">{t.latencyMs}ms</td>
								<td class="py-2 pr-3">{t.status}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</div>
	{/if}
</div>
