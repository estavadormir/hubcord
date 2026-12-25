import type { Env } from '../../../src/config';
import { start } from '../../../src/server';
import { createKeys, githubSignature, signedHeaders } from '../../helpers';

type Running = { url: string; stop: () => Promise<unknown> };

type Delivery = { secret?: string; id?: string };

const imageStartLimit = 30_000;

export const botStartLimit = 60_000;

const fromSource = async (env: Env): Promise<Running> => {
  const app = await start({ ...env, PORT: '0' });
  return { url: `http://localhost:${app.server?.port}`, stop: () => app.stop() };
};

const freePort = async () => {
  const server = Bun.serve({ port: 0, fetch: () => new Response() });
  const { port } = server;
  await server.stop(true);
  return port;
};

const fromImage = async (image: string, env: Env): Promise<Running> => {
  const port = await freePort();
  const name = `hubcord-${port}`;
  const url = `http://localhost:${port}`;
  const settings = Object.entries({ ...env, PORT: String(port) }).flatMap(([key, value]) => [
    '--env',
    `${key}=${value}`,
  ]);
  const container = Bun.spawn(
    ['docker', 'run', '--rm', '--name', name, '--network', 'host', ...settings, image],
    { stdout: 'inherit', stderr: 'inherit' }
  );
  const stop = () => Bun.$`docker rm --force ${name}`.nothrow().quiet();
  const deadline = Date.now() + imageStartLimit;
  while (container.exitCode === null && Date.now() < deadline) {
    const health = await fetch(`${url}/health`).catch(() => undefined);
    if (health?.ok) return { url, stop };
    await Bun.sleep(100);
  }
  await stop();
  throw new Error(`The image ${image} did not start`);
};

export const startBot = async (env: Env) => {
  const keys = await createKeys();
  const settings = { ...env, DISCORD_PUBLIC_KEY: keys.publicKey };
  const image = process.env.HUBCORD_IMAGE;
  const bot = image ? await fromImage(image, settings) : await fromSource(settings);

  const interact = async (payload: unknown, timestamp?: string) => {
    const body = JSON.stringify(payload);
    return fetch(`${bot.url}/interactions`, {
      method: 'POST',
      body,
      headers: await signedHeaders(keys, body, timestamp),
    });
  };

  const deliver = async (event: string, payload: unknown, { secret, id }: Delivery = {}) => {
    const body = JSON.stringify(payload);
    const signature = await githubSignature(secret ?? env.GITHUB_WEBHOOK_SECRET ?? '', body);
    return fetch(`${bot.url}/github`, {
      method: 'POST',
      body,
      headers: {
        'content-type': 'application/json',
        'x-github-event': event,
        'x-hub-signature-256': signature,
        ...(id ? { 'x-github-delivery': id } : {}),
      },
    });
  };

  return { ...bot, keys, interact, deliver };
};

export type Bot = Awaited<ReturnType<typeof startBot>>;
