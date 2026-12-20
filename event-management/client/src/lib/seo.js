import { useEffect } from 'react'

function upsertMeta(attrName, attrValue, content) {
  if (!content) return
  let tag = document.head.querySelector(`meta[${attrName}="${attrValue}"]`)
  if (!tag) {
    tag = document.createElement('meta')
    tag.setAttribute(attrName, attrValue)
    document.head.appendChild(tag)
  }
  tag.setAttribute('content', content)
}

function upsertLink(rel, href) {
  if (!href) return
  let tag = document.head.querySelector(`link[rel="${rel}"]`)
  if (!tag) {
    tag = document.createElement('link')
    tag.setAttribute('rel', rel)
    document.head.appendChild(tag)
  }
  tag.setAttribute('href', href)
}

export function useSeo({ title, description, canonicalPath, ogImage, jsonLd }) {
  const serializedJsonLd = jsonLd ? JSON.stringify(jsonLd) : ''

  useEffect(() => {
    const fullTitle = title ? `${title} | Tickety` : 'Tickety | Events worth celebrating'
    document.title = fullTitle

    const desc =
      description || 'Discover, plan and book unforgettable events across India with Tickety.'
    upsertMeta('name', 'description', desc)
    upsertMeta('property', 'og:title', fullTitle)
    upsertMeta('property', 'og:description', desc)
    upsertMeta('property', 'og:type', jsonLd ? 'website' : 'website')
    upsertMeta('name', 'twitter:title', fullTitle)
    upsertMeta('name', 'twitter:description', desc)

    if (ogImage) {
      upsertMeta('property', 'og:image', ogImage)
      upsertMeta('name', 'twitter:image', ogImage)
    }

    if (typeof window !== 'undefined') {
      const url = `${window.location.origin}${canonicalPath || window.location.pathname}`
      upsertMeta('property', 'og:url', url)
      upsertLink('canonical', url)
    }

    let scriptTag = document.head.querySelector('script[data-tickety-ld="true"]')
    if (serializedJsonLd) {
      if (!scriptTag) {
        scriptTag = document.createElement('script')
        scriptTag.type = 'application/ld+json'
        scriptTag.setAttribute('data-tickety-ld', 'true')
        document.head.appendChild(scriptTag)
      }
      scriptTag.textContent = serializedJsonLd
    } else if (scriptTag) {
      scriptTag.remove()
    }
  }, [title, description, canonicalPath, ogImage, serializedJsonLd, jsonLd])
}
