import {createPerformanceDiagnostics, diagnosticDurationMs} from '@nextspace/core/performance-diagnostics.mjs'
import {createPublicState,isFreshnessFrame,sameSyncControls} from './publication.mjs'
import {createViewSnapshotReader} from './view-snapshot.mjs'
import {createDiagnosticCheckpoint} from '../diagnostic-checkpoint.mjs'
import {COMMANDS,EFFECTS,USER_ACTION_COMMANDS,WORKER_PROTOCOL,checkedCall,checkedFileEffect,checkedExternalUrl,createRpc,fail,wireError} from './protocol.mjs'

/** UI adapter: bounded platform effects, public state and a diagnostic mirror. */
export function createWorkerApi({createWorker,effects,isNative,readonlyResults=false,hostAvailable=true,appVersion='Development',hint,timeZone='UTC',locale='en',saveDiagnostics,copyDiagnostics,diagnosticStorage,onDiagnosticsChange=()=>{},now=()=>performance.now(),timeOrigin=()=>performance.timeOrigin,wallNow=Date.now,timers=globalThis,sessionId=()=>crypto.randomUUID()}){
  let ownerEpoch=Date.now(),worker,rpc,session,failed,disposed=false,startPending,readyControl,diagnosticGeneration=0,recordingOrigin=0
  let states=createPublicState(),fallback,sync,publishTimer,pendingFull=false,needsResnapshot=false,durationTimer
  const listeners=new Map(),syncListeners=new Set(),fileQueues=new Map()
  const readViewSnapshot=createViewSnapshotReader()
  const platform=isNative?'android':'preview'
  const diagnostics=createPerformanceDiagnostics({now,wallNow,platform,appVersion,canSaveFile:typeof saveDiagnostics==='function'})
  const storage=isNative?diagnosticStorage:undefined
  let diagnosticIntent=0, loadingDiagnostic=Boolean(storage)
  const earlyMilestones=[]
  const checkpoint=storage?createDiagnosticCheckpoint({storage,timers,snapshot:()=>diagnostics.checkpoint(),onFailure:error=>diagnostics.record({kind:'cache',stage:'recording-checkpoint',success:false,code:error?.code||'CACHE_WRITE_FAILED'})}):undefined
  const recordDiagnostic=(event, at)=>{
    if (diagnostics.summary().recording) {
      if (at===undefined) diagnostics.record(event)
      else diagnostics.recordAt(event,at-recordingOrigin)
      checkpoint?.dirty()
    }
  }
  const bootMilestone=event=>{
    if(diagnostics.summary().recording)recordDiagnostic(event)
    else if(loadingDiagnostic&&earlyMilestones.length<8)earlyMilestones.push({event,at:timeOrigin()+now()})
  }
  const send=value=>worker?.postMessage({...value,session,version:WORKER_PROTOCOL})
  const diagnosticControl=()=>send({type:'diagnostic-control',generation:++diagnosticGeneration,recording:diagnostics.summary().recording})
  const diagnosticChange=()=>{try{onDiagnosticsChange()}catch{}}
  const stopDiagnostics=(reason='manual')=>{
    const previous=diagnostics.summary(),result=diagnostics.stop(reason)
    ++diagnosticIntent
    if(durationTimer!==undefined)timers.clearTimeout(durationTimer)
    durationTimer=undefined
    if(previous.recording||previous.eventCount||previous.stopReason)checkpoint?.save()
    diagnosticControl();diagnosticChange();return result
  }
  const armDuration = elapsed => {
    if(durationTimer!==undefined)timers.clearTimeout(durationTimer)
    durationTimer=timers.setTimeout(()=>stopDiagnostics('duration'),Math.max(1,diagnosticDurationMs(platform)-elapsed))
    durationTimer?.unref?.()
  }
  function clearDiagnostics(){
    ++diagnosticIntent
    if(durationTimer!==undefined)timers.clearTimeout(durationTimer)
    durationTimer=undefined
    const result=diagnostics.clear()
    checkpoint?.clear();diagnosticControl();diagnosticChange();return result
  }
  async function restoreDiagnostics(){
    if(!storage)return
    const intent=diagnosticIntent,start=now()
    try {
      const saved=await storage.load()
      if(disposed||diagnosticIntent!==intent||typeof saved?.report!=='string')return
      const summary=diagnostics.restore(saved.report,saved.gapMs)
      if(summary.recording){
        recordingOrigin=timeOrigin()+now()-summary.elapsedMs
        if(saved.processRestart)recordDiagnostic({kind:'restore',stage:'process-restart',success:true})
        if(Number.isFinite(saved.activityCreateMs)&&saved.activityCreateMs>=0)recordDiagnostic({kind:'restore',stage:'activity-start',durationMs:saved.activityCreateMs,success:true})
        for(const {event,at} of earlyMilestones)recordDiagnostic(event,at)
        recordDiagnostic({kind:'restore',stage:'bridge-ready',durationMs:now()-start,success:true})
        armDuration(summary.elapsedMs);checkpoint.save()
      }else if(summary.stopReason==='duration')checkpoint.save()
      diagnosticControl();diagnosticChange()
    }catch{ /* A damaged optional checkpoint must not delay planner startup. */ }
    finally{loadingDiagnostic=false;earlyMilestones.length=0}
  }
  function publish(freshnessOnly=false){
    if(!freshnessOnly)pendingFull=true
    if(publishTimer!==undefined)return
    publishTimer=timers.setTimeout(()=>{
      publishTimer=undefined
      if(disposed)return
      const state=states.peek(),canUseFreshness=!pendingFull&&!failed&&!needsResnapshot&&state
      pendingFull=false
      for(const [listener,subscription] of listeners){
        if(canUseFreshness&&subscription.session===session&&subscription.onFreshness&&sameSyncControls(subscription.sync,sync)){
          const {serverUrl,username}=state.connection
          const update={connection:{serverUrl,username},revision:state.revision,statuses:state.statuses,...(sync?{deviceSync:sync}:{})}
          try{if(subscription.onFreshness(structuredClone(update))===true){subscription.sync=sync;continue}}catch{}
        }
        subscription.session=undefined
        try{
          listener(snapshot(subscription.readonlyRows))
          if(state&&!failed&&!needsResnapshot){subscription.session=session;subscription.sync=sync}
        }catch{}
      }
    },0)
  }
  function snapshot(readonlyRows=false){
    const current=states.peek()
    const value=readonlyRows&&current&&!failed&&!needsResnapshot?readViewSnapshot(current):states.read()||(fallback?structuredClone(fallback):undefined)
    if(value&&sync)value.deviceSync=structuredClone(sync)
    if(value&&failed){
      value.records=value.records.map(record=>({...record,readonly:true}));value.collections=value.collections.map(collection=>({...collection,readonly:true}));value.nativeOperations=[];value.nativeWriteSources=[]
      value.storage={...value.storage,syncStatus:'error',errorCode:'UNAVAILABLE',errorStage:'local-cache',message:'The background data service stopped. Saved data is retained. Use Refresh sources to restart it; check Nextcloud before retrying an interrupted edit.'}
      value.deviceSync={...value.deviceSync,restoring:false,plannerSyncing:false};delete value.deviceSync.activity
    }
    return value
  }
  function crash(error){
    if(disposed||failed)return
    failed=wireError(error);rpc?.close(fail(failed.message,failed.code));worker?.terminate()
    if(storage){bootMilestone({kind:'restore',stage:'worker-crash',success:false,code:failed.code});if(diagnostics.summary().recording)checkpoint.save()}
    else stopDiagnostics('background')
    publish()
  }
  function requirePublished(value){
    if(!value?.$nextglanceState||!states.peek()||value.$nextglanceState>states.sequence)throw fail('The background state has not arrived.','STATE_GAP')
  }
  const decode=value=>{
    if(value?.$nextglanceState){requirePublished(value);return {...snapshot(readonlyResults),...(value.createdRecordId?{createdRecordId:value.createdRecordId}:{}),...(value.creationWarning?{creationWarning:value.creationWarning}:{}),...(value.queuedNativeEditId?{queuedNativeEditId:value.queuedNativeEditId}:{})}}
    if(value&&typeof value==='object'&&value.state?.$nextglanceState)return {...value,state:decode(value.state)}
    return value
  }
  // Hold an issued file operation through worker replacement. A completed
  // journal may be the sole durable evidence of an acknowledged native edit;
  // crashes do not prove cancellation. Restart uses normal slot validation.
  const fileEffect=(message,activeSession)=>{
    checkedFileEffect(message.method,message.args,isNative)
    const key=message.args[0]||'*',previous=fileQueues.get(key)||Promise.resolve()
    const current=()=>!disposed&&!failed&&session===activeSession
    const operation=previous.catch(()=>{}).then(async()=>{
      if(!current())throw fail('The background session changed.','CANCELLED')
      return await effects[message.method](...message.args)
    })
    const settled=operation.catch(()=>{});fileQueues.set(key,settled)
    void settled.then(()=>{if(fileQueues.get(key)===settled)fileQueues.delete(key)})
    return operation
  }
  function start(){
    if(disposed)return Promise.reject(fail('The app has closed.'))
    if(startPending)return startPending
    fallback=snapshot();failed=undefined;session=sessionId();ownerEpoch=Math.max(Date.now(),ownerEpoch+1);states=createPublicState();sync=undefined;needsResnapshot=false
    let resolveReady,rejectReady
    const ready=readyControl=new Promise((resolve,reject)=>{resolveReady=resolve;rejectReady=reject})
    const activeSession=session,workerStarted=now()
    const timeout=timers.setTimeout(()=>{rejectReady(fail('The background data service did not start. Retry refresh.','TIMEOUT'));crash(fail('The background data service did not start.','TIMEOUT'))},15000);timeout?.unref?.()
    rpc=createRpc({send:value=>worker.postMessage(value),session,methods:COMMANDS,userActions:USER_ACTION_COMMANDS,timers})
    try{worker=createWorker()}catch(error){timers.clearTimeout(timeout);rejectReady(error);crash(error)}
    worker?.addEventListener('error',()=>{if(session!==activeSession)return;timers.clearTimeout(timeout);rejectReady(fail('The background data service stopped.'));crash(fail('The background data service stopped.'))})
    worker?.addEventListener('messageerror',()=>{if(session===activeSession)crash(fail('A background message could not be read.','FORMAT'))})
    worker?.addEventListener('message',event=>{
      const message=event.data
      if(disposed||failed||session!==activeSession||message?.session!==session||message.version!==WORKER_PROTOCOL)return
      if(rpc.receive(message))return
      if(message.type==='ready'){timers.clearTimeout(timeout);bootMilestone({kind:'restore',stage:'worker-ready',durationMs:now()-workerStarted,success:true});resolveReady();diagnosticControl();return}
      if(message.type==='fatal'){rejectReady(fail(message.error?.message||'Background service failed.'));crash(message.error);return}
      if(message.type==='state'){
        try{
          const before=states.peek()
          if(states.apply(message)){
            const after=states.peek()
            if(message.full)needsResnapshot=false
            fallback=undefined;sync=after.deviceSync
            publish(isFreshnessFrame(message,before,after))
          }
          send({type:'ack',seq:message.seq})
        }catch{needsResnapshot=true;pendingFull=true;send({type:'resnapshot'})}
        return
      }
      if(message.type==='sync'){
        if(publishTimer!==undefined&&!sameSyncControls(sync,message.value))pendingFull=true
        sync=message.value;for(const listener of syncListeners){try{listener(structuredClone(sync))}catch{}}return
      }
      if(message.type==='diagnostic-batch'){
        if(message.generation===diagnosticGeneration&&diagnostics.summary().recording&&Array.isArray(message.events)&&message.events.length<=64){
          for(const entry of message.events)if(entry&&Number.isFinite(entry.at))recordDiagnostic(entry.event,entry.at)
          if(Number.isSafeInteger(message.dropped)&&message.dropped>0&&message.dropped<=5000){diagnostics.recordDropped(message.dropped);checkpoint?.dirty()}
        }
        send({type:'diagnostic-ack',generation:message.generation,seq:message.seq});return
      }
      if(message.type==='diagnostic'&&message.generation===diagnosticGeneration&&diagnostics.summary().recording){
        if(Number.isFinite(message.at))recordDiagnostic(message.event,message.at);return
      }
      if(message.type==='diagnostic-stop'&&message.generation===diagnosticGeneration){stopDiagnostics(message.reason);return}
      if(message.type==='diagnostic-clear'&&message.generation===diagnosticGeneration){clearDiagnostics();return}
      if(message.type==='call')void(async()=>{
        let queueEvidence, requestGeneration
        try{
          checkedCall(message,session,EFFECTS)
          if(message.method==='browser.open')checkedExternalUrl(message.args[0])
          const operation=effects[message.method]
          if(typeof operation!=='function')throw fail('This platform operation is unavailable.','UNAVAILABLE')
          queueEvidence=isNative&&message.method==='native.request'&&diagnostics.summary().recording
          requestGeneration=diagnosticGeneration
          const value=['native.cacheFile','native.sourceView'].includes(message.method)?await operation({...message.args[0],owner:activeSession,ownerEpoch}):message.method.startsWith('files.')?await fileEffect(message,activeSession):queueEvidence?await operation({...message.args[0],diagnostic:true}):await operation(...message.args)
          if(queueEvidence&&!disposed&&!failed&&activeSession===session&&requestGeneration===diagnosticGeneration&&Number.isFinite(value?.queueDurationMs))recordDiagnostic({kind:'request',stage:'request-queue',method:message.args[0]?.method,durationMs:value.queueDurationMs,success:true})
          if(session===activeSession&&!disposed&&!failed)send({type:'result',id:message.id,value})
        }catch(error){
          if(queueEvidence&&!disposed&&!failed&&activeSession===session&&requestGeneration===diagnosticGeneration&&error?.data?.queueFull===true)recordDiagnostic({kind:'request',stage:'request-queue',method:message.args[0]?.method,durationMs:error.data.queueDurationMs,code:'LIMIT',success:false})
          if(session===activeSession&&!disposed&&!failed)send({type:'result',id:message.id,error:wireError(error)})
        }
      })()
    })
    if(!failed)send({type:'init',isNative,hostAvailable,appVersion,hint,timeZone,locale})
    // Keep only readiness here. Each actual caller gets its own detached copy.
    startPending=ready.then(()=>rpc.call('getState')).then(requirePublished).catch(error=>{crash(error);throw error})
    void startPending.catch(()=>{})
    return startPending
  }
  const call=async(method,...args)=>{
    if((method==='readCalendarWindow'||method==='readSavedCalendarWindow') && args[0]?.publishOnly && !listeners.size)
      args=[{...args[0],publishOnly:false}]
    if(failed){
      if(['refresh','retryConnection'].includes(method)){worker?.terminate();startPending=undefined;await start()}
      else if(method==='resumeSync')return snapshot()
      else throw fail('The background data service stopped. Use Refresh sources to restart it.')
    }else if(method==='setAppActive')await readyControl
    else await start()
    return decode(await rpc.call(method,...args))
  }
  const api={...Object.fromEntries(COMMANDS.filter(method=>!['chooseDeckAttachment','finishDeckAttachment'].includes(method)).map(method=>[method,(...args)=>call(method,...args)])),isNative,canAuthenticate:hostAvailable,
    async uploadDeckAttachment(input){
      const picked=await call('chooseDeckAttachment',input)
      return picked.cancelled?picked:call('finishDeckAttachment',input)
    },
    getState:async()=>{if(!failed || !states.peek()&&!fallback)await start();return snapshot(readonlyResults)},
    subscribe(listener,onFreshness,{readonlyRows=false}={}){listeners.set(listener,{onFreshness,readonlyRows});return()=>listeners.delete(listener)},subscribeSync(listener){syncListeners.add(listener);return()=>syncListeners.delete(listener)},
    startDiagnostics(){++diagnosticIntent;recordingOrigin=timeOrigin()+now();const result=diagnostics.start();armDuration(0);checkpoint?.save();diagnosticControl();diagnosticChange();return result},
    stopDiagnostics:()=>stopDiagnostics(),clearDiagnostics,getDiagnostics:()=>diagnostics.summary(),readDiagnostics:()=>diagnostics.read(),getDiagnosticHistory:()=>diagnostics.recentFailures(),recordDiagnostic,
    saveDiagnostics:async()=>saveDiagnostics?saveDiagnostics(diagnostics.read()):{saved:false},copyDiagnostics:async()=>copyDiagnostics?copyDiagnostics(diagnostics.read()):{copied:false},
    dispose(){if(disposed)return;send({type:'dispose'});if(storage){if(diagnostics.summary().recording)checkpoint.save();if(durationTimer!==undefined)timers.clearTimeout(durationTimer)}else stopDiagnostics('background');disposed=true;rpc?.close();worker?.terminate();if(publishTimer!==undefined)timers.clearTimeout(publishTimer);listeners.clear();syncListeners.clear()},
  }
  const setActive=api.setAppActive
  api.setAppActive=async active=>{try{return await setActive(active)}finally{if(active===false&&diagnostics.summary().recording){if(storage)checkpoint.save();else if(!isNative)stopDiagnostics('background')}}}
  void restoreDiagnostics()
  void start()
  return api
}
