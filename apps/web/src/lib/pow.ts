/**
 * Client-side SHA-256 Hashcash PoW solver (~15ms in WebCrypto for 3 hex zeros)
 * preventing automated drain of the BSC Testnet Sandbox EIP-712 relayer
 * without introducing third-party CAPTCHA clearnet leaks.
 */
export async function solveHashcashPow(
  trader: string,
  commitment: string,
  leadingHexZeros = 3
): Promise<string> {
  const prefix = `underbook-pow-v1:${trader.toLowerCase()}:${commitment.toLowerCase()}:`;
  const target = '0'.repeat(leadingHexZeros);
  const enc = new TextEncoder();

  for (let nonce = 0; nonce < 250_000; nonce++) {
    const data = enc.encode(`${prefix}${nonce}`);
    const digest = await crypto.subtle.digest('SHA-256', data);
    const bytes = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < Math.ceil(leadingHexZeros / 2) + 1; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    if (hex.startsWith(target)) {
      return String(nonce);
    }
  }
  throw new Error('Hashcash PoW solver exceeded iteration bound');
}
