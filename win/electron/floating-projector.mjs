import {parentPort} from 'node:worker_threads'
import {createFloatingProjector,validateWidgetIntent,widgetCatalog} from '@nextspace/core/widgets.mjs'
import {floatingItems} from './floating-items.mjs'

// Kept alive only while at least one floating view is open.
let savedSnapshot,savedVersion,savedAccount
const projectFloatingWindows=createFloatingProjector()
parentPort.on('message',({id,snapshot,snapshotVersion,patch,configs,options,intent,operation})=>{
  try {
    if (snapshotVersion!==undefined) {
      if (patch) {
        if (savedAccount!==options.accountKey || savedVersion!==patch.baseVersion || savedSnapshot?.records.length!==patch.length) throw Error('Invalid projection generation')
        const records=savedSnapshot.records.slice()
        for(const [position,row] of patch.rows) {
          if(records[position]?.id!==row.id) throw Error('Invalid projection record')
          records[position]=row
        }
        snapshot.records=records
        if (patch.reuseMetadata) {
          snapshot.collections=savedSnapshot.collections
          snapshot.recordIdAliases=savedSnapshot.recordIdAliases
          snapshot.workspace={...savedSnapshot.workspace,updatedAt:snapshot.updatedAt}
        }
      }
      if (snapshot) {savedSnapshot=snapshot;savedVersion=snapshotVersion;savedAccount=options.accountKey}
      if (savedVersion!==snapshotVersion || !savedSnapshot || savedAccount!==options.accountKey) throw Error('Missing projection snapshot')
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
      parentPort.postMessage({id,result:options.itemIds?.length ? {pages,items:floatingItems(snapshot,options.itemIds,options.itemScopes,options)} : pages})
    }
  }catch{parentPort.postMessage({id,error:true})}
})
