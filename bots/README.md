# Bot personas — how to define a bot

Hermes implements a **Bot as a Hermes profile**: each bot has its own
`config.yaml`, memory, skills, and a **SOUL.md** under
`~/.hermes/profiles/<bot>/` (in this Docker deployment, `/opt/data/profiles/<bot>/`).
SOUL.md is the bot's identity — slot #1 of its system prompt.

## How the shared SOUL + per-bot files work

There is **one SOUL.md per profile** (no native include), so "shared base +
per-bot" is achieved by **rendering** each bot's SOUL.md as:

```
bots/SOUL.shared.md     ← the house voice (identity/style/defaults)
+ bots/<bot>.md          ← this bot's persona card (may override sections)
⇒ /opt/data/profiles/<bot>/SOUL.md
```

A persona card is written in the same `# Identity / # Style / # Defaults`
schema. A section you re-declare in the card **overrides** the shared section
(later content wins for that heading); sections you omit are inherited from
the shared base. Keep the shared voice in `SOUL.shared.md`; keep role-specific
behavior in the card.

For the **default (when no bot selected)** profile, use `bots/default.md`,
whose card adds only the "primary assistant" identity on top of the shared base
and replaces the stock Hermes SOUL entirely.

## Rendering

Written out, a bot's SOUL.md looks like:

```md
<contents of bots/SOUL.shared.md>

<!-- ---- bot: <name> ---- -->

<contents of bots/<bot>.md>
```

`render-bots.sh` concatenates the shared base + `bots/<bot>.md` into
`host-workspace/bots-rendered/<bot>/SOUL.md` (gitignored) so you can copy into
a live container, and `${HERMES_HOME}/profiles/<bot>/SOUL.md` for volume seeds.
If you ever want a bot NOT to inherit the shared voice, give it a standalone
`_standalone` card (its own full SOUL.md) — see `_bot.template.md`.

## Creating the bot (live)

```bash
# 1) create the profile (opens an isolated profile dir)
docker compose exec hermes hermes profile create <bot> -m <model> ...
# 2) place the rendered SOUL.md
docker compose exec hermes sh -c \
  'mkdir -p /opt/data/profiles/<bot> && cp ./bots-rendered/<bot>/SOUL.md /opt/data/profiles/<bot>/SOUL.md'
# 3) it appears in the desktop Bots tab next boot
```

## Persona card schema

| Section | Purpose | Example |
|---|---|---|
| `# Identity` | who the bot is, its role, its expertise | "You are the systems engineer for the user's Radeon homelab." |
| `# Style` | how it sounds / communicates | "Concise; lead with the command, then the why." |
| `# Defaults` | how it behaves, tools it leans on, guardrails | "Always verify with real output; cite sources in research work." |

Keep cards tight (30–90 lines). A card is a persona, not a task list — routines
and cron live elsewhere (`hermes cron`, bot Routines).

Used by: local-hermes bot profiles. See Hermes docs: `/user-guide/bot-mode`,
`/user-guide/features/personality`, `/user-guide/which-file-does-what`.
