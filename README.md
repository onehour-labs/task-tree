# task-tree

A panel for the Claude desktop app that shows all your scheduled tasks, local and cloud, as one tree sorted into folders.

![The task tree: folders around a central node, with one card per scheduled task](docs/tree.png)

*Shown with sample tasks.*

## What it does

- Draws every scheduled task on a map, grouped by folder, with a cloud or computer icon to tell where it runs.
- Shows when each task runs next, and flags the ones that missed a run.
- Opens a task's details in one click: latest runs with a short summary, instructions, and a button to open the task in the app.
- Lets you create folders and subfolders, pick their colors, and move tasks between them.
- Lets you choose the name shown in the center and the language: English, French, Spanish or German. By default it follows the language of the Claude app.

## Requirements

- macOS, with `/usr/bin/python3` (it comes with Apple's Command Line Tools: `xcode-select --install`).
- The Claude desktop app.

## Install

At the prompt of a Claude Code session in a terminal:

```
/plugin install task-tree --marketplace onehour-labs/task-tree
```

Answer `y` to add the marketplace, then choose a scope (the user scope makes the panel available everywhere).

From a shell:

```bash
claude plugin install task-tree --marketplace onehour-labs/task-tree
```

In the desktop app: click + next to the prompt box, then Plugins, Add marketplace with `onehour-labs/task-tree`, then Add plugin.

## Use

Type `/task-tree` to open the panel. It never opens by itself, and reads nothing while it is closed.

- Click a folder to see it alone, and to change its color.
- Click a task to see its details, then use "Move to" to put it in a folder.
- Paused and finished tasks are hidden until you ask for them.

![The details of a task: schedule, latest runs, instructions and folder](docs/details.png)

### Examples

- **Find a task that stopped running.** Type `/task-tree` and look for red cards: they missed a run by more than two hours. Click one to see its last start, then "Open the task" to check it in the app.
- **See what a task did last night.** Click its card: the latest runs are listed with their outcome and a short summary. "View" opens the full session.
- **Sort tasks by project.** Type a name in "New folder", then open a task and pick that folder in "Move to". To create a subfolder, click the parent folder first.

## Your data

- **What it reads:** the scheduled tasks and session files that the Claude app keeps on your Mac, including the short summary of each task's latest runs, and the list and run logs of your cloud tasks, through your Claude account. It also reads the language and time zone of your computer.
- **What it runs:** `/usr/bin/python3` to read those files, `/usr/bin/open` to open a task in the Claude app, `/usr/bin/defaults` to find your language, and the `claude` command to know which sessions are running.
- **What it saves, on your Mac only:** your folders, colors and settings in `~/.claude/task-tree/layout.json`, and the language and latest known runs of your cloud tasks in the plugin storage of Claude Code.
- **What it sends:** nothing, apart from the requests for your cloud tasks to your own Claude account. There is no tracking, and One Hour Labs receives no data.
- It never changes or starts your tasks.

## Limits

- It relies on internal files of the Claude app, which may change with an update.
- The cloud only gives the latest run of a task. Earlier ones appear as the panel sees them.
- The Spanish and German translations have not been proofread by native speakers.

## Troubleshooting

| What you see | What to do |
| - | - |
| `/task-tree` is unknown | Start a new session. If it is still unknown, run `claude plugin list` in a terminal and check that `task-tree` is there and enabled. |
| "Local tasks could not be read" | Run `/usr/bin/python3 --version` in a terminal. If it fails, install Apple's Command Line Tools with `xcode-select --install`. |
| "Claude app data not found on this computer" | Open the Claude desktop app at least once on this Mac, with the same user account. |
| "Cloud tasks could not be read" | Check that you are online and signed in to Claude, then click "Refresh". The last known tasks stay on screen in the meantime. |
| A task is marked as missed | Local tasks only run while the Mac is awake and the Claude app is open. For a cloud task, open it in the app to see its status. |
| A local task never shows as running | The panel needs the `claude` command, in your `PATH` or in `~/.local/bin`. |
| A task is missing | Paused and finished tasks are hidden: use the buttons at the top of the panel. |
| You want to start your folders over | Close the panel, then rename `~/.claude/task-tree/layout.json`. Your tasks are not affected. |

To get the latest version:

```bash
claude plugin marketplace update onehour-labs
```

```bash
claude plugin update task-tree@onehour-labs
```

To remove the panel:

```bash
claude plugin uninstall task-tree@onehour-labs
```

## Contact

Questions, bugs and ideas: [open an issue](https://github.com/onehour-labs/task-tree/issues). Please include your macOS version, the version of `task-tree` and the exact message you see. Issues are public, so hide the names and contents of your tasks in screenshots.

For a security problem, open an issue that only asks for a private contact, without any detail.

Made by [One Hour Labs](https://github.com/onehour-labs).

## Development

```bash
claude --plugin-dir .
```

```bash
claude plugin test .
```

```bash
claude plugin validate .
```

All interface texts live in `hooks/i18n.ts`. To add a language, add a catalog there: type checking reports any missing text.

## License

[MIT](LICENSE)
