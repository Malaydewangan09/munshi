<p align="center"><img src="public/munshi.svg" alt="Munshi, a pixel bookkeeper with an orange cap and blue glasses" width="120"></p>

<h1 align="center">Munshi</h1>

<p align="center">He keeps your year's hisaab: what you said, against what you did.<br>
<a href="https://munshi-year.vercel.app">Live demo</a> (test login: admin / admin) · <a href="prompts">Prompts</a> · <a href="test">Tests</a></p>

<p align="center"><img src="docs/landing.png" alt="Munshi landing page with a preview of the app" width="820"></p>

A munshi is the bookkeeper who writes down every rupee and remembers who promised what. This one is an honest year-in-review assistant. It reads what you said (journal, resolutions, retros) against what you did (calendar, expenses, project log), finds patterns, turning points and blind spots with the evidence for each, and turns them into a plan you can keep and a story you can share.

## Try it in two minutes
1. Open [munshi-year.vercel.app/app](https://munshi-year.vercel.app/app) and sign in with admin / admin.
2. Click "open Meera's year" (a made-up sample), or type a few lines about your own year in the "No files?" box, or drop your own files.
3. Overview: each promise is stamped kept, broken or no proof. Click one to see the dated records behind it.
4. Findings: push back on one with something untrue, for example "those were personal plans, not work". Munshi keeps the finding when the records say otherwise.
5. Ask "Which months drained me most, and why?", then open Plan and Story.

<p align="center"><img src="docs/app.png" alt="Munshi overview for Meera's year: 4 promises, 0 kept, one promise opened to show the records behind it, and weekends worked month by month" width="820"></p>

## Why
The problem: "Build a GenAI-powered assistant that turns a person's or team's year into honest, insight-rich reflection... with every insight tied to specific evidence and a plain admission when the evidence is thin."

Meera, 31, a freelance designer in Pune, feels her year was exhausting but cannot say why. Her journal and retros say "no weekend work" five times. Her calendar has 18 weekend client events from August to December. Munshi shows her that, kindly, with the records side by side.

## Architecture
```mermaid
flowchart LR
  F["Your files<br>.txt .ics .csv"] --> P["Browser<br>parse into dated records<br>j-3, c-41, e-12"]
  P -->|records + private flags| H["handler.js<br>headers, rate limit, validation"]
  H --> S["services/year.js<br>evidence check, thin flag,<br>privacy filter, plan cap"]
  S --> M["model.js<br>prompt file + JSON schema"]
  M -->|first| G["Groq<br>gpt-oss-120b, Whisper"]
  M -.->|fallback| C["Cerebras<br>gpt-oss-120b"]
  M -.->|then| X["Gemini Flash, then Groq gpt-oss-20b"]
  S -->|first step search| T["Tavily<br>links from search results only"]
  M --> V["schema.js<br>check, retry once"]
  V --> S
  S -->|checked findings| P
```
Every model answer passes through code before you see it: the shape is checked against the schema, every cited record id must exist in your input, and the story is scanned for anything marked private.

## How it works
1. **Bring**: type what you promised yourself (each line becomes a "said" record), or upload `.txt` notes, `.ics` calendar, `.csv` expenses or activity, project logs, retros. Or load Meera's sample year. Files are parsed in the browser into dated items with ids (`j-3`, `c-41`). Mark any item private.
2. **No files? Just talk**: type or speak (Hindi or English) what you meant to do and what happened. `prompts/talk.md` turns it into dated said and did records, capped at 40, dates kept only inside the review year. Findings built on them say "by your own account" and never claim a calendar or bank statement you did not give.
3. **Overview**: one promise per row, stamped kept, broken or no proof, with every date it was said. Opening a row shows the dated records behind it. Below it, a 12-month strip counted in code (weekend events, spend) with the two heaviest months marked.
4. **Analyze**: the model (Groq first, then Cerebras, Gemini and a smaller Groq model as fallbacks) returns patterns, turning points and blind spots. Code drops any cited id that is not in the input and marks a finding "thin" when it rests on fewer than two records, or when a blind spot lacks either side.
5. **Ask**: any question, typed or spoken in Hindi or English. Per-month counts (events, weekend events, spend) are computed in code and given to the model as facts.
6. **Challenge**: push back on any finding. The model revises or keeps it with a reason. Revised findings keep their id and get a new version that records why.
7. **Plan**: the number of goals is capped in code by the promises actually kept this year. "Do the first step for me" runs a live web search (Tavily) for a goal or a broken promise and shows the result links as returned, with no model writing them. "Add check-ins" downloads an `.ics` file with a quarterly Munshi check per goal for next year (`public/lib/checkins.js`, RFC 5545 escaping and line folding).
8. **Story**: private items, and any finding that cites one, are removed before the model sees anything. The story is then scanned for private ids and phrases, and held back if one appears.

## Requirements map
| Problem statement asks for | Where |
|---|---|
| A person's or team's year | "Whose year" switch changes how prompts address the user (`whose`) |
| A year without exports | "Just talk": a typed or spoken account becomes dated records (`prompts/talk.md`) |
| Journal notes, calendar exports, expense or activity CSVs, project logs, retrospectives | `public/lib/items.js` parsers, sample files in `public/sample/` |
| Patterns, turning points, blind spots | `prompts/analyze.md`, three separate sections in the UI, plus a month strip and said-vs-did ledger computed in code |
| Every insight tied to specific evidence | Ids cited by the model are checked in `services/year.js#checkEvidence` and shown as quotes |
| Plain admission when evidence is thin | Code-enforced `thin` flag plus month counts, shown as a "Thin evidence" badge |
| Ask anything, e.g. "which months drained me most, and why?" | `prompts/ask.md`, text or voice, tested with that exact question |
| Challenge or reshape conclusions | `prompts/challenge.md`, versioned findings |
| Realistic plan for the year ahead | `prompts/plan.md`, goal count capped by promises kept, exported as calendar check-ins |
| Shareable story that leaves out anything marked private | `prompts/story.md`, private data stripped before the call and scanned after |

## Prompts
One prompt per job in `prompts/`, each with a role, input, task, rules ordered Must / Must not / Should avoid, output and one example. Output shape is enforced with each provider's JSON mode and the schema in `*.schema.json`, and checked again in code (`schema.js`), with one retry on a malformed answer.

## Evaluation criteria
| Criterion | Where |
|---|---|
| Code quality | Small single-job modules: `handler.js` routes, `start.js` local server, `validate.js` boundary checks, `services/year.js` rules, `model.js` model client (one fallback chain for every step), `public/lib/items.js` parsing. Named constants, typed errors, zero dependencies |
| Problem alignment | Requirements map above |
| Security | Sign-in checked in constant time against env vars, signed HttpOnly SameSite=Strict session cookie with expiry and no server state, login rate limited, CSP, HSTS, frame and referrer headers, rate limit, allowlist validation of every field, user data fenced in `<user_input>`, private data never sent to the story prompt, key only in env, internal errors never reach the client |
| Efficiency | Parsing and counting in code, one model call per action, identical input answered from cache, web searches cached, a spoken question transcribed once, prompt files cached, 25s timeout, stateless server, input capped at 500 items |
| Testing | `npm test`: 68 tests, Node built-in runner, no network |
| Accessibility | Semantic sections and headings, labelled inputs, `aria-live` results, focus moves to findings, keyboard-operable voice input, evidence marked by text not colour alone, light and dark contrast, reduced motion |

## Run
```
export GROQ_API_KEY=...      # and/or CEREBRAS_API_KEY, GEMINI_API_KEY
export TAVILY_API_KEY=...    # optional, for "do the first step for me"
export DEMO_USER=admin DEMO_PASSWORD=admin SESSION_SECRET=$(openssl rand -base64 32)
npm start      # http://localhost:8080
npm test
```

## Not done yet
- Nothing is saved between visits. Findings live in the page.
- The rate limit is in memory per instance.
- Calendar parsing reads start date and title only. Recurring events are counted once.
