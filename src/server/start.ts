import { type Env, loadConfig } from '../config';
import { commandsFor, createDiscordApi, createVerifier } from '../discord';
import { createGitHub, createWebhookVerifier } from '../github';
import type { Task } from '../interactions';
import { createApp } from './app';

const later = (task: Task) => {
  task().catch((error) => console.error('Background task failed', error));
};

export const start = async (env: Env = process.env) => {
  const config = loadConfig(env);
  const discord = createDiscordApi(config.discord);
  const github = createGitHub(config.github);
  const verifiers = {
    discord: await createVerifier(config.discord.publicKey),
    github: config.github.webhookSecret
      ? await createWebhookVerifier(config.github.webhookSecret)
      : undefined,
  };
  const app = createApp({ config, discord, github, later }, verifiers).listen(config.port);

  if (config.discord.botToken) {
    await discord
      .registerCommands(commandsFor(config))
      .catch((error) => console.error('Could not register the slash commands', error));
  }

  console.info(`hubcord is listening on port ${app.server?.port}`);
  return app;
};
