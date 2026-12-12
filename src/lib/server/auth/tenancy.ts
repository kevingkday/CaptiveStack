import { PROJECT_STAGES, type ProjectStage, type UserRole } from '$lib/server/db/schema';

export interface ScopedUser {
	id: string;
	role: UserRole;
	organizationId?: string | null;
}

export function isPlatformAdminRole(role?: UserRole | string | null): boolean {
	return role === 'Admin' || role === 'CaptiveStackAdministrator';
}

export function canAccessOrganization(
	user: ScopedUser | null | undefined,
	targetOrganizationId: string | null | undefined,
	memberOrganizationIds: ReadonlySet<string> = new Set()
): boolean {
	if (!user) return false;
	if (isPlatformAdminRole(user.role)) return true;
	if (!targetOrganizationId) return false;
	if (user.organizationId && user.organizationId === targetOrganizationId) return true;
	return memberOrganizationIds.has(targetOrganizationId);
}

export function isValidProjectStage(stage: string | null | undefined): stage is ProjectStage {
	if (!stage) return false;
	return (PROJECT_STAGES as readonly string[]).includes(stage);
}
