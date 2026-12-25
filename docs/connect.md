# Connect your AI

Any AI app that speaks [MCP](https://modelcontextprotocol.io) can edit in Fulato Studio. You use the account and the model you already have.

## The easy way

1. Start the studio and open **Connect AI**.
2. Press **Connect** beside your app: Claude Code, Codex, Cursor, Antigravity, Gemini CLI, Claude desktop, Windsurf or VS Code.
3. Restart that app and ask for a video.

The studio changes only its own entry in the app's settings and keeps a copy of the old file.

## As a plugin

A plugin also brings the skill that teaches the AI how to edit.

**Claude Code**

```bash
claude plugin marketplace add mahbub9179/fulato-studio
claude plugin install fulato-studio@fulato-studio
```

**Codex**

```bash
codex plugin marketplace add mahbub9179/fulato-studio
codex plugin add fulato-studio@fulato-studio
```

**Gemini CLI**

```bash
gemini extensions install https://github.com/mahbub9179/fulato-studio
```

**Antigravity**

```bash
agy plugin install <the fulato-studio folder>
```

The plugin does not install the studio itself. Follow the [install guide](install.md) first.

### When there is a new version

The tools come from the studio that runs on your computer, so they are always as new as the studio. Only the skill in the plugin is a copy. Every AI app brings a new copy in its own way, and sees one only when the version number changes, which happens with a release:

| App | How the plugin is updated |
| --- | --- |
| Claude Code | `claude plugin marketplace update fulato-studio`, then `claude plugin update fulato-studio@fulato-studio`. To let it happen by itself: `/plugin`, **Marketplaces**, `fulato-studio`, and turn on auto-update. It is off for marketplaces that are not Anthropic's |
| Codex | `codex plugin marketplace upgrade fulato-studio` |
| Gemini CLI | `gemini extensions update fulato-studio`. Gemini CLI looks at the newest release by itself |
| Cursor | A marketplace that imports the repository has **Enable Auto Refresh** |
| Antigravity | Run `agy plugin install <the fulato-studio folder>` again after the studio was updated. Its guide names no other way for a plugin from a folder |

This is what the guides of these apps said in December 2026. We have not tried every one of them with a second version yet.

## Any other app

Add an MCP server with this command. The app starts it, and it starts the studio when that is not running.

```json
{
  "mcpServers": {
    "fulato-studio": {
      "command": "node",
      "args": ["<the fulato-studio folder>/connect/bridge.mjs"]
    }
  }
}
```

An app that connects by address uses `http://127.0.0.1:8770/mcp` and a key. Make the key in **Connect AI**; it is shown once.

## Good requests

Say what you have, how long it should be, where it will be shown, and what matters most.

- "Make a 40 second reel from D:\Trip. Start with the jump into the water. Big yellow captions, happy music."
- "Cut this interview to three minutes. Keep the story about the first shop. Put her name on screen when she first speaks."
- "Match the colors of all clips, a little warmer, and keep skin natural."
- "Watch this video and make mine move the same way." The AI measures the cuts and the rhythm, and uses your own pictures and words.
- "I don't like this title. Something hand-drawn, in green."

## Work together

- **Watch.** Each change appears on the timeline while it happens. The flower flies to the item that is being changed and says what is done there. The page is locked for that time, so that you don't get in each other's way.
- **Stop.** **Stop** at the top right ends the work and opens the page at once. It asks for a second press, so that a slip can't end it.
- **Leave notes.** Open **Notes**, write on a moment of the film, and ask your AI to read them.
- **Undo.** Every group of changes by the AI is one step of Undo.
- **Decide on the export.** Turn on **Ask me before the final export** in Connect AI.

## Your own rules

Under **My rules** in Connect AI, write what you always want, such as "captions in white, two lines at most" or "nothing may cover a face". Every AI app gets these rules with every video.

## Take the access away

In Connect AI you can disconnect one app, remove a key, or pause all AI editing.

## If it does not work

- **The only tool is `studio_setup`.** The studio is not installed yet, or it could not start. Start it by hand and restart the AI app.
- **The app shows no tools.** Restart it completely. Check that `node -v` prints 22 or higher.
- **You moved the studio's folder.** Start the studio once from the new place and press Connect again.
