import {
  type APIApplicationCommandInteraction,
  type APIChatInputApplicationCommandInteraction,
  type APIInteraction,
  type APIInteractionResponse,
  type APIMessageApplicationCommandInteraction,
  ApplicationCommandType,
  InteractionType,
} from 'discord-api-types/v10';
import { choices, pong, reply } from '../discord';
import {
  handleAutocomplete,
  handleChatInput,
  handleMessageCommand,
  handleModalSubmit,
} from './handlers';
import type { Deps } from './types';

const wrongServer = 'hubcord only works in the server it was set up for.';

const isChatInput = (
  interaction: APIApplicationCommandInteraction
): interaction is APIChatInputApplicationCommandInteraction =>
  interaction.data.type === ApplicationCommandType.ChatInput;

const isMessageCommand = (
  interaction: APIApplicationCommandInteraction
): interaction is APIMessageApplicationCommandInteraction =>
  interaction.data.type === ApplicationCommandType.Message;

export const handleInteraction =
  (deps: Deps) =>
  async (interaction: APIInteraction): Promise<APIInteractionResponse> => {
    if (interaction.type === InteractionType.Ping) return pong();

    if (interaction.guild_id !== deps.config.discord.guildId) {
      return interaction.type === InteractionType.ApplicationCommandAutocomplete
        ? choices([])
        : reply(wrongServer);
    }

    switch (interaction.type) {
      case InteractionType.ApplicationCommand:
        if (isChatInput(interaction)) {
          return handleChatInput(deps, interaction);
        }
        if (isMessageCommand(interaction)) {
          return handleMessageCommand(deps, interaction);
        }
        return reply('Unknown command.');
      case InteractionType.ApplicationCommandAutocomplete:
        return handleAutocomplete(deps, interaction);
      case InteractionType.ModalSubmit:
        return handleModalSubmit(deps, interaction);
      default:
        return reply('This interaction is not supported.');
    }
  };
