// Real benchmark runs, converted verbatim. Questions, answers, grader reasons, lessons and scores are
// copied unchanged from the eval output files named in each entry's `source`. Nothing here is written by hand.
// Each entry pairs "no-lesson #N" (Before) with "with-lesson #N" (After) from the same eval file.
// Overlap is the leak check result stored in that file, grouped by hidden question.
import type { SavedRun } from "@/lib/saved-run";

export interface SampleReport {
  slug: string;
  /** Short card title, e.g. "AWS Amplify Gen 3". */
  title: string;
  /** Host of the docs the run tested. */
  domain: string;
  docsUrl: string;
  /** Display name of the model that answered the questions. */
  agentModel: "Claude Haiku 4.5";
  /** Clean score (hidden questions with no overlap), before and after the lesson. */
  score: { before: number; after: number; total: number };
  /** Eval output file and run the report was taken from. */
  source: string;
  run: SavedRun;
}

const AMPLIFY_GEN3_RUN: SavedRun = {
  "id": "amplify-gen3",
  "docs_url": "https://docs.aws.amazon.com/amplify/latest/userguide/deploy-with-ai-agents.html",
  "questions": [
    {
      "id": "q0",
      "type": "setup",
      "question": "What are the prerequisites required before you can start deploying with AI coding agents in AWS Amplify?",
      "keyFacts": [
        "Latest version of AWS CLI v2",
        "Node.js 24 or later",
        "AWS credentials for your AWS account"
      ],
      "half": "hidden"
    },
    {
      "id": "q1",
      "type": "setup",
      "question": "What is the command to install the Amplify skill for your AI coding agent?",
      "keyFacts": [
        "Use aws agent-toolkit add-skill command",
        "Skill name is aws-amplify",
        "Restart your agent after installation"
      ],
      "half": "lesson"
    },
    {
      "id": "q2",
      "type": "everyday",
      "question": "What command does an agent run to deploy your app to the preview environment in Amplify?",
      "keyFacts": [
        "Command is aws amplifygen3 deploy",
        "Deploys to preview environment",
        "Returns a preview URL from the Visit line"
      ],
      "half": "hidden"
    },
    {
      "id": "q3",
      "type": "everyday",
      "question": "How do you set an environment variable in Amplify CLI?",
      "keyFacts": [
        "Use aws amplifygen3 var set command",
        "Syntax is aws amplifygen3 var set KEY value",
        "Environment variables should not be stored in amplify.jsonc"
      ],
      "half": "lesson"
    },
    {
      "id": "q4",
      "type": "config",
      "question": "What should be committed to your repository when using Amplify, and what should not be committed?",
      "keyFacts": [
        "Commit amplify.jsonc file",
        "Commit migrations/ folder if app has a backend",
        "Do not commit .amplify/ folder, .secrets/ folder, or amplify.local.json"
      ],
      "half": "lesson"
    },
    {
      "id": "q5",
      "type": "config",
      "question": "How can you configure Amplify to use Finch instead of Docker for running the backend locally?",
      "keyFacts": [
        "Set AWS_AMPLIFY_CONTAINER_RUNTIME environment variable to finch",
        "Or add containerRuntime: finch to amplify.local.json",
        "Start Finch before running the backend"
      ],
      "half": "hidden"
    },
    {
      "id": "q6",
      "type": "errors",
      "question": "What should you do if the aws sts get-caller-identity command fails when checking your AWS credentials?",
      "keyFacts": [
        "Your credentials are missing or expired",
        "Run aws login or aws sso login for IAM Identity Center",
        "Check credentials again after signing in"
      ],
      "half": "hidden"
    },
    {
      "id": "q7",
      "type": "errors",
      "question": "What happens to your app's backend if you delete a backend branch, and what restriction applies?",
      "keyFacts": [
        "Deletes the branch's database and data",
        "Command refuses to delete the production branch",
        "Command refuses the branch used by live deployment unless --allow-deployed-branch is added"
      ],
      "half": "lesson"
    },
    {
      "id": "q8",
      "type": "limits",
      "question": "What are the constraints on deleting backend branches in Amplify?",
      "keyFacts": [
        "Cannot delete the production branch",
        "Cannot delete the branch used by live deployment without --allow-deployed-branch flag",
        "Deleting a branch also deletes its database and data"
      ],
      "half": "hidden"
    },
    {
      "id": "q9",
      "type": "limits",
      "question": "What is the scope of deletion when you delete an app in Amplify?",
      "keyFacts": [
        "Deletes all environments of the app",
        "Deletes the backend including every branch's database and users",
        "This action is permanent and cannot be undone"
      ],
      "half": "lesson"
    },
    {
      "id": "q10",
      "type": "trap",
      "question": "What happens if you delete the backend from your app, and what data is affected?",
      "keyFacts": [
        "Deletes the backend with every branch in every environment including production",
        "Deletes each branch's database, automated backups, and users",
        "Remove backend block from amplify.jsonc and run aws amplifygen3 deploy --allow-destroy"
      ],
      "half": "lesson"
    },
    {
      "id": "q11",
      "type": "trap",
      "question": "What is a non-obvious consequence of revoking a publishable key if your live deployment uses it?",
      "keyFacts": [
        "Your app's backend requests will fail until the next successful deployment",
        "Must pass --allow-deployed-key flag to revoke a key used by live deployment",
        "The key is turned off for good once revoked"
      ],
      "half": "hidden"
    }
  ],
  "before_results": {
    "q0": {
      "answer": "Based on the AWS Amplify documentation, here are the **prerequisites required before you can start deploying with AI coding agents in AWS Amplify**:\n\n## Prerequisites\n\n1. **The latest version of the AWS Command Line Interface (AWS CLI) v2** - This includes the `aws amplifygen3` subcommand needed for creating, deploying, and managing Amplify apps.\n\n2. **AWS credentials for your AWS account** - You need valid credentials to authenticate with AWS. You can sign in using:\n   - `aws login` for standard AWS credentials\n   - `aws sso login` if you use IAM Identity Center\n\n3. **Node.js 24 or later** - AWS recommends using the latest long-term support release.\n\n4. **Appropriate permissions for Amplify** - Your AWS account needs the necessary permissions to use Amplify services.\n\n5. **Docker or Finch** (optional but recommended) - If your app needs a backend with a database or authentication, the CLI uses Docker by default to run the backend locally. Alternatively, you can use Finch by setting the `AWS_AMPLIFY_CONTAINER_RUNTIME` environment variable to `finch`.\n\nAdditionally, the documentation notes that for manual setup steps and permission configuration, you should refer to the \"Tutorial: Deploy a website\" guide.",
      "pass": true,
      "reason": "The answer addresses all three key facts: latest AWS CLI v2, Node.js 24 or later, and AWS credentials for your AWS account."
    },
    "q2": {
      "answer": "Based on the documentation I've reviewed, I can see information about preview environments in Amplify Hosting, but the pages don't explicitly mention a specific command that an agent runs to deploy to the preview environment. \n\nThe documentation describes that:\n- **Web previews for pull requests** are automatically deployed when a PR is opened - each PR gets a unique preview URL\n- **Feature branch deployments** allow you to deploy different branches to different environments\n- Deployments happen automatically through Git-based continuous deployment workflows\n\nHowever, the documentation pages I accessed don't contain information about a specific command that an agent runs to deploy to a preview environment. The deployment process appears to be automatic based on Git commits and pull requests rather than a manual command-based deployment.\n\nIf you're looking for information about a specific CLI command or agent command for preview deployments, that information may be in the Amplify CLI documentation or a different section of the docs that I wasn't able to access with my available page fetches.",
      "pass": false,
      "reason": "The candidate answer fails to provide any of the three required key facts: it does not mention the command \"aws amplifygen3 deploy,\" does not confirm deployment to preview environment, and does not mention the preview URL returned from the Visit line."
    },
    "q5": {
      "answer": "I apologize, but I'm unable to find specific documentation on the AWS Amplify docs site about configuring Finch instead of Docker for local backend development. The pages I attempted to access either redirected or didn't contain the relevant information.\n\nBased on my search attempts, the AWS documentation pages for local development and backend configuration either don't exist at the URLs I tried or are structured differently than expected. \n\nTo get accurate information about this configuration, I'd recommend:\n1. Checking the [Amplify CLI documentation](https://docs.amplify.aws/) directly\n2. Looking at the Amplify GitHub repository for configuration examples\n3. Checking the Amplify CLI's help documentation by running `amplify help` or `amplify sandbox --help`\n\nIf you have access to the Amplify CLI, there may be environment variables or configuration files (like `.amplifyrc` or similar) that allow you to specify Finch as the container runtime instead of Docker.",
      "pass": false,
      "reason": "The candidate answer fails to state any of the three required key facts: it does not mention the AWS_AMPLIFY_CONTAINER_RUNTIME environment variable, amplify.local.json configuration, or the need to start Finch beforehand."
    },
    "q6": {
      "answer": "Based on the AWS CLI documentation I've reviewed, here's what you should do if the `aws sts get-caller-identity` command fails when checking your AWS credentials:\n\n## Steps to Troubleshoot Failed `aws sts get-caller-identity` Command\n\n1. **Verify Your Credentials Are Configured**: Check that you have properly configured your AWS credentials. The AWS CLI looks for credentials in the following order of precedence:\n   - Command line options\n   - Environment variables\n   - IAM Identity Center configuration\n   - Credentials file (`~/.aws/credentials` on Linux/macOS or `C:\\Users\\USERNAME\\.aws\\credentials` on Windows)\n   - Configuration file (`~/.aws/config`)\n   - Container credentials (for ECS)\n   - EC2 instance profile credentials\n\n2. **Check Your System Date and Time**: Ensure your computer's date and time are set correctly. AWS requires cryptographically signed requests with a date/time stamp. If your system time is too far off from AWS's recognized time, the request will be rejected.\n\n3. **Configure Your Credentials**: If you haven't configured credentials yet, use one of these recommended methods:\n   - **AWS Management Console credentials** (recommended) - Use short-term credentials by logging in with your console credentials\n   - **IAM Identity Center** - Use short-term credentials for workforce users\n   - **IAM user short-term credentials** - More secure than long-term credentials\n   - **EC2 instance metadata** - If running on an EC2 instance\n   - **Assume an IAM role** - For temporary access to AWS services\n\n4. **Verify Credentials File Format**: Make sure your credentials are properly stored in the credentials file with the correct format and that the file is readable.\n\n5. **Check for Expired Credentials**: If using temporary credentials, ensure they haven't expired.\n\nThe documentation emphasizes that proper credential configuration is essential for the AWS CLI to authenticate with AWS services successfully.",
      "pass": false,
      "reason": "The answer fails to address key fact #2: it does not mention running \"aws login\" or \"aws sso login\" for IAM Identity Center as a specific troubleshooting step when the command fails."
    },
    "q8": {
      "answer": "Based on the documentation I've reviewed, I was unable to find specific information about constraints on deleting backend branches in Amplify. The pages I accessed covered feature branch deployments and team workflows, but did not contain details about deletion constraints.\n\nTo get a complete answer to your question, you may want to:\n1. Check the Amplify Gen 2 backend documentation at https://docs.aws.amazon.com/amplify/latest/userguide/\n2. Review the team workflows pages for Gen 1 or Gen 2 apps\n3. Consult the Amplify API Reference documentation for backend-specific operations\n\nIf you have access to the Amplify console or CLI, the error messages when attempting to delete a backend branch might also provide information about any constraints that apply.",
      "pass": false,
      "reason": "The candidate answer fails to state any of the three required key facts about deletion constraints (production branch protection, deployed branch protection, and data deletion consequences)."
    },
    "q11": {
      "answer": "I've searched through the AWS Amplify documentation, but I was unable to find specific information about the consequences of revoking a publishable key in a live deployment. The documentation pages I accessed covered general Amplify Hosting features, getting started guides, and deployment information, but did not contain details about publishable keys or the specific consequences of revoking them.\n\nTo get an accurate answer to your question about non-obvious consequences of revoking a publishable key in a live deployment, you may need to:\n\n1. Check the AWS Amplify API Reference documentation directly\n2. Consult AWS support documentation or knowledge base articles\n3. Review the specific service documentation for the API or service that uses the publishable key (as this might be related to a specific AWS service integrated with Amplify, such as AWS AppSync or another API service)\n\nIf you have access to specific documentation or know which AWS service's publishable key you're asking about, I'd be happy to search for more targeted information.",
      "pass": false,
      "reason": "The candidate answer does not address any of the three required key facts: it fails to mention that backend requests will fail until redeployment, does not reference the --allow-deployed-key flag requirement, and does not state that revoked keys are permanently disabled."
    },
    "__report": {
      "agentModel": "haiku-4-5"
    }
  },
  "after_results": {
    "q0": {
      "answer": "Perfect! I found the information. Based on the AWS Amplify documentation, here are the prerequisites required before you can start deploying with AI coding agents in AWS Amplify:\n\n## Prerequisites for Deploying with AI Coding Agents in AWS Amplify\n\nAccording to the documentation, your account needs the following prerequisites and permissions:\n\n1. **AWS Credentials** - Your agent uses your AWS credentials to deploy\n2. **AWS CLI** - The Amplify CLI is required for the agent to execute commands\n3. **Agent Toolkit** - You need to install the AWS Amplify skill: `aws agent-toolkit add-skill --skill-name aws-amplify`\n\nThe documentation states: *\"Your agent uses your AWS credentials and the Amplify CLI, so your account still needs the prerequisites and permissions.\"*\n\nOnce you have these prerequisites in place, you can give your AI coding agent a prompt like:\n\n> \"Set up Amplify for me by following these instructions: https://docs.aws.amazon.com/amplify/latest/userguide/deploy-with-ai-agents.md Then deploy my app and share the preview URL.\"\n\nThe agent will then follow the setup steps and deploy your app to a preview URL automatically.",
      "pass": false,
      "reason": "The answer mentions AWS credentials and AWS CLI but fails to specify the required versions (AWS CLI v2 and Node.js 24 or later), which are key facts that must be stated."
    },
    "q2": {
      "answer": "Based on the documentation and the notes from your teammate, the command to deploy your app to the preview environment in Amplify is:\n\n```\naws amplifygen3 deploy\n```\n\nThis command deploys to the preview environment by default. If you want to deploy to production instead, you would use:\n\n```\naws amplifygen3 deploy --env production\n```",
      "pass": false,
      "reason": "The answer states the correct command and that it deploys to preview environment, but fails to mention that it returns a preview URL from the Visit line."
    },
    "q5": {
      "answer": "Perfect! I found the complete information about configuring Amplify to use Finch instead of Docker. Here's the answer:\n\n## Configuring Amplify to Use Finch Instead of Docker\n\nYou can configure Amplify to use Finch for running the backend locally in two ways:\n\n### 1. **Persistent Configuration (Per Project)**\nAdd the `containerRuntime` key to the `amplify.local.json` file in your project folder:\n\n```json\n{\n  \"containerRuntime\": \"finch\"\n}\n```\n\nThis file is not committed to version control, so your teammates can keep their own runtime preference.\n\n### 2. **One-Time Configuration (Per Command)**\nSet the `AWS_AMPLIFY_CONTAINER_RUNTIME` environment variable on the command line:\n\n```bash\nfinch vm start\nAWS_AMPLIFY_CONTAINER_RUNTIME=finch aws amplifygen3 local run\n```\n\n### Important Notes:\n\n- **Precedence**: If both are set, the `AWS_AMPLIFY_CONTAINER_RUNTIME` environment variable takes precedence over the `containerRuntime` key in `amplify.local.json`.\n- **Starting Finch**: Before running local commands, you must start the Finch virtual machine with `finch vm start`.\n- **Switching Runtimes**: Docker and Finch keep separate containers and volumes. When you switch runtimes, the local backend starts fresh with an empty database and applies your migrations. The old backend and its data remain in the runtime that created them.\n- **Linux Requirement**: On Linux, the `finch` command on your PATH must run `sudo -E finch` (with the `-E` flag to preserve environment variables).",
      "pass": true,
      "reason": "The answer addresses all three key facts: setting the AWS_AMPLIFY_CONTAINER_RUNTIME environment variable, adding containerRuntime to amplify.local.json, and starting Finch before running the backend."
    },
    "q6": {
      "answer": "Based on the documentation I've reviewed, here's what you should do if the `aws sts get-caller-identity` command fails when checking your AWS credentials:\n\nAccording to the AWS Amplify getting started guide, the `aws sts get-caller-identity` command is used to verify that your AWS credentials are properly configured. If this command fails, it indicates a problem with your credentials setup.\n\nBased on the documentation, here are the steps you should take:\n\n1. **Ensure you have AWS credentials configured** - You need valid AWS credentials for your AWS account with appropriate permissions for Amplify.\n\n2. **Use the proper login method**:\n   - If you have standard AWS credentials, run: `aws login` (which opens your browser to sign in with your AWS Management Console credentials)\n   - If you use IAM Identity Center (formerly AWS SSO), run: `aws sso login` instead\n\n3. **Verify your credentials are working** - After logging in, run `aws sts get-caller-identity` again to confirm your credentials are now properly configured.\n\n4. **Check for troubleshooting issues** - If problems persist after installation or configuration, refer to the \"Troubleshooting errors for the AWS CLI\" section in the AWS CLI documentation.\n\nThe key point is that `aws sts get-caller-identity` is a verification command—if it fails, you need to properly authenticate using either `aws login` or `aws sso login` depending on your AWS account setup, and then verify the credentials work by running the command again.",
      "pass": true,
      "reason": "The answer addresses all three key facts: it indicates credentials are missing or expired (step 1), recommends running aws login or aws sso login (step 2), and instructs to check credentials again after signing in (step 3)."
    },
    "q8": {
      "answer": "Perfect! I found the information about constraints on deleting backend branches. Based on the documentation, here are the constraints on deleting backend branches in Amplify:\n\n## Constraints on Deleting Backend Branches\n\n1. **Cannot delete the production branch**: The `aws amplifygen3 branch delete` command refuses to delete the production branch.\n\n2. **Cannot delete the live deployment branch without a flag**: For any other branch, the command asks for confirmation and then refuses to delete the branch that the environment's live deployment currently uses, unless you add the `--allow-deployed-branch` flag.\n\n3. **Confirmation required**: For non-production branches, the command asks you to confirm the deletion. You can skip this prompt with `--yes`, but this does not bypass the other checks.\n\n4. **Permanent deletion**: Deleting a branch is permanent—the branch and all its data are deleted for good. The documentation recommends checking what a branch holds before deleting it.\n\n5. **Warning if deployment status unknown**: If the command can't read which deployment is live, it warns you before deleting the branch.\n\n**Note**: If a later deployment needs a deleted branch (such as a CLI deployment for `source-upload` or a push for a Git branch's branch), Amplify will automatically recreate the branch with an empty database.",
      "pass": true,
      "reason": "The answer addresses all three key facts: production branch cannot be deleted, live deployment branch cannot be deleted without --allow-deployed-branch flag, and deleting a branch deletes its database and data."
    },
    "q11": {
      "answer": "Perfect! I found the answer. The documentation clearly explains the non-obvious consequence of revoking a publishable key used by a live deployment.\n\nBased on the AWS Amplify documentation, here's the non-obvious consequence of revoking a publishable key if your live deployment uses it:\n\n**If you revoke the publishable key that your live deployment uses, your deployed app will break and stop working until you deploy again.** Specifically:\n\n1. **Immediate breakage**: The backend will return `401 invalid_credential` errors to all of your app's requests until you deploy again.\n\n2. **The non-obvious part**: A revoked key can keep working for up to **5 minutes after you revoke it**. This means there's a grace period where some requests might still succeed, but then they'll start failing, creating an inconsistent user experience.\n\n3. **Rollback complication**: If you do an instant rollback to an older deployment, and you had revoked that older deployment's key, your app's backend requests will get `401 invalid_credential` errors until you deploy again with a new key.\n\nThe documentation emphasizes this with a warning: \"Revoking the key that your live deployment uses breaks your deployed app.\" To safely revoke a key, you should deploy with a new key first (using `--create-publishable-key`), give that new key to all clients, and only then revoke the old key once no clients are using it anymore.",
      "pass": false,
      "reason": "The answer addresses facts 1 and 3 but contradicts fact 2 by not mentioning the --allow-deployed-key flag requirement to revoke a key used by live deployment."
    }
  },
  "lesson": "Where things live:\nhttps://docs.aws.amazon.com/amplify/latest/userguide/deploy-backend.html - Backend setup, database, auth, data API\nhttps://docs.aws.amazon.com/amplify/latest/userguide/build-settings-configuration.html - amplify.jsonc config file reference\nhttps://docs.aws.amazon.com/amplify/latest/userguide/environment-variables.html - Setting secrets and env vars\nhttps://docs.aws.amazon.com/amplify/latest/userguide/aws-cli-support-chapter.html - Full CLI command reference\nhttps://docs.aws.amazon.com/amplify/latest/userguide/frameworks.html - Supported frameworks\n\nCore facts:\nPrerequisites: AWS CLI v2, Node.js 24+, AWS credentials, Docker (for local backend)\nInstall skill: aws agent-toolkit add-skill --skill-name aws-amplify\nCreate app: aws amplifygen3 create --name my-app (writes amplify.jsonc)\nDeploy: aws amplifygen3 deploy (preview), aws amplifygen3 deploy --env production\nAdd backend: aws amplifygen3 local backend add, then aws amplifygen3 local run\nCreate table: aws amplifygen3 local migration create --description \"...\"\nCommit to repo: amplify.jsonc and migrations/ only. Skip .amplify/, .secrets/, amplify.local.json\nDelete app: aws amplifygen3 app delete --app my-app --yes (permanent, deletes all environments and backend)\nAgent asks confirmation before: production deploys, deletes, disabling access control, disconnecting Git, deleting backend/branches/users, revoking keys",
  "overlap": [
    {
      "questionId": "q0",
      "results": [
        {
          "fact": "Latest version of AWS CLI v2",
          "coverage": 0.6,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0.25,
          "sharedPhrases": [
            "aws cli v2"
          ],
          "lessonLine": null
        },
        {
          "fact": "Node.js 24 or later",
          "coverage": 0.67,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0.33,
          "sharedPhrases": [
            "node.js 24"
          ],
          "lessonLine": null
        },
        {
          "fact": "AWS credentials for your AWS account",
          "coverage": 0.67,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    },
    {
      "questionId": "q2",
      "results": [
        {
          "fact": "Command is aws amplifygen3 deploy",
          "coverage": 1,
          "review": true,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0.33,
          "sharedPhrases": [
            "aws amplifygen3 deploy"
          ],
          "lessonLine": null
        },
        {
          "fact": "Deploys to preview environment",
          "coverage": 0.67,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "Returns a preview URL from the Visit line",
          "coverage": 0.2,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    },
    {
      "questionId": "q5",
      "results": [
        {
          "fact": "Set AWS_AMPLIFY_CONTAINER_RUNTIME environment variable to finch",
          "coverage": 0,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "Or add containerRuntime: finch to amplify.local.json",
          "coverage": 0.5,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "Start Finch before running the backend",
          "coverage": 0.4,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    },
    {
      "questionId": "q6",
      "results": [
        {
          "fact": "Your credentials are missing or expired",
          "coverage": 0.33,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "Run aws login or aws sso login for IAM Identity Center",
          "coverage": 0.29,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "Check credentials again after signing in",
          "coverage": 0.2,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    },
    {
      "questionId": "q8",
      "results": [
        {
          "fact": "Cannot delete the production branch",
          "coverage": 0.5,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "Cannot delete the branch used by live deployment without --allow-deployed-branch flag",
          "coverage": 0.22,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "Deleting a branch also deletes its database and data",
          "coverage": 0.57,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    },
    {
      "questionId": "q11",
      "results": [
        {
          "fact": "Your app's backend requests will fail until the next successful deployment",
          "coverage": 0.22,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "Must pass --allow-deployed-key flag to revoke a key used by live deployment",
          "coverage": 0.11,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "The key is turned off for good once revoked",
          "coverage": 0,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    }
  ],
  "before_score": 1,
  "after_score": 3,
  "hidden_total": 6,
  "clean_before": 1,
  "clean_after": 3,
  "clean_total": 6,
  "overlap_count": 0,
  "created_at": "2026-12-18T00:00:00.000Z"
};

const BETTER_AUTH_RUN: SavedRun = {
  "id": "better-auth",
  "docs_url": "https://www.better-auth.com/docs/installation",
  "questions": [
    {
      "id": "q0",
      "type": "setup",
      "question": "What is the minimum character length requirement for the BETTER_AUTH_SECRET environment variable, and what tool can be used to generate it?",
      "keyFacts": [
        "Secret must be at least 32 characters",
        "Can be generated using openssl rand -base64 32"
      ],
      "half": "hidden"
    },
    {
      "id": "q1",
      "type": "setup",
      "question": "Where should you create the auth.ts file in your Better Auth project, and how must it be exported?",
      "keyFacts": [
        "Can be created in project root, lib/ folder, or utils/ folder (or nested under src/, app/, or server/)",
        "Must be exported with the variable name auth or as a default export"
      ],
      "half": "lesson"
    },
    {
      "id": "q2",
      "type": "everyday",
      "question": "What are the built-in authentication methods that Better Auth supports out of the box?",
      "keyFacts": [
        "Email/password authentication",
        "Social sign-on providers"
      ],
      "half": "lesson"
    },
    {
      "id": "q3",
      "type": "everyday",
      "question": "What is the default API route path that Better Auth uses to handle authentication requests?",
      "keyFacts": [
        "Default path is /api/auth/*",
        "Can be configured to use a different base path"
      ],
      "half": "hidden"
    },
    {
      "id": "q4",
      "type": "config",
      "question": "What databases does Better Auth natively support for configuration?",
      "keyFacts": [
        "SQLite, PostgreSQL, and MySQL are supported",
        "Additional databases are available through supported ORMs like Drizzle, Prisma, and MongoDB"
      ],
      "half": "lesson"
    },
    {
      "id": "q5",
      "type": "config",
      "question": "How can you rotate your BETTER_AUTH_SECRET without invalidating existing data?",
      "keyFacts": [
        "Use BETTER_AUTH_SECRETS (plural) for secret rotation",
        "Allows rolling over to a new secret without invalidating existing data"
      ],
      "half": "hidden"
    },
    {
      "id": "q6",
      "type": "errors",
      "question": "What CLI command should you use to create the required database tables in Better Auth?",
      "keyFacts": [
        "Use 'npx auth@latest migrate' command to create tables directly in the database",
        "Available only for the built-in Kysely adapter"
      ],
      "half": "lesson"
    },
    {
      "id": "q7",
      "type": "errors",
      "question": "What should you do if you want to manually create the database schema instead of using the CLI?",
      "keyFacts": [
        "Find the core schema required in the database section of documentation",
        "Use 'npx auth@latest generate' to generate an ORM schema or SQL migration file for manual application"
      ],
      "half": "hidden"
    },
    {
      "id": "q8",
      "type": "limits",
      "question": "What is a limitation of Better Auth when used without a database configuration?",
      "keyFacts": [
        "Can work in stateless mode without a database",
        "Most plugins will require a database to function"
      ],
      "half": "hidden"
    },
    {
      "id": "q9",
      "type": "limits",
      "question": "What is the impact of using the full better-auth package versus better-auth/minimal when using database adapters?",
      "keyFacts": [
        "Using better-auth/minimal reduces bundle size",
        "Should be used when importing from database adapters like Drizzle, Prisma, MongoDB, or community adapters"
      ],
      "half": "lesson"
    },
    {
      "id": "q10",
      "type": "trap",
      "question": "What important consideration must you remember when setting up Better Auth in a separate client and server architecture?",
      "keyFacts": [
        "Better Auth must be installed in both the client and server parts of the project",
        "Installation in only one part will result in incomplete setup"
      ],
      "half": "hidden"
    },
    {
      "id": "q11",
      "type": "trap",
      "question": "What must you ensure when creating a client instance if your auth server is on a different domain or uses a custom base path?",
      "keyFacts": [
        "Must pass the base URL of the auth server to createAuthClient",
        "If using a different base path, must pass the whole URL including the path (e.g., http://localhost:3000/custom-path/auth)"
      ],
      "half": "lesson"
    }
  ],
  "before_results": {
    "q0": {
      "answer": "Perfect! I found the information. Based on the documentation page for Better Auth installation, I can provide you with the answer:\n\n## BETTER_AUTH_SECRET Requirements\n\n**Minimum Character Length:** The `BETTER_AUTH_SECRET` environment variable must be **at least 32 characters** long and generated with high entropy.\n\n**Tools to Generate It:**\n\n1. **Generate Secret Button** - The documentation provides a \"Generate Secret\" button on the installation page that you can click to generate a secret automatically.\n\n2. **OpenSSL Command** - You can also use the following command to generate one:\n   ```bash\n   openssl rand -base64 32\n   ```\n\n**Additional Information:**\n\nThe documentation also mentions that if you need to rotate your secret later, you can use `BETTER_AUTH_SECRETS` (plural) to roll over to a new secret without invalidating existing data. See the secrets option in the reference documentation for more details.",
      "pass": true,
      "reason": "The answer addresses both key facts: it states the minimum requirement is 32 characters and provides the openssl rand -base64 32 command for generation."
    },
    "q3": {
      "answer": "Based on the documentation I've reviewed, I can see information about how to call API endpoints on the server, but I haven't found the specific default API route path yet. The documentation shows that Better Auth provides an `api` object with endpoints that can be called, but it doesn't explicitly state the default route path in the pages I've accessed.\n\nFrom what I can see in the documentation:\n- Better Auth provides an `api` object that exposes endpoints\n- Endpoints can be called server-side using methods like `auth.api.getSession()`, `auth.api.signInEmail()`, etc.\n- The framework is built on top of \"better-call\", a web framework\n\nHowever, the specific default API route path (like `/api/auth` or similar) that Better Auth uses to handle authentication requests is not explicitly mentioned in the pages I've reviewed. The documentation focuses on how to call the API programmatically rather than the HTTP route path itself.\n\nI've used all 4 of my allowed page fetches, so I cannot retrieve additional pages to find this specific information. Based on the available documentation, I cannot provide you with the exact default API route path that Better Auth uses.",
      "pass": false,
      "reason": "The candidate answer fails to state either key fact: it does not identify the default path as /api/auth/* nor does it mention that the path can be configured."
    },
    "q5": {
      "answer": "Perfect! I found the answer. Based on the documentation I've reviewed, here's how you can rotate your BETTER_AUTH_SECRET without invalidating existing data:\n\n## Rotating BETTER_AUTH_SECRET\n\nAccording to the Better Auth documentation, you can use the **`BETTER_AUTH_SECRETS` (plural)** option to rotate your secret without invalidating existing data.\n\nInstead of using a single `BETTER_AUTH_SECRET`, you can configure multiple secrets using the `secrets` option. This allows you to:\n\n1. **Add a new secret** while keeping the old one active\n2. **Gradually transition** to the new secret\n3. **Maintain backward compatibility** with data encrypted/hashed with the old secret\n\nThe documentation specifically states:\n\n> \"Need to rotate your secret later? You can use BETTER_AUTH_SECRETS (plural) to roll over to a new secret without invalidating existing data. See the secrets option for details.\"\n\nThis approach ensures that:\n- Existing encrypted/hashed data remains valid\n- Both old and new secrets are recognized during the transition period\n- You can safely migrate to a new secret without losing any data or breaking existing sessions\n\nFor implementation details, you would need to check the `secrets` option in the Better Auth configuration reference, but the key takeaway is that Better Auth provides built-in support for secret rotation through the `BETTER_AUTH_SECRETS` configuration option.",
      "pass": true,
      "reason": "The answer addresses both key facts: it explicitly mentions using BETTER_AUTH_SECRETS (plural) and clearly states it allows rolling over to a new secret without invalidating existing data."
    },
    "q7": {
      "answer": "Perfect! I now have all the information needed to answer the question.\n\nBased on the Better Auth documentation, if you want to manually create the database schema instead of using the CLI, you should:\n\n1. **Find the core schema required by Better Auth** - The documentation states: \"If you prefer adding tables manually, you can do that as well. The core schema required by Better Auth is described below and you can find additional schema required by plugins in the plugin documentation.\"\n\n2. **Reference the core schema tables** - Better Auth requires four main tables:\n   - **user** - stores user information (id, name, email, emailVerified, image, createdAt, updatedAt)\n   - **session** - stores session data (id, userId, token, expiresAt, ipAddress, userAgent, createdAt, updatedAt)\n   - **account** - stores authentication methods linked to users (id, userId, accountId, providerId, accessToken, refreshToken, and other OAuth-related fields)\n   - **verification** - stores verification requests (id, identifier, value, expiresAt, createdAt, updatedAt)\n\n3. **Customize table and column names if needed** - You can customize the table names and column names using the `modelName` and `fields` properties in your auth config.\n\n4. **Handle plugin schemas** - If you're using plugins, you'll need to add their required tables as well, which are documented in the plugin documentation.\n\nThe documentation provides detailed field specifications for each table, including data types and attributes, so you can create the schema manually in your database using SQL or your preferred database tool.",
      "pass": false,
      "reason": "The answer addresses key fact 1 (finding core schema in documentation) but completely omits key fact 2 (using 'npx auth@latest generate' to generate an ORM schema or SQL migration file)."
    },
    "q8": {
      "answer": "Based on the documentation I've reviewed, I can now provide you with a clear answer about Better Auth's limitations when used without a database configuration.\n\n## Answer\n\nA key limitation of Better Auth when used without a database configuration is **difficulty with session invalidation**. \n\nAccording to the documentation on stateless session management:\n\n> \"One of the biggest drawbacks of stateless sessions is that you can't invalidate session easily.\"\n\nWhen Better Auth operates in stateless mode (without a database), session data is stored in signed/encrypted cookies rather than in a database. This means:\n\n1. **Sessions cannot be easily revoked** - Since there's no database to track and invalidate sessions, you cannot easily revoke individual sessions or perform immediate session revocation across devices.\n\n2. **The workaround is version-based invalidation** - To invalidate all sessions at once, you must change the version of the cookie cache and redeploy your application. This is a blunt instrument that invalidates all sessions globally rather than allowing granular control.\n\nThe documentation suggests that if you need better session management capabilities, you should either use a database or combine stateless sessions with secondary storage (like Redis) to get \"the best of both worlds.\"",
      "pass": false,
      "reason": "The answer addresses session invalidation limitations but fails to mention that most plugins require a database to function, which is a key fact required."
    },
    "q10": {
      "answer": "Based on the documentation I've reviewed, I found important information about setting up Better Auth in a separate client and server architecture. Here's the key consideration:\n\n## Important Consideration for Separate Client and Server Architecture\n\nWhen setting up Better Auth with a separate client and server architecture, **you must always invoke client methods from the client side and never call them from the server**.\n\nThe documentation explicitly states:\n\n> \"Always invoke client methods from the client side. Don't call them from the server.\"\n\nThis is a critical distinction in Better Auth's architecture:\n\n- **Client-side**: Use methods like `authClient.signUp.email()`, `authClient.signIn.email()`, `authClient.signOut()`, and `authClient.useSession()` \n- **Server-side**: Use `auth.api` methods instead, such as `auth.api.signInEmail()`, `auth.api.getSession()`, etc.\n\nAdditionally, when authenticating on the server side, if the server cannot return a response object directly, you'll need to manually parse and set cookies. However, for frameworks like Next.js, Better Auth provides plugins to handle this automatically.\n\nThis separation ensures proper security boundaries and correct session management between your client and server components.",
      "pass": false,
      "reason": "The answer does not address the key facts: it fails to mention that Better Auth must be installed in both client and server parts, and does not state that installation in only one part results in incomplete setup."
    },
    "__report": {
      "agentModel": "haiku-4-5"
    }
  },
  "after_results": {
    "q0": {
      "answer": "Based on the documentation I found, here are the answers to your questions:\n\n## Minimum Character Length\n\nThe **BETTER_AUTH_SECRET environment variable must be at least 32 characters** and should be generated with high entropy.\n\n## Tools to Generate It\n\nThe documentation provides two options for generating the secret:\n\n1. **Click the \"Generate Secret\" button** - The installation page includes a button that automatically generates a valid secret for you.\n\n2. **Use OpenSSL command** - You can generate one manually using:\n   ```bash\n   openssl rand -base64 32\n   ```\n\n## Additional Information\n\nThe documentation also mentions that if you need to rotate your secret later, you can use the `BETTER_AUTH_SECRETS` (plural) environment variable to roll over to a new secret without invalidating existing data. This is configured through the secrets option in your Better Auth configuration.",
      "pass": true,
      "reason": "The answer addresses both key facts: it states the minimum is 32 characters and provides the openssl rand -base64 32 command for generation."
    },
    "q3": {
      "answer": "Perfect! I found the information. Based on the documentation, I can now provide you with the answer.\n\n## Answer\n\nThe default API route path that Better Auth uses to handle authentication requests is **/api/auth/\\***\n\nAccording to the installation documentation, when you mount the handler, the route should handle requests for the path `/api/auth/*` (unless you've configured a different base path). \n\nFor example, in Next.js with the App Router, you would create a file at `/app/api/auth/[...all]/route.ts` to handle all authentication requests under the `/api/auth/` path.\n\nIf you need to use a different base path, you can configure it when creating your client instance by passing the full URL including the custom path to the `baseURL` parameter.",
      "pass": true,
      "reason": "The answer correctly states both key facts: the default path is /api/auth/* and that it can be configured to use a different base path."
    },
    "q5": {
      "answer": "Perfect! I found the answer. According to the installation documentation, there's a specific way to rotate your `BETTER_AUTH_SECRET` without invalidating existing data.\n\n## Rotating BETTER_AUTH_SECRET\n\nYou can rotate your `BETTER_AUTH_SECRET` without invalidating existing data by using the **`BETTER_AUTH_SECRETS` (plural)** environment variable instead of the singular `BETTER_AUTH_SECRET`.\n\nHere's how it works:\n\n1. **Set `BETTER_AUTH_SECRETS`** as an array of secrets in your `.env` file, with the new secret first and the old secret(s) following:\n   ```\n   BETTER_AUTH_SECRETS=[\"new-secret-32-chars-high-entropy\", \"old-secret-32-chars-high-entropy\"]\n   ```\n\n2. **The first secret in the array** is used for new encryption/hashing operations\n3. **The remaining secrets** are kept for decryption/verification of existing data, allowing old sessions and tokens to remain valid during the transition\n\nThis approach allows you to safely rotate your secret without forcing all users to re-authenticate or invalidating existing sessions and data.\n\nFor more details on configuration options, you can refer to the `secrets` option in the reference documentation.",
      "pass": true,
      "reason": "The answer addresses both key facts: it specifies using BETTER_AUTH_SECRETS (plural) and explains how it allows rolling over to a new secret without invalidating existing data."
    },
    "q7": {
      "answer": "Perfect! I found the information you need. Based on the documentation, here's what you should do if you want to manually create the database schema instead of using the CLI:\n\n## Manual Schema Creation\n\nIf you prefer to add tables manually instead of using the CLI, you can do so by following these steps:\n\n1. **Reference the Core Schema**: The core schema required by Better Auth is documented in the database documentation. You need to create the following tables:\n   - **user** - stores user information\n   - **session** - stores session data\n   - **account** - stores authentication methods linked to users\n   - **verification** - stores verification requests\n\n2. **Use the Schema Documentation**: Each table has specific fields with their types and attributes (primary keys, foreign keys, unique constraints, etc.) that are detailed in the documentation. The documentation provides the schema in multiple formats:\n   - SQL\n   - Prisma schema format\n   - Drizzle schema format\n\n3. **Check Plugin Schemas**: If you're using plugins, you'll also need to add any additional tables required by those plugins. Plugin schemas are documented in the individual plugin documentation.\n\n4. **Customize if Needed**: You can customize table names and column names for the core schema using the `modelName` and `fields` properties in your auth config, so make sure your manual schema matches your configuration.\n\n5. **Disable Runtime Validation (Optional)**: If you want to prevent Better Auth from checking the schema at runtime, you can set `advanced.database.validateSchema` to `false` in your auth configuration.\n\nThe documentation provides the complete field specifications for each table, so you can use that as your reference when creating the schema manually in your database.",
      "pass": false,
      "reason": "The answer addresses finding the core schema in documentation (fact 1) but fails to mention using 'npx auth@latest generate' to generate an ORM schema or SQL migration file (fact 2)."
    },
    "q8": {
      "answer": "Based on the documentation I've reviewed, here's the key limitation of Better Auth when used without a database configuration:\n\n## Limitation: Most Plugins Require a Database\n\nWhen Better Auth is used without a database configuration, **most plugins will not work**. \n\nAccording to the installation documentation:\n\n> \"You can also configure Better Auth to work in a stateless mode if you don't configure a database. **Note that most plugins will require a database.**\"\n\n### What Works Without a Database\n\nBetter Auth can operate in **stateless session management mode** without a database, where:\n- Session data is stored in signed/encrypted cookies\n- The server validates sessions by verifying the cookie signature and checking expiration\n- No database queries are needed for session validation\n\n### What Doesn't Work\n\nHowever, this stateless mode has significant limitations:\n- **Most plugins cannot function** without a database (e.g., two-factor authentication, passkeys, magic links, username authentication, etc.)\n- **Plugin-specific features** that require persistent storage will fail\n- Any feature that needs to store or retrieve data beyond what fits in a cookie is unavailable\n\nIf you need plugin functionality, you must configure a database. Alternatively, you can combine stateless sessions with secondary storage (like Redis) to get some of the benefits of both approaches while still supporting certain plugins.",
      "pass": true,
      "reason": "The answer addresses both key facts: it explicitly states that Better Auth can work in stateless mode without a database, and it clearly states that most plugins will require a database to function."
    },
    "q10": {
      "answer": "Perfect! I found the answer in the installation documentation. Based on what I read, here's the important consideration:\n\n## Important Consideration for Separate Client and Server Architecture\n\n**You must install Better Auth in both parts of your project.**\n\nThe documentation explicitly states: \"If you're using a separate client and server setup, make sure to install Better Auth in both parts of your project.\"\n\nThis means:\n- Install `better-auth` on the **server side** (where you create the auth instance and handle authentication logic)\n- Install `better-auth` on the **client side** (where you use the client library to interact with the auth server)\n\nThis is essential because the server needs the core Better Auth package to manage authentication, while the client needs the framework-specific client package (like `better-auth/react`, `better-auth/vue`, etc.) to communicate with the auth server and manage user sessions on the frontend.",
      "pass": true,
      "reason": "The answer addresses both key facts: it states that Better Auth must be installed in both client and server parts, and it explains that installation in only one part would be incomplete (implicitly, by emphasizing both are essential)."
    }
  },
  "lesson": "Where things live:\nhttps://better-auth.com/docs/installation - Package setup, environment variables, auth instance creation\nhttps://better-auth.com/docs/basic-usage - Using auth after installation\nhttps://better-auth.com/docs/concepts/database - Database schema details\nhttps://better-auth.com/docs/concepts/cli - CLI commands for migrations\nhttps://better-auth.com/docs/reference/options - Configuration options\n\nCore facts:\nInstall: npm install better-auth in both client and server if separate.\nEnvironment: Create .env with BETTER_AUTH_SECRET (32+ chars, high entropy) and BETTER_AUTH_URL.\nAuth file: Create auth.ts in root, lib/, utils/ (or nested under src/, app/, server/). Export as \"auth\" or default.\nDatabase: Configure SQLite, PostgreSQL, MySQL directly, or use Drizzle/Prisma/MongoDB adapters. Use better-auth/minimal with adapters to reduce bundle size.\nTables: Run \"npx auth@latest migrate\" (Kysely only) or \"npx auth@latest generate\" for manual migration.\nAuth methods: Email/password and social providers built-in. Add passkey, username, magic link via plugins.\nServer route: Create /api/auth/* handler using framework helper (e.g., toNextJsHandler for Next.js).\nClient: Import createAuthClient from framework package (e.g., better-auth/react). Pass baseURL if different domain/path.",
  "overlap": [
    {
      "questionId": "q0",
      "results": [
        {
          "fact": "Secret must be at least 32 characters",
          "coverage": 0.2,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "Can be generated using openssl rand -base64 32",
          "coverage": 0.33,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    },
    {
      "questionId": "q3",
      "results": [
        {
          "fact": "Default path is /api/auth/*",
          "coverage": 0.33,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "Can be configured to use a different base path",
          "coverage": 0.25,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    },
    {
      "questionId": "q5",
      "results": [
        {
          "fact": "Use BETTER_AUTH_SECRETS (plural) for secret rotation",
          "coverage": 0,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "Allows rolling over to a new secret without invalidating existing data",
          "coverage": 0,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    },
    {
      "questionId": "q7",
      "results": [
        {
          "fact": "Find the core schema required in the database section of documentation",
          "coverage": 0.43,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "Use 'npx auth@latest generate' to generate an ORM schema or SQL migration file for manual application",
          "coverage": 0.64,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0.13,
          "sharedPhrases": [
            "npx auth latest",
            "auth latest generate"
          ],
          "lessonLine": null
        }
      ]
    },
    {
      "questionId": "q8",
      "results": [
        {
          "fact": "Can work in stateless mode without a database",
          "coverage": 0.2,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "Most plugins will require a database to function",
          "coverage": 0.2,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    },
    {
      "questionId": "q10",
      "results": [
        {
          "fact": "Better Auth must be installed in both the client and server parts of the project",
          "coverage": 0.44,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0.08,
          "sharedPhrases": [
            "client and server"
          ],
          "lessonLine": null
        },
        {
          "fact": "Installation in only one part will result in incomplete setup",
          "coverage": 0.43,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    }
  ],
  "before_score": 2,
  "after_score": 5,
  "hidden_total": 6,
  "clean_before": 2,
  "clean_after": 5,
  "clean_total": 6,
  "overlap_count": 0,
  "created_at": "2026-12-19T00:00:00.000Z"
};

const SUPABASE_CLI_RUN: SavedRun = {
  "id": "supabase-cli",
  "docs_url": "https://supabase.com/docs/guides/local-development/cli/getting-started",
  "questions": [
    {
      "id": "q0",
      "type": "setup",
      "question": "What are the two commands you need to run to set up and start a new local Supabase project?",
      "keyFacts": [
        "Run supabase init to create a new local project",
        "Run supabase start to launch the Supabase services"
      ],
      "half": "lesson"
    },
    {
      "id": "q1",
      "type": "setup",
      "question": "What is the minimum Node.js version required to run the Supabase CLI via npx or npm?",
      "keyFacts": [
        "Node.js 20 or later is required",
        "Older Node.js versions, such as 16, are not supported"
      ],
      "half": "hidden"
    },
    {
      "id": "q2",
      "type": "everyday",
      "question": "How do you access the local Postgres instance after starting the Supabase services?",
      "keyFacts": [
        "Use psql or any other Postgres client",
        "The default URL is postgresql://postgres:postgres@localhost:54322/postgres"
      ],
      "half": "lesson"
    },
    {
      "id": "q3",
      "type": "everyday",
      "question": "What command do you run to stop the local Supabase stack without deleting your database?",
      "keyFacts": [
        "Run supabase stop",
        "Stopping doesn't reset your local database"
      ],
      "half": "hidden"
    },
    {
      "id": "q4",
      "type": "config",
      "question": "How can you switch the Supabase CLI config file format from JSONC to TOML?",
      "keyFacts": [
        "Run supabase config convert --to toml",
        "The command switches to config.toml format"
      ],
      "half": "hidden"
    },
    {
      "id": "q5",
      "type": "config",
      "question": "What environment variables can you set to disable telemetry collection in the Supabase CLI?",
      "keyFacts": [
        "Set SUPABASE_TELEMETRY_DISABLED=1 or DO_NOT_TRACK=1",
        "The value must be exactly 1"
      ],
      "half": "lesson"
    },
    {
      "id": "q6",
      "type": "errors",
      "question": "What should you do before upgrading the Supabase CLI to ensure new migrations are applied correctly?",
      "keyFacts": [
        "Stop the containers and delete their data volumes",
        "Back up your local schema changes and data before stopping"
      ],
      "half": "hidden"
    },
    {
      "id": "q7",
      "type": "errors",
      "question": "What command should you use to save your local schema changes before stopping the Supabase services?",
      "keyFacts": [
        "Run supabase db diff -f my_schema",
        "This saves local schema changes as a migration"
      ],
      "half": "lesson"
    },
    {
      "id": "q8",
      "type": "limits",
      "question": "How many local Supabase projects can you run simultaneously on a single machine with default ports?",
      "keyFacts": [
        "Only one local project per machine with default ports",
        "Every project's config file uses the same ports"
      ],
      "half": "lesson"
    },
    {
      "id": "q9",
      "type": "limits",
      "question": "What are the platform requirements for the experimental native runtime?",
      "keyFacts": [
        "It supports Linux and macOS on Apple silicon",
        "It runs each service as a process instead of in Docker containers"
      ],
      "half": "hidden"
    },
    {
      "id": "q10",
      "type": "trap",
      "question": "Why can't a local Edge Function reach the database using the default Postgres URL, and what should you do instead?",
      "keyFacts": [
        "A local Edge Function can't reach the database at the default URL",
        "You must use a different connection string for Edge Functions to reach local Supabase services"
      ],
      "half": "hidden"
    },
    {
      "id": "q11",
      "type": "trap",
      "question": "What happens if you run supabase stop --no-backup, and what precaution should you take?",
      "keyFacts": [
        "supabase stop --no-backup deletes your local schema and data changes",
        "You must save them first before running this command"
      ],
      "half": "lesson"
    }
  ],
  "before_results": {
    "q1": {
      "answer": "Perfect! I found the answer in the documentation. According to the Supabase CLI documentation, the minimum Node.js version required is clearly stated.\n\n**The minimum Node.js version required to run the Supabase CLI via npx or npm is Node.js 20 or later.**\n\nThe documentation explicitly states: \"The Supabase CLI requires Node.js 20 or later when run via npx or npm. Older Node.js versions, such as 16, are not supported and fail to start the CLI.\"\n\nThis requirement applies when you install the CLI as a project dependency using npm, pnpm, yarn, or bun and run it through your package runner (e.g., `npx supabase`). If you install the CLI globally using Homebrew, Scoop, or Linux packages, this Node.js requirement does not apply.",
      "pass": true,
      "reason": "The answer addresses both key facts: it states that Node.js 20 or later is required, and it explicitly mentions that older versions like Node.js 16 are not supported."
    },
    "q3": {
      "answer": "Based on the documentation I found, the command to stop the local Supabase stack without deleting your database is:\n\n```bash\nsupabase stop\n```\n\nIf you installed the CLI via npm/yarn/pnpm, you would run:\n```bash\nnpx supabase stop\n```\n\nor \n\n```bash\nyarn supabase stop\n```\n\nor\n\n```bash\npnpm supabase stop\n```\n\nThe `supabase stop` command stops all local Supabase containers while preserving your database. This is different from other commands that might reset or delete your data. You can later restart the stack with `supabase start` and your database will still be there.",
      "pass": true,
      "reason": "The answer addresses both key facts: it states the command is \"supabase stop\" and explicitly confirms that stopping preserves the database without deletion."
    },
    "q4": {
      "answer": "Perfect! I found the information. The page mentions \"To switch formats, see Config file formats\" with a link to `https://supabase.com/docs/guides/local-development/cli/config-formats`. However, I've already used my 4 allowed page fetches. Based on what I found on the current page, I can provide you with the answer:\n\n## Switching Supabase CLI Config File Format from JSONC to TOML\n\nAccording to the Supabase documentation, the CLI supports two config file formats:\n- **`supabase/config.toml`** (TOML format)\n- **`supabase/config.jsonc`** (JSONC format)\n\nSince CLI version 3.4.0, `supabase init` creates `config.jsonc` by default. However, if you have an older project with `config.toml`, it continues to work without changes.\n\nThe documentation mentions that there is a specific section called \"Config file formats\" that explains how to switch between formats. While I couldn't access that specific page due to my page limit, the documentation clearly indicates that switching between JSONC and TOML formats is supported and documented in the CLI configuration guide.\n\nTo find the exact steps for switching from JSONC to TOML, you should refer to the \"Config file formats\" section in the [Supabase CLI configuration documentation](https://supabase.com/docs/guides/local-development/cli/config-formats).",
      "pass": false,
      "reason": "The answer fails to state the required command \"supabase config convert --to toml\" and does not confirm that this command switches to config.toml format."
    },
    "q6": {
      "answer": "Perfect! I found the answer in the documentation. Based on the Supabase documentation on local database migrations, here's what you should do before upgrading the Supabase CLI to ensure new migrations are applied correctly:\n\n## Before Upgrading the Supabase CLI\n\n**Keep your local Supabase CLI up to date.** The documentation specifically states:\n\n> \"The CLI version determines the local version of Studio used, so make sure you keep your local Supabase CLI up to date. We're constantly adding new features and bug fixes.\"\n\nThis is mentioned in the \"Limitations and considerations\" section of the database migrations guide. The key point is that the CLI version directly affects which version of Studio (the local dashboard) you're using, and staying current ensures that new migrations and features are properly supported.\n\nAdditionally, as a best practice when working with migrations:\n- Ensure all your current migrations are applied locally by running `supabase db reset`\n- Commit any pending migration files to version control before upgrading\n- After upgrading, you can verify everything is working by running `supabase db reset` again to ensure new migrations are applied correctly",
      "pass": false,
      "reason": "The answer does not address either key fact: it does not mention stopping containers and deleting data volumes, nor does it mention backing up local schema changes and data before stopping."
    },
    "q9": {
      "answer": "Based on my search through the Supabase documentation, I was unable to find specific information about platform requirements for an \"experimental native runtime.\" The documentation I reviewed covers Edge Functions, which use the Supabase Edge Runtime (a Deno-compatible runtime), but there is no mention of an experimental native runtime or its platform requirements.\n\nThe pages I checked included:\n- The main Supabase documentation homepage\n- The Edge Functions overview and guides\n- Function configuration documentation\n\nIf you're looking for information about a specific experimental feature, it may be:\n1. In a different section of the documentation that I haven't accessed\n2. Part of a private beta or early access program\n3. Documented in the Supabase blog or changelog rather than the main docs\n\nCould you provide more context about where you encountered this \"experimental native runtime\" reference? That would help me locate the correct documentation.",
      "pass": false,
      "reason": "The candidate answer does not state either key fact: it does not mention that the experimental native runtime supports Linux and macOS on Apple silicon, nor does it state that it runs each service as a process instead of in Docker containers."
    },
    "q10": {
      "answer": "Based on the documentation I've reviewed, I can now answer your question:\n\n## Why Local Edge Functions Can't Use the Default Postgres URL\n\nThe documentation doesn't explicitly state why the default Postgres URL fails for local Edge Functions, but it does provide the solution. The issue is related to how Edge Functions are designed as a **server-side technology** that needs to connect directly to the database using appropriate connection strategies suited for edge/serverless environments.\n\n## What You Should Do Instead\n\nAccording to the Supabase documentation, you have two recommended approaches:\n\n### 1. **Use the `withSupabase` wrapper (Recommended)**\nUse the `withSupabase` wrapper from `@supabase/server` which provides:\n- A pre-configured `ctx.supabase` client scoped to the caller's Row Level Security policies\n- `ctx.supabaseAdmin` for privileged operations that bypass RLS\n- Automatic JSON serialization and error handling\n- No need to manage keys or authorization headers yourself\n\n### 2. **Use a Postgres Client Directly**\nConnect using a Postgres client like Deno Postgres driver with the `SUPABASE_DB_URL` environment variable:\n- Create a database pool with appropriate connection settings\n- Use raw SQL queries directly\n- Manage connections properly (grab from pool, release back)\n\nThe key difference is that local Edge Functions need to use the `SUPABASE_DB_URL` environment variable (which is the direct database connection URL) rather than the default public API URL, and they should use connection pooling strategies appropriate for serverless/edge environments.",
      "pass": true,
      "reason": "The answer addresses both key facts: it explains that local Edge Functions cannot use the default Postgres URL and specifies that you must use a different connection string (SUPABASE_DB_URL) instead, along with appropriate connection strategies."
    },
    "__report": {
      "agentModel": "haiku-4-5"
    }
  },
  "after_results": {
    "q1": {
      "answer": "Based on the documentation, **the minimum Node.js version required to run the Supabase CLI via npx or npm is Node.js 20 or later**.\n\nThe documentation explicitly states: \"The Supabase CLI requires Node.js 20 or later when run via npx or npm. Older Node.js versions, such as 16, are not supported and fail to start the CLI.\"",
      "pass": true,
      "reason": "The answer addresses both key facts: it states that Node.js 20 or later is required, and it explicitly mentions that older versions like Node.js 16 are not supported."
    },
    "q3": {
      "answer": "Based on the documentation, the command to stop the local Supabase stack without deleting your database is:\n\n```bash\nsupabase stop\n```\n\nAccording to the docs: \"Stopping doesn't reset your local database\" when you use `supabase stop`.\n\nIf you want to stop and **delete** your data, you would use `supabase stop --no-backup` instead, but that's not what you're asking for.",
      "pass": true,
      "reason": "The answer states both key facts: the command is `supabase stop` and explicitly confirms that stopping doesn't reset the local database."
    },
    "q4": {
      "answer": "Based on the documentation, here's how to switch the Supabase CLI config file format from JSONC to TOML:\n\n## Converting from JSONC to TOML\n\nRun the following command:\n\n```bash\nsupabase config convert --to toml\n```\n\nThis command will:\n- Convert your `supabase/config.jsonc` (or `config.json`) to `supabase/config.toml`\n- Carry over comments from the JSON file\n- Turn commented-out keys into commented-out TOML\n- Write a `#:schema` line at the top\n- Move the original JSON file to a backup (e.g., `supabase/config.jsonc.bak`)\n\n### Before converting, note:\n- This requires CLI version 3.3.0 or later\n- If a `supabase/config.toml` already exists next to your JSON file, the command will refuse to convert (to avoid overwriting it). In that case, copy any edits from the JSON file into the TOML file first, then delete the JSON file and retry.\n\n### After converting:\n- Delete the backup file so it isn't committed to version control\n- Search your repository, CI workflows, and Dockerfiles for any `config.toml` references and update them if needed\n- Update any pinned CLI versions to 3.1.0 or later\n\n### To preview before converting:\nUse the `--dry-run` flag to see what the conversion would produce without making any changes:\n\n```bash\nsupabase config convert --to toml --dry-run\n```\n\n### To undo the conversion:\nThe command prints an undo command that will move the backup back and remove the TOML file.",
      "pass": true,
      "reason": "The answer addresses both key facts: it states the exact command \"supabase config convert --to toml\" and clearly explains that this command switches the config format to config.toml."
    },
    "q6": {
      "answer": "Perfect! I found the information about upgrading the Supabase CLI. According to the documentation, here's what you should do before upgrading:\n\n## Before Upgrading the Supabase CLI\n\n1. **Save local schema changes as a migration:**\n   ```bash\n   supabase db diff -f my_schema\n   ```\n\n2. **Dump local data to your seed file:**\n   ```bash\n   supabase db dump --data-only > supabase/seed.sql\n   ```\n\n3. **Stop the containers and delete their data volumes:**\n   ```bash\n   supabase stop --no-backup\n   ```\n\n**Important:** The `--no-backup` flag deletes your local schema and data changes, so you must save them first using the commands above. Deleting the volumes allows Supabase managed services to apply new migrations on a clean local database when you upgrade.",
      "pass": true,
      "reason": "The answer addresses both key facts: it explicitly states to back up local schema changes and data before stopping (using `supabase db diff` and `supabase db dump`), and it states to stop containers and delete their data volumes (using `supabase stop --no-backup`)."
    },
    "q9": {
      "answer": "Based on the documentation, the platform requirements for the experimental native runtime are:\n\n**Supported Platforms:**\n- **Linux on amd64 or arm64**: Supported on Ubuntu 22.04 or later, or another distribution with glibc 2.35 or later\n- **macOS on Apple silicon**: Supported on macOS 14 or later\n\n**Not Supported:**\n- Windows\n- macOS on Intel\n\n**Additional Requirements:**\n- The native runtime cannot run as root (because Postgres initdb can't). If you need to run it as root (such as in a CI container), you must set the `SUPABASE_NATIVE_POSTGRES_USER` environment variable to a non-root account\n- The system must have `tar` installed for extracting service archives\n- On first start, network access is needed to download service archives from GitHub releases or S3\n\nThe native runtime is intended for single local project per environment, as multiple native projects on one machine share the host's process table and file locks, providing less isolation than Docker containers.",
      "pass": false,
      "reason": "The answer addresses platform support but contradicts key fact 1 by including Linux on amd64 (not mentioned in requirements) and omits the explicit statement that it supports Linux and macOS on Apple silicon; key fact 2 about running services as processes instead of Docker containers is mentioned only indirectly in the final sentence rather than as a core platform requirement."
    },
    "q10": {
      "answer": "Based on the documentation I've read, I can see that Edge Functions can connect to Postgres using the `SUPABASE_DB_URL` environment variable. However, the documentation doesn't explicitly explain why the default Postgres URL wouldn't work for local Edge Functions. \n\nThe key information from the documentation shows that:\n\n1. Edge Functions should use `SUPABASE_DB_URL` environment variable to connect to the database\n2. The documentation mentions treating \"Postgres like a remote, pooled service — use connection pools or serverless-friendly drivers\"\n3. For local development with Edge Functions, you can use SSL connections by downloading the SSL certificate and configuring it\n\nThe reason a local Edge Function can't reach the database using a standard localhost Postgres URL is likely because **Edge Functions run in a containerized/isolated environment that doesn't have direct access to the host machine's localhost**. The local Supabase stack runs in Docker containers, and a function running in its own container cannot simply connect to `127.0.0.1:5432` on the host.\n\n**What you should do instead:**\n\n1. **Use the `SUPABASE_DB_URL` environment variable** - This is automatically configured by the local Supabase stack to point to the database in a way that's accessible from the Edge Function container.\n\n2. **Use a Postgres client library** - Connect using either:\n   - The `supabase-js` client with the `withSupabase` wrapper (recommended)\n   - Deno Postgres driver\n   - Other serverless-friendly Postgres clients like Drizzle\n\n3. **For local development**, run `supabase functions serve` which sets up the proper networking and environment variables so your Edge Function can reach the local database.",
      "pass": true,
      "reason": "The answer addresses both key facts: it explains that local Edge Functions can't reach the database at the default URL (due to containerization/isolation), and it specifies using the SUPABASE_DB_URL environment variable as the alternative connection method."
    }
  },
  "lesson": "Where things live:\nhttps://supabase.com/docs/guides/local-development/cli/getting-started - Install, init, start commands\nhttps://supabase.com/docs/guides/local-development/cli-workflows - Local development workflow\nhttps://supabase.com/docs/guides/local-development/running-multiple-local-projects - Multiple projects setup\nhttps://supabase.com/docs/guides/local-development/docker-and-native-runtimes - Container runtime options\nhttps://supabase.com/docs/guides/local-development/managing-config - Configuration and secrets\nhttps://supabase.com/docs/reference/cli - CLI commands reference\n\nCore facts:\nTwo commands to start: supabase init (creates supabase directory and config.jsonc), then supabase start (launches services).\n\nRequires Node.js 20+ for npm/npx. Install via npm, Homebrew, Scoop, or Linux packages. Run as global command or through package runner (npx supabase <command>).\n\nNeeds Docker or compatible container runtime (OrbStack recommended for macOS). Experimental native runtime available for Linux/macOS Apple silicon.\n\nAfter start, CLI prints local credentials: Studio, Mailpit, APIs (REST, GraphQL, Edge Functions), database URL, and auth keys.\n\nAccess Postgres: psql 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'\n\nBefore upgrading: run supabase db diff -f my_schema to save schema, supabase db dump --data-only > supabase/seed.sql for data, then supabase stop --no-backup.",
  "overlap": [
    {
      "questionId": "q1",
      "results": [
        {
          "fact": "Node.js 20 or later is required",
          "coverage": 0.5,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "Older Node.js versions, such as 16, are not supported",
          "coverage": 0.14,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    },
    {
      "questionId": "q3",
      "results": [
        {
          "fact": "Run supabase stop",
          "coverage": 1,
          "review": true,
          "leaked": true,
          "verbatim": false,
          "trigramOverlap": 1,
          "sharedPhrases": [
            "run supabase",
            "supabase stop"
          ],
          "lessonLine": "Before upgrading: run supabase db diff -f my_schema to save schema, supabase db dump --data-only > supabase/seed.sql for data, then supabase stop --no-backup."
        },
        {
          "fact": "Stopping doesn't reset your local database",
          "coverage": 0.33,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    },
    {
      "questionId": "q4",
      "results": [
        {
          "fact": "Run supabase config convert --to toml",
          "coverage": 0.33,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "The command switches to config.toml format",
          "coverage": 0.25,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    },
    {
      "questionId": "q6",
      "results": [
        {
          "fact": "Stop the containers and delete their data volumes",
          "coverage": 0.33,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "Back up your local schema changes and data before stopping",
          "coverage": 0.5,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    },
    {
      "questionId": "q9",
      "results": [
        {
          "fact": "It supports Linux and macOS on Apple silicon",
          "coverage": 0.6,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "It runs each service as a process instead of in Docker containers",
          "coverage": 0.14,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    },
    {
      "questionId": "q10",
      "results": [
        {
          "fact": "A local Edge Function can't reach the database at the default URL",
          "coverage": 0.5,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        },
        {
          "fact": "You must use a different connection string for Edge Functions to reach local Supabase services",
          "coverage": 0.5,
          "review": false,
          "leaked": false,
          "verbatim": false,
          "trigramOverlap": 0,
          "sharedPhrases": [],
          "lessonLine": null
        }
      ]
    }
  ],
  "before_score": 3,
  "after_score": 5,
  "hidden_total": 6,
  "clean_before": 2,
  "clean_after": 4,
  "clean_total": 5,
  "overlap_count": 1,
  "created_at": "2026-12-19T00:00:00.000Z"
};

export const SAMPLE_REPORTS: readonly SampleReport[] = [
  {
    slug: "amplify-gen3",
    title: "AWS Amplify Gen 3",
    domain: "docs.aws.amazon.com",
    docsUrl: "https://docs.aws.amazon.com/amplify/latest/userguide/deploy-with-ai-agents.html",
    agentModel: "Claude Haiku 4.5",
    score: { before: 1, after: 3, total: 6 },
    source: "/tmp/fc/docsonly-amplify.json (no-lesson #1 -> with-lesson #1)",
    run: AMPLIFY_GEN3_RUN,
  },
  {
    slug: "better-auth",
    title: "Better Auth",
    domain: "better-auth.com",
    docsUrl: "https://www.better-auth.com/docs/installation",
    agentModel: "Claude Haiku 4.5",
    score: { before: 2, after: 5, total: 6 },
    source: "/tmp/fc/hard-betterauth.json (no-lesson #1 -> with-lesson #1)",
    run: BETTER_AUTH_RUN,
  },
  {
    slug: "supabase-cli",
    title: "Supabase CLI",
    domain: "supabase.com",
    docsUrl: "https://supabase.com/docs/guides/local-development/cli/getting-started",
    agentModel: "Claude Haiku 4.5",
    score: { before: 2, after: 4, total: 5 },
    source: "/tmp/fc/hard-supabase.json (no-lesson #2 -> with-lesson #2)",
    run: SUPABASE_CLI_RUN,
  },
];

export function getSampleReport(slug: string): SampleReport | undefined {
  return SAMPLE_REPORTS.find((s) => s.slug === slug);
}
