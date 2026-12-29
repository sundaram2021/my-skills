# my-skills

[![skills.sh](https://skills.sh/b/sundaram2021/my-skills)](https://skills.sh/sundaram2021/my-skills)

Agent skills for fixing bugs, explaining code and tracing requests visually.

## Install

```bash
npx skills add sundaram2021/my-skills
```

Install one skill

```bash
npx skills add sundaram2021/my-skills --skill under-the-hood
npx skills add sundaram2021/my-skills --skill fix-the-issue
npx skills add sundaram2021/my-skills --skill tech-explainer
```

Works with Claude Code, Cursor, Codex, Copilot, Windsurf, Gemini, OpenCode, and other agents supported by the [skills CLI](https://skills.sh/docs/cli).

## Skills

| Skill | Description |
| --- | --- |
| [`under-the-hood`](./under-the-hood/SKILL.md) | Trace a request, see the algorithm behind it and spot reusable code outside a PR diff. |
| [`fix-the-issue`](./fix-the-issue/SKILL.md) | Fix bugs from existing GitHub issues or urgent hotfixes, verify changes, and ensure all tests and builds pass. |
| [`tech-explainer`](./tech-explainer/SKILL.md) | Explain complex technical concepts, codebases, bugs, and architectures in simple, beginner-friendly language, tracing the relevant source files. |

## Usage

Ask your agent to use **under-the-hood** on a repository, module or pull request.

> Trace this PR. What existing helper did I miss, and when is it safe to reuse?

The skill draws one path at a time, with source lines and trade-offs available on demand. Git and Node.js 18+ enable the offline HTML view. No packages or server are required for the renderer. Agents without a checkout can show a compact diagram in chat.

For a one-off explanation without installing a skill, use the CLI.

```bash
npx skills use sundaram2021/my-skills@tech-explainer
```

## License

MIT
