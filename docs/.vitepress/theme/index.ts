import DefaultTheme from "vitepress/theme";
import { h } from "vue";
import { useData } from "vitepress";
import "./custom.css";

export default {
  extends: DefaultTheme,
  Layout() {
    const { frontmatter } = useData();
    const className = frontmatter.value.langTheme
      ? `lang-${frontmatter.value.langTheme}`
      : undefined;
    return h("div", { class: className }, [h(DefaultTheme.Layout)]);
  },
};
