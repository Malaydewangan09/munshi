# Rules for this repo

Scored on: code quality and problem alignment (high), security and efficiency (medium), testing and accessibility (low).

## Code quality
- Simplest thing that solves the problem. No abstractions, options or hooks for hypothetical needs.
- One job per module and per function. Routes stay thin, logic lives in its own module.
- Functions under ~20 lines, at most 3 parameters, nesting at most 2 levels. Guard clauses and early returns.
- No comments by default. Only the non-obvious why, in one line.
- Closed sets are frozen constants or schema enums, never loose strings.
- Error messages are full sentences: what went wrong and what to do. Never show stack traces or raw upstream errors.
- Return empty arrays, never null. Do not mutate inputs.
- Named constants live in `config.js`. No magic numbers in logic.

## Security
- Secrets only from env. Never commit, log or echo them.
- Validate every request field at the boundary against an allowlist. Drop unknown fields.
- User text goes to the model inside `<user_input>` tags and prompts treat it as data.
- Render model output with `textContent`, never `innerHTML`.
- No new dependency without a stated reason.

## Efficiency
- One model call per user action. Retry once only when the answer breaks the schema.
- Every external call has a timeout. Every list or output has a size cap.
- Cache what does not change (prompt files). Stay stateless.
- Drop stale responses on the client: the latest request wins, not the last to arrive.
- Parse structured input (CSV, ICS, JSON) in code, not with the model. The model gets clean, capped text.
- No nested loops over user data where a Map or Set lookup works. No unbounded in-memory growth.

## Prompts
- One prompt per job in `prompts/<name>.md` with `prompts/<name>.schema.json`.
- Each has: role, input, task, rules (ask when unclear, refuse when out of scope, never invent facts), output, one example.
- Model output is checked against the schema in code before it is used.
- Never trust the model for a guarantee code can enforce: check cited ids exist, strip private data before the call, scan the output after.
- Prompt rules are ordered by severity: Must, Must not, Should avoid. Imperative, with numbers ("at most 5").

## Testing
- A test must be able to fail for a reason a reviewer cares about.
- Cover one happy path end to end, then the edges: empty, too large, wrong type, malformed model answer, upstream failure.
- No network in tests. Fake the model call.
- Do not test getters, framework behaviour, or near-duplicates with one value changed.

## Accessibility
- Real `button`, `label`, headings in order. No clickable divs.
- Every async view has four states: loading, empty, error with a next step, success.
- State is never shown by colour alone. Contrast at least 4.5:1, light and dark.
- Keyboard works for everything. Focus moves to new results.

## Before each submission (self-review)
1. Problem alignment: every requirement in the problem text maps to a working flow (README table).
2. Code: no dead files, no unused scaffold, no commented-out code, no TODOs.
3. Security: injection, secrets, input validation, error leaks.
4. Performance: timeouts, size caps, no repeated work.
5. `npm test` passes, deployed URL checked on a phone.

## Git
- Small one-line conventional commits (`feat:`, `fix:`, `test:`, `docs:`). One branch.
