import { beforeAll, describe, expect, test } from 'bun:test';
import { createKeys, nowSeconds, type TestKeys } from '../../test/helpers';
import { fromHex } from '../encoding';
import { createVerifier, type Verifier } from './verify';

describe('createVerifier', () => {
  let keys: TestKeys;
  let verify: Verifier;
  const body = JSON.stringify({ type: 1 });

  beforeAll(async () => {
    keys = await createKeys();
    verify = await createVerifier(keys.publicKey);
  });

  test('accepts a request signed by the key', async () => {
    const timestamp = nowSeconds();
    expect(await verify(await keys.sign(timestamp, body), timestamp, body)).toBe(true);
  });

  test('rejects a changed body', async () => {
    const timestamp = nowSeconds();
    expect(await verify(await keys.sign(timestamp, body), timestamp, '{"type":2}')).toBe(false);
  });

  test('rejects another key', async () => {
    const other = await createKeys();
    const timestamp = nowSeconds();
    expect(await verify(await other.sign(timestamp, body), timestamp, body)).toBe(false);
  });

  test('rejects old timestamps', async () => {
    const timestamp = String(Math.floor(Date.now() / 1000) - 600);
    expect(await verify(await keys.sign(timestamp, body), timestamp, body)).toBe(false);
  });

  test.each([
    [undefined, '1'],
    ['abc', undefined],
    ['zz', '1'],
    ['a'.repeat(128), 'soon'],
  ])('rejects missing or malformed headers %#', async (signature, timestamp) => {
    expect(await verify(signature, timestamp, body)).toBe(false);
  });
});

describe('fromHex', () => {
  test('turns hex into bytes', () => {
    expect([...fromHex('00ff10')]).toEqual([0, 255, 16]);
  });

  test('returns no bytes for an empty string', () => {
    expect(fromHex('').length).toBe(0);
  });
});
