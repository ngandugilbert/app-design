# App Design

A desktop app (Wails 3 + React) for designing mobile apps with **your own local AI agents**.
Agents connect over the [Agent Client Protocol](https://agentclientprotocol.com) (ACP), write
compact `.ui` files, and the canvas re-renders on every save while you watch. Comment on any
element; comments go to the agent as tasks and its reply comes back into the thread.

## Running

```bash
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0   # once
wails3 dev         # live development
wails3 build       # → bin/app-design.exe
wails3 package     # → bin/app-design-amd64-installer.exe (needs NSIS on Windows)
cd frontend && npm run gallery   # renderer-only gallery of examples/*/ *.ui
go test ./internal/...           # ACP protocol round-trip test (fake agent)
```

Open any folder as a project. App Design writes `app.ui` (if no `.ui` files exist) and
`.appdesign/` (language reference, `comments.json`, `chat.json`). Try `examples/fitness`.

## Accounts and cloud sync

Optional: everything works signed out. After signing in (Supabase email + password), **Save to
cloud** on a project uploads it, and it then syncs automatically. On another computer it appears
under **In your account**.

- The local folder stays the working copy (agents edit real files). Offline changes upload later.
- Synced: `.ui` files, `references/`, project skills, chat, comments, style and canvas layout.
  Files over 10 MB stay local.
- If a file changed on two devices, the local one is kept and the other is saved under
  `.appdesign/conflicts/`.
- Schema and row level security: `supabase/migrations/`. Sync engine: `internal/cloud`.
  Point at another Supabase project with `APP_DESIGN_SUPABASE_URL` and `APP_DESIGN_SUPABASE_KEY`.
- The session is stored in the user config folder, encrypted with DPAPI on Windows.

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

## Outside agents (MCP)

Agents that run outside App Design (Claude Code, Cursor, Claude Desktop, any MCP client) can link to a design and work on it. Turn it on in **Settings > Outside agents (MCP)**, then copy the setup for your agent from the same panel.

- The server listens on `127.0.0.1` only and needs the key shown in Settings. The address and key stay the same across restarts; **New key** revokes old configs.
- Tools: `get_design`, `list_designs`, `open_design`, `create_design`, `get_language`, `read_file`, `write_file`, `edit_file`, `delete_file`, `get_theme`, `list_comments`, `reply_comment`, plus the canvas tools (`view_screen`, `view_responsive`, `view_all_screens`, `view_design_system`, `list_screens`, `list_skills`, `get_skill`).
- Edits show live on the canvas, can be undone like your own, and return the current lint issues.
- Clients that only start servers as commands use the app itself as a bridge: `"App Design.exe" --mcp-bridge <url>` with `APP_DESIGN_MCP_TOKEN` set.

## UIL: the design language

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
| `agents.go` `project.go` `config.go` | Backend service the frontend calls: sessions, file watcher, settings |
| `frontend/src/engine` | UIL parser → expander (`def`/`each`/`rep`/`slot`) → React renderer |
| `frontend/src/ui` | Canvas (pan/zoom, select, comment pins, prototype mode), chat, comments, code drawer |
| `frontend/src/state` | Store + actions (event wiring, prompt queue, comment↔agent loop) |
