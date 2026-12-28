// A published URL is useful, but a specific, checkable book citation is evidence too.
export function isReviewedStory(story) {
  return Boolean(story?.kind && (story.source_url || (story.source_author && story.source_title && story.source_edition && story.source_locator)))
}
