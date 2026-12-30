# iPlayground Website

🍎 The official website of iPlayground.

## Quick start

Start the 2027 website with Node.js and Corepack.

```bash
cd 2027
yarn install --immutable
yarn dev
```

Open `http://localhost:5173/` in a browser. If the `yarn` shim is unavailable,
run `corepack yarn install --immutable` and `corepack yarn dev`.
Vite serves the site locally. Azure Static Web Apps serves the preview without a frontend build.

For the 2026 website:

```bash
git clone https://github.com/iplayground/iplayground.github.io.git
cd iplayground.github.io/2026
npm install
npm run dev
```

For legacy year websites that have a `dev` folder:

```bash
git clone https://github.com/iplayground/iplayground.github.io.git
cd iplayground.github.io/{year}/dev
yarn install
yarn start
```

## Build and deploy

Pushes to `feature/2027` update the [2027 preview](https://preview.iplayground.io/)
on Azure Static Web Apps (`stapp-website-preview` in `rg-website`). The
[workflow](../.github/workflows/azure-static-web-apps-icy-ocean-0915dac00.yml)
copies only `2027/index.html` and the optional `2027/assets/` directory into
`_site/`. Put public CSS, scripts, images and fonts in `2027/assets/`.
The GitHub Pages redirect in the repository root is independent of this preview.

For branch deployments, GitHub Actions uses OIDC with `id-website-preview`
and the repository variables `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` and
`AZURE_SUBSCRIPTION_ID`. The identity needs Reader access on the static web app.
The workflow selects the first ready custom domain or the Azure deployment URL
if none is ready. It verifies the homepage and uses the verified URL for the
workflow summary and push notifications via `DISCORD_WEBHOOK_URL`, if configured.
Same-repository pull requests targeting `feature/2027` get a separate preview.
Find its URL in the workflow summary. Closing the PR removes the preview.
Forks cannot access the Azure deployment secret and skip deployment.

The 2026 website has no build step. It is deployed directly from `2026/` as raw
HTML/CSS/JS via GitHub Pages. To check it locally before deploy:

```bash
cd iplayground.github.io/2026
npm run dev
```

Then commit and push from the repository root:

```bash
cd ..
git add 2026
git commit -m "Update 2026 website"
git push
```

For legacy year websites that have a `dev` folder:

```bash
cd iplayground.github.io/{year}/dev
yarn build
cd ..
git add .
git commit -m "your commit"
git push
```
