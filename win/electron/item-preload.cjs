const {contextBridge,ipcRenderer}=require('electron')

contextBridge.exposeInMainWorld('itemWindow',Object.freeze({
  read:()=>ipcRenderer.invoke('nextspace:item:read'),
  setPinned:value=>ipcRenderer.invoke('nextspace:item:pin',value),
  close:()=>ipcRenderer.invoke('nextspace:item:close'),
  openInPlanner:id=>ipcRenderer.invoke('nextspace:item:navigate',id),
  subscribe:listener=>{
    const update=(_event,data)=>listener(data)
    ipcRenderer.on('nextspace:itemUpdated',update)
    return ()=>ipcRenderer.removeListener('nextspace:itemUpdated',update)
  },
}))
