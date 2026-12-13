import { fromHex } from '../encoding';

export type WebhookVerifier = (signature: string | undefined, body: string) => Promise<boolean>;

export const createWebhookVerifier = async (secret: string): Promise<WebhookVerifier> => {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );

  return async (signature, body) => {
    const hex = signature?.match(/^sha256=([0-9a-f]{64})$/i)?.[1];
    if (!hex) return false;
    return crypto.subtle.verify('HMAC', key, fromHex(hex), new TextEncoder().encode(body));
  };
};
