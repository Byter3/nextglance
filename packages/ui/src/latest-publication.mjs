/** A presentation queue: one adoption at a time and only the newest waiting
 * snapshot. The adopter captures its acknowledged baseline when it runs. */
export function createLatestPublication({schedule,cancelScheduled,canAdopt=()=>true,adopt,onError=()=>{}}){
  let pending,scheduled,active=false,disposed=false
  function resume(){
    if(disposed||active||scheduled!==undefined||pending===undefined||!canAdopt())return
    scheduled=schedule(()=>{scheduled=undefined;void drain()})
  }
  async function drain(){
    if(disposed||active||pending===undefined||!canAdopt())return
    const value=pending;pending=undefined;active=true
    try{await adopt(value)}catch(error){if(!disposed)onError(error)}finally{active=false;resume()}
  }
  function clear(){pending=undefined;if(scheduled!==undefined)cancelScheduled(scheduled);scheduled=undefined}
  return {offer(value){if(disposed)return;pending=value;resume()},hasPending(){return pending!==undefined},isIdle(){return !disposed&&!active&&pending===undefined},resume,clear,dispose(){disposed=true;clear()}}
}

// The worker certifies that access, settings, and rows did not change.
// Check the replica receiving that certified update before using it.
export function canApplySourceFreshness(current, baseline, update){
  const {serverUrl,username}=update.connection
  if(!serverUrl||!username||!Number.isSafeInteger(update.revision))return false
  const matches=state=>state?.revision===update.revision&&state.connection.serverUrl===serverUrl&&
    state.connection.username===username&&state.connection.connected&&!state.connection.reconnectRequired&&!state.connection.recoveryOnly
  if(!matches(current)||!matches(baseline)||!Array.isArray(update.statuses))return false
  const denied=status=>status.permissionDenied||status.revokedCollectionIds?.length||status.errorCode==='PERMISSION'||status.errorCode==='AUTH'
  const compatible=statuses=>{
    const previous=new Map(statuses.map(status=>[status.source,status]))
    if(update.statuses.length!==previous.size)return false
    for(const status of update.statuses){
      const before=previous.get(status.source)
      if(!before||before.state!==status.state||before.count!==status.count||denied(before)||denied(status))return false
      if(before.lastSyncedAt!==status.lastSyncedAt&&before.lastSyncedAt&&!(Date.parse(status.lastSyncedAt)>=Date.parse(before.lastSyncedAt)))return false
      previous.delete(status.source)
    }
    return true
  }
  return compatible(baseline.statuses)&&compatible(current.statuses)
}
