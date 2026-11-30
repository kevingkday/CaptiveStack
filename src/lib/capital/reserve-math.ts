export const SECONDS_PER_YEAR = 365 * 24 * 60 * 60; // 31,536,000
export const DEFAULT_APR_BPS = 750; // 7.50% APR

export interface RedemptionQueueEntry {
	id: string;
	lenderLabel: string;
	requestedUsdc: number;
	accruedInterestUsdc: number;
	createdAtMs: number;
	status: 'Queued' | 'Filled';
}

export interface RedemptionEvaluation {
	immediateRedeemableUsdc: number;
	queuedUsdc: number;
	postRedemptionReserveUsdc: number;
	floorMaintained: boolean;
	status: 'Immediate' | 'PartiallyQueued' | 'Queued';
}

export interface ReplacementQueueResult {
	updatedQueue: RedemptionQueueEntry[];
	releasedPrincipalUsdc: number;
	releasedInterestUsdc: number;
	filledEntryIds: string[];
	newTotalReserveUsdc: number;
	remainingPoolInterestUsdc: number;
}

/**
 * Mints non-dilutive 1:1 ERC-20 claim tokens for USDC principal deposited
 * into the CapitalReserve contract.
 */
export function calculateClaimTokensMinted(depositUsdc: number): number {
	if (!Number.isFinite(depositUsdc) || depositUsdc <= 0) return 0;
	return Number(depositUsdc.toFixed(6));
}

/**
 * Computes continuous per-second simple interest accrued from the
 * AllocatedInterestPool, capped by the remaining pool balance.
 */
export function calculateAccruedInterest(
	principalUsdc: number,
	elapsedSeconds: number,
	aprBps: number = DEFAULT_APR_BPS,
	availableInterestPoolUsdc: number = Number.POSITIVE_INFINITY
): number {
	if (
		!Number.isFinite(principalUsdc) ||
		!Number.isFinite(elapsedSeconds) ||
		!Number.isFinite(aprBps) ||
		principalUsdc <= 0 ||
		elapsedSeconds <= 0 ||
		aprBps <= 0
	) {
		return 0;
	}

	const rawInterest = principalUsdc * (aprBps / 10_000) * (elapsedSeconds / SECONDS_PER_YEAR);
	const capped = Math.min(rawInterest, Math.max(0, availableInterestPoolUsdc));
	return Number(capped.toFixed(6));
}

/**
 * Evaluates a lender redemption request against the statutory minimum
 * reserve floor. Any amount that would breach the floor is gated into
 * the replacement-investor queue.
 */
export function evaluateRedemptionAgainstFloor(
	requestedUsdc: number,
	totalReserveUsdc: number,
	statutoryFloorUsdc: number
): RedemptionEvaluation {
	if (!Number.isFinite(requestedUsdc) || requestedUsdc <= 0) {
		return {
			immediateRedeemableUsdc: 0,
			queuedUsdc: 0,
			postRedemptionReserveUsdc: totalReserveUsdc,
			floorMaintained: totalReserveUsdc >= statutoryFloorUsdc,
			status: 'Immediate'
		};
	}

	const surplusAboveFloor = Math.max(0, totalReserveUsdc - statutoryFloorUsdc);
	const immediateRedeemableUsdc = Number(Math.min(requestedUsdc, surplusAboveFloor).toFixed(6));
	const queuedUsdc = Number(Math.max(0, requestedUsdc - immediateRedeemableUsdc).toFixed(6));
	const postRedemptionReserveUsdc = Number((totalReserveUsdc - immediateRedeemableUsdc).toFixed(6));

	let status: RedemptionEvaluation['status'] = 'Immediate';
	if (queuedUsdc > 0 && immediateRedeemableUsdc > 0) {
		status = 'PartiallyQueued';
	} else if (queuedUsdc > 0) {
		status = 'Queued';
	}

	return {
		immediateRedeemableUsdc,
		queuedUsdc,
		postRedemptionReserveUsdc,
		floorMaintained: postRedemptionReserveUsdc >= statutoryFloorUsdc,
		status
	};
}

/**
 * Processes an incoming replacement investor USDC deposit against the
 * FIFO redemption queue while preserving the statutory reserve floor.
 */
export function processReplacementDeposit(
	queue: RedemptionQueueEntry[],
	replacementDepositUsdc: number,
	currentTotalReserveUsdc: number,
	statutoryFloorUsdc: number,
	availableInterestPoolUsdc: number
): ReplacementQueueResult {
	const deposit = Math.max(0, replacementDepositUsdc);
	let availableForRedemptions = Math.max(0, currentTotalReserveUsdc + deposit - statutoryFloorUsdc);
	let poolInterestRemaining = Math.max(0, availableInterestPoolUsdc);

	let releasedPrincipalUsdc = 0;
	let releasedInterestUsdc = 0;
	const filledEntryIds: string[] = [];

	const updatedQueue = queue.map((entry) => {
		if (entry.status === 'Filled') return entry;

		if (availableForRedemptions >= entry.requestedUsdc - 1e-6) {
			availableForRedemptions -= entry.requestedUsdc;
			releasedPrincipalUsdc += entry.requestedUsdc;

			const interestPaid = Math.min(entry.accruedInterestUsdc, poolInterestRemaining);
			poolInterestRemaining -= interestPaid;
			releasedInterestUsdc += interestPaid;

			filledEntryIds.push(entry.id);
			return { ...entry, status: 'Filled' as const };
		}

		return entry;
	});

	const newTotalReserveUsdc = Number(
		(currentTotalReserveUsdc + deposit - releasedPrincipalUsdc).toFixed(6)
	);

	return {
		updatedQueue,
		releasedPrincipalUsdc: Number(releasedPrincipalUsdc.toFixed(6)),
		releasedInterestUsdc: Number(releasedInterestUsdc.toFixed(6)),
		filledEntryIds,
		newTotalReserveUsdc,
		remainingPoolInterestUsdc: Number(poolInterestRemaining.toFixed(6))
	};
}
