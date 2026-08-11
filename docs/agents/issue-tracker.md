# Issue tracker: GitHub

Issues and PRDs for this repository live in GitHub Issues at `StevenPartridge/plex-lyrics`. Use the `gh` CLI from this clone so it infers the configured `origin` remote.

## Conventions

- Create: `gh issue create --title "..." --body "..."`
- Read with comments: `gh issue view <number> --comments`
- List: `gh issue list --state open --json number,title,body,labels,comments`
- Comment: `gh issue comment <number> --body "..."`
- Add/remove labels: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- Close: `gh issue close <number> --comment "..."`

When a skill says to publish to the issue tracker, create a GitHub issue. Do not create issues unless the user requests them.
