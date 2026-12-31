import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';

/** Allows connections only to this app and its own Supabase project. */
function contentSecurityPolicy(supabaseUrl) {
  const images = supabaseUrl ? ` ${new URL(supabaseUrl).origin}` : '';
  const connect = supabaseUrl ? ` ${new URL(supabaseUrl).origin} ${new URL(supabaseUrl).origin.replace(/^http/, 'ws')}` : '';
  const policy = [
    "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", `img-src 'self' data:${images}`, "manifest-src 'self'",
    "worker-src 'self'", `connect-src 'self'${connect}`, "base-uri 'none'", "form-action 'none'",
  ].join('; ');
  return {
    name: 'csp', apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }],
  };
}

// theme.js keeps its name in the build, so its address carries a hash of its
// content. Otherwise a browser could pair a new page with an old cached copy.
const themeScript = `./theme.js?v=${createHash('sha256').update(readFileSync(new URL('public/theme.js', import.meta.url))).digest('hex').slice(0, 8)}`;
const versionThemeScript = {
  name: 'version-theme-script', apply: 'build',
  transformIndexHtml: { order: 'post', handler: (html) => html.replace('./theme.js', themeScript) },
};

/** Writes sw.js with the exact list of built files. */
function serviceWorker() {
  return {
    name: 'service-worker', apply: 'build', enforce: 'post',
    generateBundle(_options, bundle) {
      const files = ['./', themeScript, './manifest.json', './icons/icon.svg', ...Object.keys(bundle).filter((f) => /\.(js|css)$/.test(f)).map((f) => `./${f}`)].sort();
      const source = readFileSync(new URL('src/sw.js', import.meta.url), 'utf8');
      const html = Object.values(bundle).find((f) => f.fileName === 'index.html');
      const version = createHash('sha256').update(source + files.join() + (html?.source ?? '')).digest('hex').slice(0, 12);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: source.replace("'fareshare-__VERSION__'", `'fareshare-${version}'`).replace('= __FILES__', `= ${JSON.stringify(files)}`) });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    base: './', // relative, so any GitHub Pages project path works
    plugins: [contentSecurityPolicy(env.VITE_SUPABASE_URL), versionThemeScript, serviceWorker()],
    build: { target: ['es2022', 'safari16.4', 'chrome111'], modulePreload: { polyfill: false } },
    test: {
      projects: [
        { test: { name: 'unit', include: ['tests/unit/**/*.test.js'] } },
        { test: { name: 'integration', include: ['tests/integration/**/*.test.js'], globalSetup: ['tests/support/global-setup.mjs'], testTimeout: 20000, hookTimeout: 60000 } },
      ],
    },
  };
});
