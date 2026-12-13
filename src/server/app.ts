import { openapi } from '@elysiajs/openapi';
import type { APIInteraction } from 'discord-api-types/v10';
import { Elysia, t } from 'elysia';
import { version } from '../../package.json';
import type { Verifier } from '../discord';
import { createDeliveryLog, handleGitHubEvent } from '../events';
import type { WebhookVerifier } from '../github';
import { type Deps, handleInteraction } from '../interactions';

export type Verifiers = {
  discord: Verifier;
  github?: WebhookVerifier;
};

const maxBodyBytes = 2 * 1024 * 1024;
const scalarVersion = '1.88.0';

const securityHeaders = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
};

export const createApp = (deps: Deps, verifiers: Verifiers) => {
  const handle = handleInteraction(deps);
  const handleEvent = handleGitHubEvent(deps);
  const isRepeat = createDeliveryLog();

  return new Elysia({ serve: { maxRequestBodySize: maxBodyBytes } })
    .onRequest(({ set }) => {
      Object.assign(set.headers, securityHeaders);
    })
    .use(
      openapi({
        scalar: { version: scalarVersion },
        documentation: {
          info: {
            title: 'hubcord',
            version,
            description: 'Use GitHub from Discord with slash commands and channel posts.',
          },
        },
      })
    )
    .get('/health', () => ({ status: 'ok' as const }), {
      response: t.Object({ status: t.Literal('ok') }),
      detail: { summary: 'Health check', tags: ['Health'] },
    })
    .post(
      '/interactions',
      async ({ body, headers, status }) => {
        const valid = await verifiers.discord(
          headers['x-signature-ed25519'],
          headers['x-signature-timestamp'],
          body
        );
        if (!valid) return status(401, 'Invalid request signature');
        return handle(JSON.parse(body) as APIInteraction);
      },
      {
        parse: 'text',
        body: t.String(),
        detail: {
          summary: 'Discord interactions',
          description:
            'Discord sends every slash command, autocomplete and form here, signed with Ed25519.',
          tags: ['Discord'],
        },
      }
    )
    .post(
      '/github',
      async ({ body, headers, status }) => {
        if (!verifiers.github) return status(404, 'GitHub webhooks are not set up');
        const valid = await verifiers.github(headers['x-hub-signature-256'], body);
        if (!valid) return status(401, 'Invalid request signature');
        const event = headers['x-github-event'] ?? '';
        if (event === 'ping') return { status: 'pong' };
        if (isRepeat(headers['x-github-delivery'])) return { status: 'duplicate' };
        return { status: handleEvent(event, JSON.parse(body)) };
      },
      {
        parse: 'text',
        body: t.String(),
        detail: {
          summary: 'GitHub webhooks',
          description:
            'GitHub sends issue, release and pull request events here, signed with the webhook secret. Matching events are posted to Discord channels.',
          tags: ['GitHub'],
        },
      }
    );
};
