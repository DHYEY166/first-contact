# First Contact

First Contact benchmarks how well AI agents read developer documentation. It generates a compact `SKILL.md` lesson from one half of a 12-question test, retests the agent on the hidden half, checks the lesson for fact overlap with the hidden questions, and exports ready-to-use `SKILL.md`, `llms.txt`, and JSON artifacts.

Live demo: https://first-contact.amplify.app (AWS Amplify Gen 3, Basic free tier)

## Access

No sign-in required:

- Instant sample reports: `/samples/amplify-gen3`, `/samples/better-auth`, `/samples/supabase-cli`
- Single-URL hosted tests: 5 per day
- Bring Your Own Key (BYOK) runs: unlimited, Anthropic or OpenAI. The key is kept only in browser React state and is never stored or logged.

Sign in with email verification to unlock:

- Saving and sharing reports at `/r/[id]`
- Run history at `/runs`
- 10 hosted runs per day
- Multi-URL Docs Suites (2 to 5 URLs) with an aggregate `/s/[id]` report and combined `SKILL.md`, `llms.txt`, and JSON export

## How the Evaluation Works

1. The test has 12 practical questions across 6 categories: `setup`, `everyday`, `config`, `errors`, `limits`, `trap`.
2. The questions are split into 6 hidden test questions and 6 lesson questions.
3. Cold run: the agent answers the hidden questions using only the docs.
4. Lesson generation: a compact `SKILL.md` lesson is written from the lesson questions. The generator never sees the hidden questions.
5. Lesson run: the agent answers the hidden questions again with the lesson.
6. Overlap check: an automated check compares the lesson with the hidden questions' facts, so reported score lifts are honest.

Hosted runs use curated AWS Bedrock models in `us-east-1`: Claude Haiku 4.5, Amazon Nova Pro, and Amazon Nova Lite. Each run tracks real token usage and exact USD cost. BYOK is also supported.

## Verified Benchmark Results

Strict grader, Claude Haiku 4.5, 3 runs each, 0 errors. Scores are out of 18 (6 hidden questions x 3 runs).

| Docs | Cold | With lesson | Change | Overlap |
| --- | --- | --- | --- | --- |
| AWS Amplify Gen 3 | 3/18 (16.7%) | 15/18 (83.3%) | +66.7 pts | 0 |
| Better Auth | 7/18 (38.9%) | 15/18 (83.3%) | +44.4 pts | 0 |
| Supabase CLI | 8/18 (44.4%) | 13/18 (72.2%) | +27.8 pts | 1 |
| Cloudflare Wrangler | 13/18 | 13/18 | +0 pts | n/a (already strong cold) |

Combined across the 3 cold-failing CLI docs: 18/54 (33.3%) to 43/54 (79.6%), a gain of 46.3 percentage points.

## Architecture

Next.js App Router on AWS Amplify Gen 3 with Amazon Bedrock for inference.

- Hosting and CI/CD: AWS Amplify Gen 3 with Git-based deploys (`amplify.jsonc`).
- Database: managed Postgres with Row Level Security. Reports are readable by link only through the `get_run(id)` and `get_suite(id)` RPCs (see `migrations/`).
- Auth: Amplify Auth with email verification required and a minimum password length of 8.
- Firewall: AWS WAF managed firewall.
- Models: 3 pinned Amazon Bedrock inference-profile integrations. `BEDROCK_MODEL_ID` pins Claude Haiku 4.5, and `--prefix NOVA_LITE` and `--prefix NOVA_PRO` pin the two Nova models. All run inside Amplify's default scoped IAM session policy.

Key paths: `app/` (pages, API routes, components), `lib/` (Bedrock client, cost, exports, suites, sample reports), `migrations/` (SQL), `scripts/` (tests and `lesson-eval.mjs`).

## Running Locally and Testing

Prerequisites:

- Node.js 24+
- AWS CLI v2 with `aws amplifygen3`
- Docker or Finch
- AWS credentials with Bedrock access in `us-east-1`

Install and run:

```bash
npm ci
AWS_PROFILE=amplify BEDROCK_REGION=us-east-1 BEDROCK_MODEL_ID=us.anthropic.claude-haiku-4-5-20251001-v1:0 aws amplifygen3 local run
```

Email verification works locally through Mailpit, which catches the verification emails sent by the local stack.

Tests (Node's built-in test runner):

| Script | Tests |
| --- | --- |
| `npm run test:trim` | 4 |
| `npm run test:cost` | 7 |
| `npm run test:domain` | 3 |
| `npm run test:password` | 6 |
| `npm run test:byok` | 25 |
| `npm run test:quota` | 14 |
| `npm run test:exports` | 8 |
| `npm run test:samples` | 7 |
| `npm run test:suite` | 9 |
| `npm run test:preview` | Runs against a deployed preview. Requires `BASE_URL`. |

Type check:

```bash
npx next typegen && npx tsc --noEmit
```

## Operating Cost

- Idle fixed cost: $0.00 per month on the AWS Amplify Gen 3 Basic free tier.
- Measured live production cost on Amazon Nova Lite: $0.058 to $0.067 per single-URL run, and $0.152 for a 2-URL Docs Suite.
- BYOK runs: $0.00 to the host AWS account.
- Daily hosted quotas (5 per day anonymous, 10 per day signed in) keep public demo Bedrock spend bounded.
