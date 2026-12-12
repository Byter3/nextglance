import {parentPort} from 'node:worker_threads'
import {projectFloatingWindows,validateWidgetIntent,widgetCatalog} from '@nextspace/core/widgets.mjs'
import {floatingItems} from './floating-items.mjs'

// Kept alive only while at least one floating view is open.
let savedSnapshot,savedVersion
parentPort.on('message',({id,snapshot,snapshotVersion,configs,options,intent,operation})=>{
  try {
    if (snapshotVersion!==undefined) {
      if (snapshot) {savedSnapshot=snapshot;savedVersion=snapshotVersion}
      if (savedVersion!==snapshotVersion || !savedSnapshot) throw Error('Missing projection snapshot')
      snapshot=savedSnapshot
    }
    if(intent){
      const {ok,message}=validateWidgetIntent(intent,configs[0],snapshot,options)
      parentPort.postMessage({id,result:{ok,message}})
    }else if(operation==='catalog'){
      const {spaces,sources,statuses,tags,projects}=widgetCatalog(snapshot,options)
      parentPort.postMessage({id,result:{spaces,sources,statuses,tags,projects}})
    }else {
      const pages=configs.length ? projectFloatingWindows(snapshot,configs,options) : []
      parentPort.postMessage({id,result:options.itemIds?.length ? {pages,items:floatingItems(snapshot,options.itemIds,options.itemScopes)} : pages})
    }
  }catch{parentPort.postMessage({id,error:true})}
})
