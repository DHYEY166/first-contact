# First Contact

First Contact: see what happens when AI agents meet your product.

- Live demo: TODO: add live demo link
- Video: TODO: add video link

## The problem

More people now ask an AI agent how to use a product before they open its docs. Teams cannot see how those agents experience their documentation. They do not know which questions an agent answers correctly from the docs, which it gets wrong, or whether a short lesson would help.

## What it does

You give First Contact the URL of a documentation site. It then runs this test:

1. It writes 12 questions about the docs. Each question has a few key facts that a correct answer must contain.
2. It splits the questions into two halves: 6 lesson questions and 6 hidden questions.
3. An agent answers the hidden questions. It starts from the docs home page and follows links on the same domain. It can fetch up to 4 pages per question.
4. A short lesson is written from the lesson half only. The lesson writer never sees the hidden half.
5. The agent answers the hidden questions again, this time with the lesson.
6. Each answer is graded against its key facts.
7. The report shows the score before and after the lesson.

The report shows two scores:

- **Full score:** all hidden questions.
- **Clean score:** only the hidden questions that do not overlap with the lesson. An overlap check compares the lesson with the hidden key facts. A hidden question that the lesson happens to cover is left out of the clean score, so the lesson cannot get credit for answers it effectively contained.

## How it works

```mermaid
flowchart LR
  A[Docs URL] --> B[Write 12 questions]
  B --> C[Lesson half: 6]
  B --> D[Hidden half: 6]
  D --> E[Agent answers from docs home page]
  C --> F[Write short lesson]
  F --> G[Overlap check against hidden facts]
  F --> H[Agent re-answers hidden half with lesson]
  D --> H
  E --> I[Grade]
  H --> I
  G --> J[Report: clean score and overlap]
  I --> J
```

## Results

Test target: AWS Amplify docs, December 16, 2026. Three runs, each on a fresh question set. Scores go from before the lesson to after the lesson.

| Run | Clean score | Full score |
| --- | --- | --- |
| 1 | 1/5 to 4/5 | 1/6 to 4/6 |
| 2 | 2/5 to 5/5 | 2/6 to 6/6 |
| 3 | 1/5 to 5/5 | 1/6 to 6/6 |

Evals run one question at a time. Parallel runs hit Bedrock "Too many requests" errors.

## AWS architecture

- **Amplify Gen 3 hosting and compute**, on the Basic plan. `amplify.jsonc` sets `npm ci` as the install step, `npx @aws-amplifygen3/adapter-nextjs` as the build step, and `.amplify` as the output directory. It defines `production` and `preview` environments.
- **Amazon Bedrock, Claude Haiku 4.5**, called through the Amplify `bedrock` integration. The server code in `lib/bedrock.ts` uses the default AWS credential chain of the execution role, so the repo holds no API keys. The model id and region come from the integration as `BEDROCK_MODEL_ID` and `BEDROCK_REGION`.
- **Managed Postgres backend.** Email and password sign-in is configured under `backend.auth` in `amplify.jsonc`. The database and the `runs` table come from the SQL in `migrations/`.
- **Owner-only `runs` table.** The migration in `migrations/` turns on row level security. Signed-in users can read and insert only their own rows. Saved runs cannot be updated or deleted.
- **Share links at `/r/[id]`.** A report is public to anyone with the link. It is read through the `public.get_run(id)` function, which returns one run by its random 12 character id and does not return the owner. The table itself cannot be listed.
- **`/runs`** lists the signed-in user's saved runs.

The test itself needs no account. If the backend is unreachable, the test still works and saving is unavailable.

## Tech stack

- Next.js 16 (App Router), React 19, TypeScript
- Vercel AI SDK (`ai`) with `@ai-sdk/amazon-bedrock`
- `@aws-sdk/credential-providers`
- Amplify Gen 3 backend packages (`@aws-amplifygen3/*`)
- Zod for validating model output
- Node's built-in test runner for tests

## Run it yourself

### Prerequisites

- Node.js and npm. Use a Node version that Next.js 16 supports.
- Docker or Finch, running. The local Amplify backend needs one of them.
- The AWS CLI with the `amplifygen3` commands.
- AWS credentials on your machine that can call Bedrock, with access to the Claude Haiku 4.5 model in your Region.

