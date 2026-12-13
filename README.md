# hubcord

Use GitHub from Discord. Open issues and check milestones, releases and your project board with slash commands.

## Commands

| Command                                   | What it does                                                             |
| ----------------------------------------- | ------------------------------------------------------------------------ |
| `/issue new`                              | Opens a form and creates an issue. Pick a label as the type, like `bug`. |
| `/issue list`                             | Lists open, closed or all issues, optionally by label.                   |
| `/issue view`                             | Shows one issue.                                                         |
| `/milestones`                             | Shows milestones with progress and due dates.                            |
| `/releases`                               | Shows the latest releases.                                               |
| `/roadmap`                                | Shows open items on your GitHub project, grouped by status.              |
| Right-click a message, Apps, Create issue | Turns a message into an issue.                                           |

Replies are only visible to the person who asked, unless you set `PUBLIC_REPLIES=true`.

## Setup

1. Create an app in the [Discord Developer Portal](https://discord.com/developers/applications). Copy the application ID and public key, and reset the bot token to get one.
2. Add the app to your server: `https://discord.com/oauth2/authorize?client_id=YOUR_APPLICATION_ID&scope=applications.commands`
3. Create a GitHub token for your repository:
   - A fine-grained token with Issues read and write, and Contents read.
   - For `/roadmap` with a project on a personal account, use a classic token with the `repo` and `project` scopes. GitHub does not let fine-grained tokens read personal projects.
4. Deploy hubcord with the variables below. It registers the slash commands when it starts.
5. In the Discord Developer Portal, set the Interactions Endpoint URL to `https://your-domain/interactions`.

## Variables

| Name                     | Required | Example               | What it does                                                        |
| ------------------------ | -------- | --------------------- | ------------------------------------------------------------------- |
| `DISCORD_APPLICATION_ID` | yes      | `123456789012345678`  | Your Discord app.                                                   |
| `DISCORD_PUBLIC_KEY`     | yes      | `a1b2...`             | Checks that requests come from Discord.                             |
| `DISCORD_GUILD_ID`       | yes      | `123456789012345678`  | The only server hubcord answers.                                    |
| `DISCORD_BOT_TOKEN`      | no       |                       | Registers the slash commands on start.                              |
| `DISCORD_WRITE_ROLE_IDS` | no       | `111,222`             | Roles allowed to open issues. Everyone in the server can if empty.  |
| `PUBLIC_REPLIES`         | no       | `true`                | Show replies to the whole channel.                                  |
| `GITHUB_TOKEN`           | yes      |                       | Token for the GitHub API.                                           |
| `GITHUB_REPOSITORY`      | yes      | `octocat/hello-world` | The repository to work with.                                        |
| `GITHUB_ASSIGNEES`       | no       | `octocat`             | Assign new issues to these people.                                  |
| `GITHUB_LABELS`          | no       | `from-discord`        | Add these labels to new issues.                                     |
| `GITHUB_MILESTONE`       | no       | `current` or `4`      | Milestone for new issues. `current` picks the open one due soonest. |
| `GITHUB_PROJECT`         | no       | `octocat/6`           | Project for `/roadmap` and new issues, as owner and number.         |
| `PORT`                   | no       | `3000`                | Port to listen on.                                                  |

## Development

```bash
bun install
bun run dev
bun test src
bun run test:e2e
bun run check
```

API docs are served at `/openapi`.

## License

[MIT](LICENSE)
