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
import { pickMilestone } from '../github';
import { defer } from './defer';
import { copyFiles, saveFiles } from './files';
import {
  chosenMilestone,
  formId,
  issueFormPrefix,
  milestoneChoices,
  parseDeadline,
  readFormId,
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

const formChoices = async (deps: Deps) => {
  const open = await deps.github.openMilestones().catch(() => []);
  return {
    milestones: open.length
      ? milestoneChoices(open, pickMilestone(deps.config.github.milestone, open))
      : [],
    urgencies: urgencyChoices,
    files: deps.images.enabled,
  };
};

const newIssue = async (
  deps: Deps,
  roles: readonly string[] | undefined,
  label?: string,
  due?: string
): Promise<APIInteractionResponse> => {
  if (!canWrite(deps, roles)) return reply(noAccess);
  const deadline = due && parseDeadline(due);
  if (due && !deadline) return reply(badDeadline);
  const noLabels: string[] = [];
  const [labels, form] = await Promise.all([
    label ? deps.github.labels() : noLabels,
    formChoices(deps),
  ]);
  if (label && !labels.includes(label)) {
    return reply(`There is no label called ${label} in this repository.`);
  }
  return issueModal({ customId: formId({ due: deadline, label }), ...form });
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
        stringValue(values, 'type'),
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
    ...(await formChoices(deps)),
  });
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
      labels: [form.label, urgencyLabel(values.urgency?.[0])].filter((label): label is string =>
        Boolean(label)
      ),
      milestone: chosenMilestone(values.milestone?.[0]),
    });
    if (saved.messageId) {
      await deps.images
        .caption(saved.messageId, issueFiles(created.issue))
        .catch((error) => console.warn('Could not caption the files', error));
    }
    return createdIssue(created, Boolean(deps.config.github.project), notes);
  });
};
