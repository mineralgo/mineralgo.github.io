import test from 'node:test'
import assert from 'node:assert/strict'
import { isReviewedStory } from '../src/data/storyEvidence.js'

test('reviewed cultural accounts can cite a verifiable print edition', () => {
  const print = {kind:'tradition',source_author:'Pavel Bazhov',source_title:'The Malachite Casket',source_edition:'Foreign Languages Publishing House, 1945',source_locator:'The Mistress of the Copper Mountain'}
  assert.equal(isReviewedStory(print),true)
  assert.equal(isReviewedStory({...print,source_locator:''}),false)
  assert.equal(isReviewedStory({kind:'research',source_url:'https://example.org/study'}),true)
  assert.equal(isReviewedStory({source_url:'https://example.org/study'}),false)
})
