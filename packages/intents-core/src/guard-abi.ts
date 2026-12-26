import { parseAbi, type Address, type Hex } from 'viem';

export const UNDERBOOK_GUARD_ABI = parseAbi([
  'function COMMITMENT_DOMAIN() view returns (bytes32)',
  'function MIN_SLA_WINDOW() view returns (uint32)',
  'function MAX_SLA_WINDOW() view returns (uint32)',
  'function totalCommitments() view returns (uint256)',
  'function nonces(address owner) view returns (uint256)',
  'function domainSeparatorV4() view returns (bytes32)',
  'function computeRecordId(address trader, bytes32 orderCommitment) pure returns (bytes32)',
  'function computeOrderCommitment(address trader, bytes32 traderSalt, bytes32 orderDigest, bytes32 quoteSigDigest, bytes32 tdxCreationRoot) view returns (bytes32)',
  'function getOrder(address trader, bytes32 orderCommitment) view returns ((address trader, uint64 createdAt, uint32 slaWindowSec, uint64 slaDeadline, uint64 resolvedAt, uint8 status, bytes32 tdxCreationRoot, bytes32 resolutionDigest))',
  'function getOrderByRecordId(bytes32 recordId) view returns ((address trader, uint64 createdAt, uint32 slaWindowSec, uint64 slaDeadline, uint64 resolvedAt, uint8 status, bytes32 tdxCreationRoot, bytes32 resolutionDigest))',
  'function getTraderCommitmentCount(address trader) view returns (uint256)',
  'function getTraderCommitments(address trader, uint256 offset, uint256 limit) view returns (bytes32[])',
  'function verifyPreimage(address trader, bytes32 orderCommitment, bytes32 traderSalt, bytes32 orderDigest, bytes32 quoteSigDigest, bytes32 tdxCreationRoot) view returns (bool matches, (address trader, uint64 createdAt, uint32 slaWindowSec, uint64 slaDeadline, uint64 resolvedAt, uint8 status, bytes32 tdxCreationRoot, bytes32 resolutionDigest) order)',
  'function registerOrderSLA(bytes32 orderCommitment, bytes32 tdxCreationRoot, uint32 slaWindowSec) returns (bytes32 recordId)',
  'function confirmSettlement(bytes32 orderCommitment, bytes32 settlementProofDigest)',
  'function cancelOrderSLA(bytes32 orderCommitment, bytes32 cancelDigest)',
  'function triggerSlaBreach(bytes32 orderCommitment, bytes32 breachEvidenceDigest)',
  'function registerOrderSLAWithSig(address trader, bytes32 orderCommitment, bytes32 tdxCreationRoot, uint32 slaWindowSec, uint256 sigDeadline, bytes signature) returns (bytes32 recordId)',
  'function confirmSettlementWithSig(address trader, bytes32 orderCommitment, bytes32 settlementProofDigest, uint256 sigDeadline, bytes signature)',
  'function cancelOrderSLAWithSig(address trader, bytes32 orderCommitment, bytes32 cancelDigest, uint256 sigDeadline, bytes signature)',
  'function triggerSlaBreachWithSig(address trader, bytes32 orderCommitment, bytes32 breachEvidenceDigest, uint256 sigDeadline, bytes signature)',
]);

export const ORDER_STATUS_LABELS = ['NONE', 'ACTIVE', 'SETTLED', 'BREACHED', 'CANCELLED'] as const;

export function buildGuardEip712Domain(chainId: number, verifyingContract: Address) {
  return {
    name: 'UnderbookGuard',
    version: '1',
    chainId,
    verifyingContract,
  } as const;
}

export const GUARD_EIP712_TYPES = {
  RegisterOrderSLA: [
    { name: 'trader', type: 'address' },
    { name: 'orderCommitment', type: 'bytes32' },
    { name: 'tdxCreationRoot', type: 'bytes32' },
    { name: 'slaWindowSec', type: 'uint32' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
  ],
  ConfirmSettlement: [
    { name: 'trader', type: 'address' },
    { name: 'orderCommitment', type: 'bytes32' },
    { name: 'settlementProofDigest', type: 'bytes32' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
  ],
  CancelOrderSLA: [
    { name: 'trader', type: 'address' },
    { name: 'orderCommitment', type: 'bytes32' },
    { name: 'cancelDigest', type: 'bytes32' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
  ],
  TriggerSlaBreach: [
    { name: 'trader', type: 'address' },
    { name: 'orderCommitment', type: 'bytes32' },
    { name: 'breachEvidenceDigest', type: 'bytes32' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
  ],
} as const;

export interface OnChainOrderSLA {
  trader: Address;
  createdAt: bigint;
  slaWindowSec: number;
  slaDeadline: bigint;
  resolvedAt: bigint;
  status: number;
  tdxCreationRoot: Hex;
  resolutionDigest: Hex;
}
