import {
  type APIApplicationCommandOptionChoice,
  type APIInteractionResponse,
  type APILabelComponent,
  type APISelectMenuOption,
  ComponentType,
  InteractionResponseType,
  MessageFlags,
  TextInputStyle,
} from 'discord-api-types/v10';

export type Choice = APISelectMenuOption;

export type Suggestion = APIApplicationCommandOptionChoice<string>;

export type ModalDraft = {
  customId: string;
  title?: string;
  body?: string;
  types?: Choice[];
  urgencies?: Choice[];
  files?: boolean;
};

export const maxUploads = 10;

export const pong = (): APIInteractionResponse => ({ type: InteractionResponseType.Pong });

export const reply = (content: string): APIInteractionResponse => ({
  type: InteractionResponseType.ChannelMessageWithSource,
  data: { content, flags: MessageFlags.Ephemeral, allowed_mentions: { parse: [] } },
});

export const deferred = (ephemeral: boolean): APIInteractionResponse => ({
  type: InteractionResponseType.DeferredChannelMessageWithSource,
  data: ephemeral ? { flags: MessageFlags.Ephemeral } : {},
});

export const choices = (items: Suggestion[]): APIInteractionResponse => ({
  type: InteractionResponseType.ApplicationCommandAutocompleteResult,
  data: { choices: items },
});

const textField = (
  label: string,
  customId: string,
  style: TextInputStyle,
  maxLength: number,
  required: boolean,
  value?: string
): APILabelComponent => ({
  type: ComponentType.Label,
  label,
  component: {
    type: ComponentType.TextInput,
    custom_id: customId,
    style,
    max_length: maxLength,
    required,
    ...(value ? { value: value.slice(0, maxLength) } : {}),
  },
});

const selectField = (label: string, customId: string, options: Choice[]): APILabelComponent => ({
  type: ComponentType.Label,
  label,
  component: { type: ComponentType.StringSelect, custom_id: customId, options },
});

const filesField = (): APILabelComponent => ({
  type: ComponentType.Label,
  label: 'Files',
  description: `Screenshots or recordings, up to ${maxUploads} files of 10 MB each`,
  component: {
    type: ComponentType.FileUpload,
    custom_id: 'files',
    min_values: 0,
    max_values: maxUploads,
    required: false,
  },
});

export const issueModal = ({
  customId,
  title,
  body,
  types = [],
  urgencies = [],
  files = false,
}: ModalDraft): APIInteractionResponse => ({
  type: InteractionResponseType.Modal,
  data: {
    custom_id: customId,
    title: 'New issue',
    components: [
      textField('Title', 'title', TextInputStyle.Short, 256, true, title),
      textField('Description', 'body', TextInputStyle.Paragraph, 4000, false, body),
      ...(types.length ? [selectField('Type', 'type', types)] : []),
      ...(urgencies.length ? [selectField('Urgency', 'urgency', urgencies)] : []),
      ...(files ? [filesField()] : []),
    ],
  },
});
