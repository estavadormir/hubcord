import { describe, expect, test } from 'bun:test';
import { githubSignature } from '../../test/helpers';
import { createWebhookVerifier } from './webhook';

describe('createWebhookVerifier', () => {
  const body = JSON.stringify({ action: 'opened' });

  test('accepts a body signed with the secret', async () => {
    const verify = await createWebhookVerifier('secret');
    expect(await verify(await githubSignature('secret', body), body)).toBe(true);
  });

  test('rejects another secret or a changed body', async () => {
    const verify = await createWebhookVerifier('secret');
    expect(await verify(await githubSignature('other', body), body)).toBe(false);
    expect(await verify(await githubSignature('secret', body), `${body} `)).toBe(false);
  });

  test.each([undefined, 'sha1=abc', `sha256=${'z'.repeat(64)}`])(
    'rejects a missing or malformed signature %#',
    async (signature) => {
      const verify = await createWebhookVerifier('secret');
      expect(await verify(signature, body)).toBe(false);
    }
  );
});
