# task-tree

A panel for the Claude desktop app that shows all your scheduled tasks, local and cloud, as one tree sorted into folders.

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

## Your data

- The panel reads the scheduled tasks and sessions that the Claude app keeps on your Mac, and asks your Claude account for the list and run logs of your cloud tasks.
- It sends nothing anywhere else, and never changes your tasks.
- Your folders, colors and settings are saved in `~/.claude/task-tree/layout.json`.

## Limits

- It relies on internal files of the Claude app, which may change with an update.
- The cloud only gives the latest run of a task. Earlier ones appear as the panel sees them.
- The Spanish and German translations have not been proofread by native speakers.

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
