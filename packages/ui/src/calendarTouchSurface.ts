/** DOM adapters shared by the calendar's blank and item touch paths. */
export function calendarTouchEligible(target:HTMLElement){
  return Boolean(target.closest('.calendar-all-day,.calendar-all-day-viewport,.calendar-day-track,.calendar-header'))&&!Boolean(target.closest('.overview-agenda,.all-day-gutter,.calendar-hour-labels'))
}
export function panCalendarVertical(vertical:HTMLElement|undefined,allDay:HTMLElement|undefined,timed:HTMLElement|undefined,dy:number){
  if(!vertical||!dy)return
  const before=vertical.scrollTop
  vertical.scrollTop-=dy
  // The all-day section may have few rows or reach its edge. Continue the
  // same gesture through the hours instead of trapping vertical movement.
  if(vertical===allDay&&timed)timed.scrollTop-=dy-(before-vertical.scrollTop)
}

/** Calendar's three viewports may each receive real input. Events caused by
 * mirroring an offset only acknowledge the write. A clamped or user-changed
 * offset still goes through normal synchronization. */
export function createCalendarScrollSync(){
  const pending=new WeakMap<HTMLElement,number>()
  return {
    acknowledge(source:HTMLElement,left:number){
      const expected=pending.get(source)
      pending.delete(source)
      return expected!==undefined&&Math.abs(expected-left)<=.5
    },
    apply(left:number,viewports:(HTMLElement|undefined)[],source?:HTMLElement){
      const moved=viewports.filter((target):target is HTMLElement=>Boolean(target&&target!==source&&Math.abs(target.scrollLeft-left)>.5))
      // Read every current offset before the first DOM write.
      for(const target of moved){pending.set(target,left);target.scrollLeft=left}
    },
  }
}
