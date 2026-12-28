import type { Theme } from "vitepress";
import DefaultTheme from "vitepress/theme-without-fonts";
import "@fontsource-variable/figtree";
import "@fontsource-variable/jetbrains-mono";
import "./style.css";
import Home from "./Home.vue";

export default {
  extends: DefaultTheme,
  enhanceApp: ({ app }) => {
    app.component("Home", Home);
  },
} satisfies Theme;
