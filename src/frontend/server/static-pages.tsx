import { MantineProvider } from '@mantine/core'
import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server.js'
import '@/i18n'
import AboutPage, { aboutPageMeta } from '@/pages/AboutPage'
import LandingPage, { landingPageMeta, PublicLayout } from '@/pages/LandingPage'
import { ORIGIN_TOKEN, renderHead } from './html.mjs'

export function prerender() {
  return Object.fromEntries([
    ['/', LandingPage, landingPageMeta],
    ['/about', AboutPage, aboutPageMeta],
  ].map(([path, Page, pageMeta]) => [path, {
    head: renderHead(pageMeta(ORIGIN_TOKEN), ORIGIN_TOKEN),
    body: renderToStaticMarkup(
      <MantineProvider forceColorScheme="dark" withGlobalClasses={false}>
        <StaticRouter location={path}>
          <PublicLayout><Page /></PublicLayout>
        </StaticRouter>
      </MantineProvider>,
    ),
  }]))
}
