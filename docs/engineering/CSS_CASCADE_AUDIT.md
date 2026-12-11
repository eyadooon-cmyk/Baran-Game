# BARAN CSS Cascade Audit

## Purpose

BARAN has a large stylesheet surface and a substantial inline-style history. A selector can appear in several files, media queries, and inline style blocks. That makes a seemingly small visual fix easy to override later in the cascade.

The audit parses every tracked `.css` file and every `<style>` block in tracked HTML pages with PostCSS. It records:

- Same-selector, same-property declarations that disagree in the same at-rule context.
- High-risk conflicts involving admin controls, layout, sizing, spacing, visibility, overflow, transforms, and stacking.
- Overrides that differ only because they occur in different media/supports/container contexts.
- Repeated identical declarations.
- Exact file and line locations for each finding.

## Safety policy

This is a read-only diagnostic. It never rewrites or deletes CSS. Repeated selectors are not automatically dead code: they may intentionally express responsive states, component variants, or cascade overrides.

The release gate fails only when a stylesheet cannot be parsed. Conflict counts are published as an artifact for review; they are not yet a merge blocker because the existing codebase has a large inherited cascade surface.

## How to use the report

1. Open the `baran-css-cascade-audit` artifact from the Release safety gates run.
2. Start with `highRiskConflicts`.
3. Check each occurrence's file, line, and at-rule context before changing a rule.
4. Prefer consolidating one component's styles behind a single owner and a regression test.
5. Keep media-specific behavior separate when it is intentional.
6. Never delete a rule based only on selector repetition.

The mobile admin touch-target work is an example of why this matters: a lower-specificity rule did not override the legacy control sizing. This audit makes conflicting declarations and their exact sources visible before the next visual change.
