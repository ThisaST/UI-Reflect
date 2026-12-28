import { defineConfig } from "vitepress";

const url = "https://reflector.thisara.me";
const repo = "https://github.com/ThisaST/UI-Reflect";
const description = "An MCP server that gives AI agents a web page as short text, with real mouse and keyboard input to use and check it.";

// The custom domain is set in the repository's Pages settings: GitHub ignores a
// CNAME file when the site is deployed by a workflow.
export default defineConfig({
  title: "UI-Reflect",
  description,
  lang: "en",
  cleanUrls: true,
  lastUpdated: true,
  srcExclude: ["README.md"],
  markdown: { theme: { light: "github-light-high-contrast", dark: "github-dark" } },
  sitemap: { hostname: url },
  head: [
    ["link", { rel: "icon", href: "/icon.svg", type: "image/svg+xml" }],
    ["meta", { name: "theme-color", content: "#0a4fe0" }],
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:site_name", content: "UI-Reflect" }],
  ],
  transformPageData(page) {
    const path = page.relativePath.replace(/(^|\/)index\.md$/, "$1").replace(/\.md$/, "");
    page.frontmatter.head ??= [];
    page.frontmatter.head.push(
      ["link", { rel: "canonical", href: `${url}/${path}` }],
      ["meta", { property: "og:url", content: `${url}/${path}` }],
      ["meta", { property: "og:title", content: page.title || "UI-Reflect" }],
      ["meta", { property: "og:description", content: page.description || description }],
    );
  },
  themeConfig: {
    logo: "/icon.svg",
    nav: [
      { text: "Guide", link: "/guide/getting-started", activeMatch: "/guide/" },
      { text: "Reference", link: "/reference/tools", activeMatch: "/reference/" },
      { text: "Results", link: "/results" },
      { text: "npm", link: "https://www.npmjs.com/package/@ui-reflect/mcp-server" },
    ],
    sidebar: [
      {
        text: "Guide",
        items: [
          { text: "Getting started", link: "/guide/getting-started" },
          { text: "Read a page", link: "/guide/reading" },
          { text: "Use a page", link: "/guide/acting" },
          { text: "Check a page", link: "/guide/checking" },
          { text: "Read the styles", link: "/guide/styles" },
          { text: "Logins and files", link: "/guide/logins-and-files" },
          { text: "Security", link: "/guide/security" },
        ],
      },
      {
        text: "Reference",
        items: [
          { text: "Tools", link: "/reference/tools" },
          { text: "Settings", link: "/reference/settings" },
          { text: "Library", link: "/reference/library" },
          { text: "Limits", link: "/reference/limits" },
        ],
      },
      {
        text: "Background",
        items: [
          { text: "How it works", link: "/how-it-works" },
          { text: "Results", link: "/results" },
        ],
      },
    ],
    outline: [2, 3],
    search: { provider: "local" },
    socialLinks: [{ icon: "github", link: repo }],
    editLink: { pattern: `${repo}/edit/main/site/:path`, text: "Edit this page on GitHub" },
    footer: { message: `Released under the <a href="${repo}/blob/main/LICENSE">MIT License</a>.` },
  },
});
