import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toRichTipContent } from './tip-editor-content'

test('legacy plain text preserves literal markup and line breaks in rich drafts', () => {
  assert.equal(toRichTipContent({ type: 'text', content: 'A < B & C\n\nNext' }), '<p>A &lt; B &amp; C</p><p><br></p><p>Next</p>')
})

test('legacy images are incorporated alongside text with escaped attributes', () => {
  assert.equal(toRichTipContent({ type: 'image', content: 'Guide', imageUrl: '/conf/parent/media/a.png', title: 'A "guide"' }), '<p>Guide</p><img src="/conf/parent/media/a.png" alt="A &quot;guide&quot;">')
})

test('existing rich content retains its original HTML and avoids duplicate legacy images', () => {
  const content = '<p>Guide</p><img src="/conf/parent/media/a.png">'
  assert.equal(toRichTipContent({ content, isHtml: true, imageUrl: '/legacy.png' }), content)
  assert.equal(toRichTipContent({ content, type: 'html' }), content)
})
