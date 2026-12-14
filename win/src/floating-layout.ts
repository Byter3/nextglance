import type {WidgetRow,WidgetSnapshot} from '@nextspace/core/widgets.mjs'
import type {WidgetCalendarGrid} from '@nextspace/core/widget-calendar.mjs'
import type {WorkspaceRecord} from '@nextspace/contracts'
import {timelineEvents,timelineGeometry,timelineInterval} from '@nextspace/core/timeline.mjs'
import {timelineLinkPath} from '@nextspace/core/timeline-link.mjs'

export function floatingSections(rows:WidgetRow[],folded:ReadonlySet<string>=new Set()) {
  const sections:{heading?:WidgetRow;items:WidgetRow[]}[]=[]
  let foldedDepth:number|undefined
  for (const row of rows) {
    if(row.type==='heading') {
      const depth=row.depth??0
      if(foldedDepth!==undefined && depth>foldedDepth)continue
      foldedDepth=folded.has(row.id)?depth:undefined
      sections.push({heading:row,items:[]})
    }else if(foldedDepth===undefined){
      if(!sections.length) sections.push({items:[]})
      sections[sections.length-1]!.items.push(row)
    }
  }
  return sections
}

export function zonedClock(now:Date,timeZone?:string) {
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(part=>[part.type,part.value]))
  return {date:[parts.year,parts.month,parts.day].join('-'),minute:Number(parts.hour)*60+Number(parts.minute)}
}

/** Match the Android zoom control while retaining exclusive all-day ends. */
export function calendarViewport(grid:WidgetCalendarGrid,today:string,minute:number,focus:boolean) {
  const index=grid.days.findIndex(day=>day.date===today)
  const activeColumn=Math.max(0,index)
  if(focus && grid.days.length>1) {
    const day=grid.days[activeColumn]!
    return {...grid,label:day.label,days:[day],allDay:grid.allDay.filter(item=>item.startDay<=activeColumn && activeColumn<item.endDay)
      .map((item,lane)=>({...item,startDay:0,endDay:1,lane})),timed:grid.timed.filter(item=>item.dayIndex===activeColumn).map(item=>({...item,dayIndex:0}))}
  }
  if(!focus || grid.hourEnd-grid.hourStart<=4) return grid
  const hourStart=Math.max(grid.hourStart,Math.min(grid.hourEnd-4,Math.floor((index>=0?minute:grid.hourStart*60)/60)-2))
  const hourEnd=hourStart+4
  return {...grid,hourStart,hourEnd,ticks:grid.ticks.filter(tick=>tick.minute>=hourStart*60 && tick.minute<=hourEnd*60),
    timed:grid.timed.filter(item=>item.startMinute<hourEnd*60 && (item.endMinute>hourStart*60 || item.point && item.endMinute===hourStart*60))
      .map(item=>({...item,startMinute:Math.max(hourStart*60,item.startMinute),endMinute:Math.min(hourEnd*60,item.endMinute)}))}
}

function sourceRecord(row:WidgetRow):WorkspaceRecord {
  return {id:row.recordId!,kind:row.kind!,source:row.source as WorkspaceRecord['source'],title:row.title,
    start:row.start,end:row.end,due:row.due,allDay:row.allDay}
}

