const {contextBridge,ipcRenderer}=require('electron')
const call=(action,value)=>ipcRenderer.invoke('nextspace:capture:'+action,value)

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
