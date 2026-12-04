import { existsSync, readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// The web version. The desktop app's build is in vite.config.ts.
//
// `pnpm run dev:web` serves the page and forwards the game connection to a
// ttyd on this machine, port 7681 unless TTYD_URL says otherwise.
//
// `pnpm run build:web` writes one self-contained dist-web/web.html, because
// ttyd can serve a page of its own (`--index`) but not a folder of assets.
const ttyd = process.env.TTYD_URL ?? "http://127.0.0.1:7681";

/**
 * `virtual:notices`: the licence text of everything the page carries, shown by
 * its Licenses button.  The minifier drops licence comments, so they have to be
 * put back.  The list follows cmake/notices.cmake; a new dependency or bundled
 * file belongs here too.
 */
function notices(): Plugin {
  const here = (path: string) => new URL(path, import.meta.url);
  const read = (path: string) =>
    readFileSync(here(path), "utf8")
      .replace(/\r\n/g, "\n")
      .trim();
  const rule = "-".repeat(72);
  const part = (title: string, licence: string) =>
    [rule, title, rule, "", licence, ""].join("\n");

  const npm = (name: string) => {
    // pnpm keeps a dependency of a dependency here, not at the top.
    const root = existsSync(here(`./node_modules/${name}`))
      ? `./node_modules/${name}`
      : `./node_modules/.pnpm/node_modules/${name}`;
    const { version } = JSON.parse(read(`${root}/package.json`));
    return part(`${name} ${version}`, read(`${root}/LICENSE`));
  };

  return {
    name: "notices",
    resolveId: (id) => (id === "virtual:notices" ? "\0notices" : undefined),
    load(id) {
      if (id !== "\0notices") return;
      const text = [
        part("This page (NetHack Tiles Client)", read("../LICENSE")),
        part(
          "Tile art from NetHack, https://github.com/NetHack/NetHack",
          read("./src/web/NETHACK-LICENSE.txt"),
        ),
        ...[
          "react",
          "react-dom",
          "scheduler",
          "@xterm/xterm",
          "@xterm/addon-fit",
          "@xterm/addon-webgl",
        ].map(npm),
        part("PT Mono font", read("./src/fonts/PTMono-OFL.txt")),
      ].join("\n");
      return `export default ${JSON.stringify(text)};`;
    },
  };
}

/** Puts the built script and style sheet inside the page. */
function singleFile(): Plugin {
  return {
    name: "single-file",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      const page = bundle["web.html"];
      if (page?.type !== "asset") this.error("web.html was not built");
      let html = String(page.source);

      for (const [name, file] of Object.entries(bundle)) {
        // The replacements are functions so that `$` in the code stays as is.
        if (file.type === "chunk") {
          const code = file.code.replace(/<\/script/gi, "<\\/script");
          html = html.replace(
            new RegExp(`<script[^>]*src="[^"]*${file.fileName}"[^>]*></script>`),
            () => "",
          );
          // At the end of the body: an inline script cannot be deferred.
          html = html.replace(
            "</body>",
            () => `<script type="module">${code}</script>\n</body>`,
          );
        } else if (name.endsWith(".css")) {
          html = html.replace(
            new RegExp(`<link[^>]*href="[^"]*${file.fileName}"[^>]*>`),
            () => `<style>${String(file.source)}</style>`,
          );
        } else {
          continue;
        }
        delete bundle[name];
      }
      page.source = html;
    },
  };
}

export default defineConfig({
  plugins: [react(), notices(), singleFile()],
  server: {
    port: 1421,
    strictPort: true,
    open: false,
    // The tile sheet lives beside the frontend folder.
    fs: { allow: [".."] },
    proxy: {
      "/token": ttyd,
      "/ws": { target: ttyd, ws: true },
    },
  },
  base: "./",
  build: {
    outDir: "dist-web",
    // The tile sheet and the font go into the page as data URLs.
    assetsInlineLimit: () => true,
    chunkSizeWarningLimit: 4096,
    rollupOptions: { input: "web.html" },
  },
});
