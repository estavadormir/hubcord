const toHex = (bytes: ArrayBuffer) => Buffer.from(bytes).toString('hex');

export type TestKeys = {
  publicKey: string;
  sign: (timestamp: string, body: string) => Promise<string>;
};

export const createKeys = async (): Promise<TestKeys> => {
  const pair = (await crypto.subtle.generateKey('Ed25519', true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  return {
    publicKey: toHex(await crypto.subtle.exportKey('raw', pair.publicKey)),
    sign: async (timestamp, body) =>
      toHex(
        await crypto.subtle.sign(
          'Ed25519',
          pair.privateKey,
          new TextEncoder().encode(timestamp + body)
        )
      ),
  };
};

export const nowSeconds = () => String(Math.floor(Date.now() / 1000));

export const signedHeaders = async (keys: TestKeys, body: string, timestamp = nowSeconds()) => ({
  'content-type': 'application/json',
  'x-signature-ed25519': await keys.sign(timestamp, body),
  'x-signature-timestamp': timestamp,
});
