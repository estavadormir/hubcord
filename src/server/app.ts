import { openapi } from '@elysiajs/openapi';
import type { APIInteraction } from 'discord-api-types/v10';
import { Elysia, t } from 'elysia';
import { version } from '../../package.json';
import type { Verifier } from '../discord';
import { type Deps, handleInteraction } from '../interactions';

export const createApp = (deps: Deps, verify: Verifier) => {
  const handle = handleInteraction(deps);

  return new Elysia()
    .use(
      openapi({
        documentation: {
          info: {
            title: 'hubcord',
            version,
            description: 'Use GitHub from Discord with slash commands.',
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
        const valid = await verify(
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
    );
};
