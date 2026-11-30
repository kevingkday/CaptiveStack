import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	SECONDS_PER_YEAR,
	calculateAccruedInterest,
	calculateClaimTokensMinted,
	evaluateRedemptionAgainstFloor,
	processReplacementDeposit,
	type RedemptionQueueEntry
} from './reserve-math';

describe('CapitalReserve claim-token & interest math', () => {
	it('mints non-dilutive 1:1 claim tokens for positive USDC deposits', () => {
		assert.equal(calculateClaimTokensMinted(100_000), 100_000);
		assert.equal(calculateClaimTokensMinted(250_000.5), 250_000.5);
		assert.equal(calculateClaimTokensMinted(0), 0);
		assert.equal(calculateClaimTokensMinted(-5_000), 0);
	});

	it('accrues continuous per-second interest at 7.50% APR and respects pool cap', () => {
		const fullYearInterest = calculateAccruedInterest(100_000, SECONDS_PER_YEAR, 750);
		assert.equal(fullYearInterest, 7_500);

		const oneDayInterest = calculateAccruedInterest(100_000, 86_400, 750);
		assert.ok(Math.abs(oneDayInterest - 7_500 / 365) < 0.0001);

		const cappedInterest = calculateAccruedInterest(100_000, SECONDS_PER_YEAR, 750, 2_000);
		assert.equal(cappedInterest, 2_000);
	});
});

describe('Replacement-gated redemption queue & statutory reserve floor', () => {
	it('allows immediate redemption when reserve has sufficient surplus above floor', () => {
		const evalResult = evaluateRedemptionAgainstFloor(150_000, 1_250_000, 1_000_000);
		assert.equal(evalResult.status, 'Immediate');
		assert.equal(evalResult.immediateRedeemableUsdc, 150_000);
		assert.equal(evalResult.queuedUsdc, 0);
		assert.equal(evalResult.postRedemptionReserveUsdc, 1_100_000);
		assert.equal(evalResult.floorMaintained, true);
	});

	it('partially queues redemptions that would breach the statutory minimum floor', () => {
		const evalResult = evaluateRedemptionAgainstFloor(200_000, 1_050_000, 1_000_000);
		assert.equal(evalResult.status, 'PartiallyQueued');
		assert.equal(evalResult.immediateRedeemableUsdc, 50_000);
		assert.equal(evalResult.queuedUsdc, 150_000);
		assert.equal(evalResult.postRedemptionReserveUsdc, 1_000_000);
		assert.equal(evalResult.floorMaintained, true);
	});

	it('fully queues redemptions when reserve is at the statutory floor', () => {
		const evalResult = evaluateRedemptionAgainstFloor(100_000, 1_000_000, 1_000_000);
		assert.equal(evalResult.status, 'Queued');
		assert.equal(evalResult.immediateRedeemableUsdc, 0);
		assert.equal(evalResult.queuedUsdc, 100_000);
		assert.equal(evalResult.postRedemptionReserveUsdc, 1_000_000);
		assert.equal(evalResult.floorMaintained, true);
	});

	it('fills FIFO queued redemptions when a replacement investor deposits USDC', () => {
		const queue: RedemptionQueueEntry[] = [
			{
				id: 'req-1',
				lenderLabel: 'Lender A',
				requestedUsdc: 100_000,
				accruedInterestUsdc: 1_250,
				createdAtMs: 1000,
				status: 'Queued'
			},
			{
				id: 'req-2',
				lenderLabel: 'Lender B',
				requestedUsdc: 150_000,
				accruedInterestUsdc: 2_500,
				createdAtMs: 2000,
				status: 'Queued'
			}
		];

		// Reserve is at floor ($1,000,000). Replacement investor deposits $120,000.
		// req-1 ($100k) is filled; req-2 ($150k) stays queued; $20k remains above floor.
		const res = processReplacementDeposit(queue, 120_000, 1_000_000, 1_000_000, 50_000);
		assert.deepEqual(res.filledEntryIds, ['req-1']);
		assert.equal(res.releasedPrincipalUsdc, 100_000);
		assert.equal(res.releasedInterestUsdc, 1_250);
		assert.equal(res.newTotalReserveUsdc, 1_020_000);
		assert.equal(res.remainingPoolInterestUsdc, 48_750);
		assert.equal(res.updatedQueue[0].status, 'Filled');
		assert.equal(res.updatedQueue[1].status, 'Queued');
	});
});
