// Package lang embeds the UIL language reference that is handed to agents.
package lang

import _ "embed"

//go:embed LANGUAGE.md
var Spec string

// Starter is written to app.ui for new projects.
const Starter = `app "My App" device=ios
theme
  primary #5B5BF0
  accent #FF7A59
  font Inter
  radius 14

screen Welcome
  col p24 g16 hf jc
    icon sparkles size=48 c=primary
    h1 : Describe your app
    text c=muted : Tell your agent what to build in the chat. Screens appear here as it works.
    btn "Get started" full lg
`
