# AWS Agent Toolkit proof

The `aws-amplify` skill (v3) was installed with the AWS Agent Toolkit CLI on Dec 15, 2026 into `~/.kiro/skills`. Kiro used it during the build of First Contact. The earlier First Contact chats in `~/.kiro/sessions` include about 10 prompts, across 5 chats on Dec 15 and 16, that explicitly asked Kiro to use the `aws-amplify` skill. They covered a credential and app-list check, scaffolding the Next.js app on Amplify Gen 3, a Bedrock server route, sign-in and saved runs, production deploy checks, and README architecture fixes. Later chats (Dec 17 to 20) do not mention the skill, so this page does not claim it was used for every step.

Installed skill, read from `~/.kiro/skills/aws-amplify/SKILL.md`:

- Name: `aws-amplify`
- Version: 3

## Skill install

![Terminal output of aws agent-toolkit add-skill installing aws-amplify v3 into the Kiro skills folder](01-amplify-skill-install.png)

*`aws agent-toolkit add-skill --skill-name aws-amplify` installs aws-amplify (v3) to `~/.kiro/skills`, among other agent skill folders.*

## Kiro using the skill

![Kiro chat loading the aws-amplify skill and running credential and Amplify Gen 3 app checks, with the account ID redacted](02-kiro-uses-amplify-skill.png)

*Kiro loads the `aws-amplify` skill and runs its first credential and app-list check at the start of the build.*
