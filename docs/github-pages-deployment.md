# GitHub Pages Deployment Guide

Status: **prepared, not enabled.** The workflow and site files are in the repository. Enabling Pages is an owner action in GitHub settings.

## What is prepared

- `.github/workflows/pages.yml` publishes the contents of `website/` with GitHub Actions.
- `website/.nojekyll` stops GitHub Pages from running Jekyll on the static files.
- The site has no build step. All pages and `styles.css` use relative links, so they work under the project subpath `https://<owner>.github.io/<repo>/`.
- No custom domain is configured. There is no `CNAME` file, and no domain is assumed.

## Workflow triggers and permissions

- Runs on a push to `main` that changes `website/**` or `.github/workflows/pages.yml`.
- Can also run by hand with `workflow_dispatch`.
- Uses these permissions only: `contents: read`, `pages: write`, and `id-token: write`.
- Uses official GitHub actions: `actions/checkout@v4`, `actions/configure-pages@v5`, `actions/upload-pages-artifact@v3`, and `actions/deploy-pages@v4`.
- Does not use secrets and does not run repository code.

## Exact owner steps to enable it

Do these steps only after you approve the change.

### 1. Put the files on the default branch

1. Review and merge the pull request (or push these files) into `main`.
2. Confirm that `.github/workflows/pages.yml` exists on `main`. `workflow_dispatch` and the push trigger only work from `main`.

### 2. Enable GitHub Pages with GitHub Actions as the source

1. Open the repository on GitHub.
2. Go to **Settings** → **Pages**.
3. In **Build and deployment**, open **Source** and select **GitHub Actions**.
4. Do not select "Deploy from a branch". This site is in the `website/` folder, which is not a valid branch source.

If the repository is inside the `miz-bangladesh-labs` organization, also check:

- **Organization Settings** → **Pages** (or member privileges): allow Pages creation if an org policy blocks it.
- **Organization Settings** → **Actions** → **General**: allow the GitHub-owned actions listed above.

### 3. Check Actions permissions

1. Go to **Settings** → **Actions** → **General**.
2. Make sure Actions are allowed and GitHub-owned actions are allowed.
3. The workflow sets its own `pages: write` and `id-token: write` permissions. The default read-only token setting is fine.

### 4. Run the workflow

Option A, manual run:

1. Go to the **Actions** tab.
2. Select **Deploy website to GitHub Pages**.
3. Select **Run workflow**, choose branch `main`, and confirm.

Option B, automatic run:

1. Push a change under `website/` to `main`.
2. The workflow starts by itself.

If environment protection rules exist for `github-pages`, open the run and click **Review deployments** → **Approve**.

### 5. Confirm the deployment

1. Wait for the workflow to finish with a green check. The **Deploy static website** job shows the `page_url`.
2. Open the site URL:
<<<<<<< HEAD
   - Current URL: `https://habibbrox2.github.io/made-in-zinjira/` (repository `habibbrox2/made-in-zinjira`)
   - After the planned owner rename to the `miz-bangladesh-labs` organization: `https://miz-bangladesh-labs.github.io/made-in-zinjira/`
=======
   - Before the planned owner/repo rename: `https://habibbrox2.github.io/specweft/`
   - After the planned rename: `https://miz-bangladesh-labs.github.io/made-in-zinjira/`
>>>>>>> 15740072c13e02e55e3921ee2cc92c067512f166
3. Check these pages and links:
   - `/` (home)
   - `/about.html`
   - `/made-in-zinjira.html`
   - `/index-bn.html`
   - `styles.css` loads and the navigation links work.
4. If the repository is renamed, re-check **Settings** → **Pages** and use the new URL. The old URL can redirect for a time, but do not rely on it.

### 6. Turn on HTTPS

1. Go to **Settings** → **Pages**.
2. Under **Enforce HTTPS**, tick the box.
3. If the box is not available yet, wait for the certificate to be issued, then try again.

### 7. Custom domain (only after the owner picks a domain)

Do not add a domain before the owner approves it.

1. Add `website/CNAME` with one line: the domain name (for example `example.org`).
2. Go to **Settings** → **Pages** → **Custom domain**, enter the same domain, and save.
3. At the domain registrar, add the DNS records shown by GitHub on that settings page (A/AAAA records for the apex domain, CNAME for `www`).
4. Wait for the DNS check to pass, then enable **Enforce HTTPS**.
5. Update links in the README and organization profile after the domain works.

## Troubleshooting

| Problem | Fix |
|---|---|
| Workflow is not listed in the Actions tab | Make sure `.github/workflows/pages.yml` is on `main` and Actions are enabled. |
| Error: `Get Pages site failed... verify that the repository has Pages enabled and configured to build using GitHub Actions` | Set **Settings** → **Pages** → **Source** to **GitHub Actions**. |
| Deploy step fails with 403 or not found | Confirm Pages is enabled, the org allows Pages, and the workflow keeps `pages: write` and `id-token: write`. |
| Run waits for approval | Open the run and approve the `github-pages` environment deployment. |
| Site shows 404 | Check the run finished, the URL includes the repository name, and `website/index.html` exists. Wait a few minutes and reload. |
| CSS or links fail | Confirm the artifact path is `website` and pages use relative links. |
| Old URL fails after repository rename | Use the new owner/repo URL and re-check **Settings** → **Pages**. |

## Disable or roll back

- To stop publishing: **Settings** → **Pages** → **Unpublish site**. The source files stay in the repository.
- To stop automatic deploys only: remove or disable `.github/workflows/pages.yml` (needs owner approval).
- Website deployment is static only. It does not touch npm, application data, or the MCP server.
