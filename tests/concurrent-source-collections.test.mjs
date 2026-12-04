import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as tick} from 'node:timers/promises'
import {NextcloudClient} from '@nextspace/nextcloud-node/nextcloud.mjs'

const ocs = data => ({ocs:{meta:{status:'ok',statuscode:200}, data}})
const json = (body,status=200) => new Response(JSON.stringify(body),{status})

function fixture(source, options) {
  const started = [], pending = new Map()
  let maxActive = 0
  const client = new NextcloudClient({serverUrl:'https://cloud.example.test',username:'reader'}, {
    authentication:'delegated', ...options,
    fetch: async url => {
      if (url.endsWith('boards?details=true') || url.endsWith('/collectives?format=json')) {
        const groups = [1,2,3,4,5].map(id => ({id, title:'Group ' + id}))
        return json(source === 'deck' ? groups : ocs(groups))
      }
      const match = /\/(\d+)\/(?:stacks|pages\?format=json)$/.exec(url)
      assert.ok(match)
      const id = Number(match[1])
      started.push(id)
      const reply = new Promise(resolve => pending.set(id,resolve))
      maxActive = Math.max(maxActive,pending.size)
      return reply
    },
  })
  return {
    client, started,
    read:context => source === 'deck' ? client.readDeck(context) : client.readCollectives(context),
    async finish(id,status=200) {
      assert.ok(pending.has(id),'expected request ' + id)
      const complete = pending.get(id)
      pending.delete(id)
      const record = {id:id*10,title:'Item ' + id}
      complete(json(source === 'deck' ? [{id,title:'Stack ' + id,cards:[record]}] : ocs([record]),status))
      await tick()
    },
    maxActive:() => maxActive,
  }
}

for (const source of ['deck','collectives']) {
  test(source + ' reads two independent collections at a time, retaining inventory order and scoped denials', async () => {
    const f = fixture(source,{davReadMode:'report',concurrentCollectionReads:2})
    const result = f.read()
    await tick()
    assert.deepEqual(f.started,[1,2])
    await f.finish(2,403)
    await f.finish(3,500)
    await f.finish(4)
    await f.finish(5)
    await f.finish(1)
    const page = await result
    assert.deepEqual(page.collections.map(c => c.title), ['Group 1','Group 3','Group 4','Group 5'])
    assert.deepEqual(page.records.map(r => r.title), ['Item 1','Item 4','Item 5'])
    assert.deepEqual(page.revokedCollectionIds,[f.client.id(source,2)])
    assert.match(page.warning,/^2 /)
    assert.equal(f.maxActive(),2)
  })
  test(source + ' stops issuing requests when access or controller lifetime ends', async () => {
    for (const reason of ['AUTH','CANCELLED']) {
      const f = fixture(source,{davReadMode:'report',concurrentCollectionReads:2})
      let active = true
      const result = f.read({checkActive() {if (!active) throw Object.assign(Error('Cancelled'),{code:'CANCELLED'})}})
      const rejected = assert.rejects(result,{code:reason})
      await tick()
      active = reason !== 'CANCELLED'
      await f.finish(1,reason === 'AUTH' ? 401 : 200)
      await f.finish(2)
      await rejected
      assert.deepEqual(f.started,[1,2])
    }
  })
  test(source + ' retains serial reads for default clients and Files transport', async () => {
    for (const options of [{davReadMode:'report'},{davReadMode:'propfind-get',concurrentCollectionReads:2}]) {
      const f = fixture(source,options)
      const result = f.read()
      await tick()
      assert.deepEqual(f.started,[1])
      for (let id=1; id<=5; id++) await f.finish(id)
      assert.equal((await result).records.length,5)
      assert.equal(f.maxActive(),1)
    }
  })
}
