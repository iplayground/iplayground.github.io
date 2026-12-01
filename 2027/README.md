# iPlayground Website

🍏 The official website of iPlayground.

## Quick start

Start the 2027 website with Node.js and Corepack.

```bash
cd 2027
yarn install --immutable
yarn dev
```

Open `http://localhost:5173/` in a browser. If the `yarn` shim is unavailable,
run `corepack yarn install --immutable` and `corepack yarn dev`.
Vite serves the site locally. Cloud Run serves the static HTML without a frontend build.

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

The Cloud Run preview workflow deploys `2027/` on pushes to `feature/2027`.
It reuses the existing Cloud Run service selected by `CLOUD_RUN_SERVICE`
(default `iplayground-2026`). The workflow retains its existing filename so it
can still be selected for manual runs against `feature/2027`. The GitHub Pages
root redirect is managed separately in `index.html`.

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
