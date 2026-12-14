import {Worker} from 'node:worker_threads'

/** A single local worker serves every open overlay for the active account. */
export class FloatingWorker {
  constructor() {
    this.requests=new Map()
    this.sequence=0
    this.worker=new Worker(new URL('./floating-projector.mjs',import.meta.url),{execArgv:[]})
    this.worker.on('message',({id,result,error})=>{
      const request=this.requests.get(id)
      if(!request)return
      this.requests.delete(id)
      if(!this.requests.size)this.worker.unref()
      if(error){this.snapshotVersion=undefined;request.reject(Error('The saved view could not be prepared.'))}
      else request.resolve(result)
    })
    this.worker.on('error',()=>this.fail())
    this.worker.on('exit',()=>this.fail())
    this.worker.unref()
  }
  run(snapshot,configs,options,intent,operation='project',snapshotVersion,delta) {
    if(this.closed)return Promise.reject(Error('The floating window was closed.'))
    const id=++this.sequence
    // Theme images, native bodies, edit queues and planner storage stay in the host.
    const reuse=snapshotVersion!==undefined && snapshotVersion===this.snapshotVersion && this.accountKey===options.accountKey
    const patch=!reuse && snapshotVersion!==undefined && delta?.baseVersion!==undefined && delta.baseVersion===this.snapshotVersion &&
      delta.length===snapshot.records.length && options.accountKey===this.accountKey ? delta : undefined
    const state=reuse ? undefined : {records:patch?undefined:snapshot.records,statuses:snapshot.statuses,
      ...(patch?.reuseMetadata ? {updatedAt:snapshot.workspace.updatedAt} :
        {recordIdAliases:snapshot.recordIdAliases,collections:snapshot.collections,workspace:snapshot.workspace}),
      theme:{color:snapshot.theme?.color},priorityUrgencyHours:snapshot.priorityUrgencyHours,queuedNativeOperations:snapshot.queuedNativeOperations,
      pendingNativeEdits:snapshot.pendingNativeEdits?.filter(row=>row.checklistCardId).map(({checklistCardId,checklistKey,title,status})=>({checklistCardId,checklistKey,title,status})),
      connection:{username:snapshot.connection?.username,connected:snapshot.connection?.connected},storage:{lastSyncedAt:snapshot.storage?.lastSyncedAt}}
    return new Promise((resolve,reject)=>{
      this.requests.set(id,{resolve,reject})
      this.worker.ref()
      try{
        this.worker.postMessage({id,snapshot:state,snapshotVersion,patch,configs,options,intent,operation})
        if (snapshotVersion!==undefined) {this.snapshotVersion=snapshotVersion;this.accountKey=options.accountKey}
      }
      catch(error){this.requests.delete(id);if(!this.requests.size)this.worker.unref();reject(error)}
    })
  }
  fail() {
    this.closed=true
    for(const request of this.requests.values())request.reject(Error('The floating view worker stopped.'))
    this.requests.clear()
  }
  close(){this.fail();void this.worker.terminate()}
}
