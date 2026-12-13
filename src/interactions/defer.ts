import { deferred, type ReplyMessage } from '../discord';
import { text } from '../format';
import { isNotFound } from '../github';
import type { Deps } from './types';

const failure = (error: unknown) => {
  console.error('Interaction failed', error);
  return text(
    isNotFound(error) ? 'Not found on GitHub.' : 'Something went wrong while talking to GitHub.'
  );
};

export const defer = (deps: Deps, token: string, work: () => Promise<ReplyMessage>) => {
  deps.later(async () => {
    const message = await work().catch(failure);
    await deps.discord.editReply(token, message);
  });
  return deferred(!deps.config.discord.publicReplies);
};
