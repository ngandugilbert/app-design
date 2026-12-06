# App Design

A desktop app (Wails + React) for designing mobile apps with **your own local AI agents**.
Agents connect over the [Agent Client Protocol](https://agentclientprotocol.com) (ACP), write
compact `.ui` files, and the canvas re-renders on every save while you watch. Comment on any
element; comments go to the agent as tasks and its reply comes back into the thread.

## Running

```bash
wails dev          # live development
wails build        # → build/bin/app-design.exe
cd frontend && npm run gallery   # renderer-only gallery of examples/*/ *.ui
go test ./internal/...           # ACP protocol round-trip test (fake agent)
```

Open any folder as a project. App Design writes `app.ui` (if no `.ui` files exist) and
`.appdesign/` (language reference, `comments.json`, `chat.json`). Try `examples/fitness`.

## Agents

Configured in **Settings** (any ACP agent over stdio; runs with the project as cwd).
Presets: Claude Code (`npx -y @agentclientprotocol/claude-agent-acp`), Codex
(`npx -y @zed-industries/codex-acp`), Gemini CLI (`gemini --acp`), Copilot
(`copilot --acp --stdio`), OpenCode (`opencode acp`), Cursor (`cursor-agent acp`).

The client advertises `fs.readTextFile`/`fs.writeTextFile`, so agents that route edits through
the client update the canvas instantly; a 250 ms file watcher picks up edits made with the
agent's own tools. The UIL reference is delivered as an ACP system prompt when the agent
supports `sessionCapabilities.systemPrompt`, otherwise it's prepended to the first turn.
Reads and in-project edits are auto-approved (toggle in Settings); everything else asks in chat.
Writes outside the project folder are refused.

## UIL — the design language

Indentation-based, one element per line, no JSON:

```
screen Home
  bar "Today" large act=bell
  col p16 g16
    row g12
      Stat "Steps" "8,432" icon=footprints
    list
      each "Run|5 km|footprints" "Yoga|20 min|flower"
        item "$1" "$2" icon=$3 trail=chevron
    btn "Start workout" icon=play full lg to=Workout
```

`btn "Start workout" icon=play full lg` is 36 characters. A typical JSON equivalent
(`{"type":"button","label":"Start workout","icon":"play","fullWidth":true,"size":"large"}`) is
about 85. Rich built-ins (`item`, `bar`, `tabs`, `list`, `section`, `seg`…), `def` components with
`slot`, and `each`/`rep` repetition keep whole screens to a few hundred tokens. Full reference:
`internal/lang/LANGUAGE.md` (also in-app via the book icon).

## Layout

| Path | What |
|---|---|
| `internal/acp` | ACP client: JSON-RPC over stdio, agent process, permissions, fs |
| `internal/lang` | Embedded UIL reference + starter file |
| `agents.go` `project.go` `config.go` | Wails-bound backend: sessions, file watcher, settings |
| `frontend/src/engine` | UIL parser → expander (`def`/`each`/`rep`/`slot`) → React renderer |
| `frontend/src/ui` | Canvas (pan/zoom, select, comment pins, prototype mode), chat, comments, code drawer |
| `frontend/src/state` | Store + actions (event wiring, prompt queue, comment↔agent loop) |
