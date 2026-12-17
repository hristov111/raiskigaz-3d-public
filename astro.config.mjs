import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

const base = process.env.PREVIEW_BASE ? (process.env.PREVIEW_BASE.endsWith('/') ? process.env.PREVIEW_BASE : process.env.PREVIEW_BASE + '/') : '/';

export default defineConfig({
  base,
  site: process.env.PUBLIC_SITE_URL || 'https://raiskigazsofia.com',
  integrations: [sitemap()],
  output: 'static',
  compressHTML: true,
  vite: {
    build: { cssMinify: 'lightningcss' }
  }
});
