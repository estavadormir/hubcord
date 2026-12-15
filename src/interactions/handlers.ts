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
  issueBody,
  issueCard,
  issueFiles,
  issueList,
  milestoneList,
  releaseList,
  roadmap,
  text,
} from '../format';
import { defer } from './defer';
import { copyFiles, saveFiles } from './files';
import {
  findMilestone,
  formId,
  issueFormPrefix,
  milestoneSuggestions,
  parseDeadline,
  readFormId,
  typeChoices,
  typeLabel,
  urgencyChoices,
  urgencyLabel,
} from './form';
import { modalValues, parseOptions, stateValue, stringValue } from './options';
import type { Deps } from './types';

const noAccess = 'You do not have a role that can open issues.';

const displayName = (member?: APIInteractionGuildMember) =>
  member?.nick ?? member?.user.global_name ?? member?.user.username;

const canWrite = (deps: Deps, roles: readonly string[] = []) => {
  const allowed = deps.config.discord.writeRoleIds;
  return !allowed.length || roles.some((role) => allowed.includes(role));
};

const badDeadline = 'Write the deadline as YYYY-MM-DD, like 2027-01-15.';

const formChoices = (deps: Deps) => ({
  types: typeChoices,
  urgencies: urgencyChoices,
  files: deps.images.enabled,
});

type ChosenMilestone = { milestone?: number | null; problem?: string };

const chosenMilestone = async (deps: Deps, value?: string): Promise<ChosenMilestone> => {
  if (!value) return { milestone: undefined };
  const open = await deps.github.openMilestones().catch(() => []);
  const milestone = findMilestone(open, value);
  return milestone === undefined
    ? { problem: `There is no open milestone called ${value}.` }
    : { milestone };
};

const newIssue = async (
  deps: Deps,
  roles: readonly string[] | undefined,
  milestoneName?: string,
  due?: string
): Promise<APIInteractionResponse> => {
  if (!canWrite(deps, roles)) return reply(noAccess);
  const deadline = due && parseDeadline(due);
  if (due && !deadline) return reply(badDeadline);
  const chosen = await chosenMilestone(deps, milestoneName);
  if (chosen.problem) return reply(chosen.problem);
  return issueModal({
    customId: formId({ due: deadline, milestone: chosen.milestone }),
    ...formChoices(deps),
  });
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
      return newIssue(
        deps,
        interaction.member?.roles,
        stringValue(values, 'milestone'),
        stringValue(values, 'due')
      );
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

export const handleMessageCommand = async (
  deps: Deps,
  interaction: APIMessageApplicationCommandInteraction
): Promise<APIInteractionResponse> => {
  if (!canWrite(deps, interaction.member?.roles)) return reply(noAccess);
  const { target_id: messageId, resolved } = interaction.data;
  const message = resolved.messages[messageId];
  const content = message?.content ?? '';
  const title = content.split('\n')[0]?.trim();
  const copy = deps.images.enabled && message?.attachments?.length ? messageId : undefined;
  return issueModal({
    customId: formId({ messageId: copy }),
    title,
    body: content,
    ...formChoices(deps),
  });
};

export const handleAutocomplete = async (
  deps: Deps,
  interaction: APIApplicationCommandAutocompleteInteraction
): Promise<APIInteractionResponse> => {
  const { focused } = parseOptions(interaction.data.options);
  const search = focused?.value.toLowerCase() ?? '';
  if (focused?.name === 'milestone') {
    const open = await deps.github.openMilestones().catch(() => []);
    return choices(milestoneSuggestions(open, search, Boolean(deps.config.github.milestone)));
  }
  const labels = await deps.github.labels().catch(() => []);
  return choices(
    labels
      .filter((label) => label.toLowerCase().includes(search))
      .slice(0, 25)
      .map((label) => ({ name: label, value: label }))
  );
};

export const handleModalSubmit = (
  deps: Deps,
  interaction: APIModalSubmitInteraction
): APIInteractionResponse => {
  const { custom_id: customId, components, resolved } = interaction.data;
  if (!customId.startsWith(issueFormPrefix)) return reply('Unknown form.');
  if (!canWrite(deps, interaction.member?.roles)) return reply(noAccess);
  const form = readFormId(customId);
  const values = modalValues(components);
  const title = values.title?.[0]?.trim();
  if (!title) return reply('An issue needs a title.');
  const uploads = (values.files ?? []).flatMap((id) => resolved?.attachments?.[id] ?? []);
  const channelId = interaction.channel?.id;
  return defer(deps, interaction.token, async () => {
    const notes: string[] = [];
    const copied =
      form.messageId && channelId ? await copyFiles(deps, channelId, form.messageId, notes) : [];
    const saved = await saveFiles(deps, [...copied, ...uploads], title, notes);
    const created = await deps.github.createIssue({
      title,
      body: issueBody({
        description: values.body?.[0] ?? '',
        deadline: form.due,
        files: saved.files,
        reporter: displayName(interaction.member),
      }),
      labels: [typeLabel(values.type?.[0]), urgencyLabel(values.urgency?.[0])].filter(
        (label): label is string => Boolean(label)
      ),
      milestone: form.milestone,
    });
    if (saved.messageId) {
      await deps.images
        .caption(saved.messageId, issueFiles(created.issue))
        .catch((error) => console.warn('Could not caption the files', error));
    }
    return createdIssue(created, Boolean(deps.config.github.project), notes);
  });
};
