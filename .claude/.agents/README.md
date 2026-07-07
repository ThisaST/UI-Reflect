# UI-Reflect Agent Team

Six Claude Code agent definitions implementing an orchestrated agentic flow for building UI-Reflect.

## Install

Copy the `.md` files into your project's agents directory:

```bash
mkdir -p .claude/agents
cp ui-reflect-orchestrator.md schema-designer.md reflector-engineer.md \
   mcp-engineer.md bench-engineer.md qa-reviewer.md .claude/agents/
```

Also install the `ui-reflect-builder` skill (the .skill file from earlier) — the specialist agents read its reference files as their source of truth.

## The flow

```
You ("start phase 2")
  → ui-reflect-orchestrator: decomposes, posts todos, delegates
      → reflector-engineer: builds/edits code, returns files + test checklist
          → qa-reviewer: runs tests, checks invariants → APPROVE / REJECT
              → REJECT: findings go back to reflector-engineer verbatim
              → APPROVE: orchestrator integrates, marks todo done
  → orchestrator hands YOU the human test checklist (real pages, real numbers)
  → gate evidence collected → next phase
```

## Division of responsibility

| Agent | Owns | Never does |
|---|---|---|
| ui-reflect-orchestrator | planning, delegation, gates, integration | writing production code |
| schema-designer | packages/schema | touching reflector/MCP/bench code |
| reflector-engineer | packages/reflect-web | depending on Playwright tree processing |
| mcp-engineer | packages/mcp-server | omitting the untrusted-content envelope |
| bench-engineer | packages/bench | comparing only against strawman baselines |
| qa-reviewer | verdicts on everything | editing code |

## Typical session prompts

- "Use the orchestrator to start Phase 1 — scaffold the schema package."
- "Orchestrator: reflector crashes on Gmail, here's the stack trace — coordinate a fix."
- "Run Phase 4: have bench-engineer execute the 50-task sweep with the cheap model, then QA the report."

## Notes

- The orchestrator enforces phase gates (P1 schema fixtures → P2 edge cases → P3 e2e MCP transcript → P4 go/no-go benchmark → P5 publish). You can override, but it will state the risk.
- You remain the final quality gate: every integrated task ends with a checklist only you can run (real browser, real API spend).
- `model: inherit` means agents use whatever model your session runs; pin specific models in the frontmatter if you want (e.g. a cheaper model for qa-reviewer).
