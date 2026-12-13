export type Verifier = (
  signature: string | undefined,
  timestamp: string | undefined,
  body: string
) => Promise<boolean>;

const maxAgeSeconds = 300;

export const fromHex = (hex: string) =>
  Uint8Array.from(hex.match(/.{1,2}/g) ?? [], (byte) => Number.parseInt(byte, 16));

export const createVerifier = async (
  publicKey: string,
  now: () => number = Date.now
): Promise<Verifier> => {
  const key = await crypto.subtle.importKey('raw', fromHex(publicKey), 'Ed25519', false, [
    'verify',
  ]);

  return async (signature, timestamp, body) => {
    if (!signature || !timestamp) return false;
    if (!/^[0-9a-f]{128}$/i.test(signature) || !/^\d+$/.test(timestamp)) return false;
    if (Math.abs(now() / 1000 - Number(timestamp)) > maxAgeSeconds) return false;
    return crypto.subtle.verify(
      'Ed25519',
      key,
      fromHex(signature),
      new TextEncoder().encode(timestamp + body)
    );
  };
};
