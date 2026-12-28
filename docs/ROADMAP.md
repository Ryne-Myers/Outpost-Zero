# Outpost Zero development roadmap

Baseline: v0.9.3 — Economic Evolution merged into main via PR #1 (27dfa2c34bcb3ba61b5ea6690fb6f0dbee70d6f0). Automated validation passed; actual Pages deployment and device playtesting remain unverified. v0.9.4 development stays on develop.

## Workflow
- main: stable release; develop: integration; feature/*: individual changes.
- Review changes through pull requests. Export saves before release. Keep the existing storage key and migration compatibility unless a deliberate migration is tested.
- Run node tests/gameplay.cjs before merging. Use node tests/gameplay.cjs --hours=6 or --hours=24 for longer simulations; use --hours=168 or --hours=720 for extended runs. Results are policy-dependent, not predictions of every player's experience.
- Do not merge or deploy automatically. Verify the GitHub Pages deployment settings independently.

## Initial source audit
The game is currently one HTML file (~153 KB), with an inline simulation engine and UI. Source contains 18 discipline definitions, 16 material types, seven facility types, eight base manufacturing recipes, a prerequisite-based technology tree, mining/energy/research, mastery projects and synergies, recipe weights/targets/tooling, exploration and modular fleet systems, relics, population and planetary environmental systems, Cryos and additional world definitions (Vulcan, Eden, Nexus), cargo routes, defense patrols, planetary legacy and stellar projects, temporal boosts and conditional AI rules. Presence in source is not proof of correct gameplay or complete implementation of the original design.

Risks to investigate:
- Offline catch-up uses one-second ticks with a 24-hour cap, contrary to the eventual unlimited-offline design; benchmark before optimizing.
- Production multipliers and shared manufacturing throughput need policy-based balance tests, particularly steel dependency, raw material accumulation, storage caps and energy constraints.
- Reserve enforcement: fleetPay uses total inventory; audit manual versus automated callers to ensure automatic consumption never bypasses reserves.
- Save migrations and later state wrappers are coupled to initialization; test older saves and full round trips.
- Global state, inline rendering, and repeated wrappers make changes risky. Extract pure simulation modules incrementally only after tests establish parity.
- Several systems remain simplified: confirm full planned universe, ascension, modular infrastructure, automation and offline behavior against the design before marking them complete.
- Mobile layout, touch behavior, actual deployment and long-running performance require browser/device tests.

## Priorities
1. Reconciled v0.9.2 on develop: surplus conversion into infrastructure kits, eligible construction discounts, and reduced idle equipment power draw. Verify regression results and review before merging.
2. Establish repeatable engine tests and measure baseline progression across active, casual, industrial, science, exploration, optimizer and inexperienced policies. Report unlocks, construction, inventories, shortages and deadlocks; retain representative old saves without committing personal player data.
3. Tune economy against agreed goals: meaningful early upgrades; shifting bottlenecks; no single universally best build; viable recovery from bad decisions. Do not arbitrarily inflate costs.
4. Improve resource inspector, logistics, and operational controls using playtest feedback.
5. Separate data, simulation, persistence and rendering with parity tests; improve offline efficiency and save migrations.
6. Build a polished mobile colony interface and complete remaining gameplay depth in playable milestones. Optional community features remain post-core; no pay-to-win.

## Release gate
Syntax and headless smoke tests pass, save round-trip and migration pass, no negative/non-finite resources, no overallocated CU, pause/reserve controls respected, regression comparisons reviewed, mobile smoke test completed, player approval before merging to main. A failed or unrun test is not a pass.

## Automation design audit — v0.9.3 source (approved principle: automate the work, not the gameplay)

| System | Assessment | Next action |
|---|---|---|
| Passive discipline operations, CU allocation, recipe weights and stock targets | Fits: player defines production and trade-offs | Retain; explain shortages and capacity |
| Smart idle power and surplus kits | Fits: routine efficiency, bounded inventory, opt-in conversion | Retain |
| Scientific investment | Mostly fits: optional capped project, but commits to ten ranks with no selected stopping rank and can compete with research | Add target rank and objective material protection; stop at target |
| Basic auto-build | Too broad: chooses affordable facilities indefinitely, prioritizes computing/storage with no player-defined stopping level | Require a selected facility and target level, with explicit scope and completion report |
| Conditional rules | Mostly fits: explicit targets and conditions; build rules repeat without target level and route rules may re-enable a route the player stops | Bound build rules by target; respect explicit manual route stop; preserve explicit one-time research rules |
| Suggested-research recipe guidance | Too broad: automatically chooses the first reachable technology by tree order and changes recipes repeatedly | Recommendations remain read-only; only plan production for a pinned player-selected objective; stop on completion, preserve original recipe preferences, show blocking requirements |
| Population autonomy | Fits if bounded: explicit activation, growth limited by housing, food and habitability | Retain, consider player-selected population target; separate from permanent autonomy achievement |
| Planetary cargo routes and auto-upgrades | Mostly fits: player chooses route, world and mode, with level caps | Add delivery demand and fuel budget; expose world targets earlier and allow pausing without losing ascension eligibility |
| Stellar infrastructure automation | Fits with limits: explicitly enabled per world, targets bounded | Retain; show costs, goal and completion |
| Mastery projects | Fits: explicit training selection and finite completion; currently requires manual stop after completion | Make completion visible, offer optional resume of previous activity chosen before training |
| Expeditions, fleet dispatch, patrols, colony launches, doctrine, specialization, relic upgrades, stellar projects and ascension | Fits: manually chosen strategic actions, time passes offline, discoveries and irreversible decisions require player action | Preserve player authority; do not add autonomous exploration encounter choices or ascension |

### Acceptance criteria for future automation
- Player chooses objective, scope, permissions and stopping condition. Suggestions alone cannot change production or spend materials.
- Automation respects activity pauses and protected reserves; irreversible actions remain manual. Manual spending is distinct from automatic spending.
- Stop or report when the objective completes or is blocked. Do not silently select the next strategic goal. Manual override must be honored.
- Show progress, completion, blocked dependencies and meaningful decisions on return; avoid forced daily check-ins, artificial waiting or punitive offline outcomes.
- Test target completion, pause, reserves, manual override, migration, offline parity and conflicts among automation systems; measure meaningful decisions, not only unlock speed. Human engagement requires playtesting, not just simulations.

### Implementation order
1. Explicit research objective and bounded facility upgrades (migrate existing broad permissions conservatively; never discard progress).
2. Research investment stopping rank and resource conflict handling.
3. Return-session summary and visible automation blockers.
4. Review planetary routes and autonomy budgets. Keep existing strategic actions manual.
