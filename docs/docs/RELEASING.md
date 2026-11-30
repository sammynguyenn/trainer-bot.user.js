# Releasing

## One-time setup

```bash
git init
git branch -M main
git add .
git commit -m "chore: initial import of Trainer Bot 1.0.0"
git remote add origin https://github.com/sammynguyenn/trainer-bot.git
git push -u origin main
```

## Every release

1. Bump `VERSION` in `trainer-bot.user.js` and `@version` in the metadata block — they must match.
2. Move the `Unreleased` entries in `CHANGELOG.md` under the new version heading with today's date.
3. Run `npm run lint`.
4. Commit and tag:

```bash
git add trainer-bot.user.js CHANGELOG.md
git commit -m "chore(release): 1.0.1"
git tag -a v1.0.1 -m "Trainer Bot 1.0.1"
git push origin main --follow-tags
```

5. Create the GitHub release:

```bash
gh release create v1.0.1 \
  --title "v1.0.1" \
  --notes-file CHANGELOG.md \
  --latest
```

Or use the web UI: **Releases → Draft a new release**, pick the tag, paste the changelog section, and
attach `trainer-bot.user.js` as a release asset.

## Checklist

- [ ] `VERSION` and `@version` match
- [ ] `CHANGELOG.md` has a dated section
- [ ] Lint passes
- [ ] Script loads and `diag().version` matches the tag
- [ ] Release notes are the changelog section, not "see commits"
- [ ] `trainer-bot.user.js` attached as an asset

## Version policy

- **MAJOR** — configuration key removed or renamed, probe method or global removed
- **MINOR** — new automation, new setting, new probe method
- **PATCH** — fix that keeps configuration and API compatible

Aliases (`__kuroProbe`, `kuroBotCfg`) count as compatibility shims: removing them is a MAJOR change.
