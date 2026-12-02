# CI gate inventory (#1214)

`required-workflow.ts` is the approved command inventory for the existing CI jobs, including job names, order, dependencies and conditions. Job ID/name are stable required-check identities. Single-line run steps and aggregate build commands are validated in order, including setup, release, and report steps. Only the Firefox manual smoke is dispatch-only; flaky diagnostics are intentionally non-blocking. Failure aggregation is required for coverage and release. Artifact collection may run after failure.

Workflow triggers include pull requests, pushes to main/develop and manual dispatch. Top-level permissions are read-only. Existing actionlint / CI audit handles action pinning and other security policies. Context story discovery includes src/contexts. Knip and architecture checks keep existing contracts.

Intentional changes to CI commands or triggers require updating the approved inventory in the same reviewed PR, with evidence that the replacement covers the old contract. This cannot prevent an adversary with permission to modify both workflow and verifier; CODEOWNERS/ruleset review is a separate trust boundary. Branch protection has not been modified. CLI negative fixtures cover bypassed steps, failure propagation and story discovery. Runtime CI results must be recorded before acceptance.

## Required checks (ruleset, verified 2026-12-02 via GitHub API)

The repository ruleset for `develop` (ruleset id 13234086, read via `GET /repos/haruto-yamada1/TABBIN/rules/branches/develop`) requires these status checks: `Lint & Type Check`, `Verify Build`, `Run Vitest Tests`, `React Doctor Score 100`, `Dependency Review`. The first three are job names of jobs whose step contracts this inventory fixes (`lint-typecheck`, `verify-build`, `run-tests`), so renaming those jobs would break the required-check binding. The classic branch-protection endpoint was not readable with the current token (HTTP 403), so only the ruleset view is confirmed.
