import { sepolia, baseSepolia, arbitrumSepolia, type Chain } from 'viem/chains';

export const SUPPORTED_TESTNET_CHAINS: Record<number, Chain> = {
	[sepolia.id]: sepolia,
	[baseSepolia.id]: baseSepolia,
	[arbitrumSepolia.id]: arbitrumSepolia
};

export function getTestnetChain(chainIdRaw?: string | number): Chain {
	const parsed = typeof chainIdRaw === 'string' ? Number.parseInt(chainIdRaw, 10) : chainIdRaw;
	if (parsed && SUPPORTED_TESTNET_CHAINS[parsed]) {
		return SUPPORTED_TESTNET_CHAINS[parsed];
	}
	return sepolia;
}

export function getExplorerAddressUrl(chain: Chain, address: string): string {
	const base = chain.blockExplorers?.default?.url ?? 'https://sepolia.etherscan.io';
	return `${base.replace(/\/$/, '')}/address/${address}`;
}

export const CAPITAL_RESERVE_ABI = [
	{
		type: 'function',
		name: 'deposit',
		stateMutability: 'nonpayable',
		inputs: [{ name: 'amountUsdc', type: 'uint256' }],
		outputs: [{ name: 'claimTokensMinted', type: 'uint256' }]
	},
	{
		type: 'function',
		name: 'requestRedemption',
		stateMutability: 'nonpayable',
		inputs: [{ name: 'claimTokenAmount', type: 'uint256' }],
		outputs: [
			{ name: 'immediateUsdc', type: 'uint256' },
			{ name: 'queuedUsdc', type: 'uint256' }
		]
	},
	{
		type: 'function',
		name: 'claimInterest',
		stateMutability: 'nonpayable',
		inputs: [],
		outputs: [{ name: 'interestPaidUsdc', type: 'uint256' }]
	},
	{
		type: 'function',
		name: 'balanceOf',
		stateMutability: 'view',
		inputs: [{ name: 'account', type: 'address' }],
		outputs: [{ name: '', type: 'uint256' }]
	},
	{
		type: 'function',
		name: 'accruedInterestOf',
		stateMutability: 'view',
		inputs: [{ name: 'account', type: 'address' }],
		outputs: [{ name: '', type: 'uint256' }]
	},
	{
		type: 'function',
		name: 'totalReserveUsdc',
		stateMutability: 'view',
		inputs: [],
		outputs: [{ name: '', type: 'uint256' }]
	},
	{
		type: 'function',
		name: 'statutoryFloorUsdc',
		stateMutability: 'view',
		inputs: [],
		outputs: [{ name: '', type: 'uint256' }]
	},
	{
		type: 'function',
		name: 'allocatedInterestPool',
		stateMutability: 'view',
		inputs: [],
		outputs: [{ name: '', type: 'uint256' }]
	},
	{
		type: 'function',
		name: 'regulator',
		stateMutability: 'view',
		inputs: [],
		outputs: [{ name: '', type: 'address' }]
	}
] as const;
