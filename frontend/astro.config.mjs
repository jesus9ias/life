// @ts-check
import react from '@astrojs/react';
import { defineConfig } from 'astro/config';

export default defineConfig({
  server: { port: 4346 },
  integrations: [react()],

  // A fully static build. The app has no backend, no API and no server-side
  // state (main spec §3), and infra serves the output directory as static files
  // behind CloudFront.
  output: 'static',

  // The frontend has no awareness of where it is hosted (main spec §3), so no
  // `site` or `base` is configured here. The publishing workflow uploads the
  // build output; nothing in the app references its own public URL.
});
