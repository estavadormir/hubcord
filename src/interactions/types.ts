import type { Config } from '../config';
import type { DiscordApi } from '../discord';
import type { GitHub } from '../github';

export type Task = () => Promise<void>;

export type Deps = {
  config: Config;
  github: GitHub;
  discord: DiscordApi;
  later: (task: Task) => void;
};
