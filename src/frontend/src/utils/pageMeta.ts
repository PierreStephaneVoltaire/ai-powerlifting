import { useEffect } from 'react'

export interface PageMetaOptions {
  title: string
  description: string
  path?: string
  type?: 'website' | 'profile' | 'article'
  robots?: string
  jsonLd?: Record<string, unknown> | null
}

const DEFAULT_TITLE = 'NoLift — Powerlifting Meet-Prep Portal'
const DEFAULT_DESCRIPTION = 'Competition-geared powerlifting meet-prep portal for session logging, peaking analytics, attempt selection, and public athlete/coach profiles.'
const SITE_NAME = 'NoLift'

function setMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  let tag = document.head.querySelector(`meta[${attr}="${key}"]`)
  if (!tag) {
    tag = document.createElement('meta')
    tag.setAttribute(attr, key)
    document.head.appendChild(tag)
  }
  tag.setAttribute('content', content)
}

function setCanonical(href: string): void {
  let link = document.head.querySelector('link[rel="canonical"]')
  if (!link) {
    link = document.createElement('link')
    link.setAttribute('rel', 'canonical')
    document.head.appendChild(link)
  }
  link.setAttribute('href', href)
}

function setJsonLd(payload: Record<string, unknown> | null | undefined): void {
  const existing = document.head.querySelector('script[type="application/ld+json"][data-page-meta="true"]')
  if (!payload) {
    existing?.remove()
    return
  }
  const script = existing ?? document.createElement('script')
  script.setAttribute('type', 'application/ld+json')
  script.setAttribute('data-page-meta', 'true')
  script.textContent = JSON.stringify(payload)
  if (!existing) document.head.appendChild(script)
}

export function currentOrigin(): string {
  return typeof window !== 'undefined' ? window.location.origin : 'https://dev.nolift.training'
}

export function usePageMeta(options: PageMetaOptions | null): void {
  const serializedJsonLd = options?.jsonLd ? JSON.stringify(options.jsonLd) : ''

  useEffect(() => {
    if (!options) return
    const origin = currentOrigin()
    const pathname = options.path ?? (typeof window !== 'undefined' ? window.location.pathname : '/')
    const canonicalUrl = `${origin}${pathname.startsWith('/') ? pathname : `/${pathname}`}`
    const ogType = options.type ?? 'website'

    document.title = options.title
    setMetaTag('name', 'description', options.description)
    setMetaTag('name', 'robots', options.robots ?? 'index, follow')
    setMetaTag('property', 'og:site_name', SITE_NAME)
    setMetaTag('property', 'og:type', ogType)
    setMetaTag('property', 'og:title', options.title)
    setMetaTag('property', 'og:description', options.description)
    setMetaTag('property', 'og:url', canonicalUrl)
    setMetaTag('name', 'twitter:card', 'summary')
    setMetaTag('name', 'twitter:title', options.title)
    setMetaTag('name', 'twitter:description', options.description)
    setCanonical(canonicalUrl)
    setJsonLd(options.jsonLd)

    return () => {
      document.title = DEFAULT_TITLE
      setMetaTag('name', 'description', DEFAULT_DESCRIPTION)
      setJsonLd(null)
    }
  }, [options?.title, options?.description, options?.path, options?.type, options?.robots, serializedJsonLd])
}
