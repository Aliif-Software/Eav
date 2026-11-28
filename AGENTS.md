# Agent entry point

The working contract lives in `.agents/DESIGN.md`. The active defect list and PR sequence live in
`.agents/REFACTOR_PLAN.md`. Both files are ignored by git. Read them before changing code.

Use plain prose in documentation. Do not use em dashes, en dashes, arrows, emojis, decorative
symbols, section signs, or heavy emphasis. Keep code and paths in backticks.

The stable rules are no implicit defaults, strict modular TypeScript, errors instead of silent
coercion, breaking changes allowed, Core owns the rules, composition over inheritance, no
speculative abstraction, and named constants instead of repeated literals.

If the ignored files are missing, follow these rules and ask before inventing new contracts.
