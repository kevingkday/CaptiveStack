/**
 * Authenticated Internal Client for the Python Actuarial Calculation Service (Phase 5).
 *
 * Calls `POST /api/v1/tools/{toolName}` with Bearer token authentication and persists
 * every reproducible run into `actuarial_calculation_runs`.
 */

import type { Database } from '$lib/server/db';
import { actuarialCalculationRuns } from '$lib/server/db/schema';

export type ActuarialToolName =
	| 'exposure_adjusted_frequency'
	| 'historical_severity_analysis'
	| 'large_loss_segmentation'
	| 'frequency_distribution_fitting'
	| 'severity_distribution_fitting'
	| 'goodness_of_fit_diagnostics'
	| 'parameter_uncertainty'
	| 'credibility_assessment'
	| 'exposure_adjustments'
	| 'loss_trend_inflation_adjustment'
	| 'loss_development_ibnr'
	| 'prospective_frequency_severity_model'
	| 'bernoulli_binomial_model'
	| 'aggregate_loss_simulation'
	| 'retention_layer_calculation'
	| 'adverse_loss_scenarios'
	| 'sensitivity_analysis';

export interface ActuarialToolResponse {
	engine_version: string;
	tool_name: ActuarialToolName;
	status: 'Completed' | 'Blocked';
	dataset_version: string;
	assumption_versions: Record<string, string>;
	methodology: string;
	parameters: Record<string, unknown>;
	random_seed: number | null;
	computed_at: string;
	reproducibility_hash: string;
	warnings: string[];
	limitations: string[];
	output: Record<string, unknown>;
}

export async function invokeActuarialTool(options: {
	toolName: ActuarialToolName;
	parameters: Record<string, unknown>;
	serviceUrl?: string;
	serviceToken?: string;
	db?: Database | null;
	engagementId?: string;
	studyRunId?: string | null;
}): Promise<ActuarialToolResponse> {
	const baseUrl = (
		options.serviceUrl ||
		process.env.ACTUARIAL_SERVICE_URL ||
		'http://127.0.0.1:8090'
	).replace(/\/+$/, '');
	const token =
		options.serviceToken ||
		process.env.ACTUARIAL_SERVICE_TOKEN ||
		'local-dev-actuarial-token';

	const res = await fetch(`${baseUrl}/api/v1/tools/${options.toolName}`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		},
		body: JSON.stringify({ parameters: options.parameters })
	});

	if (!res.ok) {
		const text = await res.text().catch(() => '');
		throw new Error(`Actuarial service error (${res.status}) on ${options.toolName}: ${text}`);
	}

	const data = (await res.json()) as ActuarialToolResponse;

	if (options.db && options.engagementId) {
		await options.db.insert(actuarialCalculationRuns).values({
			id: crypto.randomUUID(),
			engagementId: options.engagementId,
			studyRunId: options.studyRunId ?? null,
			toolName: data.tool_name,
			engineVersion: data.engine_version,
			datasetVersion: data.dataset_version,
			assumptionVersionsJson: JSON.stringify(data.assumption_versions || {}),
			methodology: data.methodology,
			parametersJson: JSON.stringify(data.parameters || {}),
			randomSeed: data.random_seed,
			outputJson: JSON.stringify(data.output || {}),
			warningsJson: JSON.stringify(data.warnings || []),
			limitationsJson: JSON.stringify(data.limitations || []),
			status: data.status,
			createdAt: data.computed_at || new Date().toISOString()
		});
	}

	return data;
}
