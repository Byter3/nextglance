const {contextBridge,ipcRenderer}=require('electron')

async function invoke(channel,...args) {
  const result=await ipcRenderer.invoke(channel,...args).catch(()=>{throw Error('The window lost its connection. Reopen it and check the item before retrying.')})
  if(typeof result?.nextglanceActionFailure==='string')throw Error(result.nextglanceActionFailure)
  return result
}
const call=(action,value)=>invoke('nextspace:capture:'+action,value)

contextBridge.exposeInMainWorld('captureWindow',Object.freeze({
  read:()=>call('read'),
  captureOptions:generation=>call('captureOptions',{generation}),
  captureSave:(generation,draft)=>call('captureSave',{generation,draft}),
  captureRetryTags:(generation,id)=>call('captureRetryTags',{generation,id}),
  captureTags:generation=>call('captureTags',{generation}),
  external:(url,generation)=>call('external',{url,generation}),
  close:()=>call('close'),
  onCloseRequested:listener=>{
    const handler=()=>listener()
    ipcRenderer.on('nextspace:captureCloseRequested',handler)
    return ()=>ipcRenderer.removeListener('nextspace:captureCloseRequested',handler)
  },
}))
