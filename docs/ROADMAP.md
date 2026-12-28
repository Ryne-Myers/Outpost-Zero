# Outpost Zero development roadmap

Baseline: main branch, HTML title v0.9.1 — Economic Rebalance, blob d10efc87ea57c4f78a543d77452cb583fe98bb8d. The recovered v0.9.2 Resource Logistics HTML is now committed on develop (161f584db6d58984ab5d5e0710a3311cb21f28eb). Main remains v0.9.1; do not claim v0.9.2 is deployed until reviewed and released.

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
