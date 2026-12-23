# Releasing fxtwitter-cli

## One-time setup

1. From a clean checkout of the merged `main` branch, run `npm ci`, `npm test`, and `npm pack --dry-run`. Confirm that the package contains only the intended files. Sign in with `npm login --registry=https://registry.npmjs.org/` and publish the first version (0.1.0) with `npm publish --registry=https://registry.npmjs.org/`. Complete npm's interactive verification. This bootstrap publish does not trigger a GitHub Release.
2. Set the repository Actions secret `CHANGESETS_TOKEN` to a fine-grained GitHub token for this repository with read/write access to Contents and Pull requests. The token lets the version PR trigger required checks. Keep npm credentials out of GitHub.
3. Restrict the GitHub environment `npm-publishing` to the `main` branch. Before the first automated release, configure an [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) for GitHub Actions, owner `Castor6`, repository `fxtwitter-cli`, workflow `release.yml`, and environment `npm-publishing`. Enable direct `npm publish`. Complete the first automated publish within two days of configuring trust or recreate the expired configuration.

## Routine releases

- Run `npm run changeset` for user-facing changes. Choose a version bump and commit the generated Markdown file with your PR. Skip this step for CI-only changes.
- After a merge to `main`, **Version packages** opens or updates the same-repository `changeset-release/main` PR. Review the version, lockfile, and changelog. To retry after fixing the token, run **Version packages** manually on `main`.
- Merging that PR authorizes publication. On a push to `main` that changes `package.json`, **Publish release** verifies that the commit merged the repository's Changesets PR and changed the version. It tests and installs the archive, publishes it via npm OIDC, verifies registry integrity, then creates a GitHub Release with the archive and `SHA256SUMS`.
- If the original workflow could not run, dispatch **Publish release** on `main` with the merged version PR number. Recovery builds the original merge commit and requires its version to match the current version on `main`.
- If publishing or finalization fails, inspect the logs and rerun only the failed jobs to reuse the original archive. A published version must match the archive's SHA-512 integrity. Investigate a mismatch before proceeding.

## CI

Require the GitHub Actions check `validate` on `main`. It aggregates the Ubuntu jobs on PRs and pushes to `main`. To include Windows and macOS, select **Actions → CLI → Run workflow**.
