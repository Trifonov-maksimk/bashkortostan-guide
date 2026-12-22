import test from 'node:test'
import assert from 'node:assert/strict'
import { duration, filterVideos, videoDraft } from '../src/videos.ts'

test('video drafts start private and preserve embeds without posting joined entities', () => {
  const draft = videoDraft()
  assert.equal(draft.published, false)
  assert.equal(draft.preview, false)
  const item = { ...draft, player: 'https://vkvideo.ru/video_ext.php?oid=-1&id=42&hash=test',
    id: 13, place: { name: 'Уфа' }, duration: 108 }
  assert.deepEqual(videoDraft(item), { ...draft, source: item.player, duration: 108 })
})

test('video search respects linked places and parent districts', () => {
  const city = { title: 'Набережная', place: { name: 'Мост' }, region: { id: 4, parent_id: 2, name: 'Бирск' } }
  const all = [city, { title: 'По республике' }]
  assert.deepEqual(filterVideos(all, 2, ' МОСТ '), [city])
  assert.deepEqual(filterVideos(all, 4, 'бир'), [city])
  assert.deepEqual(filterVideos(all, 1, ''), [])
  assert.deepEqual(filterVideos(all, 0, ''), all)
})

test('video duration supports clips and longer films', () => {
  assert.equal(duration(35), '0:35')
  assert.equal(duration(122), '2:02')
  assert.equal(duration(3609), '1:00:09')
})
