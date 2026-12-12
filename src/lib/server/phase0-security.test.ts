import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
	isAllowedDocumentType,
	isSafeBlobKey,
	signUploadPayload,
	verifyUploadPayload
} from './storage/signing';
import {
	canAccessOrganization,
	isPlatformAdminRole,
	isValidProjectStage
} from './auth/tenancy';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function readRepo(relativePath: string): string {
	return readFileSync(path.join(root, relativePath), 'utf8');
}

describe('Phase 0: signed document upload & validation', () => {
	const secret = 'test-hmac-secret-32-bytes-minimum';

	it('signs and verifies valid upload payloads', async () => {
		const exp = Math.floor(Date.now() / 1000) + 600;
		const payload = {
			key: 'orgs/org_1/membersurveys/msv_1/doc_1_lossrun.pdf',
			docId: 'doc_1',
			contentType: 'application/pdf',
			exp
		};
		const sig = await signUploadPayload(payload, secret);
		assert.equal(await verifyUploadPayload(payload, sig, secret), true);
	});

	it('rejects tampered keys, expired signatures, and path traversal', async () => {
		const exp = Math.floor(Date.now() / 1000) + 600;
		const payload = {
			key: 'orgs/org_1/projects/prj_1/doc_1_policy.pdf',
			docId: 'doc_1',
			contentType: 'application/pdf',
			exp
		};
		const sig = await signUploadPayload(payload, secret);

		// Tampered blob key
		assert.equal(
			await verifyUploadPayload({ ...payload, key: 'orgs/org_2/projects/prj_2/doc_1_policy.pdf' }, sig, secret),
			false
		);

		// Expired timestamp
		assert.equal(
			await verifyUploadPayload(payload, sig, secret, (exp + 60) * 1000),
			false
		);

		// Path traversal keys
		assert.equal(isSafeBlobKey('../etc/passwd'), false);
		assert.equal(isSafeBlobKey('/absolute/path.pdf'), false);
		assert.equal(isSafeBlobKey('orgs/org_1/projects/prj_1/doc.pdf'), true);
	});

	it('enforces allowed insurance document types', () => {
		assert.equal(isAllowedDocumentType('policy.pdf', 'application/pdf'), true);
		assert.equal(isAllowedDocumentType('loss_runs.csv', 'text/csv'), true);
		assert.equal(
			isAllowedDocumentType('schedule.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
			true
		);
		assert.equal(isAllowedDocumentType('malware.exe', 'application/octet-stream'), false);
		assert.equal(isAllowedDocumentType('xss.html', 'text/html'), false);
		assert.equal(isAllowedDocumentType('payload.svg', 'image/svg+xml'), false);
	});
});

describe('Phase 0: tenant isolation & stage validation', () => {
	it('allows platform admins across organizations and isolates tenant users', () => {
		const admin = { id: 'u1', role: 'Admin' as const, organizationId: null };
		const csa = { id: 'u2', role: 'CaptiveStackAdministrator' as const, organizationId: null };
		const memberOrgA = { id: 'u3', role: 'AssociationMember' as const, organizationId: 'org_a' };
		const assocAdminOrgA = { id: 'u4', role: 'AssociationAdministrator' as const, organizationId: 'org_a' };

		assert.equal(isPlatformAdminRole(admin.role), true);
		assert.equal(isPlatformAdminRole(csa.role), true);
		assert.equal(isPlatformAdminRole(memberOrgA.role), false);

		assert.equal(canAccessOrganization(admin, 'org_b'), true);
		assert.equal(canAccessOrganization(csa, 'org_b'), true);
		assert.equal(canAccessOrganization(memberOrgA, 'org_a'), true);
		assert.equal(canAccessOrganization(memberOrgA, 'org_b'), false);
		assert.equal(canAccessOrganization(assocAdminOrgA, 'org_b'), false);
		assert.equal(canAccessOrganization(memberOrgA, null), false);
		assert.equal(canAccessOrganization(null, 'org_a'), false);
	});

	it('validates project stage transitions against PROJECT_STAGES enum', () => {
		assert.equal(isValidProjectStage('CapitalFormation'), true);
		assert.equal(isValidProjectStage('ActuarialReview'), true);
		assert.equal(isValidProjectStage('InjectedStage'), false);
		assert.equal(isValidProjectStage(''), false);
	});
});

describe('Phase 0: hardened production routes & storage surface', () => {
	it('removes private D1 table dumps from public homepage loader', () => {
		const home = readRepo('src/routes/+page.server.ts');
		assert.equal(home.includes('db.query.users'), false);
		assert.equal(home.includes('db.query.memberSurveys'), false);
		assert.equal(home.includes('db.query.feasibilityAssessments'), false);
	});

	it('gates capital reserve pledges behind authentication and org checks', () => {
		const capital = readRepo('src/routes/capital/+page.server.ts');
		assert.ok(capital.includes('PLEDGE_ALLOWED_ROLES'));
		assert.ok(capital.includes('fail(401'));
		assert.ok(capital.includes('fail(403'));
		assert.ok(capital.indexOf('fail(401') < capital.indexOf('update(capitalReserves)'));
	});

	it('protects document presigned-url, upload, download, and R2 extraction routes', () => {
		assert.equal(existsSync(path.join(root, 'src/routes/api/documents/download/+server.ts')), true);
		const presigned = readRepo('src/routes/api/documents/presigned-url/+server.ts');
		const upload = readRepo('src/routes/api/documents/upload/+server.ts');
		const download = readRepo('src/routes/api/documents/download/+server.ts');
		const extract = readRepo('src/routes/api/extract-document/+server.ts');

		assert.match(presigned, /isAllowedDocumentType/);
		assert.match(presigned, /status: 401/);
		assert.match(upload, /verifyUploadPayload/);
		assert.match(download, /X-Content-Type-Options/);
		assert.match(download, /canAccessOrganization/);
		assert.match(extract, /Authentication is required to extract documents from R2 storage/);
	});

	it('enforces secure session cookies, removes hardcoded dashboard token, and removes inline DDL', () => {
		const auth = readRepo('src/lib/server/auth/index.ts');
		const assocDash = readRepo('src/routes/association/dashboard/+page.server.ts');
		const saveStep = readRepo('src/routes/api/readiness/save-step/+server.ts');
		const feasibility = readRepo('src/routes/feasibility/+page.server.ts');

		assert.match(auth, /secure = true/);
		assert.equal(assocDash.includes('eagle1_holeinone_token'), false);
		assert.equal(saveStep.includes('CREATE TABLE'), false);
		assert.equal(feasibility.includes('CREATE TABLE'), false);
	});
});
