import type { Config } from '../config';
import type { Label } from '../github';

export const channelFor = (config: Config, label: string) =>
  config.discord.labelChannels.find((entry) => entry.label.toLowerCase() === label.toLowerCase())
    ?.channelId;

export const labelChannels = (config: Config, labels: Label[]) => [
  ...new Set(
    labels.map((label) => channelFor(config, label.name)).filter((id): id is string => Boolean(id))
  ),
];
