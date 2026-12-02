const HTML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => HTML_ENTITIES[character])
}

export function renderHead({ title, description, path, type = 'website', robots = 'index, follow', jsonLd }, origin) {
  const canonical = `${origin}${path}`
  const meta = (attribute, name, content) => `<meta ${attribute}="${name}" content="${escapeHtml(content)}">`
  return [
    `<title>${escapeHtml(title)}</title>`,
    `<link rel="canonical" href="${escapeHtml(canonical)}">`,
    meta('name', 'description', description),
    meta('name', 'robots', robots),
    meta('property', 'og:site_name', 'NoLift'),
    meta('property', 'og:type', type),
    meta('property', 'og:title', title),
    meta('property', 'og:description', description),
    meta('property', 'og:url', canonical),
    meta('name', 'twitter:card', 'summary'),
    meta('name', 'twitter:title', title),
    meta('name', 'twitter:description', description),
    jsonLd && `<script type="application/ld+json" data-page-meta="true">${JSON.stringify(jsonLd).replaceAll('<', '\\u003c')}</script>`,
  ].filter(Boolean).join('\n')
}

const style = `<style>
html:has(#root > .public-html) { background: #0b1220; color-scheme: dark; }
#root > .public-html { min-height: 100vh; background: #0b1220; color: #e2e6f0; }
.public-html .public-directory { max-width: 72rem; margin: auto; padding: 1.25rem; }
.public-directory nav { display: flex; flex-wrap: wrap; gap: 1rem; margin-bottom: 1.5rem; }
.public-directory a { color: #93c5fd; }
.public-directory article, .public-directory section { margin-block: 1rem; }
.public-directory dt { font-weight: 600; }
</style>`

export function pageRenderer(shell) {
  const template = shell
    .replace(/<title>[^<]*<\/title>/, '')
    .replace(/<meta (?:name="(?:description|robots|twitter:[^"]+)"|property="og:[^"]+")[^>]*>/g, '')
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '')
  return ({ head, body }) => template
    .replace('</head>', () => `${head}\n${style}\n</head>`)
    .replace('<div id="root"></div>', () => `<div id="root"><div class="public-html">${body}</div></div>`)
}

export function publicPage(body) {
  return `<div class="public-directory">
<nav aria-label="Public navigation"><a href="/">NoLift</a><a href="/profiles">Search</a><a href="/about">About</a><a href="/login">Sign in</a><a href="/api/auth/signup">Sign up</a></nav>
<main>${body}</main></div>`
}

export const ORIGIN_TOKEN = '__NOLIFT_ORIGIN__'
