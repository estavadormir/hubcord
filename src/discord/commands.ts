import {
  type APIApplicationCommandStringOption,
  ApplicationCommandOptionType,
  ApplicationCommandType,
  InteractionContextType,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
  type RESTPostAPIContextMenuApplicationCommandsJSONBody,
  type RESTPutAPIApplicationGuildCommandsJSONBody,
} from 'discord-api-types/v10';
import type { Config } from '../config';

export const createIssueFromMessage = 'Create issue';

const stateOption: APIApplicationCommandStringOption = {
  type: ApplicationCommandOptionType.String,
  name: 'state',
  description: 'Open, closed or all',
  choices: [
    { name: 'open', value: 'open' },
    { name: 'closed', value: 'closed' },
    { name: 'all', value: 'all' },
  ],
};

const guildOnly = { contexts: [InteractionContextType.Guild] };

const issueCommand: RESTPostAPIChatInputApplicationCommandsJSONBody = {
  ...guildOnly,
  type: ApplicationCommandType.ChatInput,
  name: 'issue',
  description: 'Open, list and view GitHub issues',
  options: [
    {
      type: ApplicationCommandOptionType.Subcommand,
      name: 'new',
      description: 'Open a new issue',
      options: [
        {
          type: ApplicationCommandOptionType.String,
          name: 'type',
          description: 'A label from the repository, like bug or enhancement',
          autocomplete: true,
        },
        {
          type: ApplicationCommandOptionType.String,
          name: 'due',
          description: 'Deadline as YYYY-MM-DD, like 2027-01-15',
          min_length: 10,
          max_length: 10,
        },
      ],
    },
    {
      type: ApplicationCommandOptionType.Subcommand,
      name: 'list',
      description: 'List issues',
      options: [
        stateOption,
        {
          type: ApplicationCommandOptionType.String,
          name: 'label',
          description: 'Only issues with this label',
          autocomplete: true,
        },
      ],
    },
    {
      type: ApplicationCommandOptionType.Subcommand,
      name: 'view',
      description: 'Show one issue',
      options: [
        {
          type: ApplicationCommandOptionType.Integer,
          name: 'number',
          description: 'Issue number',
          required: true,
          min_value: 1,
        },
      ],
    },
  ],
};

const milestonesCommand: RESTPostAPIChatInputApplicationCommandsJSONBody = {
  ...guildOnly,
  type: ApplicationCommandType.ChatInput,
  name: 'milestones',
  description: 'Show milestones and their progress',
  options: [stateOption],
};

const releasesCommand: RESTPostAPIChatInputApplicationCommandsJSONBody = {
  ...guildOnly,
  type: ApplicationCommandType.ChatInput,
  name: 'releases',
  description: 'Show the latest releases',
};

const roadmapCommand: RESTPostAPIChatInputApplicationCommandsJSONBody = {
  ...guildOnly,
  type: ApplicationCommandType.ChatInput,
  name: 'roadmap',
  description: 'Show open items on the GitHub project board',
};

const messageCommand: RESTPostAPIContextMenuApplicationCommandsJSONBody = {
  ...guildOnly,
  type: ApplicationCommandType.Message,
  name: createIssueFromMessage,
};

export const commandsFor = (config: Config): RESTPutAPIApplicationGuildCommandsJSONBody => [
  issueCommand,
  milestonesCommand,
  releasesCommand,
  ...(config.github.project ? [roadmapCommand] : []),
  messageCommand,
];
