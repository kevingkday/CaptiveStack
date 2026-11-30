<script lang="ts">
	import {
		createPublicClient,
		createWalletClient,
		custom,
		formatUnits,
		http,
		parseUnits,
		type Address
	} from 'viem';
	import {
		ShieldCheck,
		Coins,
		Lock,
		Unlock,
		Wallet,
		ExternalLink,
		RefreshCw,
		ArrowRight,
		Clock,
		CheckCircle2,
		AlertTriangle,
		Play,
		FastForward,
		Scale,
		Sparkles,
		Users,
		KeyRound
	} from 'lucide-svelte';
	import {
		DEFAULT_APR_BPS,
		calculateAccruedInterest,
		calculateClaimTokensMinted,
		evaluateRedemptionAgainstFloor,
		processReplacementDeposit,
		type RedemptionQueueEntry
	} from '$lib/capital/reserve-math';
	import {
		CAPITAL_RESERVE_ABI,
		getExplorerAddressUrl,
		getTestnetChain
	} from '$lib/capital/reserve-abi';

	interface Props {
		compact?: boolean;
		contractAddress?: string;
		chainId?: string | number;
	}

	let { compact = false, contractAddress, chainId }: Props = $props();

	// Mode toggle: 'sandbox' (Default, Zero Wallet) vs 'testnet' (Live MetaMask + viem)
	let activeMode = $state<'sandbox' | 'testnet'>('sandbox');

	// ==========================================
	// Mode A: Interactive Guided Sandbox State
	// ==========================================
	const STATUTORY_FLOOR_USDC = 1_000_000;
	const REGULATOR_ADDRESS_PREVIEW = '0x71C4b9E0a3F28D1C42e8B5a9E204d9A4E';

	let totalReserveUsdc = $state(1_050_000); // $50k buffer above $1M floor initially
	let allocatedInterestPoolUsdc = $state(112_500); // Pre-funded interest pool (~1 yr at 7.5% on $1.5M)
	let userClaimTokens = $state(0);
	let userPrincipalUsdc = $state(0);
	let simulatedElapsedSeconds = $state(0);
	let claimedInterestUsdc = $state(0);
	let depositPreset = $state(100_000);
	let redeemAmountInput = $state(100_000);
	let sandboxBanner = $state<string | null>(null);
	let sandboxActionTone = $state<'emerald' | 'amber' | 'blue'>('emerald');
	let regulatorInspected = $state(false);
	let seizureDryRunActive = $state(false);

	let redemptionQueue = $state<RedemptionQueueEntry[]>([
		{
			id: 'q-seed-1',
			lenderLabel: 'Charter Credit LP (0x4a2…81f)',
			requestedUsdc: 75_000,
			accruedInterestUsdc: 1_406.25,
			createdAtMs: Date.now() - 86_400_000 * 3,
			status: 'Queued'
		}
	]);

	// Live per-second accrual ticker in Sandbox mode
	$effect(() => {
		if (activeMode !== 'sandbox' || userPrincipalUsdc <= 0 || seizureDryRunActive) {
			return;
		}
		const interval = setInterval(() => {
			simulatedElapsedSeconds += 1;
		}, 1000);
		return () => clearInterval(interval);
	});

	let liveAccruedInterest = $derived(
		calculateAccruedInterest(
			userPrincipalUsdc,
			simulatedElapsedSeconds,
			DEFAULT_APR_BPS,
			allocatedInterestPoolUsdc
		)
	);

	let surplusAboveFloor = $derived(Math.max(0, totalReserveUsdc - STATUTORY_FLOOR_USDC));
	let solvencyRatioPct = $derived(
		Math.round((totalReserveUsdc / STATUTORY_FLOOR_USDC) * 1000) / 10
	);
	let queuedCount = $derived(redemptionQueue.filter((q) => q.status === 'Queued').length);
	let totalQueuedUsdc = $derived(
		redemptionQueue
			.filter((q) => q.status === 'Queued')
			.reduce((sum, q) => sum + q.requestedUsdc, 0)
	);

	function formatUsdc(val: number, decimals = 0): string {
		return new Intl.NumberFormat('en-US', {
			style: 'currency',
			currency: 'USD',
			minimumFractionDigits: decimals,
			maximumFractionDigits: decimals
		}).format(val);
	}

	function handleSandboxDeposit(amount: number) {
		if (amount <= 0) return;
		const minted = calculateClaimTokensMinted(amount);

		// Check if any queued redemptions can be filled by this incoming deposit
		const hasOpenQueue = redemptionQueue.some((q) => q.status === 'Queued');
		if (hasOpenQueue && userPrincipalUsdc > 0) {
			// Treat as additional deposit
		}

		totalReserveUsdc += amount;
		userPrincipalUsdc += amount;
		userClaimTokens += minted;
		redeemAmountInput = Math.min(userPrincipalUsdc, Math.max(50_000, userPrincipalUsdc));
		sandboxActionTone = 'emerald';
		sandboxBanner = `Minted ${minted.toLocaleString('en-US')} non-dilutive crUSDC claim tokens. Interest accruing at 7.50% APR from AllocatedInterestPool.`;
	}

	function handleFastForward30Days() {
		if (userPrincipalUsdc <= 0) {
			handleSandboxDeposit(depositPreset);
		}
		simulatedElapsedSeconds += 30 * 24 * 60 * 60;
		sandboxActionTone = 'blue';
		sandboxBanner = `Fast-forwarded +30 days on-chain clock. Per-second interest accrued from AllocatedInterestPool without diluting principal.`;
	}

	function handleClaimInterest() {
		if (liveAccruedInterest <= 0) return;
		const paid = liveAccruedInterest;
		allocatedInterestPoolUsdc = Math.max(0, allocatedInterestPoolUsdc - paid);
		claimedInterestUsdc += paid;
		simulatedElapsedSeconds = 0;
		sandboxActionTone = 'emerald';
		sandboxBanner = `Claimed ${formatUsdc(paid, 4)} USDC yield from AllocatedInterestPool. Principal claim tokens (${userClaimTokens.toLocaleString('en-US')} crUSDC) remain intact.`;
	}

	function handleRequestRedemption() {
		const reqAmount = Math.min(userClaimTokens, Math.max(0, redeemAmountInput));
		if (reqAmount <= 0) return;

		const evalRes = evaluateRedemptionAgainstFloor(
			reqAmount,
			totalReserveUsdc,
			STATUTORY_FLOOR_USDC
		);

		totalReserveUsdc = evalRes.postRedemptionReserveUsdc;

		if (evalRes.immediateRedeemableUsdc > 0) {
			userClaimTokens = Number((userClaimTokens - evalRes.immediateRedeemableUsdc).toFixed(6));
			userPrincipalUsdc = Number((userPrincipalUsdc - evalRes.immediateRedeemableUsdc).toFixed(6));
		}

		if (evalRes.queuedUsdc > 0) {
			userClaimTokens = Number((userClaimTokens - evalRes.queuedUsdc).toFixed(6));
			userPrincipalUsdc = Number((userPrincipalUsdc - evalRes.queuedUsdc).toFixed(6));

			redemptionQueue = [
				...redemptionQueue,
				{
					id: `q-user-${Date.now()}`,
					lenderLabel: 'Your Simulated Position (0xYou…CFO)',
					requestedUsdc: evalRes.queuedUsdc,
					accruedInterestUsdc: liveAccruedInterest,
					createdAtMs: Date.now(),
					status: 'Queued'
				}
			];
			simulatedElapsedSeconds = 0;
		}

		if (evalRes.status === 'Immediate') {
			sandboxActionTone = 'emerald';
			sandboxBanner = `Redeemed ${formatUsdc(evalRes.immediateRedeemableUsdc)} USDC immediately from surplus above the ${formatUsdc(STATUTORY_FLOOR_USDC)} statutory floor.`;
		} else if (evalRes.status === 'PartiallyQueued') {
			sandboxActionTone = 'amber';
			sandboxBanner = `Released ${formatUsdc(evalRes.immediateRedeemableUsdc)} immediately; ${formatUsdc(evalRes.queuedUsdc)} gated in Replacement-Investor Queue to protect the ${formatUsdc(STATUTORY_FLOOR_USDC)} statutory floor.`;
		} else {
			sandboxActionTone = 'amber';
			sandboxBanner = `Reserve is at the ${formatUsdc(STATUTORY_FLOOR_USDC)} statutory floor. ${formatUsdc(evalRes.queuedUsdc)} placed in Replacement-Investor Queue until a new lender steps in.`;
		}
	}

	function handleReplacementInvestorStepIn(replacementAmount: number) {
		const res = processReplacementDeposit(
			redemptionQueue,
			replacementAmount,
			totalReserveUsdc,
			STATUTORY_FLOOR_USDC,
			allocatedInterestPoolUsdc
		);

		redemptionQueue = res.updatedQueue;
		totalReserveUsdc = res.newTotalReserveUsdc;
		allocatedInterestPoolUsdc = res.remainingPoolInterestUsdc;

		sandboxActionTone = 'emerald';
		if (res.filledEntryIds.length > 0) {
			sandboxBanner = `Replacement investor deposited ${formatUsdc(replacementAmount)} USDC. Filled ${res.filledEntryIds.length} queued redemption(s) totaling ${formatUsdc(res.releasedPrincipalUsdc)} principal + ${formatUsdc(res.releasedInterestUsdc, 2)} interest while keeping reserve >= ${formatUsdc(STATUTORY_FLOOR_USDC)}.`;
		} else {
			sandboxBanner = `Replacement investor deposited ${formatUsdc(replacementAmount)} USDC, strengthening reserve surplus above the statutory floor.`;
		}
	}

	function resetSandbox() {
		totalReserveUsdc = 1_050_000;
		allocatedInterestPoolUsdc = 112_500;
		userClaimTokens = 0;
		userPrincipalUsdc = 0;
		simulatedElapsedSeconds = 0;
		claimedInterestUsdc = 0;
		seizureDryRunActive = false;
		redemptionQueue = [
			{
				id: 'q-seed-1',
				lenderLabel: 'Charter Credit LP (0x4a2…81f)',
				requestedUsdc: 75_000,
				accruedInterestUsdc: 1_406.25,
				createdAtMs: Date.now() - 86_400_000 * 3,
				status: 'Queued'
			}
		];
		sandboxBanner = null;
	}

	// ==========================================
	// Mode B: Live MetaMask Testnet Mode (viem)
	// ==========================================
	const PREVIEW_CONTRACT_ADDRESS = '0x4E8a9B2F1D0c3E7A659C8b04F3d2E1a9C8B7D601' as Address;
	const publicEnv = import.meta.env as Record<string, string | undefined>;
	let configuredAddress = $derived(
		((contractAddress || publicEnv.PUBLIC_RESERVE_CONTRACT_ADDRESS)?.trim() as Address | undefined) ||
			undefined
	);
	let isContractConfigured = $derived(
		Boolean(configuredAddress && /^0x[a-fA-F0-9]{40}$/.test(configuredAddress))
	);
	let displayContractAddress = $derived(configuredAddress || PREVIEW_CONTRACT_ADDRESS);
	let targetChain = $derived(getTestnetChain(chainId ?? publicEnv.PUBLIC_RESERVE_CHAIN_ID));
	let explorerUrl = $derived(getExplorerAddressUrl(targetChain, displayContractAddress));

	let walletAddress = $state<Address | null>(null);
	let walletChainId = $state<number | null>(null);
	let isConnecting = $state(false);
	let isTxPending = $state(false);
	let walletError = $state<string | null>(null);
	let txStatusMessage = $state<string | null>(null);

	let onChainReserveUsdc = $state<string | null>(null);
	let onChainFloorUsdc = $state<string | null>(null);
	let onChainInterestPoolUsdc = $state<string | null>(null);
	let onChainUserBalance = $state<string | null>(null);
	let onChainRegulator = $state<string | null>(null);
	let testnetDepositUsdc = $state('1000');

	function getEthereumProvider(): any {
		if (typeof window === 'undefined') return null;
		return (window as any).ethereum ?? null;
	}

	async function connectWallet() {
		walletError = null;
		txStatusMessage = null;
		const provider = getEthereumProvider();
		if (!provider) {
			walletError =
				'No browser wallet detected. Install MetaMask or Rabby, or switch to Interactive Guided Sandbox.';
			return;
		}

		isConnecting = true;
		try {
			const accounts = (await provider.request({
				method: 'eth_requestAccounts'
			})) as Address[];
			if (!accounts || accounts.length === 0) {
				walletError = 'Wallet connection declined.';
				return;
			}
			walletAddress = accounts[0];
			const chainHex = (await provider.request({ method: 'eth_chainId' })) as string;
			walletChainId = Number.parseInt(chainHex, 16);

			if (isContractConfigured) {
				await refreshOnChainState();
			}
		} catch (err: any) {
			walletError = err?.shortMessage || err?.message || 'Could not connect wallet.';
		} finally {
			isConnecting = false;
		}
	}

	async function switchToTargetChain() {
		const provider = getEthereumProvider();
		if (!provider) return;
		walletError = null;
		const hexChainId = `0x${targetChain.id.toString(16)}`;
		try {
			await provider.request({
				method: 'wallet_switchEthereumChain',
				params: [{ chainId: hexChainId }]
			});
			walletChainId = targetChain.id;
			if (isContractConfigured) {
				await refreshOnChainState();
			}
		} catch (err: any) {
			walletError = err?.shortMessage || err?.message || `Please switch to ${targetChain.name} in your wallet.`;
		}
	}

	async function refreshOnChainState() {
		if (!isContractConfigured || !configuredAddress) return;
		try {
			const publicClient = createPublicClient({
				chain: targetChain,
				transport: http()
			});

			const [reserve, floor, pool, regulatorAddr] = await Promise.all([
				publicClient.readContract({
					address: configuredAddress,
					abi: CAPITAL_RESERVE_ABI,
					functionName: 'totalReserveUsdc'
				}),
				publicClient.readContract({
					address: configuredAddress,
					abi: CAPITAL_RESERVE_ABI,
					functionName: 'statutoryFloorUsdc'
				}),
				publicClient.readContract({
					address: configuredAddress,
					abi: CAPITAL_RESERVE_ABI,
					functionName: 'allocatedInterestPool'
				}),
				publicClient.readContract({
					address: configuredAddress,
					abi: CAPITAL_RESERVE_ABI,
					functionName: 'regulator'
				})
			]);

			onChainReserveUsdc = formatUnits(reserve, 6);
			onChainFloorUsdc = formatUnits(floor, 6);
			onChainInterestPoolUsdc = formatUnits(pool, 6);
			onChainRegulator = regulatorAddr;

			if (walletAddress) {
				const bal = await publicClient.readContract({
					address: configuredAddress,
					abi: CAPITAL_RESERVE_ABI,
					functionName: 'balanceOf',
					args: [walletAddress]
				});
				onChainUserBalance = formatUnits(bal, 6);
			}
		} catch (err: any) {
			walletError =
				err?.shortMessage ||
				'Unable to read contract state on this RPC. Verify network and contract address.';
		}
	}

	async function executeTestnetDeposit() {
		const provider = getEthereumProvider();
		if (!provider || !walletAddress || !configuredAddress) return;
		walletError = null;
		txStatusMessage = null;
		isTxPending = true;

		try {
			const walletClient = createWalletClient({
				account: walletAddress,
				chain: targetChain,
				transport: custom(provider)
			});
			const amountUnits = parseUnits(testnetDepositUsdc || '0', 6);
			const hash = await walletClient.writeContract({
				address: configuredAddress,
				abi: CAPITAL_RESERVE_ABI,
				functionName: 'deposit',
				args: [amountUnits]
			});
			txStatusMessage = `Deposit submitted: ${hash.slice(0, 12)}…${hash.slice(-6)}`;
			await refreshOnChainState();
		} catch (err: any) {
			walletError = err?.shortMessage || err?.message || 'Transaction rejected or failed.';
		} finally {
			isTxPending = false;
		}
	}
