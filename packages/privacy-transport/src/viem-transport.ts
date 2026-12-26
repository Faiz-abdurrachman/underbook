import { createPublicClient, fallback, http, type Chain, type PublicClient } from 'viem';
import { bscTestnet, arbitrumSepolia, arbitrum } from 'viem/chains';
import { nymMixFetch } from './mix-client.js';

/**
 * Port-443 HTTPS RPC endpoints verified live through Nym IPR exit gateways.
 * (Avoids non-standard :8545 ports that Nym IPR exit policies may drop.)
 */
export const PORT443_RPCS: Record<number, readonly string[]> = {
  [bscTestnet.id]: [
    'https://bsc-testnet-rpc.publicnode.com',
    'https://bsc-testnet.drpc.org',
  ],
  [arbitrumSepolia.id]: [
    'https://arbitrum-sepolia-rpc.publicnode.com',
  ],
  [arbitrum.id]: [
    'https://arbitrum-one-rpc.publicnode.com',
  ],
};

export function createMixnetPublicClient(
  chain: Chain = bscTestnet,
  rpcUrls?: readonly string[]
): PublicClient {
  const urls = rpcUrls ?? PORT443_RPCS[chain.id] ?? PORT443_RPCS[bscTestnet.id];
  const transports = urls.map((url) =>
    http(url, {
      fetchFn: (input, init) => nymMixFetch(input as RequestInfo | URL, init),
      timeout: 30_000,
      retryCount: 1,
    })
  );

  return createPublicClient({
    chain,
    transport: transports.length > 1 ? fallback(transports) : transports[0],
  });
}
