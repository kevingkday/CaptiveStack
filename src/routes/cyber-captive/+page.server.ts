import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getDb } from '$lib/server/db';
import { auditLogs, leads } from '$lib/server/db/schema';
import { notifyLeadToKevin } from '$lib/server/notifications/lead';

export const load: PageServerLoad = async ({ locals }) => {
	return {
		user: locals.user
	};
};

export const actions: Actions = {
	submitCapitalPartner: async ({ request, platform }) => {
		const formData = await request.formData();
		const name = (formData.get('name') as string)?.trim() || '';
		const email = (formData.get('email') as string)?.trim() || '';
		const organization = (formData.get('organization') as string)?.trim() || '';
		const allocationRange = (formData.get('allocationRange') as string)?.trim() || '$250k – $1M USDC';
		const accreditation = (formData.get('accreditation') as string)?.trim() || 'Accredited Investor / Qualified Purchaser';
		const notes = (formData.get('notes') as string)?.trim() || '';

		if (!name || !email || !email.includes('@')) {
			return fail(400, {
				capitalError: 'Please provide your name and a valid work or institutional email.'
			});
		}

		const leadId = crypto.randomUUID();
		const fullNotes = `[Cyber Captive Standby LOC Capital Partner] Accreditation: ${accreditation}. Target Allocation: ${allocationRange}. Notes: ${notes || 'None'}`;

		if (platform?.env?.DB) {
			const db = getDb(platform.env.DB);
			await db.insert(leads).values({
				id: leadId,
				leadType: 'capital_partner',
				name,
				email,
				companyName: organization || name,
				associationName: organization || 'Accredited Capital Partner',
				memberCount: 1,
				lineOfCoverage: 'Cyber Captive Standby LOC (USDC Reserve)',
				annualPremiumSize: allocationRange,
				industrySlug: 'it-msp',
				notes: fullNotes,
				status: 'New'
			});

			await db.insert(auditLogs).values({
				id: crypto.randomUUID(),
				userId: null,
				action: 'CYBER_CAPITAL_PARTNER_LEAD',
				targetEntity: `Lead:${leadId}`,
				details: JSON.stringify({
					name,
					email,
					organization,
					allocationRange,
					accreditation
				}),
				timestamp: new Date().toISOString()
			});
		}

		await notifyLeadToKevin(
			{
				id: leadId,
				name,
				associationName: organization || 'Accredited Capital Partner',
				memberCount: 1,
				lineOfCoverage: 'Cyber Captive Standby LOC (USDC Reserve)',
				annualPremiumSize: allocationRange,
				email,
				notes: fullNotes
			},
			platform?.env as { NOTIFICATION_WEBHOOK_URL?: string } | undefined
		);

		return {
			capitalSuccess: true,
			leadId,
			allocationRange,
			email
		};
	}
};
