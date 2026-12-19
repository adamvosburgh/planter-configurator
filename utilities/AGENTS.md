# Instructions for agents

A web configurator for modular street-tree planters in NYC, built with Brook. It follows the Kallax configurator (`adamvosburgh/kallax-configurator`, kallax.adamvosburgh.com): React, react-three-fiber, zustand, pdf-lib.

## Context lives in Adam's Obsidian vault

Vault: `/Users/akv2118/Documents/Obisidian-Personal` (on the MacBook Pro; spelled "Obisidian").

Before working here, read:
1. `AGENTS.md` at the top of the vault, then `_context/README.md`.
2. `_context/writing-and-working.md` (general preferences).
3. `_context/modular-planters/overview.md` (this project's context).
4. `projects/modular-planters/Planter Research Notes.md` (working plan, decisions, open questions) and `Planter Constraints.md` (what the DOT guidelines say).

Never open `notes-closed/` in the vault. When a lasting decision or change in status comes up, add it to `_context/modular-planters/overview.md` with the date, and decisions to the table in the research notes.

## Data folder

| Folder | What it holds | Git |
| --- | --- | --- |
| `data/original/` | Source data (e.g. Rhino `.3dm` models, GIS downloads). Downloaded data stays as received. Adam's own Rhino models are working files: edit them in place (Rhino autobackups), and only when Rhino has the file closed (no `.rhl` lock file). | ignored |
| `data/processing/` | Scripts and runbooks that turn original data into production data. | committed |
| `data/production/` | Data that ships in the production build of the site. | committed |
| `data/temp/` | Scratch: test datasets, intermediate files. | ignored |

## Working rules

- AI-generated documents (notes, runbooks, agent instructions like this file) go in `utilities/`.
- Don't `git commit` or `git push`. Adam commits his own work.
- Stop any dev server you start before the end of the turn.
- Give a heads-up before anything computationally heavy.
- Don't delete files; move them to `_to_delete/` and say so.
- Keep the interface spare. Don't add features that weren't asked for.
- Label assumptions where they are used, especially in calculations and dimensions.
