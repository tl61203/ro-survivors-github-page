---
version: 1
slug: "ro-survivors-frontend-2026-12-02-standalone-pvp-js"
primary_target: "ro-survivors-frontend-2026-12-02/standalone-pvp.js"
related_targets: ["ro-survivors-frontend-2026-12-02/standalone-party-ui.js","ro-survivors-frontend-2026-12-02/standalone-party.css","ro-survivors-frontend-2026-12-02/standalone-town.css"]
---

# PvP entry port

Operate: port the merged irons163 PvP experience into upstream dev. Preserve upstream co-op speed confirmation, world-boss behavior and local saves. No deployment or visual-system replacement.

## Direction contract

THESIS: The south-gate player can find quick PvP beside quick co-op and choose an actual 1v1 or 2v2 character-equipment match.

OWN-WORLD: Inherit the native blue beveled RO windows, pale dialog surfaces, pixel scenery and existing buttons. Retain the fork's established composition.

STORY: Choose quick battle or create a private PvP room; wait with cancellation; ready up; load and count down; fight on separate team battlefields; read the result and return to town. Keep fair-build controls hidden.

FIRST VIEWPORT: Quick co-op and PvP share the upper shortcut group. On phones they stack above the minimap, clear the place heading and leave NPC prompts free. Native dialogs show format, roster and primary action. The signature interaction is automatic matched departure after all clients load; the countdown is the only added timed presentation.

FORM: seed: none (pinned). User: “PvP 入口可以從irons163發pr到上游嗎”. Code-led extension using existing UI and art; no new raster assets.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance. This ordinary extension preserves the incumbent system and does not create or rewrite DESIGN.md.

## Verification

Ported merged fork PRs 48 and 60 onto upstream dev 998eccb. Six viewport sizes checked for the existing entry and format selector; 1v1 result and desktop/mobile solo and premade queue states also inspected. The finish review requested one truthful-copy fix for solo cancellation; its verdict scored that fix resolved and returned ship for that scope. The incumbent visual system is preserved; no new raster assets or DESIGN.md change.

624 unit tests, deployment checks, character 1v1 and premade quick 2v2 flows passed. The latter verifies cancellation preserving the duo, automatic departure, locked snapshots on reconnect, save isolation and elimination/return. Existing detector findings remain unchanged and unsuppressed. The unmerged fork PR67 background-combat fix is a disclosed functional follow-up, outside this merged-code port.
