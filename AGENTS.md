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
