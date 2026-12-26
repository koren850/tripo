# Helping

Thank you. Good ways to help: say what confused you, report a bug, read through a [translation](translations/README.md),
or send a change.

## Say what is wrong
Open an issue with what you did, what you expected and what happened, plus your phone or browser. **Leave out real
trips, links and names:** issues are public. If `npm run demo` shows it too, say so, because then it is easy to find.
Security problems: [SECURITY.md](SECURITY.md).

## Before you build something big
Ask in an issue first. The app stays small on purpose. It will not become a route planner, a booking or budget app, a
chat, or a hosted service ([what it is not](README.md#what-it-is-not)).

## Set up
Node.js 22.19 or newer (`.nvmrc`), and git.
```sh
npm run demo                          # the app with an invented trip (the first time it runs npm ci for you)
npx playwright install chromium       # once, for the browser tests
```
To work on the app with your changes showing at once: copy `.dev.vars.example` to `.dev.vars` and fill in a setup secret
of 20 characters or more, run `npm run dev:worker` in one terminal and `npm run dev` in another. Open
http://localhost:8787/setup for the passkey and a first trip. Then work at http://localhost:5173: changes in `web/` show there
at once.

New to a word like *slug* or *epoch*? [Words](docs/CONTRACTS.md#words). [AGENTS.md](AGENTS.md) has the rules for the code (for people too), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) where
things are, and [docs/CONTRACTS.md](docs/CONTRACTS.md) what the parts agree on. More on one part: [the
API](docs/API.md), [the connector](docs/CONNECTOR.md), [the app](docs/APP.md).

## Before you send it
```sh
npm run format                        # lays out the code; the check on GitHub refuses anything else
npm run lint                          # a few rules that find mistakes (.oxlintrc.json)
npm run typecheck && npm run typecheck:server
npm test
npm run build
npm run check:repo                    # images, and addresses in commits
test/api.sh                           # the server
test/local.sh                         # the app in a real browser: some minutes
```
What each test checks, and how to run only some: [docs/TESTING.md](docs/TESTING.md).

- One change per pull request, with a test that fails without it.
- Test data is invented. No real people, places' reviews, photos or trips.
- Commit with GitHub's private address (GitHub → Settings → Emails → *Keep my email addresses private*). The check
  refuses others, because addresses in commits stay public for ever.
- New texts in the app are plain English and go through `t("…")`.
- Changed a screen that is in a picture? Take that picture again: `npm run screenshots -- --only=<name>`. Renamed a button?
  `npm test` says which guide still has the old name.
- Comments say why, in plain words: a sentence on its own line, and each `@param` on a line below it.
- Did an assistant write it? Fine. Read it, run it, and say so.

By sending a change you agree that it is published under the [AGPL-3.0](LICENSE).

## Settings of the repository (for the maintainer)
Set by hand on GitHub, once:
- *Settings → Advanced Security:* private vulnerability reporting (SECURITY.md sends people there), secret scanning with push
  protection, Dependabot alerts.
- *Settings → Rules:* `main` can't be deleted or force-pushed, and a pull request needs the checks of `ci.yml`.
- *Settings → Actions → General:* the workflow token only reads, and workflows of outside contributors need approval.
- *Settings → General:* the social preview is `static/social.png`.
- Your own account: two-factor sign-in, and *Keep my email addresses private*.

## Releasing (for the maintainer)
1. `npm version <new version> --no-git-tag-version`, and commit it. The version and the tag must match: `npm run update`
   goes by them.
2. All checks on GitHub are green. `node scripts/translations.mjs` and `node scripts/notices.mjs` have nothing left to
   do.
3. After a visible change: `npm run screenshots`. Look at every picture, then add the lines it prints to the list in
   `scripts/check-repo.mjs`. Keep the old lines: old pictures stay in the history. All pictures in `docs/` together stay
   below 9 MB, and one recording below about 600 KB. The tour (`docs/shots/tour.mp4`) also needs
   [ffmpeg](https://ffmpeg.org), and may be larger. Its words stand in the [guide](docs/GUIDE.md#the-tour) too.
4. `git tag v<version>`, push it, and write the release notes for people who use the app. Say first if they must do
   something.
