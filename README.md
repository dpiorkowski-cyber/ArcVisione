# ArcVisione

A self-hosted web app for creating [SillyTavern](https://github.com/SillyTavern/SillyTavern)
character cards with the help of an LLM. You talk to a guided creator. It asks questions, drafts
the card section by section, and you edit the result in a side panel. Then you save the card to a
gallery or export it as a PNG / JSON that SillyTavern can import.

The UI is available in English and Polish. The model can chat in one language and write the card
in another.

## Features

- **Creators** driven by YAML recipes (`recipes/`):
  - Big Card (a full interview, phase by phase), Quick Card, Small Card
  - Card Modifier (edits an existing card), First Message Builder, Card Compressor
  - User Persona creator
  - Open World: world cards with a lorebook, plus a lorebook entry generator
- **Card editor**: Description split into sections, alternate greetings, narrator fields
  (system prompt, post-history instructions), tags, image upload. Cards without an image get a
  generated monogram.
- **Export / import**: Character Card V2 (`chara_card_v2`) and V3 (`ccv3`) as PNG (tEXt chunk) or
  JSON, with an embedded `character_book`. SillyTavern cards and World Info files can be imported.
- **Lorebooks**: an editor with SillyTavern settings explained in plain language, a key tester
  that matches like SillyTavern, a review (lint) and a token budget.
- **Gallery** with search, tags and filters. Cards can be private, have version history and be
  forked with attribution.
- **Accounts**: new accounts wait for admin approval, and the first account becomes the admin.
  Content ratings are Safe / 18+ / NSFW. NSFW is only available to users who confirmed their age,
  and only with a local model.
- **Models**: a local OpenAI-compatible server (developed against
  [Lemonade](https://lemonade-server.ai)), a server in your Tailscale tailnet (admin only), or
  users' own API keys for OpenRouter, OpenAI and Anthropic (stored encrypted).
- **Mock mode**: the whole app works without a GPU, replaying recorded model answers from
  `tests/fixtures/`.

## Stack

Next.js 16 (App Router) + TypeScript, Tailwind CSS + shadcn/ui, next-intl, SQLite + Prisma 7,
Better Auth, Vercel AI SDK, zod, sharp, Vitest.

## Requirements

- Node.js 22.12 or newer
- pnpm (the version is pinned in `package.json` -> `packageManager`; `corepack enable` picks it up)
- Optional: a local LLM server with an OpenAI-compatible API and at least 32k context

## Getting started

```sh
pnpm install
cp .env.example .env      # then fill it in, see below
pnpm db:deploy            # create the SQLite database in data/
pnpm build
pnpm start                # http://0.0.0.0:3000
```

For development use `pnpm dev` instead of `build` + `start`.

In `.env` you need at least:

- `APP_ENCRYPTION_KEY` and `BETTER_AUTH_SECRET`: random 32-byte values, for example
  `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
- `APP_ORIGINS`: every address the app is opened from (for example
  `http://localhost:3000,http://192.168.1.10:3000`). Requests from other origins are rejected.
- `LOCAL_LLM_MODE=mock` to try the app without a model, or `LOCAL_LLM_BASE_URL` and
  `LOCAL_LLM_MODEL` for a local LLM server. With `NODE_ENV=production`, mock mode also needs
  `ALLOW_MOCK=true`.

The first account you register becomes the admin. Later accounts wait until the admin approves
them in the admin panel. In the admin panel you can also edit recipes and model settings without a
restart.

## Scripts

| Command          | What it does                     |
| ---------------- | -------------------------------- |
| `pnpm dev`       | development server               |
| `pnpm build`     | Prisma client + production build |
| `pnpm start`     | production server on port 3000   |
| `pnpm test`      | tests (Vitest)                   |
| `pnpm typecheck` | TypeScript check                 |
| `pnpm lint`      | ESLint                           |
| `pnpm db:deploy` | apply database migrations        |

`SKRYPTY/` contains Windows helper scripts to start and stop the server in the background.

## Security notes

The app is designed for a home network or a Tailscale tailnet, not for the open internet yet.
API keys are encrypted at rest and never returned to the browser. LLM calls happen only on the
server. Card visibility (private, rating) is enforced on the server in one place
(`src/lib/cards/visibility.ts`).

## Documentation

The design documents in `docs/` (architecture, plan, Open World design) are written in Polish.

## License

[MIT](LICENSE)
