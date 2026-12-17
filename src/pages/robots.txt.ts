import type { APIRoute } from 'astro';

// Sitemap host follows the build, so dev/preview builds point at themselves and
// production follows PUBLIC_SITE_URL once the domain exists.
export const GET: APIRoute = ({ site }) => {
  const origin = site ?? new URL('https://raiskigazsofia.com');
  const body = [
    'User-agent: *',
    'Allow: /',
    '',
    '# answer engines',
    'User-agent: OAI-SearchBot',
    'Allow: /',
    '',
    'User-agent: PerplexityBot',
    'Allow: /',
    '',
    'User-agent: Claude-SearchBot',
    'Allow: /',
    '',
    `Sitemap: ${new URL('sitemap-index.xml', origin).href}`,
    ''
  ].join('\n');
  return new Response(body, {
    headers: { 'content-type': 'text/plain; charset=utf-8' }
  });
};
