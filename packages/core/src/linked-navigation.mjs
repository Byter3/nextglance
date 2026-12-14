export function inspectorLocation(source,path){
  const location=path.map(name=>name?.trim()).filter(Boolean).join(' / ')
  return location===source?.trim()?'':location
}

export function linkedDestination(currentView,destination,openDestination=false){
  if(destination==='board')return 'board'
  return !openDestination&&['overview','calendar','timeline'].includes(currentView)?currentView:destination
}

/** Resolve explicit linked-item navigation without changing scope or filters. */
export function linkedNavigation({recordId,records,visibleIds,currentView,destination,openDestination=false}){
  const record=records.find(item=>item.id===recordId)
  if(!record)return {ok:false,message:'This linked item is not loaded. Refresh its source and try again.'}
  if(!['task','card','event'].includes(record.kind))return {ok:false,message:'This item does not have a calendar or timeline position.'}
  const view=linkedDestination(currentView,destination,openDestination)
  if(view==='board'){
    if(record.kind==='event')return {ok:false,message:'Only tasks and Deck cards appear on the Board.'}
    if(!visibleIds.includes(record.id))return {ok:false,message:'This item is hidden by the Board’s sources, filters or completed history. Check the Board filters in this Space.'}
    return {ok:true,view}
  }
  if(!['overview','calendar','timeline'].includes(view))return {ok:false,message:'Choose Calendar or Timeline to jump to this item.'}
  if(!visibleIds.includes(record.id))return {ok:false,message:'This item is outside this view’s sources or hidden by its filters. Adjust the Space or filters to reveal it.'}
  const date=[record.start,record.kind==='event'?record.end:record.due].find(value=>typeof value==='string'&&Number.isFinite(Date.parse(value)))
  return {ok:true,view,...(date?{date}:{}),unscheduled:!date}
}
