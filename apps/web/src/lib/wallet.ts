import {
  createWalletClient,
  custom,
  getAddress,
  type Address,
  type Hex,
  type TypedDataDomain,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

export type SignerMode = 'sandbox' | 'injected';

export interface ActiveSigner {
  mode: SignerMode;
  address: Address;
  signMessage: (message: string) => Promise<Hex>;
  signTypedData: (params: {
    domain: TypedDataDomain;
    types: Record<string, readonly { name: string; type: string }[]>;
    primaryType: string;
    message: Record<string, unknown>;
  }) => Promise<Hex>;
  sendDirectWrite?: (params: {
    address: Address;
    abi: readonly unknown[];
    functionName: string;
    args: readonly unknown[];
  }) => Promise<Hex>;
}

const SANDBOX_KEY_STORAGE = 'underbook_sandbox_ephemeral_pk_v1';

export function createSandboxSigner(forceFresh = false): ActiveSigner {
  let pk = !forceFresh ? (sessionStorage.getItem(SANDBOX_KEY_STORAGE) as Hex | null) : null;
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) {
    pk = generatePrivateKey();
    sessionStorage.setItem(SANDBOX_KEY_STORAGE, pk);
  }
  const account: PrivateKeyAccount = privateKeyToAccount(pk);

  return {
    mode: 'sandbox',
    address: account.address,
    signMessage: (message) => account.signMessage({ message }),
    signTypedData: (params) =>
      account.signTypedData({
        domain: params.domain,
        types: params.types,
        primaryType: params.primaryType,
        message: params.message,
      }),
  };
}

interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

export async function connectInjectedWallet(): Promise<ActiveSigner> {
  const eth = (window as unknown as { ethereum?: Eip1193Provider }).ethereum;
  if (!eth) {
    throw new Error('No browser wallet detected (MetaMask / Rabby). Use 1-Click Judge Sandbox Mode instead.');
  }
  const accounts = (await eth.request({ method: 'eth_requestAccounts' })) as string[];
  if (!accounts?.length) throw new Error('Wallet connection rejected.');
  const address = getAddress(accounts[0]);

  // Prompt switch to BSC Testnet (0x61 = 97) if needed
  let addedNewChain = false;
  try {
    await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x61' }] });
  } catch (err) {
    const e = err as { code?: number; message?: string; data?: { originalError?: { code?: number } } };
    const code = e?.code ?? e?.data?.originalError?.code;
    const msg = String(e?.message || '');
    if (code === 4902 || msg.includes('4902') || msg.toLowerCase().includes('unrecognized chain')) {
      await eth.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: '0x61',
            chainName: 'BNB Smart Chain Testnet',
            nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 },
            rpcUrls: ['https://bsc-testnet-rpc.publicnode.com'],
            blockExplorerUrls: ['https://testnet.bscscan.com'],
          },
        ],
      });
      addedNewChain = true;
    }
  }

  // MetaMask v13+ (CAIP-25 multichain): adding a brand-new chain (eip155:97) after initial
  // eth_requestAccounts does not bind the account to the new chain scope, causing 4100 on sign/tx.
  // Refreshing the account permission while already on 0x61 binds eip155:97 cleanly.
  if (addedNewChain) {
    try {
      await eth.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] });
      await eth.request({ method: 'eth_requestAccounts' });
    } catch {
      // Ignore if wallet does not support wallet_revokePermissions (e.g. Rabby / older wallets)
    }
  }

  const walletClient = createWalletClient({
    account: address,
    chain: bscTestnet,
    transport: custom(eth),
  });

  const provider = eth;
  async function withMetaMask4100Recovery<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      const e = err as { code?: number; cause?: { code?: number }; message?: string };
      const code = e?.code ?? e?.cause?.code;
      const msg = String(e?.message || '');
      if (code === 4100 || msg.includes('not been authorized')) {
        await provider.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] }).catch(() => {});
        await provider.request({ method: 'eth_requestAccounts' });
        return await fn();
      }
      throw err;
    }
  }

  return {
    mode: 'injected',
    address,
    signMessage: (message) => withMetaMask4100Recovery(() => walletClient.signMessage({ account: address, message })),
    signTypedData: (params) =>
      withMetaMask4100Recovery(() =>
        walletClient.signTypedData({
          account: address,
          domain: params.domain,
          types: params.types,
          primaryType: params.primaryType,
          message: params.message,
        })
      ),
    sendDirectWrite: (params) =>
      withMetaMask4100Recovery(() =>
        walletClient.writeContract({
          account: address,
          chain: bscTestnet,
          address: params.address,
          abi: params.abi as never,
          functionName: params.functionName as never,
          args: params.args as never,
        })
      ),
  };
}
