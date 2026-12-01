import test from 'node:test'
import assert from 'node:assert/strict'
import {davProjectionWindow} from '@nextspace/nextcloud-client/dav-checkpoint-policy.mjs'
import {foregroundDavReceipt} from '../src/dav-handoff.mjs'

test('a foreground handoff only describes its exact durable source checkpoint, watermark, date coverage and permissions',()=>{
  const startedAt=Date.UTC(2026,1,1,12),calendarHistoryDays=30,range=davProjectionWindow(startedAt,{calendarHistoryDays})
  const checkpoint={version:1,accountKey:'account',collections:[{href:'https://cloud.example.test/calendar/a/',token:{kind:'sync-token',value:'one'},components:['VTODO','VEVENT'],resources:[],...range}]}
  const discoveryStamp='ab'.repeat(32),sourceRevision='example-revision'
  const options={result:{davCheckpoint:checkpoint,davDiscoveryStamp:discoveryStamp,statuses:['tasks','calendar'].map(source=>({source,state:'connected'}))},
    archive:{accountKey:'account',calendarHistoryDays,acknowledgedSequence:2,davCheckpoint:structuredClone(checkpoint)},sourceRevision,acknowledgedSequence:2,calendarHistoryDays,startedAt}
  assert.deepEqual(foregroundDavReceipt(options),{version:1,discoveryStamp,sourceRevision,acknowledgedSequence:2,calendarHistoryDays,...range,collectionCount:1})
  for(const change of [
    copy=>delete copy.result.davDiscoveryStamp,copy=>delete copy.sourceRevision,copy=>copy.acknowledgedSequence++,
    copy=>copy.archive.accountKey='another',copy=>copy.calendarHistoryDays=14,copy=>copy.startedAt+=86400000,
    copy=>copy.archive.davCheckpoint.collections[0].token.value='two',copy=>copy.result.statuses.pop(),
    copy=>copy.result.statuses[0].revokedCollectionIds=['example'],copy=>copy.result.statuses[1].metadataStale=true,
  ]){
    const copy=structuredClone(options);change(copy);assert.equal(foregroundDavReceipt(copy),undefined)
  }
})