### Commands

```bash
npm ci
aws amplifygen3 local run
```

`aws amplifygen3 local run` starts the local backend (Postgres, sign-in, and the migration in `migrations/`) and the Next.js dev server together. The dev server uses port 3000 and the local backend uses port 3001.

`local run` needs Docker or Finch running. It sets only `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY` for the dev server. It does not set the Bedrock variables, so export them in the shell before you run it. Example values:

```bash
export BEDROCK_REGION=us-east-1
export BEDROCK_MODEL_ID=us.anthropic.claude-haiku-4-5-20251001-v1:0
aws amplifygen3 local run
```

Local Bedrock calls use your own AWS credentials, found through the standard credential chain (for example a profile or SSO login). On a deployed app the Amplify `bedrock` integration provides both variables.

If you only want the front end, `npm run dev` also works. Without a backend, the app runs without accounts and saved runs. The AI routes still need the two Bedrock variables.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Next.js dev server |
| `npm run build` | Build the app |
| `npm run start` | Start the built app |
| `npm run test:preview` | Run `scripts/preview.test.mjs` against a deployed URL. Requires `BASE_URL`. |
| `npm run test:trim` | Run the lesson trimming tests in `scripts/lesson-trim.test.mjs` |

### Lesson experiment script

`scripts/lesson-eval.mjs` runs the before and after experiment against a deployed environment. It requires `BASE_URL`, `QUESTIONS` (a JSON file of questions with a `half` field) and `DOC_URL`. It accepts `--runs` and `--out`, and `CONCURRENCY` defaults to 1.

```bash
BASE_URL=https://<your-host> QUESTIONS=questions.json DOC_URL=<docs url> \
  node scripts/lesson-eval.mjs --runs 2 --out results.json
```

## Config notes

- `BEDROCK_REGION` and `BEDROCK_MODEL_ID`: set by the Amplify `bedrock` integration on deployed environments. Set them yourself for local runs. Server side only.
- `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY`: set by Amplify for the app. `next.config.ts` inlines them at build time. They are meant for browser code because row level security protects the data. When they are empty, the app runs without accounts.
- `BASE_URL`, `QUESTIONS`, `DOC_URL`, `CONCURRENCY`: used only by the scripts in `scripts/`.
- `.env*`, `.secrets/` and `amplify.local.json` are in `.gitignore`. Do not commit them.
- The app fetches user supplied docs URLs on the server. `lib/url-guard.ts` allows only `http` and `https` URLs. It blocks loopback, private, link-local and unspecified IPv4 and IPv6 addresses, both literal addresses and DNS results. It follows redirects manually and checks every hop, up to 10 redirects. Each fetch has an 8 second timeout and a 500,000 byte download cap.

## Project structure

```text
app/
  page.tsx              Main page: run the test and view the report
  runs/page.tsx         Saved runs for the signed-in user
  r/[id]/page.tsx       Public report by share link
  components/           Sign-in, save, and report components
  api/
    tests/route.ts      Writes and checks the 12 questions
    answer/route.ts     Agent answers a question from the docs
    lesson/route.ts     Writes the short lesson from the lesson half
    grade/route.ts      Grades an answer against its key facts
    ping/route.ts       Checks that Bedrock is reachable
lib/
  bedrock.ts            Bedrock model setup (keyless)
  backend.ts            Amplify backend client
  url-guard.ts          Safe fetching of docs pages
  leak-check.mjs        Overlap check between lesson and hidden facts
  lesson-trim.mjs       Lesson length trimming
  structured.ts         Structured model output helper
  saved-run.ts          Saved run helpers
migrations/             SQL for the runs table and get_run function
scripts/                Tests and the lesson experiment
amplify.jsonc           Amplify Gen 3 config
```

## Cost to run

TODO: real numbers

## Known issues

New Amplify Gen 3 deployments currently get AccessDenied when calling Bedrock through the integration. This is tracked in aws/aws-cli#11168 (https://github.com/aws/aws-cli/issues/11168).

## Built with

Built with Kiro and the AWS Agent Toolkit `aws-amplify` skill.

## License

MIT. See [LICENSE](LICENSE).
