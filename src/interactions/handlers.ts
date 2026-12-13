import type {
  APIApplicationCommandAutocompleteInteraction,
  APIChatInputApplicationCommandInteraction,
  APIInteractionGuildMember,
  APIInteractionResponse,
  APIMessageApplicationCommandInteraction,
  APIModalSubmitInteraction,
} from 'discord-api-types/v10';
import { choices, issueModal, reply } from '../discord';
import {
  createdIssue,
  issueCard,
  issueList,
  milestoneList,
  releaseList,
  roadmap,
  text,
  withReporter,
} from '../format';
import { defer } from './defer';
import { modalValues, parseOptions, stateValue, stringValue } from './options';
import type { Deps } from './types';

export const issueFormPrefix = 'issue:';

const noAccess = 'You do not have a role that can open issues.';

const displayName = (member?: APIInteractionGuildMember) =>
  member?.nick ?? member?.user.global_name ?? member?.user.username;

const canWrite = (deps: Deps, roles: readonly string[] = []) => {
  const allowed = deps.config.discord.writeRoleIds;
  return !allowed.length || roles.some((role) => allowed.includes(role));
};

const newIssue = async (
  deps: Deps,
  roles: readonly string[] | undefined,
  label?: string
): Promise<APIInteractionResponse> => {
  if (!canWrite(deps, roles)) return reply(noAccess);
  if (label && !(await deps.github.labels()).includes(label)) {
    return reply(`There is no label called ${label} in this repository.`);
  }
  return issueModal({ customId: `${issueFormPrefix}${label ?? ''}` });
};

export const handleChatInput = (
  deps: Deps,
  interaction: APIChatInputApplicationCommandInteraction
): APIInteractionResponse | Promise<APIInteractionResponse> => {
  const { subcommand, values } = parseOptions(interaction.data.options);
  const name = [interaction.data.name, subcommand].filter(Boolean).join(' ');
  const state = stateValue(values);
  const label = stringValue(values, 'label');
  const run = (work: Parameters<typeof defer>[2]) => defer(deps, interaction.token, work);

  switch (name) {
    case 'issue new':
      return newIssue(deps, interaction.member?.roles, stringValue(values, 'type'));
    case 'issue list':
      return run(async () => issueList(await deps.github.issues(state, label), state, label));
    case 'issue view':
      return run(async () => issueCard(await deps.github.issue(Number(values.number))));
    case 'milestones':
      return run(async () => milestoneList(await deps.github.milestones(state), state));
    case 'releases':
      return run(async () => releaseList(await deps.github.releases()));
    case 'roadmap':
      return run(async () => {
        const project = await deps.github.project();
        return project ? roadmap(project) : text('No GitHub project is set up.');
      });
    default:
      return reply('Unknown command.');
  }
};

export const handleMessageCommand = (
  deps: Deps,
  interaction: APIMessageApplicationCommandInteraction
): APIInteractionResponse => {
  if (!canWrite(deps, interaction.member?.roles)) return reply(noAccess);
  const message = interaction.data.resolved.messages[interaction.data.target_id];
  const content = message?.content ?? '';
  const title = content.split('\n')[0]?.trim();
  return issueModal({ customId: issueFormPrefix, title, body: content });
};

export const handleAutocomplete = async (
  deps: Deps,
  interaction: APIApplicationCommandAutocompleteInteraction
): Promise<APIInteractionResponse> => {
  const search = parseOptions(interaction.data.options).focused?.toLowerCase() ?? '';
  const labels = await deps.github.labels().catch(() => []);
  return choices(labels.filter((label) => label.toLowerCase().includes(search)).slice(0, 25));
};

export const handleModalSubmit = (
  deps: Deps,
  interaction: APIModalSubmitInteraction
): APIInteractionResponse => {
  const { custom_id: customId, components } = interaction.data;
  if (!customId.startsWith(issueFormPrefix)) return reply('Unknown form.');
  if (!canWrite(deps, interaction.member?.roles)) return reply(noAccess);
  const label = customId.slice(issueFormPrefix.length);
  const values = modalValues(components);
  const title = values.title?.trim();
  if (!title) return reply('An issue needs a title.');
  return defer(deps, interaction.token, async () =>
    createdIssue(
      await deps.github.createIssue({
        title,
        body: withReporter(values.body?.trim() ?? '', displayName(interaction.member)),
        labels: label ? [label] : [],
      }),
      Boolean(deps.config.github.project)
    )
  );
};
