# Thesis desktop project guide

## Scope and source of truth

This directory contains the desktop Thesis prototype. Start at [HANDOFF.md](HANDOFF.md)
and the five chapters in [docs/development](docs/development/).
The first development stage is transferring interface and behavior on demo data;
real integrations follow separately. Technology for the target client is not selected
by this handoff. Product questions that still need confirmation are listed in chapter 5.

Use the documented current implementation as the behavior reference. Do not treat
an unresolved question as an approved requirement or silently change its behavior.
Keep code, applicable tests and documentation consistent when an accepted rule changes.

## Running and data safety

- Run from this directory, bound strictly to `127.0.0.1:4192`.
- First check whether that server is already available. If absent, use `npm run dev`.
- Preserve existing browser data. Use `?preview=1` and separate browser contexts
  for checks; do not clear, move or silently migrate stored values.
- Use the explicit `tests/*.config.ts` listed in chapter 4. Inspect `baseURL`,
  `webServer` and `testMatch` before any additional suite. Default test discovery
  is not the acceptance specification.
- Build with `npm run build`. `npm test` runs `tests/model.test.ts`;
  select other model and browser tests according to the changed behavior.
- Do not reinstall dependencies or change VINi releases without a relevant task.
- Publishing requires an explicit request. Local changes do not automatically update Vercel.

## Product behavior

- There are no work tabs for multiple open records. A record retains Overview,
  Transcript and Assistant materials, an optional record list and properties, and a player.
- Preserve the originating context, filters, search, scroll, selected material,
  conversation position and appropriate focus when navigating and returning.
- A direct link or reload must not invent the originating search collection.
- Keep record source, workspace, folder, audience and Assistant sources independent.
- Moving a record does not duplicate it; changing workspace confirms audience
  consequences and clears the old folder. Deleting a folder preserves its content.
- Drafts are independent. Opening an exit/restart confirmation does not itself
  pause capture; only the selected action changes the draft state.
- Retain available previous/partial materials during processing. Mark stale
  summaries and retry only the appropriate failed phase.
- Assistant turns keep immutable source snapshots. Explicitly empty sources
  never broaden automatically. Stop/retry preserves the same question and snapshots.
- Dialogs and drafts remain independent. Record and global Assistant views refer
  to the same selected dialog object; matching one source does not justify migration.
- Hide answers whose used sources become unavailable. Do not fabricate utterance
  citations, exact timecodes, owners, members, deadlines or real access guarantees.
- Member selection is local demo data, not invitations or ACL administration.

## Implementation boundary

SSO, Thesis API, upload, conference agent, server authorization and
synchronization are simulated or absent. The browser Dictaphone saves new
microphone recordings locally. With the API enabled it transcribes audio during
capture and saves completed phrases with the draft. Finishing processes the
remaining audio, identifies speakers when available and generates a summary.
The Assistant API runs on local Vite when enabled and on Vercel for the public
Layero preview with daily request limits. It supports dictation and OpenAI
answers on both Assistant surfaces. The record
Assistant uses its own recording and the global Assistant uses its selected scope.
See [Assistant API](docs/assistant-api-plan.md) for scope and configuration.
Client guards and reducer actions are not a backend contract. Local export, clipboard, browser
sharing and printing have real browser effects as described in chapter 3.

<!-- BEGIN:vini-npm -->
For VINi interface work, use `.agents/skills/vini-ds/SKILL.md` and the project-local `vini-ds` MCP server.
<!-- END:vini-npm -->

Keep VINTEO Orange with neutral Main surfaces as the default appearance.
Preserve the red recording action and independent semantic status colors.
Settings use native VINi Card composition. The blue informational
Alert in the record list is a documented product exception. Use installed public
components, props, slots and tokens; verify the actual client MCP project identity
before interpreting its results as this project's contract.

## Updating a VINi component

1. Before changing the integration, open the complete relevant example in
   Atlas and exercise it in the browser.
   Review the surrounding composition and the full interaction sequence. Match
   the example's variant and public API to the VINi release installed here.
   [VINi Atlas](https://vini-atlas.twc1.net/)
2. Map the example's states, interactions and transitions to Thesis data and
   product rules. Use the installed component's public props and slots and
   connect its callbacks to the existing Thesis state, permissions and
   navigation. Cover every Thesis surface that uses the component. For
   `PromptComposer`, this includes the global Assistant and the Assistant in a
   recording.
3. Verify the resulting scenarios in the running prototype at
   `http://127.0.0.1:4192/?preview=1` in a separate browser context. Exercise
   applicable success, empty, loading, error, cancellation and recovery states,
   as well as keyboard focus and narrow layouts. Record the scenarios verified
   in the browser and any intentional differences from the Atlas example.
