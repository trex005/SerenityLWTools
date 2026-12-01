import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mediaPaths, mediaPublicUrl } from './tip-media'

test('media discovery retains the owner tag across inherited tips and deduplicates files', () => {
  const parent = '/conf/parent/media/abc-guide.mp4'
  assert.deepEqual(mediaPaths({ tips: [{ content: `<video src="${parent}"></video><img src="/conf/child/media/xyz.png">` }, { imageUrl: parent }] }), [parent, '/conf/child/media/xyz.png'])
})

test('media rendering applies CONFIG_URL without changing stored references or external links', () => {
  const previous = process.env.CONFIG_URL
  try {
    process.env.CONFIG_URL = 'https://config.example/sub/conf/'
    assert.equal(mediaPublicUrl('/conf/parent/media/image.png'), 'https://config.example/sub/conf/parent/media/image.png')
    assert.equal(mediaPublicUrl('https://images.example/photo.jpg'), 'https://images.example/photo.jpg')
    delete process.env.CONFIG_URL
    assert.equal(mediaPublicUrl('/conf/parent/media/image.png'), '/conf/parent/media/image.png')
  } finally {
    if (previous === undefined) delete process.env.CONFIG_URL
    else process.env.CONFIG_URL = previous
  }
})
