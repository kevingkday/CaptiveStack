import { fail } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import { getDb } from '$lib/server/db';
import { capitalReserves, auditLogs } from '$lib/server/db/schema';
import { seedData } from '$lib/server/db/seed-data';
import { eq } from 'drizzle-orm';

const PLEDGE_ALLOWED_ROLES = new Set([
	'Admin',
	'CaptiveStackAdministrator',
	'AssociationAdministrator',
	'AssociationMember'
]);

function buildIllustrativeCapitalData() {
	const projects = seedData.projects.map((p) => ({
		...p,
		association: seedData.associations.find((a) => a.id === p.associationId),
		capitalReserves: seedData.capitalReserves.filter((r) => r.projectId === p.id),
		// Never expose memberSurveys or intake tokens on public capital views
		memberSurveys: []
	}));
	const reserves = seedData.capitalReserves.map((r) => ({
		...r,
		project: seedData.projects.find((p) => p.id === r.projectId)
	}));
	return { projects, reserves };
}

export const load: PageServerLoad = async ({ platform, locals }) => {
	const isPlatformAdmin =
		locals.user?.role === 'Admin' || locals.user?.role === 'CaptiveStackAdministrator';

	if (isPlatformAdmin && platform?.env?.DB) {
		const db = getDb(platform.env.DB);
		const [pList, rList] = await Promise.all([
			db.query.projects.findMany({
				with: {
					association: true,
					capitalReserves: true
				}
			}),
			db.query.capitalReserves.findMany({
				with: {
					project: {
						with: {
							association: true
						}
					}
				}
			})
		]);

		return {
			user: locals.user,
			projects: pList.map((p) => ({ ...p, memberSurveys: [] })),
			reserves: rList
		};
	}

	// Public or non-admin visitors receive only sanitized illustrative sample data for the simulator
	const sample = buildIllustrativeCapitalData();
	return {
		user: locals.user,
		projects: sample.projects,
		reserves: sample.reserves
	};
};

export const actions: Actions = {
	pledgeReserve: async ({ request, platform, locals }) => {
		if (!locals.user || !PLEDGE_ALLOWED_ROLES.has(locals.user.role)) {
			return fail(401, { error: 'Authentication is required to pledge capital reserves.' });
		}

		const formData = await request.formData();
		const reserveId = (formData.get('reserveId') as string)?.trim();
		const pledgeAmount = parseFloat(formData.get('amount') as string);
		const memberName = (formData.get('memberName') as string)?.trim() || locals.user.name;

		if (!reserveId) {
			return fail(400, { error: 'Missing reserve facility ID.' });
		}

		if (!Number.isFinite(pledgeAmount) || pledgeAmount <= 0 || pledgeAmount > 100_000_000) {
			return fail(400, { error: 'Pledge amount must be a positive number.' });
		}

		if (platform?.env?.DB) {
			const db = getDb(platform.env.DB);
			const target = await db.query.capitalReserves.findFirst({
				where: (t, { eq }) => eq(t.id, reserveId),
				with: {
					project: true
				}
			});

			if (!target) {
				return fail(404, { error: 'Target capital facility not found.' });
			}

			const isPlatformAdmin =
				locals.user.role === 'Admin' || locals.user.role === 'CaptiveStackAdministrator';
			const projectOrgId = (target.project as { organizationId?: string | null } | undefined)?.organizationId;
			const userOrgId = (locals.user as { organizationId?: string | null }).organizationId;

			if (!isPlatformAdmin && (!userOrgId || !projectOrgId || userOrgId !== projectOrgId)) {
				return fail(403, { error: 'You do not have permission to pledge to this capital facility.' });
			}

			const newAllocated = target.allocatedAmount + pledgeAmount;
			const newStatus = newAllocated >= target.requiredAmount ? 'Funded' : 'Pledged';

			await db
				.update(capitalReserves)
				.set({
					allocatedAmount: newAllocated,
					status: newStatus
				})
				.where(eq(capitalReserves.id, reserveId));

			await db.insert(auditLogs).values({
				id: crypto.randomUUID(),
				userId: locals.user.id,
				action: 'CAPITAL_RESERVE_PLEDGED',
				targetEntity: `CapitalReserve:${reserveId}`,
				details: JSON.stringify({
					pledgeAmount,
					previousAllocated: target.allocatedAmount,
					newAllocated,
					newStatus,
					memberName
				}),
				timestamp: new Date().toISOString()
			});

			return {
				success: true,
				reserveId,
				allocatedAmount: newAllocated,
				status: newStatus,
				pledgeAmount
			};
		}

		return {
			success: true,
			reserveId,
			allocatedAmount: 1200000 + pledgeAmount,
			status: 'Pledged',
			pledgeAmount
		};
	}
};
