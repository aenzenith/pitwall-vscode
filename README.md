<div align="center">
  <img src="resources/icon.png" width="112" height="112" alt="">
  <h1>Pitwall for VS Code</h1>
  <p>
    <b>Every open editor window, its dev server and its Claude session, in one panel.</b>
  </p>
  <p>
    <a href="https://marketplace.visualstudio.com/items?itemName=aenzenith.pitwall-vscode"><b>Install</b></a> ·
    <a href="https://github.com/aenzenith/pitwall">Pitwall for the desktop</a> ·
    <a href="https://pitwall-dev.app/docs/vscode-extension">User guide</a>
  </p>
  <sub>Free and open source · VS Code, Cursor and VS Code Insiders · English and Turkish</sub>
  <br><br>
  <sub><a href="README.tr.md">Türkçe</a></sub>
</div>

<br>

<p align="center">
  <img src="media/panel-dark.png" width="380" alt="The Pitwall panel: this window's project running, favourites and other windows' projects with their servers and Claude marks">
</p>

- **All your projects in one list:** this window's folders, your favourites and the projects of
  every other open window. A click on a row brings its window to the front.
- **Dev servers without terminal tabs:** start, stop and restart them from the row or the status
  bar (`⌘⌥D` · `Ctrl+Alt+D`). A busy port moves the project to a free one, and a crashed server is
  started again.
- **Know when Claude is done:** an orange dot marks a project where Claude finished or waits on
  you, and a breathing ring shows while it works.
- **Opens your app:** `↗` opens `APP_URL` from `.env`, or `https://<folder>.test` for a Laravel
  project.

Every command, setting and icon is in the [user guide](https://pitwall-dev.app/docs/vscode-extension).

## Pitwall for the desktop

The extension works on its own. [Pitwall](https://github.com/aenzenith/pitwall) is its desktop app
for macOS, Windows and Linux: it follows every Claude Code and Codex session on the machine,
wherever it was started, and tells you the moment one waits on you. With both installed they work
as one: a server started in the editor shows up in the app, and one started in the app runs in the
window that has the project open.

[Download the app](https://github.com/aenzenith/pitwall/releases/latest) ·
[Website](https://pitwall-dev.app)

## Install

Install it from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=aenzenith.pitwall-vscode).
In Cursor, take the `.vsix` from [releases](https://github.com/aenzenith/pitwall-vscode/releases)
and install it:

```bash
code --install-extension pitwall-vscode-<version>.vsix
```

## Privacy

Pitwall reads only the last lines of Claude Code's session logs and the status of its running
sessions, on your machine. Nothing is sent anywhere, and nothing in `~/.claude` is changed.

## Development

```bash
npm install
npm run typecheck
npm test
```

Press **F5** in VS Code to launch an Extension Development Host.

## Licence

MIT
