# iPlayground Website

🍎 The official website of iPlayground.

## Quick start

For the 2027 website:

```bash
git clone -b feature/2027 https://github.com/iplayground/iplayground.github.io.git
cd iplayground.github.io/2027
yarn install
yarn dev
```

For legacy year websites that have a `dev` folder:

```bash
git clone https://github.com/iplayground/iplayground.github.io.git
cd iplayground.github.io/{year}/dev
yarn install
yarn start
```

## Build and deploy

Pushing to `feature/2027` deploys the [2027 preview](https://icy-ocean-0915dac00.4.azurestaticapps.net/)
to Azure Static Web Apps via GitHub Actions. The workflow publishes
`2027/index.html` and `2027/assets/` directly, with no frontend build.
See the [deployment notes](2027/README.md#build-and-deploy) for details.
To check the site locally:

```bash
cd iplayground.github.io/2027
yarn dev
```

Then commit and push from the repository root:

```bash
cd ..
git add 2027
git commit -m "feat: update 2027 website"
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
