# Agent entry point

Read `DESIGN.md` before changing code. It is committed with this repository and contains the stable
design rules, settled contracts, verified invariants, and error code contract. Local notes in
`.agents/` are scratch material and are not authoritative.

Use plain prose in documentation. Do not use em dashes, en dashes, arrows, emojis, decorative
symbols, section signs, or heavy emphasis. Prefer short sentences and ordinary words. Keep code and
file paths in backticks.

The core rules are short. No implicit defaults. Strict modular TypeScript with discriminated
unions. Invalid input is an error. Breaking changes are allowed. Core owns the rules and adapters
read Core state. Prefer composition over inheritance and avoid speculative abstraction. Use named
constants instead of repeated literals.

If `DESIGN.md` is missing, follow these rules and ask before inventing new contracts.

## Named constants in source and tests

Use the exported const objects for every fixed value, in implementation code and in tests. Commands
use `CommandType` and `CommandOrigin`. Built in names use `FunctionName`. Errors use `ErrorCode`.
Hidden policies use `HiddenValueBehavior`. Numeric modes use `NumericMode`. Write
`type: CommandType.SetValue` and `origin: CommandOrigin.User`, never `type: 'SET_VALUE'` or
`origin: 'USER'`. The same rule applies to repeated numbers that already have a named constant.

Before finishing any change, scan the full diff for quoted strings and repeated numbers that match
a named constant. Replace them before running `pnpm run check`.
