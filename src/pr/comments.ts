import { PROVENANCE_MARKER } from './provenance.js'

/**
 * True when a comment body's first line is the exact supervisor provenance marker. Only pull
 * requests opened before provenance moved into the description carry such a comment.
 */
export function hasProvenanceMarker(body: string): boolean {
  const newline = body.indexOf('\n')
  const firstLine = (newline === -1 ? body : body.slice(0, newline)).replace(/\r$/, '')
  return firstLine === PROVENANCE_MARKER
}
