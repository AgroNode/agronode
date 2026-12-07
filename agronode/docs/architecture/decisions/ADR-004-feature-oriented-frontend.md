# ADR-004: Feature-Oriented Modular Frontend

- **Status:** Proposed
- **Context area:** Frontend structure

## Context

The frontend is a growing React SPA. The existing technical folders are easy
to understand, but `DashboardPage.tsx` has accumulated most application
workflows. Future farm, zone, alert, notification, permission, and
administration features would increase coupling.

## Decision

Adopt a **feature-oriented modular SPA**, inspired by Feature-Sliced Design
dependency boundaries but without a full FSD implementation.

Use these top-level areas:

- `app` for bootstrap, routing, and providers.
- `pages` and `layouts` for route composition.
- `features` for user workflows.
- `entities` for stable domain models.
- `shared` for infrastructure and reusable UI.

Features expose public APIs through `index.ts`. Internal feature files are not
imported by unrelated features.

## Alternatives considered

- **Keep the layer-based structure:** simpler now, but feature coupling will
  continue to grow.
- **Full FSD:** strong boundaries, but too much convention for the current
  team and migration stage.
- **Full Clean Architecture:** useful concepts, but excessive abstraction for
  most React hooks and components.

## Consequences

- Feature ownership is clearer.
- Existing code will migrate incrementally.
- New modules must follow documented dependency rules.
- TanStack Query and realtime infrastructure remain shared, while feature
  behavior stays local to the feature.
