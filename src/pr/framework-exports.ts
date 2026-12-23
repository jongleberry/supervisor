/**
 * Export names that a framework (mostly Next.js) gives a fixed meaning. Many files export them and
 * issues use them as ordinary words, so a removed one says nothing about which issue it concerns.
 * Matched by exact case: an `Alt` or `Runtime` component is still searched.
 */
export const FRAMEWORK_EXPORTS: ReadonlySet<string> = new Set([
  'default',
  // Route handlers
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
  // Metadata
  'metadata',
  'generateMetadata',
  'viewport',
  'generateViewport',
  'alt',
  'size',
  'contentType',
  'generateImageMetadata',
  'generateSitemaps',
  // Route segment config
  'dynamic',
  'dynamicParams',
  'revalidate',
  'fetchCache',
  'runtime',
  'preferredRegion',
  'maxDuration',
  'generateStaticParams',
  // Root files and the Pages Router
  'middleware',
  'proxy',
  'register',
  'getServerSideProps',
  'getStaticProps',
  'getStaticPaths',
])
