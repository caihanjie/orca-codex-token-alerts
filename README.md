# Codex Token Alerts (Orca plugin)

Shows the `codex-token-sync` reminders in Orca without OS desktop notifications.

- Runs a trusted worker on the Orca desktop machine (install on the Mac where Orca's UI runs).
- Polls `~/.local/state/codex-token-sync/alert.json` every 30 seconds (or `$XDG_STATE_HOME/codex-token-sync/alert.json`).
- Updates a status bar item:
  - hidden when there are no alerts;
  - warning "N Codex token expiring" or danger "N Codex token expired" otherwise, with the reminder text in the tooltip.
- Adds a **Codex Token Alerts** right-sidebar panel.
- Shows the three managed accounts on this Mac with expiry time / status (valid, expiring, expired), last sync time and last refresh time, all formatted in Beijing time (`Asia/Shanghai`).
- Per-account buttons call `codex-token-sync.py --fetch-account <email>` (sync newest token without refreshing) or `--refresh-account <email>` (explicit refresh on 5090).

## Install on the Orca desktop machine (Mac)

Prerequisite: `codex-token-sync` is installed and its hourly timer has written `~/.local/state/codex-token-sync/alert.json`.

From the Orca app's machine:

```sh
orca plugin install caihanjie/orca-codex-token-alerts
# or from a local clone:
# git clone https://github.com/caihanjie/orca-codex-token-alerts.git
# orca plugin dev load ./orca-codex-token-alerts
```

Then approve the plugin when Orca asks. The status bar item appears at the bottom right while alerts exist; the panel is in the right sidebar under "Codex Token Alerts".

## Development

```sh
orca plugin validate .
orca plugin test .
orca plugin check .
orca plugin dev watch .   # live reload into Orca
```
