# Documentation site

[VitePress](https://vitepress.dev) site for <https://reflector.thisara.me>. From the repository root:

```bash
pnpm --filter @ui-reflect/site docs:dev     # edit with live reload
pnpm --filter @ui-reflect/site docs:build   # what CI and the deploy run; fails on a dead link
```

[`docs.yml`](../.github/workflows/docs.yml) builds it on every pull request that touches it and
deploys it from `main`.

- The pages are for people who use UI-Reflect. The contracts behind the code stay in [`docs/`](../docs).
- Tool output in the pages is real, from `public/demo.html` and `public/demo-bugs.html`. When the
  text format or those pages change, take it again; the home page (`.vitepress/theme/Home.vue`) has some too.
- Numbers come from [`packages/bench/report`](../packages/bench/report). Change them here when they change there.
