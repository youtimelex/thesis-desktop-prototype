# VINi public React DOM setup

This package documents the checked React DOM baseline for the installed release. Read the release version and maturity through `vini://system/current`. Test accessibility and product behavior in the consuming application. Figma parity and native mobile/TV renderers have separate verification requirements.

The CLI installs matching versions of components, tokens and agent context. Import the published packages directly by their names. Inspect the project's package.json for the selected versions.

## Using the public Atlas

An agent can work from the [public Atlas](https://vini-atlas.twc1.net/) together with the
product's installed UI/token packages. Identify the exact installed names and versions,
compare the selected documentation with that release's public exports and declarations,
then follow the styles/provider guidance below using its published package names. A newer
Atlas page does not establish availability in an older installed package.

Build the product and verify the affected scenario at its actual running URL, including
applicable themes, layout and font assets. This route does not require Agent/MCP. The optional
Agent section below adds client-based contract and update queries; pending or mismatched MCP
verification does not block a successful Atlas/package/screen check.

At the start of each agent work session in a project using VINi through Atlas without MCP,
regardless of the task topic, check the current project's installed UI/token names and exact
versions against the published Atlas release and matching npm package metadata. For an
Atlas-only project this check does not require an Agent package, a setup receipt, or MCP.
Report a newer verified release and applicable notes when they cover the observed
installed-to-target transition. If exact notes are unavailable, consult the published Atlas
history when accessible and identify any uncovered part of the transition rather than treating
one release's notes as the complete difference. If the history is unavailable, say so. If
the registry or metadata cannot be verified, report an unknown status when relevant, rather
than claiming that no update exists. A discovery failure alone does not block the task;
existing package, contract and selected-client alignment requirements still apply. The user can request an update separately; checking
does not install packages or change the project.

These are instructions for the next local candidate. They apply only when a client loads
and follows them during a task; merely opening a chat does not guarantee a check, and no
background notification service is implied. Already published packages and previously
installed instructions are unchanged until separately updated.

## Product context and page assembly

VINi is used in the domain of corporate video meetings and collaboration. Participants,
organizers and administrators may use different devices and have different responsibilities.
This is orientation, not a feature specification: the current task and accepted product decisions
define the actual users, roles, permissions, behavior and supported devices. Legacy wiki pages and
screens are not accepted UX references. Do not look up the wiki as a routine step;
consult a specific source when the task requires it.

Before building, establish the context of this specific page:

- Who uses it: role, experience and known permissions.
- Why they open it: expected outcome and main actions.
- What they work with: an object, collection, settings, media or event stream; data volume,
  rate of change and comparisons they need to make.
- How they work: frequent or occasional use, inspection, editing or control of an ongoing process.
- Under what conditions: device, input method, constraints, specified states and the scope and
  consequences of changes.

Extract this from the task, existing interface and accepted product decisions. For a small change,
consider only the affected context. No separate questionnaire, artifact or approval is required.
Ask only about unknowns that materially change the decision. Identify presentation assumptions;
do not invent permissions, save behavior, server effects or features.

Make a compact layout plan linking grouping, hierarchy, density, navigation and action placement
to that context. Conditional examples:

- Occasional configuration of dependent settings benefits from meaningful groups, nearby
  explanations and a clear scope for Save, when saving is part of the task.
- Repeated work across many objects benefits from comparable information and actions near their
  objects. Choose density using volume, frequency, device and available VINi variants together.
- Control of an ongoing process, such as a call, needs visible status and accessible frequent
  actions; secondary settings should not obscure the main work.
- Inspection of one object starts with its identity, state and task-relevant information, then
  details in a meaningful hierarchy.

These are contextual choices, not mandatory page templates. Different regions of a mixed screen
can need different compositions. A collection does not imply adding search, filters or bulk
actions; a form does not determine save behavior. Cards, dividers and accents must clarify the
content. Do not add a hero or decorative structure by default. Preserve the user's requirements,
accepted behavior and applicable VINi contracts when general design heuristics suggest otherwise.

Build with the installed public VINi API and Foundation tokens. Do not invent a new palette or
font, override component internals, or add unrequested features or platform support. Use concrete,
consistent words for actions, errors and empty states. Show pending, error, empty and success
states when they correspond to real behavior in the task; do not invent them as decoration.

After the final edit and before handing off for review, walk through the full user scenario
from the task yourself in the browser. Start from the user's usual entry point, perform the
actions in order, and compare what the interface shows with the expected results. For example,
after saving a setting, reopen the form and verify the saved value.

Check whether the information order supports the task, frequent actions are accessible, and
the scope and result of a change are clear. Check the narrow layout and keyboard path when
applicable. In the report, briefly record the path you completed and the result you observed.
If you could not complete the scenario, name the step where you stopped and what remains
unverified. A preview or check does not by itself establish product acceptance, accessibility
conformance or native platform support.

## Surface layers

| Role | Foundation token | CSS variable | Blue / Dark Alpha opacity |
| --- | --- | --- | --- |
| Opaque application backdrop | `theme/main/space` | `--vini-theme-main-space` | 100% |
| Workspace or Card | `theme/main/base` | `--vini-theme-main-base` | 4% |
| Secondary region | `theme/main/surface` | `--vini-theme-main-surface` | 8% |

Nesting alone does not require another fill.
Select and Combobox paint base over their own opaque space layer. Keep these layers inside
the components and avoid product CSS overrides. Resolve a variable with all four modes.

```json
{"id":"theme/main/space","modeByCollection":{"theme":"Dark Alpha","brand":"Blue","typography":"Desktop","fontTheme":"Granate"}}
```

## Typography

Search for a scoped text style with `search_ds` and pass its exact name to `get_token`.
Chat paragraphs and lists in `[data-chat-response]` inherit `desktop/body/regular/500`
(`.vini-text-desktop-body-regular-500`, 14px / 22px / 400) from Bubble. Supply semantic `<p>`, `<ul>` and `<li>` without restyling.
The body step `line-height/body/500` is 22px. The generic `line-height/500` is 20px.

## UI defect verification before review

1. **Reproduce the reported defect.** Before editing, open the original Atlas or product
   screen and repeat the action under the conditions where the user saw the defect.
   Record the screen, conditions, action, observed result and expected result.
2. **Verify the fix with a regression test.** Reuse or add a test and run the same test
   before and after the fix. Confirm it fails on the original version because of the
   reported defect and passes after the fix.
3. **Repeat the scenario in the browser.** After editing, return to the same screen in
   the same environment and repeat the user's actions. Compare the visible result with
   the expected result and check the interaction involved in the report.
4. **Share an interactive Storybook review.** Gather the relevant stories into one
   Storybook review. Open the link and verify that the stories are interactive. In your
   report, give that one working link and say what to open, what to do and what result
   to expect.

## Styles and root

Load once in the existing application entry, in this order:

```tsx
import '@vini-ds/tokens/fonts.css';
import '@vini-ds/tokens/themes.css';
import '@vini-ds/tokens/typography.css';
import '@vini-ds/ui/styles.css';
```

Wrap the existing application, preserving other providers:

```tsx
import { ThemeBrandProvider } from '@vini-ds/ui';

<ThemeBrandProvider theme="light" brand="vini" colorway="blue" typographyScope="desktop">
  <App />
</ThemeBrandProvider>
```

Check the selected release's package peer declarations and verification record for React and React DOM compatibility and the exact checked runtimes; `get_package_profile` supplies this context when using MCP. Keep the application's React and React DOM dependency declarations; do not downgrade them to match an old example. After installing VINi, check the lockfile and installed versions because the package manager can resolve dependencies again. Use matching React and React DOM versions and verify the actual product build and interactions. Its supported theme IDs are `light`, `dark`, `light-alpha`, `dark-alpha`; typography currently exposes only `desktop`. The provider owns the `data-theme`, `data-brand`, `data-colorway` and typography scope attributes. Keep the application's existing preferences when already configured. Other contexts require their own compatibility check.

The styles reference packaged fonts and icons. Let the bundler resolve their relative assets. CSS without its font resources is an incomplete setup. Do not open application HTML with `file://` as a preview.

## Components and composition

```tsx
import { Button } from '@vini-ds/ui';

<Button variant="primary" color="main" size="500" onClick={save}>
  Save
</Button>
```

Use public slots and props for content. The host owns business state and layout; VINi owns component internals. For an icon-only action supply an accessible name. Use the component contract and declarations for the exact API; a visual example alone is insufficient.

For a Material Symbols glyph in `Button`, pass its name as a string, for example `startIcon="edit"`.
The string applies the icon size for the chosen Button size. A plain `material-symbols-rounded`
span passed as JSX keeps the global glyph size even when a local component wraps it. Use JSX slots
for custom content such as SVGs or a VINi Loader. `review_source_usage` flags plain spans and simple
same-file function wrappers in these slots when it can identify them in the changed source.

## Patterns and examples

### Ownership and permitted changes

Keep these layers separate when interpreting an example or a requested change:

| Layer | Owns | Boundary |
| --- | --- | --- |
| Foundation tokens | Visual values and typography | A token supplies a value; it does not authorize overriding a component's internal styles. |
| Component | Its anatomy, appearance, interaction states and public API | Choose supported props and slots. Shared hover, focus, selected or disabled changes belong in the owning component. |
| Block composition | Arrangement of components, surrounding surface, spacing, sizing and responsive layout | Adapt this environment with Foundation tokens and the components' public APIs; retain their internal behavior and accessibility. |
| Pattern | Rules for a scenario, including lifecycle, validation, focus and recovery | A similar-looking block does not establish conformance to the complete pattern contract. |
| Application | Real data, permissions, routes, services and outcomes | Demonstration handlers, identities, links and results must be replaced with the product's defined behavior. |

For example, a rounded border around a table can belong to its surrounding block. Check the
installed Table API first. If no suitable variant exists, use a token-based outer container
without overriding Table rows, cells or states. Preserve native table semantics, horizontal
scrolling and visible keyboard focus; do not clip interactive content with a decorative wrapper.
A new runtime component is not required for this change. Repeated shared composition changes
belong in their shared source, not copied instance overrides.

### Availability before reuse

Read `vini://patterns` for the installed inventory, or call `search_ds` with an explicit `kinds: ["pattern"]`. Read the chosen `get_pattern_contract({ id, platform: "web" })` for its component bindings, lifecycle, validation, focus and known limitations. Not every package baseline includes a reviewed pattern; an empty inventory is intentional.

`vini://examples` lists the available public adaptations. If it reports `paginated: true`,
follow `firstPage` and each `next` link until all `total` entries have been read; do not
interpret the page header as the complete inventory. For a selected example's description,
component dependencies and limitations, read its bounded `vini://examples/{id}/details`.
For complete files, use the bounded manifest and parts described below.
The legacy `vini://examples/{id}` resource remains available, but its complete response can be
too large for a client to display. Copy only the selected example's files into an authorized
product change, retain its relative CSS import, and use the root/style setup above. Render the
supplied default component with the props named in the selected example. The existing
`form-transaction` uses `FormTransactionExample`; `sidebar-default` and `sidebar-compact` use
`SidebarExample` with `compact={false}` and `compact={true}`. The host decides its compact
breakpoint. Demonstration values and simulated outcomes are not production validation,
persistence or routing. The form reference uses secondary Button actions to preserve its
recorded contrast limitation.

### Reading complete example files

1. Read `vini://examples/{id}/details` for the chosen example's description, component
   dependencies, pattern associations, limitations and any source correspondence. Read
   `vini://examples/{id}/manifest` for its file inventory. If the manifest has
   `filePageUriTemplate`, read every page from zero through `filePageCount - 1`.
   If details report `paginated`, reconstruct the JSON from their part URI template and
   verify every part and the complete SHA-256 before reading it. Each file entry gives its name, language, byte
   length, SHA-256, encoding, part size, part count and part URI template. Compare their example
   ID, package version and baseline; use the exact names and part range from the manifest. The
   manifest is a file-integrity description; it does not replace the example's limitations.
2. Read every zero-based part using the `partUriTemplate` returned for that file. Older
   packages use `vini://examples/{id}/files/{filename}/parts/{index}`; larger catalogs can
   use an indexed file URI instead.
   Each response identifies the example, file, installed package version and baseline, and
   includes `index`, `partCount`, `partByteLength`, `partSha256` and base64 `content`.
   Both file `sha256` and `partSha256` use `sha256:<64 hex>` strings. The current part size
   is at most 1,024 bytes before base64 encoding. The server rejects a details, manifest or
   part response when its serialized resource envelope exceeds 4,000 bytes; this limit is not
   a measurement or guarantee of a particular client's output limit.
3. Decode each part's base64 content to bytes. Check the example ID, filename, package version,
   baseline, file length, part size/count and SHA-256 against the manifest; check each expected
   index and the actual decoded length and SHA-256 against `partByteLength` and `partSha256`.
   Reject missing, repeated, reordered, incomplete or inconsistent parts. Concatenate the
   bytes in index order, then verify the complete byte length and SHA-256 against the manifest
   **before** decoding UTF-8 or using the file. Keep binary resources as bytes; they are not UTF-8 text.
4. Obtain and verify every file listed for the selected example, including CSS and notices.
   Preserve the dashboard chart license notices; do not omit them to reduce response size.
   If a part or verification is unavailable, report the example as incomplete rather than
   using truncated content. Re-read the manifest if the connection or selected version changes.

The details, manifest and part resource templates change the MCP interface inventory. After
installing this interface, follow any reconnect action from `refresh_connection`, reconnect the
same project's MCP if required, and verify the new inventory and exact installed version through
the actual client. Older interfaces retain `vini://examples` and `vini://examples/{id}`; their
larger responses can be truncated by the client, so verify completeness before use. An independent
STDIO probe does not verify that client connection.

An example is available only when it appears in the installed inventory and its returned files
and dependencies can be used with that exact package set. A screenshot, an Atlas page, a story
export name or an entry in this guidance does not make it a package export. Check actual props
as well as export names: an existing Sidebar or Button export does not prove that a newer
variant is installed. If the server does not expose these resources, report that boundary and
use the available component contracts for an authorized composition; do not invent resource IDs.

The reduced Sidebar examples above are not the complete Application shell pattern. Likewise,
the form example demonstrates a transaction, not authentication. Preserve each example's
listed constraints and do not transfer a restriction from one reference to every product.

### Choosing a page composition

The following five source examples extend the three examples above in compatible packages.
Use them only when their exact IDs appear in the installed examples inventory; this guidance
does not establish that an older installation contains them. They are copied source files,
not exports of the UI package. Read all returned limitations and copy every listed file.

| Example ID | Supplied component and required props |
| --- | --- |
| `application-shell` | Default `ApplicationShellExample`, host-controlled `compact`. |
| `dashboard-inset` | Default `DashboardShellExample`, host-controlled `compact`, `panel={false}`. |
| `dashboard-panel` | Default `DashboardShellExample`, host-controlled `compact`, `panel={true}`. |
| `login-card` | Default `AuthenticationExample`, `story="CardLogin"`, `links` with `forgotPassword`, `signUp`, `terms`, `privacy`. |
| `login-split` | Default `AuthenticationExample`, `story="SplitLogin"`, the same required `links`. |

Atlas lists Application shell and Авторизация under Patterns. In MCP look under
`vini://examples` for `vini://examples/application-shell/details`,
`vini://examples/dashboard-inset/details`, `vini://examples/dashboard-panel/details`,
`vini://examples/login-card/details` and `vini://examples/login-split/details`.
The Atlas variants include `vini://examples/atlas-pattern-authentication-card-login/details`
and `vini://examples/atlas-pattern-authentication-split-login/details`.
Check the installed manifest for each example. In the full Atlas projection each dashboard
has six files including `SHADCN-LICENSE.txt`. Preserve all notices.

Both dashboards include `DashboardAreaChart.jsx`, its CSS module and
`DashboardAreaChart.licenses.jsx`. Declare `recharts@3.10.1` and `react-is` directly in the
application that copies the chart. Match `react-is` to the installed React version and preserve the notices.
Both login entries share one JSX/CSS pair and accept optional `linkTarget`, `onSubmit(event)`
and `onProvider(id)` callbacks. Provider IDs are `google`, `apple`, `sso` and `yandex`.
The package projection checks selected component exports and required variant values; the
consumer must still compile and inspect the exact package set after adaptation.
These entries do not register a new authentication pattern. Dashboard examples do not claim
the strict Application shell contract; the basic shell source does not add that machine
contract to the installed pattern inventory.

| Composition | Appropriate use and changes | Dependencies and required checks |
| --- | --- | --- |
| Basic application shell | Navigation around a work area. Change product labels, route data and content slots while keeping one active-route model. | Public Sidebar, Breadcrumb and related controls from the selected contract. Check active navigation, breadcrumb and heading agreement, wide/collapsed/compact behavior, menu dismissal and focus return. The application owns routing and permissions. |
| Inset dashboard shell | An overview with the working area inset beside navigation. Change the supplied data, card content and layout through supported APIs. | The example's Sidebar inset API, cards, typography and action controls; chart and table dependencies below. Check navigation, independent content scrolling, preserved header/navigation, and narrow layout. The dashboard illustration alone does not satisfy every Application shell lifecycle requirement. |
| Separate-panel dashboard shell | Navigation and work area presented as separate panels. Change surrounding layout and content without restyling Sidebar internals. | The exact installed Sidebar panel variant and header API, not merely the Sidebar export. Check both panels, collapsed and compact navigation, scrolling, focus and the same data controls as the inset dashboard. |
| Login in a card | A focused sign-in form on a surrounding application surface. Change copy, branding, permitted identity providers and product links. | Card, Field, Input, Button and typography. Preserve associated labels, required/email validation and password visibility. Check keyboard submission, provider actions and valid recovery/registration/legal links. These are form checks, not proof of authentication. |
| Login beside an image | The same sign-in task with a supporting image region. Change the image and surrounding layout while preserving form order and behavior. | The login controls and the supplied layout styles; the application provides the image and appropriate alternative text or decorative treatment. Check the card-login behaviors plus reflow, meaningful reading order and usable form width on a narrow screen. |

For either login composition, the application must define and connect actual submission,
identity-provider flows, loading, repeat-submit prevention, recoverable errors, retry, session
creation and the destination after successful authentication. Supplied callbacks or a local
success message do not implement these flows. Never treat demonstration links as product URLs
or use real credentials to test a disconnected example.

Dashboard metric cards, an area chart and a framed table are example-owned compositions, not
new generic VINi Metric, Chart, Widget or DataTable exports. The application defines units,
periods, comparisons and data meaning. Copying a chart source requires the charting dependency
and license notices listed for that source; a dependency used by the UI build is not automatically
a public component API or a direct dependency of the consuming application. Check range changes,
series identification, accessible data alternatives and narrow layout for the chosen chart.

For the table, preserve the defined selection scope, partial selection, sorting semantics,
status views, pagination and any local add-row action that the selected source actually provides.
The application supplies real row identity, data access and persistence. Check empty results,
page boundaries, selection across views/pages, keyboard use and scrolling inside the rounded
frame. Add loading or failure states only for real connected behavior; do not describe an
untested example state as implemented. An experimental server dashboard, its widget picker or
its resource meters do not establish a shared layout or scenario rule.

After adapting any composition, build with the installed packages and inspect the actual page
at the relevant wide and narrow sizes. Exercise the changed scenario and keyboard/focus path.
Report source availability, local checks, package delivery and product acceptance separately.

The first installation with this pattern interface changes the MCP inventory. A preceding supervisor can require reconnect instead of refreshing in place; follow that action, then verify the exact installed version and affected contract in the new connection. The old worker must not silently adopt an interface the client has not discovered.

## Agent

This section applies when the task chooses Agent/MCP. Its client checks are additional to
the public Atlas and installed-package route above; do not add or switch a shared MCP server
merely to complete that route.

For an existing project with manually installed direct `@vini-ds/ui` and
`@vini-ds/tokens`, the next CLI candidate can inspect `status`, then plan
`init --plan --adopt-manual` using the actual project and application roots. An explicit
`init --adopt-manual` preserves the existing entry and exact installed pair while installing
the matching agent, backing up affected files and recording the verified installation.
An incomplete pair, unsupported peers, incomplete static source graph or a shared symlinked
`node_modules` blocks the transition; do not change the linked target or use forced peer
installation. CSS/provider/font diagnostics describe source evidence, not proof of the live
page. This candidate route is not present in previously published CLIs. Verify the project,
app, package versions, generation and current native MCP connection separately after setup.

The package's `mcp.mjs` is a read-only local STDIO MCP server. It requires Node 20+, reads its installed context and does not fetch private GitHub content. The CLI prepares project-local configuration and Skill; the client still needs to load the trusted project and establish an actual MCP connection. Read `vini://system/current` and a component contract in that client to verify the connection. The public server does not expose internal product slices, release-upload tools, private Figma links or private update channels.

If the client forcibly terminates a managed connection during startup, the next
start can retire the orphaned startup lock when its owner is confirmed dead.
A live owner, an install or refresh transaction, or a lock with uncertain
ownership still blocks startup and requires inspection. Do not delete that lock
to force a connection.

At the start of each agent work session in a project connected to VINi, regardless of the task topic, if `vini://runtime/connection` is available, compare its projectRoot with the actual project and call `check_updates` once only if they match. If that resource is unavailable on a direct MCP, call `check_updates` once and compare its non-null canonical `observedProjectRoot` with the actual project's canonical path before interpreting the result. The field identifies the directory read by the check, not the chat or a managed connection; it does not support refresh or replace client-session verification. A missing or different path cannot establish this project's update status. Do not treat a connection from another project as this project's update check. Report a newer release only when the result confirms a newer version and verified metadata; describe `available.changes` only when it applies to the exact installed version. If it does not, consult the published Atlas history when available and make any uncovered changes explicit. Unavailable registry, inconsistent installation or an unknown comparison is not evidence of no update; disclose uncertainty when update status matters. Update discovery failure alone does not block the task, but existing package, contract and selected-client alignment requirements still apply. The check never installs or executes registry code and does not run in the background. The client may not load this instruction or invoke the agent or connection merely because a chat was opened. Previously installed versions need an update to receive this instruction. Upon a user request to update, review the exact CLI version's `update --plan`, then explicitly run `update`. Registry metadata does not verify installed tarball bytes or replace the product's build and checks.

When an exact target has already been selected, optionally pass `target` to `check_updates` as `{ "version": "…", "ui": "…", "tokens": "…", "agent": "…" }` with the exact version and published names. Its comparisons with installed packages, receipt, context and registry latest are separate; the supplied target itself is not independently authenticated. Without a target, the tool does not choose one for the user.

An update changes installed packages, but a running server or an already connected MCP client may still serve the previous version. Complete these checks separately:

1. Identify the server and project serving the user's existing application URL. Where the server is safely identifiable and its restart is authorized, refresh or restart that specific dev or preview server with its existing settings, reload the original URL, and exercise the affected component. A new temporary server does not verify the original page. Do not terminate an unknown process; if the server cannot be safely identified or controlled, state the action the owner needs to take and leave the page check pending.
2. Work in the actual client's project-local VINi connection. Older published launchers cannot update their running code: after installing the new launcher, reconnect that project MCP once. For a connection that exposes `refresh_connection`, read `vini://runtime/connection`, then call `refresh_connection` with `target` containing the exact selected `version`, `ui`, `tokens` and `agent` names already installed in this project. A compatible switch or same-release recovery affects only that connection; it does not install or fetch a release. If the interface cannot be verified or is incompatible, follow its reconnect action. If reconnecting is unavailable or has already failed to replace the old context, restart the specific client.
3. Through that same actual client connection, read `vini://runtime/connection`, `vini://system/current`, the affected `get_component_contract` and `check_updates`, then read `vini://runtime/connection` again. Both connection readings must have the same project root, instance ID, nonempty installation generation, connection revision and exact target version; all three intervening responses must agree with the chosen release, installed package names, versions and receipt. Repeat if anything changed between reads. A newer registry `latest` is a separate fact. If any reading is unavailable or differs, leave MCP verification pending and state the next action. A separate STDIO process only verifies that process.

After a package-name migration, the already published alpha.3 MCP may report a package/receipt mismatch because its running code still looks for the older import paths. Independently inspect the installed packages and receipt using the selected release's CLI. If they match, reconnect the project MCP and repeat the checks instead of reinstalling; if they differ, investigate the installation. The newer behavior does not change the already published alpha.3 process.

Report package installation, the original page check, and the chosen client's MCP check independently. For an update that includes Agent/MCP, call that complete route fully verified only when the installed set matches the chosen release, the original page and affected interaction have been checked, and all three MCP reads through one unchanged identified connection agree with that set. A successful build or standalone MCP check does not establish the others. An Atlas/package/screen result can be complete while optional MCP verification remains pending. Cancellation or disconnection may leave a request outcome unknown; never silently repeat it.

When using the public agent, install or update its version together with the matching component and token versions. The application's own build, tests and review remain necessary after an update. The agent context does not certify the installed dependency graph or silently change it.

### Checking list components in a running screen

When your installed MCP lists `validate_component_usage`, open the list in a browser and exercise two states. Import `captureComponentUsage` from the installed agent package's `./usage` export in your browser test driver. With Playwright, use `await paginator.evaluate(captureComponentUsage, 'paged-list')` on the visible navigation after switching to a page size that shows at least two pages. Apply a search with no matches, wait for its message, and use `await message.evaluate(captureComponentUsage, 'no-results')` on that exact message element, scoped to the result list. Pass each returned `sample` and the actual installed UI package's `uiVersion` to the MCP tool. The samples contain slot and destination comparisons without the product's URLs or search text.

Read each finding's component contract, correct the usage, rebuild and recapture both states. Verify a page link by opening it directly, reloading and using browser history. A skipped or inapplicable check leaves that scenario outside the reported coverage.

## Screen authoring with the installed catalog

Search for the product task with `search_ds`. Read the returned component or pattern contract, or the example details and file manifest. Examples can require direct dependencies and attribution. Use the product documentation for tasks, data and behavior.

For the changed consumer files, pass the result of `collectInstalledSource({ projectRoot, file })` from the agent package's `/source` export to `review_source_usage`. The local helper accepts optional TypeScript JS and PostCSS parsers, explicit project import replacements, approved exceptions, declared surface roles and changed line ranges. Run the product typecheck for the installed declarations. A skipped parser, a dynamic prop or an untested interaction remains open.

For TypeScript 7 the helper obtains a syntax tree and syntactic diagnostics from the project's installed native compiler. Its virtual project contains only the selected file, including for a configless JSX sample. Earlier JS compiler packages use their existing parser. If the native executable or the required API exports are unavailable, the result names the missing check. Keep the source review alongside the project typecheck and browser results.

Complete the browser walkthrough in [Product context and page assembly](#product-context-and-page-assembly). Use `review_screen` with the applicable list, form or monitoring scenario and pass observations from the walkthrough. For a narrow primary action, wait for fonts and evaluate `capturePrimaryAction` from the agent package's `/screen` export on that control. For the visible paginator and no-results message use `validate_component_usage`. Record a discovery miss with `prepare_feedback_case` and keep the returned replay with the task.

### Run the form self-review

Use Field for general composition. In `vini://patterns/form-transaction` standard text
fields require FormField with `controlId` and `renderControl`. A single enabled submit
normally uses primary. This reference requires secondary because of its recorded contrast
limitation. Explain the scoped exception in `secondaryActionReason`.

Start with `review_screen({uiVersion, scenario: "form"})`. Use the product's test preview and fixtures. The local runner uses the consumer's TypeScript, Playwright Chromium and axe-core installations. Keep the page, source entry and dependencies on the same build. Select the tsconfig that actually includes the changed form. For a configless JSX fixture pass `entry: "src/App.jsx"`.

In a local test driver that defines your form's readiness and state assertions, run:

```js
import { runFormReview } from '@vini-ds/agent/form-review';
const { directory, formRun } = await runFormReview({
  projectRoot: process.cwd(), url: previewUrl, outputDir: 'test-results',
  ready: waitForForm,
  states: [
    { id: 'initial', exercise: assertDefaults },
    { id: 'invalid', exercise: submitInvalidAndAssertError },
    { id: 'saved', exercise: submitEditAndAssertSuccess },
  ],
});
```

Use a fresh fixture in each state. Add named exercises for conditional sections, persistence after reload and recoverable failures when relevant. Each exercise must assert the expected outcome. Read the compiler log and each axe report, including its incomplete results. Open the wide and narrow PNGs from `directory` and inspect the rendered state. Pass `formRun`, the existing interaction evidence and `visualChecks: [{ image, outcome, evidence }]` to the same MCP tool. Refer to the exact PNG filename and describe what you observed. Fix actionable findings and rerun against the updated preview before handoff.

The axe `color-contrast` rule applies to product markup, including content nested inside VINi components. The runner exempts individual elements whose CSS module classes match the installed VINi stylesheet and where it finds no product appearance override. Other axe rules still apply to those elements. If the installed styles cannot be identified, the contrast rule runs on the entire page.

On initial form captures the runner identifies the rendered page backdrop at both widths automatically. For a list or monitoring screen, import `capturePageBackdrop` from `@vini-ds/agent/form-review`, call `await capturePageBackdrop(page)` on the resting preview in an isolated Playwright context, and submit the returned samples in `pageBackdrops` to `review_screen`. Supply the page without a selector or CSS policy. The helper tests which shell paints the visible margins and which semantic token drives its background. Review `page-backdrop/<width>` for the element, observed token and expected `main/space`. Obscured margins, unsupported paints or an unproven token remain open for inspection. Check working panels and secondary surfaces separately.

The initial form also checks every visible, enabled VINi Select with its default DOM slot. For a fixture state that reveals additional Select controls, set `reviewSelects: true` on the state and leave the listboxes closed after its exercise. The runner opens each listbox with Enter, scans the whole open page using axe-core (including the portaled list), sends Escape to the currently focused element and verifies that the listbox closes and focus returns to its original trigger. Read `select-open/*`, `select-axe/*` and `select-escape/*` in the MCP response and use the per-list axe report to check incomplete rules. On a screen reader, verify the control name, announced selected and focused options and the announcement after Escape.

The initial capture checks the rendered VINi Button variant of the single visible, enabled submit button in the form dialog or page. Read `primary-action-variant/*` in the report. Use `primaryAction: page => locator` on a state to identify the action if it is ambiguous or only enabled later. If the accepted form contract explicitly calls for a secondary main action, pass its reason in `secondaryActionReason`.

### Check an integrated chat

Whenever you introduce Chat or finish an authorized VINi update in an app that uses Chat, run the browser check before handoff. Read `vini://patterns/chat`, the installed component contract and the linked Atlas example. Identify every affected screen or mode in the app and open the routes users actually use.

Reuse the project's existing command if it builds the app and calls `reviewChat` from the installed agent package. Otherwise add the call to the existing Playwright Chromium workflow and run it. Give each screen a distinct name. Each `open({page, theme, width})` prepares deterministic data and opens a ready built preview. The defaults use fresh contexts in light and dark themes at ordinary and narrow widths.

```js
import { reviewChat } from '@vini-ds/agent/chat-review';

const targets = [
  { name: 'Assistant', historyName: 'History', composerName: 'Ask', question: 'Which records?',
    open: openAssistant, scenarios: [checkSourceDisclosureAndReturn] },
  { name: 'Channel', mode: 'conversation', submit: 'enter',
    composerName: 'Message', question: 'Ready', open: openChannel },
  { name: 'Create topic', mode: 'topic', submit: 'button', publishName: 'Publish',
    composerName: 'Title', question: 'Schedule', open: openNewTopic,
    publishedTopic: ({ page, question }) => page.getByRole('heading', { name: question, exact: true }) },
];
const report = await reviewChat({ browser, projectRoot: process.cwd(), targets });
const chatTargets = targets.map(target => target.name);
```

- Omit both options for the original `assistant` / `enter` workflow and report format. The runner checks history, immediate Escape and focus return, reopening the menu, Shift+Enter, Enter, a new `[data-chat-response]` with a paragraph and list item, measured typography and scrolling. Keep the source checks in product `scenarios`. Each scenario has an `action` and a `run({ page, record })` callback. Use `record(action, expected, actual)` for source disclosure, navigation and return, stop or retry as applicable.
- Choose `conversation` / `enter` for messages between people. Keep published text visible in ChatMessages. Shift+Enter must add a line without sending. Enter must add exactly one more matching message and clear the draft. The runner measures scrolling and composer position without waiting for history or a reply.
- Choose `topic` / `button` for a creation form. Supply the exact accessible button name in `publishName`. Return a Playwright locator for the published title from `publishedTopic`. It must identify the visible result text matching the draft, including any earlier matches. The runner clicks the button and requires one new match. The form can close on success.

Missing elements never change the mode. Other mode and submit combinations are invalid. For explicit targets keep the runner's `mode` and `submit` on every observation. The screen review lists only inapplicable steps in `notApplicable`. Missing or `not-checked` required steps stay in `pending` and real failures stay in `findings`.

Save the JSON report before asserting success so failed runs keep their evidence. Make the consumer command fail when `report.passed` is false. Call `review_screen` with `{ uiVersion, scenario: "chat", chatTargets, chatRun: report }`. Use the installed UI version and the names of all intended screens in `chatTargets`, including any screen the run could not reach. Include the screen, theme, width, action, expected and actual results from `findings` in the handoff. Report items in `pending` with the step that stopped and the reason. A build or an inspected screenshot leaves the browser interaction unverified. After a fix, rerun against the rebuilt preview.
