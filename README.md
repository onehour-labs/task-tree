# task-tree

A panel for the Claude desktop app that shows all your scheduled tasks, local and cloud, as one tree sorted into folders.

![The task tree: folders around a central node, with one card per scheduled task](docs/tree.png)

*Shown with sample tasks.*

## What it does

- Draws every scheduled task on a map, grouped by folder, with a cloud or computer icon to tell where it runs.
- Shows how long ago each task last ran and how long until it runs next, in days, hours and minutes, and flags the ones that missed a run.
- Puts the tasks that wait for you above the tree, with what they ask and a button that opens the right session.
- Opens a task's details in one click: latest runs with a short summary, instructions, and a button to open the task in the app.
- Hides the tasks you do not need to see, such as a distant one, until you ask for them. They keep running.
- Opens a task's page in the Claude app, where you can change its settings, with the gear on its card.
- Lets you create folders and subfolders, pick their colors, and move tasks between them.
- Lets you choose the name shown in the center and the language: English, French, Spanish or German. By default it follows the language of the Claude app.

## Requirements

- macOS.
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

- "Needs your attention" lists the runs of the last seven days that ended on a question, wait for an approval, or failed. "Open the session" takes you there. A question leaves the list once you answer it or archive its session, and a failure once the task runs again.
- Click a folder to see it alone, and to change its color.
- Click a task to see its details, then use "Move to" to put it in a folder.
- Click the gear on a card to open the task's page in the Claude app and change its schedule or instructions.
- To hide a task, move the pointer over its card and click the crossed-out eye, or use "Hide from the tree" in its details. "Also show hidden tasks" brings them back on screen, dimmed: click the eye on a card to put it back for good. A hidden task that waits for you is still listed under "Needs your attention".
- The thin line at the bottom of a card shows how much of the time between its last run and the next one has passed.
- A missed run turns the card red. If you checked and it is fine, click the check mark on the card, or "It is expected, clear the alert" in its details. The alert comes back if the next run is missed too.
- Paused and finished tasks are hidden until you ask for them.

![The details of a task: schedule, latest runs, instructions and folder](docs/details.png)

### Examples

- **Answer a task that is stuck.** Type `/task-tree`: its question is at the top of the panel, and its card is amber in the tree. Click "Open the session" and reply there.
- **Find a task that stopped running.** Type `/task-tree` and look for red cards: they missed a run by more than two hours. Click one to see its last start, then "Open the task" to check it in the app.
- **See what a task did last night.** Click its card: the latest runs are listed with their outcome and a short summary. "View" opens the full session.
- **Sort tasks by project.** Type a name in "New folder", then open a task and pick that folder in "Move to". To create a subfolder, click the parent folder first.

## Your data

The panel sends none of your data to One Hour Labs or to anyone else, and there is no tracking. It never changes, creates or starts a task.

### What it reads on your Mac

It reads these files only while the panel is open:

| File | Why |
| - | - |
| `scheduled-tasks.json` in the Claude app's data folder | The list of your local tasks. |
| Session files (`local_*.json`) in the same folder | The end of each file tells whether a scheduled task started that session, and the beginning tells when. Only the latest five sessions of each task are then read in full, for their date, outcome, short summary, and what they ask you, if anything. |
| `~/.claude/scheduled-tasks/` | The description of each local task. |
| The numbered `.json` files in `~/.claude/sessions/` | Which sessions are running now, or waiting for you. The key files in that folder are never read. |
| The first 128 bytes of the app's `config.json` | The language of the app. The rest of the file is never read. |
| The target of `/etc/localtime` | Your time zone. |
| `~/.claude/task-tree/layout.json` | The folders saved by version 0.3 and earlier, taken over until your first change. The file itself is never changed. |

### What it asks your Claude account

It calls one tool by itself, `RemoteTrigger`, the tool of Claude Code for cloud tasks, and only with the two actions that read:

- `list`, to list your cloud tasks: when the panel opens, every five minutes while it stays open, and when you click "Refresh".
- `get_run_log`, to read the latest runs of a cloud task: when you open its details.

These requests hold a page number or the identifier of a cloud session, and nothing read from your files. This is the only network access, and it goes to your own Claude account.

### What it runs

One program, `/usr/bin/open`, and only when you click "Open the task", the gear on a card, "Open the session" or "View". It gets a single `claude://claude.ai/` link that opens the task or the session in the Claude app. The identifier in the link may hold only letters, digits, dots, hyphens and underscores: anything else is refused. No shell is involved. For a cloud task, that identifier comes from your Claude account, and it is the only thing from the network that reaches the program.

### What it saves

It writes no file of its own. Your folders, colors and settings, the tasks you hid, the missed runs you marked as expected, the language, and the latest known runs of your cloud tasks are kept in the plugin storage of Claude Code, on your Mac, under `~/.claude/plugins/store/`.

Claude Code deletes this storage when no session has used it for [`cleanupPeriodDays`](https://code.claude.com/docs/en/settings-reference#cleanupperioddays) days. The panel uses it each time a session starts, so it stays as long as the plugin is enabled and you use Claude Code.

### What it adds to Claude Code

The `/task-tree` command, and the hook that answers it by opening the panel. The hook sees no other command, and the panel sees neither your prompts nor the tools Claude uses.

## Limits

- It relies on internal files of the Claude app, which may change with an update.
- A cloud task needs your attention only when its latest run could not start: the list of cloud tasks does not say whether a run ended on a question.
- The cloud only gives the latest run of a task. Earlier ones appear as the panel sees them.
- The Spanish and German translations have not been proofread by native speakers.

## Troubleshooting

| What you see | What to do |
| - | - |
| `/task-tree` is unknown | Start a new session. If it is still unknown, run `claude plugin list` in a terminal and check that `task-tree` is there and enabled. |
| "Local tasks could not be read" | The message ends with the reason. If you used version 0.3 or earlier and it mentions JSON, `~/.claude/task-tree/layout.json` may be damaged: rename it. Otherwise, update the panel, then [open an issue](https://github.com/onehour-labs/task-tree/issues). |
| "Claude app data not found on this computer" | Open the Claude desktop app at least once on this Mac, with the same user account. |
| "Cloud tasks could not be read" | Check that you are online and signed in to Claude, then click "Refresh". The last known tasks stay on screen in the meantime. |
| A task is marked as missed | A run is missed when it has not started two hours after its time. Local tasks only run while the Mac is awake and the Claude app is open. For a cloud task, open it in the app to see its status. |
| A local task does not show as running | Click "Refresh": the panel reads your tasks every five minutes. |
| An answered question is still listed | Click "Refresh". If you settled it elsewhere, archive its session in the app. |
| A task is missing | Paused and finished tasks, and those you hid, are not shown: use the buttons at the top of the panel. |
| A folder cannot be removed | Click the folder: "Delete this empty folder" only appears once its tasks and subfolders are gone. |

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
