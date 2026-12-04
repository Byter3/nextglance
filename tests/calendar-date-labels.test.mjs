import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import test from 'node:test'
import {useDateLabels} from '../packages/ui/src/useDateLabels.ts'
const {shallowRef}=createRequire(new URL('../packages/ui/package.json',import.meta.url))('vue')

test('16 large Calendar pans format only entering dates and a changed clock environment refreshes the visible labels',t=>{
  const Original=Intl.DateTimeFormat
  let locale='en-US',timeZone='UTC',constructs=0,formats=0
  t.mock.method(Intl,'DateTimeFormat',function(requested,options){
    constructs++
    const formatter=new Original(requested??locale,{timeZone,...options})
    return {resolvedOptions:()=>formatter.resolvedOptions(),format(day){formats++;return formatter.format(day)}}
  })
  const daysAt=offset=>Array.from({length:21},(_,i)=>new Date(Date.UTC(2026,10,1+offset+i)))
  const days=shallowRef(daysAt(0)),labels=useDateLabels(()=>days.value)
  let previous=labels.value
  constructs=0;formats=0
  for(const offset of [4,8,12,16,20,24,28,32,28,24,20,16,12,8,4,0]){
    days.value=daysAt(offset)
    const current=labels.value
    for(const [stamp,old] of previous)if(current.has(stamp))assert.equal(current.get(stamp),old)
    assert.equal(current.size,21)
    previous=current
  }
  assert.equal(constructs,16)
  assert.equal(formats,16*4*5)
  const date=days.value[0]
  for(const [newLocale,newZone] of [['fr-FR','UTC'],['fr-FR','America/New_York']]){
    locale=newLocale;timeZone=newZone
    days.value=daysAt(0)
    const fresh=labels.value
    assert.notEqual(fresh.get(+date),previous.get(+date))
    assert.equal(fresh.get(+date).full,new Original(locale,{timeZone,weekday:'long',year:'numeric',month:'long',day:'numeric'}).format(date))
    previous=fresh
  }
})
