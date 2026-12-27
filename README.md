# iPlayground Website

🍎 The official website of iPlayground.

## Quick start

For the 2027 website (requires Node.js and Corepack):

```bash
git clone -b feature/2027 https://github.com/iplayground/iplayground.github.io.git
cd iplayground.github.io/2027
yarn install --immutable
yarn dev
```

Then open `http://localhost:5173/`. If the `yarn` shim is unavailable, use
`corepack yarn` instead.

For legacy year websites that have a `dev` folder:

```bash
git clone https://github.com/iplayground/iplayground.github.io.git
cd iplayground.github.io/{year}/dev
yarn install
yarn start
```

## Build and deploy

The 2027 website has no frontend build step. Pushing to `feature/2027` deploys
`2027/` to the Cloud Run preview via GitHub Actions. To check it locally before
deploy:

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
