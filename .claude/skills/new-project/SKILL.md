---
name: new-project
description: Start a new website or iPhone app from Max's templates, with a private repo, a project in Orca and a Claude chat open in it.
argument-hint: "[a few words about the idea]"
disable-model-invocation: true
allowed-tools: Bash(~/scripts/orca/new-project *)
---

Start a new project with the script `~/scripts/orca/new-project`. The user's idea, in their words:

<idea>
$ARGUMENTS
</idea>

1. Work out what the script needs, and ask only for what is missing, in one message:
   - **Website or iPhone app.** Ask unless they said which.
   - **Name.** Use theirs if they gave one. Otherwise suggest a short lowercase name with hyphens,
     taken from the idea, and let them confirm or change it.
   - If the idea is empty, don't ask for it: the new chat does.
2. Run it, with the idea exactly as they wrote it, in single quotes (write `'` inside it as `'\''`).
   Leave the idea out if there is none:

   ```sh
   ~/scripts/orca/new-project <website|iphone> <name> '<idea>'
   ```

3. When it succeeds, say in a line that the project's own chat is open in Orca and planning goes on
   there. Don't plan or build here.
4. If it fails, tell them what it printed: what exists already and how to continue. If only the name
   is taken, suggest another. Never delete a repo or a folder to try again.
