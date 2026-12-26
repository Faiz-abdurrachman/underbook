export {
  ROUTED_PRIVACY_HOSTS,
  installLeakGuard,
  getLeakGuardState,
  runControlledBypassTest,
  clearnetIpBaselineFetch,
  type LeakEvent,
  type LeakGuardState,
} from './leak-guard.js';

export {
  VERIFIED_FAST_IPRS,
  ensureNymTunnel,
  nymMixFetch,
  getTunnelTelemetry,
  subscribeTunnelTelemetry,
  redactIpAddress,
  type TunnelStatus,
  type TunnelTelemetry,
} from './mix-client.js';

export {
  PORT443_RPCS,
  createMixnetPublicClient,
} from './viem-transport.js';
