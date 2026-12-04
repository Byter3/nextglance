const { contextBridge,ipcRenderer } = require('electron')

// Each request is bound by the main process to the owning window and account.
contextBridge.exposeInMainWorld('floatingView',Object.freeze({
  read:()=>ipcRenderer.invoke('nextspace:float:read'),
  setPinned:value=>ipcRenderer.invoke('nextspace:float:pin',value),
  close:()=>ipcRenderer.invoke('nextspace:float:close'),
  openInPlanner:id=>ipcRenderer.invoke('nextspace:float:navigate',id),
  openSticky:id=>ipcRenderer.invoke('nextspace:float:sticky',id),
  previewNotes:(ids,generation)=>ipcRenderer.invoke('nextspace:float:previews',{ids,generation}),
  subscribeFreshness:listener=>{
    const update=(_event,stamps)=>listener(stamps)
    ipcRenderer.on('nextspace:floatFreshness',update)
    return ()=>ipcRenderer.removeListener('nextspace:floatFreshness',update)
  },
  openDate:date=>ipcRenderer.invoke('nextspace:float:date',date),
  create:kind=>ipcRenderer.invoke('nextspace:float:create',kind),
  configure:()=>ipcRenderer.invoke('nextspace:float:configure'),
  setListGroupCollapsed:(heading,collapsed,generation)=>ipcRenderer.invoke('nextspace:float:foldGroup',{heading,collapsed,generation}),
  subscribe:listener=>{
    const update=(_event,data)=>listener(data)
    ipcRenderer.on('nextspace:floatUpdated',update)
    return ()=>ipcRenderer.removeListener('nextspace:floatUpdated',update)
  },
}))