export function floatingTimeline(view:WidgetSnapshot,today:string,focus:boolean,plotWidth:number,rowHeight:number,foldedParents:ReadonlySet<string>) {
  const axis=view.timelineAxis!
  const allTicks=axis.ticks.slice(0,-1)
  const todayIndex=Math.round((Date.parse(today)-Date.parse(axis.start))/86400000)
  const current=todayIndex>=0 && todayIndex<allTicks.length
  const focused=focus && allTicks.length>1
  const index=focused && current?todayIndex:0
  const ticks=focused?[allTicks[index]!]:allTicks
  const days=Math.max(1,ticks.length)
  const anchor=focused && current?today:axis.start
  const rows:WidgetRow[]=[], pending:WidgetRow[]=[]
  const overview=view.page==='overview'?new Set(view.overviewRangeIds):null
  const visibleWork=new Set(view.rows.filter(row=>row.type==='item' && row.kind!=='event' && (!overview || overview.has(row.recordId!))).map(row=>row.recordId!))
  const childCounts=new Map<string,number>()
  for (const row of view.rows) {
    if (row.parentId && visibleWork.has(row.parentId) && visibleWork.has(row.recordId!)) childCounts.set(row.parentId,(childCounts.get(row.parentId)??0)+1)
  }
  for(const row of view.rows) {
    if(row.type==='heading') {
      while(pending.length && (pending.at(-1)!.depth??0)>=(row.depth??0))pending.pop()
      pending.push(row)
    } else if(visibleWork.has(row.recordId!) && !(row.parentId && childCounts.has(row.parentId) && foldedParents.has(row.parentId))) {
      rows.push(...pending,row)
      pending.length=0
    }
  }
  const geometry=rows.map(row=>{
    if(row.type==='heading')return null
    const shape=timelineGeometry(sourceRecord(row),anchor,days)
    const sessions=(row.sessions||[]).flatMap(session=>{
      const range=timelineInterval(session.start,session.end,anchor,days)
      return range?[{...session,...range}]:[]
    })
    return {...shape,sessions,first:shape.bar?.start??shape.point?.offset??sessions[0]?.start,last:shape.bar?.end??shape.point?.offset??sessions[0]?.end}
  })
  const positions=new Map(rows.map((row,index)=>[row.recordId,index]))
  const rowAnchors=new Map<number,{x:number;y:number}>()
  function endpoint(offset:number|undefined,index:number) {
    // Keep an undated dependency in the left gutter, as in the main planner.
    // Its anchor is screen geometry only and never becomes a date or work bar.
    const inset=Math.min(5,plotWidth/2)
    const x=offset===undefined ? Math.min(20,plotWidth/2) : Math.max(inset,Math.min(plotWidth-inset,offset/days*plotWidth))
    const point={x,y:(index+.5)*rowHeight}
    if(offset===undefined)rowAnchors.set(index,point)
    return point
  }
  const links=(view.dependencies?.edges||[]).flatMap(edge=>{
    const from=positions.get(edge.prerequisiteId),to=positions.get(edge.dependentId)
    if(from===undefined||to===undefined)return []
    const start=endpoint(geometry[from]?.last,from),end=endpoint(geometry[to]?.first,to)
    return [{...edge,path:timelineLinkPath(start.x,start.y,end.x,end.y,rowHeight)}]
  })
  const counts=new Map(view.dependencies?.counts.map(item=>[item.recordId,dependencyBadges(item)]))
  const eventRows=view.rows.filter(row=>row.kind==='event' && (!overview||overview.has(row.recordId!)))
  const events=timelineEvents(eventRows.map(sourceRecord),anchor,days,plotWidth)
  const colors=new Map(eventRows.map(row=>[row.recordId,row.color]))
  return {rows,geometry,links,rowAnchors:[...rowAnchors.values()],counts,childCounts,events,colors,days,ticks,label:focused?ticks[0]!.label:axis.label,todayIndex:current?todayIndex-index:-1}
}

function dependencyBadges({prerequisites,dependents}:{prerequisites:number;dependents:number}) {
  const badges:{direction:'incoming'|'outgoing';count:number;label:string}[]=[]
  if(prerequisites)badges.push({direction:'incoming',count:prerequisites,label:prerequisites===1?'Incoming · 1 prerequisite':'Incoming · '+prerequisites+' prerequisites'})
  if(dependents)badges.push({direction:'outgoing',count:dependents,label:dependents===1?'Outgoing · 1 dependent':'Outgoing · '+dependents+' dependents'})
  return badges
}
