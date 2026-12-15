import type { Config } from '../config';
import type { DiscordApi } from '../discord';
import type { GitHub } from '../github';
import type { ImageStore } from '../images';

export type Task = () => Promise<void>;

export type Deps = {
  config: Config;
  github: GitHub;
  discord: DiscordApi;
  images: ImageStore;
  later: (task: Task) => void;
};