</script>

<div class="pro-card rounded-2xl overflow-hidden border border-slate-200 bg-white">
	<!-- Top Bar & Mode Pill Toggle -->
	<div class="px-5 py-4 sm:px-6 bg-slate-50 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
		<div class="space-y-1">
			<div class="flex flex-wrap items-center gap-2">
				<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
					<Coins class="w-3.5 h-3.5 text-blue-600" />
					<span>CapitalReserve.sol</span>
				</span>
				<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
					<ShieldCheck class="w-3 h-3" />
					<span>Statutory Floor &bull; 7.5% APR</span>
				</span>
				<a
					href={explorerUrl}
					target="_blank"
					rel="noopener noreferrer"
					class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono bg-white text-slate-600 hover:text-blue-600 border border-slate-200 transition-colors"
					title="Inspect Contract on Block Explorer"
				>
					<span>{displayContractAddress.slice(0, 6)}…{displayContractAddress.slice(-4)}</span>
					<ExternalLink class="w-3 h-3" />
				</a>
			</div>
			<h3 class="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight">
				Standby LOC Stablecoin Reserve &amp; Redemption Guardrail
			</h3>
		</div>

		<!-- Clean Pill Toggle -->
		<div class="inline-flex p-1 rounded-xl bg-slate-200/80 border border-slate-200 self-start lg:self-auto">
			<button
				type="button"
				onclick={() => (activeMode = 'sandbox')}
				class="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 {activeMode === 'sandbox'
					? 'bg-white text-slate-900 shadow-xs'
					: 'text-slate-600 hover:text-slate-900'}"
			>
				<Play class="w-3.5 h-3.5 text-blue-600" />
				<span>Guided Sandbox</span>
			</button>
			<button
				type="button"
				onclick={() => (activeMode = 'testnet')}
				class="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 {activeMode === 'testnet'
					? 'bg-white text-slate-900 shadow-xs'
					: 'text-slate-600 hover:text-slate-900'}"
			>
				<Wallet class="w-3.5 h-3.5 text-emerald-600" />
				<span>Live MetaMask Testnet</span>
			</button>
		</div>
	</div>

	{#if activeMode === 'sandbox'}
		<!-- MODE A: INTERACTIVE GUIDED SANDBOX -->
		<div class="p-5 sm:p-6 space-y-6">
			{#if sandboxBanner}
				<div
					class="p-3.5 rounded-xl border text-xs flex items-start justify-between gap-3 {sandboxActionTone === 'emerald'
						? 'bg-emerald-50 border-emerald-200 text-emerald-900'
						: sandboxActionTone === 'amber'
							? 'bg-amber-50 border-amber-200 text-amber-900'
							: 'bg-blue-50 border-blue-200 text-blue-900'}"
				>
					<div class="flex items-start gap-2.5">
						<CheckCircle2 class="w-4 h-4 shrink-0 mt-0.5" />
						<p class="leading-relaxed font-medium">{sandboxBanner}</p>
					</div>
					<button
						type="button"
						onclick={() => (sandboxBanner = null)}
						class="text-[11px] font-semibold opacity-70 hover:opacity-100 cursor-pointer shrink-0"
					>
						Dismiss
					</button>
				</div>
			{/if}

			<!-- Top On-Chain Telemetry Strip -->
			<div class="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
				<div class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
					<span class="text-[11px] font-semibold text-slate-500 block">CapitalReserve USDC</span>
					<span class="text-lg sm:text-xl font-extrabold text-slate-900 font-mono block">
						{formatUsdc(totalReserveUsdc)}
					</span>
					<span class="text-[11px] text-emerald-700 font-medium block">
						{solvencyRatioPct}% of statutory floor
					</span>
				</div>

				<div class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
					<span class="text-[11px] font-semibold text-slate-500 block">Statutory Minimum Floor</span>
					<span class="text-lg sm:text-xl font-extrabold text-slate-900 font-mono block">
						{formatUsdc(STATUTORY_FLOOR_USDC)}
					</span>
					<span class="text-[11px] text-slate-500 block">
						Surplus buffer: <strong class="text-slate-700 font-mono">{formatUsdc(surplusAboveFloor)}</strong>
					</span>
				</div>

				<div class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
					<span class="text-[11px] font-semibold text-slate-500 block">AllocatedInterestPool</span>
					<span class="text-lg sm:text-xl font-extrabold text-blue-600 font-mono block">
						{formatUsdc(allocatedInterestPoolUsdc, 2)}
					</span>
					<span class="text-[11px] text-slate-500 block">Fixed 7.50% APR reserve</span>
				</div>

				<div class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
					<span class="text-[11px] font-semibold text-slate-500 block">Your Non-Dilutive Claim</span>
					<span class="text-lg sm:text-xl font-extrabold text-emerald-600 font-mono block">
						{userClaimTokens.toLocaleString('en-US')} crUSDC
					</span>
					<span class="text-[11px] text-slate-500 block font-mono">
						+{formatUsdc(liveAccruedInterest, 4)} accrued
					</span>
				</div>
			</div>

			<!-- Two-Column Interactive Controls -->
			<div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
				<!-- Left: Deposit & Continuous Interest Accrual -->
				<div class="lg:col-span-6 p-5 rounded-xl bg-white border border-slate-200 space-y-4">
					<div class="flex items-center justify-between">
						<h4 class="text-sm font-bold text-slate-900 flex items-center gap-2">
							<Sparkles class="w-4 h-4 text-blue-600" />
							<span>1. Accredited USDC Deposit &amp; Claim Mint</span>
						</h4>
						<button
							type="button"
							onclick={resetSandbox}
							class="text-[11px] text-slate-500 hover:text-slate-800 inline-flex items-center gap-1 cursor-pointer"
						>
							<RefreshCw class="w-3 h-3" />
							<span>Reset</span>
						</button>
					</div>

					<p class="text-xs text-slate-600 leading-relaxed">
						Accredited lenders deposit USDC into <code class="px-1 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[11px]">CapitalReserve</code> and receive 1:1 non-dilutive <code class="px-1 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[11px]">crUSDC</code> claim tokens. Interest streams per second from the separate <code class="px-1 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[11px]">AllocatedInterestPool</code>.
					</p>

					<!-- Preset Amounts -->
					<div class="grid grid-cols-4 gap-2">
						{#each [50_000, 100_000, 250_000, 500_000] as preset}
							<button
								type="button"
								onclick={() => (depositPreset = preset)}
								class="py-1.5 px-2 rounded-lg text-xs font-mono font-semibold border transition-all cursor-pointer {depositPreset === preset
									? 'bg-blue-50 border-blue-500 text-blue-700'
									: 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'}"
							>
								${preset / 1000}k
							</button>
						{/each}
					</div>

					<div class="flex flex-wrap items-center gap-2.5">
						<button
							type="button"
							onclick={() => handleSandboxDeposit(depositPreset)}
							class="flex-1 min-w-[180px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs transition-all cursor-pointer inline-flex items-center justify-center gap-2"
						>
							<Coins class="w-4 h-4" />
							<span>Simulate {formatUsdc(depositPreset)} USDC Deposit</span>
						</button>

						<button
							type="button"
							onclick={handleFastForward30Days}
							class="py-2.5 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5"
							title="Advance simulated block timestamp by 30 days"
						>
							<FastForward class="w-3.5 h-3.5 text-blue-600" />
							<span>+30 Days</span>
						</button>
					</div>

					<!-- Live Interest Readout Box -->
					<div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
						<div class="space-y-0.5">
							<span class="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5">
								<Clock class="w-3.5 h-3.5 text-emerald-600" />
								<span>Live Per-Second Accrual (7.50% APR)</span>
							</span>
							<div class="font-mono text-base font-bold text-emerald-700">
								{formatUsdc(liveAccruedInterest, 6)} <span class="text-[11px] font-normal text-slate-500">USDC</span>
							</div>
							{#if claimedInterestUsdc > 0}
								<span class="text-[10px] text-slate-500 font-mono block">
									Total claimed: {formatUsdc(claimedInterestUsdc, 2)}
								</span>
							{/if}
						</div>

						<button
							type="button"
							disabled={liveAccruedInterest <= 0}
							onclick={handleClaimInterest}
							class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold transition-colors cursor-pointer disabled:cursor-not-allowed"
						>
							Claim Yield
						</button>
					</div>
				</div>

				<!-- Right: Replacement-Gated Redemption Queue -->
				<div class="lg:col-span-6 p-5 rounded-xl bg-white border border-slate-200 space-y-4">
					<div class="flex items-center justify-between">
						<h4 class="text-sm font-bold text-slate-900 flex items-center gap-2">
							<Lock class="w-4 h-4 text-amber-600" />
							<span>2. Replacement-Gated Redemption Queue</span>
						</h4>
						<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
							{queuedCount} Queued ({formatUsdc(totalQueuedUsdc)})
						</span>
					</div>

					<p class="text-xs text-slate-600 leading-relaxed">
						Redemptions cannot drop the reserve below the <strong class="text-slate-800">{formatUsdc(STATUTORY_FLOOR_USDC)}</strong> statutory floor. Any portion behind the floor enters a FIFO queue until a replacement lender deposits USDC.
					</p>

					<!-- Request Redemption Control -->
					<div class="flex items-center gap-2">
						<div class="flex-1">
							<label for="redeem-input" class="sr-only">Redemption Amount (crUSDC)</label>
							<input
								id="redeem-input"
								type="number"
								min="1000"
								step="5000"
								bind:value={redeemAmountInput}
								class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
							/>
						</div>
						<button
							type="button"
							disabled={userClaimTokens <= 0}
							onclick={handleRequestRedemption}
							class="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
						>
							Request Redemption
						</button>
					</div>

					<!-- Queue List -->
					<div class="space-y-2 max-h-40 overflow-y-auto pr-1">
						{#each redemptionQueue as entry (entry.id)}
							<div class="p-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 {entry.status === 'Filled'
								? 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
								: 'bg-slate-50 border-slate-200 text-slate-800'}">
								<div class="min-w-0">
									<div class="font-semibold truncate">{entry.lenderLabel}</div>
									<div class="text-[11px] font-mono text-slate-500">
										Principal: {formatUsdc(entry.requestedUsdc)} &bull; Accrued: {formatUsdc(entry.accruedInterestUsdc, 2)}
									</div>
								</div>
								<span class="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 {entry.status === 'Filled'
									? 'bg-emerald-100 text-emerald-800'
									: 'bg-amber-100 text-amber-800'}">
									{entry.status}
								</span>
							</div>
						{/each}
					</div>

					<button
						type="button"
						onclick={() => handleReplacementInvestorStepIn(150_000)}
						class="w-full py-2 px-3.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
					>
						<Users class="w-4 h-4 text-emerald-600" />
						<span>Simulate Replacement Investor Deposit ($150k USDC)</span>
						<ArrowRight class="w-3.5 h-3.5" />
					</button>
				</div>
			</div>

			<!-- Regulator Seizure Key Guardrail Strip -->
			<div class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
				<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
					<div class="flex items-start gap-3">
						<div class="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
							<KeyRound class="w-4 h-4 text-blue-600" />
						</div>
						<div class="space-y-0.5">
							<div class="flex flex-wrap items-center gap-2">
								<span class="text-xs font-bold text-slate-900">Immutable Regulator Seizure Key</span>
								<span class="text-[10px] font-mono px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
									{REGULATOR_ADDRESS_PREVIEW}
								</span>
							</div>
							<p class="text-[11px] text-slate-600 leading-relaxed">
								Single-purpose statutory protection: the domicile regulator can freeze or draw reserves strictly into the licensed statutory claims escrow. Cannot redirect funds to arbitrary addresses or mint unbacked tokens.
							</p>
						</div>
					</div>

					<button
						type="button"
						onclick={() => (regulatorInspected = !regulatorInspected)}
						class="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-semibold text-slate-700 transition-colors cursor-pointer shrink-0 self-start sm:self-center"
					>
						{regulatorInspected ? 'Hide Guardrail' : 'Inspect Guardrail'}
					</button>
				</div>

				{#if regulatorInspected}
					<div class="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11px]">
						<div class="p-3 rounded-lg bg-white border border-slate-200 space-y-1">
							<span class="font-bold text-slate-900 block">1. Immutable Destination</span>
							<span class="text-slate-600 block">Seized USDC routes solely to the domicile's court-approved statutory escrow.</span>
						</div>
						<div class="p-3 rounded-lg bg-white border border-slate-200 space-y-1">
							<span class="font-bold text-slate-900 block">2. Zero Admin Override</span>
							<span class="text-slate-600 block">CaptiveStack and captive managers have zero key authority to sweep principal.</span>
						</div>
						<div class="p-3 rounded-lg bg-white border border-slate-200 flex flex-col justify-between gap-2">
							<span class="font-bold text-slate-900 block">3. Statutory Freeze Test</span>
							<button
								type="button"
								onclick={() => (seizureDryRunActive = !seizureDryRunActive)}
								class="px-2.5 py-1 rounded text-[11px] font-bold border transition-colors cursor-pointer {seizureDryRunActive
									? 'bg-rose-50 border-rose-300 text-rose-800'
									: 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'}"
							>
								{seizureDryRunActive ? 'Statutory Freeze Active (Click to Clear)' : 'Simulate Statutory Freeze'}
							</button>
						</div>
					</div>
				{/if}
			</div>

			{#if !compact}
				<p class="text-[11px] text-slate-500 leading-relaxed">
					Sandbox simulation models the on-chain invariants of <code class="font-mono">CapitalReserve.sol</code>. Illustrative estimates, not an actuarial opinion, securities offering, or guarantee of yield.
				</p>
			{/if}
		</div>
	{:else}
		<!-- MODE B: LIVE METAMASK TESTNET MODE (viem) -->
		<div class="p-5 sm:p-6 space-y-5">
			{#if !isContractConfigured}
				<div class="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-3">
					<AlertTriangle class="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
					<div class="space-y-1">
						<strong class="font-bold block">Testnet Contract Env Vars Not Configured (Preview Mode)</strong>
						<p class="text-amber-800 leading-relaxed">
							Set <code class="font-mono px-1 py-0.5 rounded bg-amber-100">PUBLIC_RESERVE_CONTRACT_ADDRESS</code> and <code class="font-mono px-1 py-0.5 rounded bg-amber-100">PUBLIC_RESERVE_CHAIN_ID</code> in your environment to bind live RPC reads and writes. You can still connect MetaMask below to inspect your testnet wallet and network.
						</p>
					</div>
				</div>
			{/if}

			{#if walletError}
				<div class="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5">
					<AlertTriangle class="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
					<span>{walletError}</span>
				</div>
			{/if}

			{#if txStatusMessage}
				<div class="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2.5">
					<CheckCircle2 class="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
					<span class="font-mono">{txStatusMessage}</span>
				</div>
			{/if}

			<div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
				<!-- Wallet & Faucet Card -->
				<div class="lg:col-span-6 p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
					<div class="flex items-center justify-between">
						<h4 class="text-sm font-bold text-slate-900 flex items-center gap-2">
							<Wallet class="w-4 h-4 text-blue-600" />
							<span>MetaMask / EVM Testnet Connector</span>
						</h4>
						<span class="text-[11px] font-mono px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
							{targetChain.name} ({targetChain.id})
						</span>
					</div>

					{#if !walletAddress}
						<p class="text-xs text-slate-600 leading-relaxed">
							Connect an EVM browser wallet (MetaMask, Rabby, or Coinbase Wallet) via <code class="font-mono text-[11px]">viem</code> to interact with the <code class="font-mono text-[11px]">CapitalReserve</code> contract on {targetChain.name}.
						</p>
						<button
							type="button"
							disabled={isConnecting}
							onclick={connectWallet}
							class="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs transition-all cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-50"
						>
							<Wallet class="w-4 h-4" />
							<span>{isConnecting ? 'Connecting Wallet...' : 'Connect MetaMask'}</span>
						</button>
					{:else}
						<div class="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2 text-xs">
							<div class="flex items-center justify-between">
								<span class="text-slate-500">Connected Account</span>
								<span class="font-mono font-bold text-slate-900">
									{walletAddress.slice(0, 6)}…{walletAddress.slice(-4)}
								</span>
							</div>
							<div class="flex items-center justify-between">
								<span class="text-slate-500">Wallet Chain ID</span>
								<span class="font-mono font-semibold {walletChainId === targetChain.id ? 'text-emerald-700' : 'text-amber-700'}">
									{walletChainId ?? 'Unknown'}
								</span>
							</div>
							{#if walletChainId !== targetChain.id}
								<button
									type="button"
									onclick={switchToTargetChain}
									class="w-full mt-1 py-1.5 px-3 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-semibold cursor-pointer"
								>
									Switch to {targetChain.name}
								</button>
							{/if}
						</div>

						{#if isContractConfigured}
							<div class="flex items-center gap-2">
								<input
									type="text"
									bind:value={testnetDepositUsdc}
									aria-label="Testnet USDC Deposit Amount"
									class="flex-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900"
									placeholder="1000"
								/>
								<button
									type="button"
									disabled={isTxPending}
									onclick={executeTestnetDeposit}
									class="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
								>
									{isTxPending ? 'Signing…' : 'Deposit USDC'}
								</button>
							</div>
						{/if}
					{/if}

					<!-- Faucet & Explorer Badges -->
					<div class="pt-3 border-t border-slate-200 flex flex-wrap items-center gap-2.5">
						<a
							href="https://faucet.circle.com/"
							target="_blank"
							rel="noopener noreferrer"
							class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 text-xs font-semibold transition-colors"
						>
							<Coins class="w-3.5 h-3.5" />
							<span>Circle Testnet USDC Faucet</span>
							<ExternalLink class="w-3 h-3" />
						</a>
						<a
							href={explorerUrl}
							target="_blank"
							rel="noopener noreferrer"
							class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold transition-colors"
						>
							<Scale class="w-3.5 h-3.5 text-emerald-600" />
							<span>Verified Contract Explorer</span>
							<ExternalLink class="w-3 h-3" />
						</a>
					</div>
				</div>

				<!-- On-Chain State / ABI Inspector -->
				<div class="lg:col-span-6 p-5 rounded-xl bg-white border border-slate-200 space-y-3">
					<div class="flex items-center justify-between">
						<h4 class="text-sm font-bold text-slate-900">Contract State &amp; ABI Surface</h4>
						{#if isContractConfigured}
							<button
								type="button"
								onclick={refreshOnChainState}
								class="text-xs text-blue-600 hover:text-blue-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
							>
								<RefreshCw class="w-3 h-3" />
								<span>Refresh</span>
							</button>
						{/if}
					</div>

					<div class="grid grid-cols-2 gap-2.5 text-xs font-mono">
						<div class="p-3 rounded-lg bg-slate-50 border border-slate-200">
							<span class="text-[10px] text-slate-500 font-sans block">totalReserveUsdc()</span>
							<span class="font-bold text-slate-900">{onChainReserveUsdc ? `${onChainReserveUsdc} USDC` : '1,050,000 (Preview)'}</span>
						</div>
						<div class="p-3 rounded-lg bg-slate-50 border border-slate-200">
							<span class="text-[10px] text-slate-500 font-sans block">statutoryFloorUsdc()</span>
							<span class="font-bold text-slate-900">{onChainFloorUsdc ? `${onChainFloorUsdc} USDC` : '1,000,000 (Preview)'}</span>
						</div>
						<div class="p-3 rounded-lg bg-slate-50 border border-slate-200">
							<span class="text-[10px] text-slate-500 font-sans block">allocatedInterestPool()</span>
							<span class="font-bold text-blue-600">{onChainInterestPoolUsdc ? `${onChainInterestPoolUsdc} USDC` : '112,500 (Preview)'}</span>
						</div>
						<div class="p-3 rounded-lg bg-slate-50 border border-slate-200">
							<span class="text-[10px] text-slate-500 font-sans block">balanceOf(wallet)</span>
							<span class="font-bold text-emerald-700">{onChainUserBalance ? `${onChainUserBalance} crUSDC` : 'Connect wallet'}</span>
						</div>
					</div>

					<div class="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-600 space-y-1">
						<div class="font-sans font-semibold text-slate-800">regulator()</div>
						<div class="truncate">{onChainRegulator || REGULATOR_ADDRESS_PREVIEW}</div>
					</div>
				</div>
			</div>
		</div>
	{/if}
</div>
