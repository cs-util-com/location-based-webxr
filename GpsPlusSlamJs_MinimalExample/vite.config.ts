import { defineConfig } from 'vite';

import { thirdPartyLicences } from '../scripts/third-party-licences.mjs';

// Minimal Vite config: default entry is index.html in this directory.
// AppFramework resolves through the pnpm workspace symlink; the published
// gps-plus-slam-js comes from node_modules. No aliases needed.
export default defineConfig({
  // The licences of the bundled libraries, served with the page.
  plugins: [thirdPartyLicences()],
  server: {
    port: 5180,
  },
});
