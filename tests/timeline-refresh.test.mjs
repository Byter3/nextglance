import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeTimelineRefresh,normalizeTimelineScope} from '@nextspace/core/timeline-refresh.mjs'

const window = {from:Date.parse('2026-07-06T00:00:00Z'),to:Date.parse('2026-07-13T00:00:00Z')}
const fixture = () => {
  const collections = ['studio','other'].map(id=>({id,source:'calendar',title:id}))
  const event = (id, collectionId, start) => ({id,source:'calendar',kind:'event',collectionId,start,title:id})
  return {collections,event,state:{collections,records:[event('outside','studio','2026-06-15T12:00:00Z'),event('deleted','studio','2026-07-07T12:00:00Z'),event('kept','studio','2026-07-08T12:00:00Z'),event('unrelated','other','2026-07-07T12:00:00Z')],statuses:[{source:'calendar',state:'connected',count:4,lastSyncedAt:'2026-07-05T12:00:00Z'}]}}
}

test('Timeline refresh changes only its verified window, preserves canonical IDs and leaves full refresh time alone', () => {
  const {event,state,collections}=fixture()
  state.records[2].identity={source:'calendar',key:'native-kept'}
  const incoming={records:[{...event('server-id','studio','2026-07-10T12:00:00Z'),identity:{source:'calendar',key:'native-kept'}},event('new','studio','2026-07-07T12:00:00Z')],collections:[collections[0]],statuses:[{source:'calendar',state:'connected',count:2,lastSyncedAt:'2026-07-08T12:00:00Z'}]}
  const merged=mergeTimelineRefresh(state,incoming,{...window,collectionIds:['studio']})
  assert.deepEqual(merged.records.map(record=>record.id),['outside','kept','unrelated','new'])
  assert.equal(merged.records[1].start,'2026-07-10T12:00:00Z')
  assert.equal(merged.statuses[0].lastSyncedAt,state.statuses[0].lastSyncedAt)
})

test('partial Timeline refresh retains unseen records and removes only explicitly revoked collections', () => {
  const {state}=fixture()
  const scope={...window,collectionIds:['studio']}
  const partial={records:[],collections:[],statuses:[{source:'calendar',state:'error',count:0}]}
  assert.deepEqual(mergeTimelineRefresh(state,partial,scope).records,state.records)
  partial.statuses[0].revokedCollectionIds=['studio']
  assert.deepEqual(mergeTimelineRefresh(state,partial,scope).records.map(record=>record.id),['unrelated'])
})

test('Timeline scope validates date bounds and normalizes collection IDs', () => {
  assert.deepEqual(normalizeTimelineScope({...window,collectionIds:['studio','other','studio']}),{...window,collectionIds:['other','studio']})
  assert.equal(normalizeTimelineScope({...window,collectionIds:['\0']}),null)
  assert.equal(normalizeTimelineScope({...window,to:window.from,collectionIds:null}),null)
})
