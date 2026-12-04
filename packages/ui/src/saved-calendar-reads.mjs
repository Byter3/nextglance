import {savedCalendarPanWindow} from '@nextspace/core/history.mjs'

/** Sample visible days, which change much less often than scroll pixels. Wait
 * briefly for a second sample to tell a single-day move from fast momentum. */
export function createSavedCalendarPanPrefetch({send,clock,schedule,cancel}) {
  let prior,lastRequest,lastVisible,timer
  function reset(){
    cancel(timer);timer=undefined;prior=undefined;lastRequest=undefined;lastVisible=undefined
  }
  function request(sample) {
    const {first,last,velocity,direction}=sample
    const todayEnd=new Date(last);todayEnd.setDate(todayEnd.getDate()+1)
    const visibleWindow={from:first,to:+todayEnd},window=savedCalendarPanWindow(first,last,velocity)
    if(!window)return
    if(lastRequest?.direction===direction&&lastRequest.window.from<=first&&lastRequest.window.to>=visibleWindow.to){
      const ahead=range=>direction>0?range.to-visibleWindow.to:first-range.from
      if(ahead(lastRequest.window)>=ahead(window)*.6){
        // The device may decline speculative dates in a crowded calendar.
        // Keep requesting the actual viewport as it moves beyond the last
        // required read, even while the predicted runway still covers it.
        const distance=Math.abs(first-lastVisible.from)
        if(distance<(visibleWindow.to-first)*.8)return
        lastVisible=visibleWindow
        send({...visibleWindow,visibleWindow})
        return
      }
    }
    lastRequest={direction,window}
    lastVisible=visibleWindow
    send({...window,visibleWindow})
  }
  function observe(first,last) {
    const time=clock(),previous=prior
    if(!previous){prior={first,last,time,direction:0,velocity:0};return}
    if(first===previous.first)return
    const elapsed=time-previous.time,days=(first-previous.first)/86400000,direction=Math.sign(days)
    if(Math.abs(days)>Math.max(14,3*(1+(last-first)/86400000))){
      // Jump-to-date already issues a required read. A teleport is not momentum.
      reset();prior={first,last,time,direction:0,velocity:0};return
    }
    const continuing=previous.direction===direction&&elapsed>0&&elapsed<=500
    const bigStep=Math.abs(days)>=3&&elapsed>0&&elapsed<=1000
    const measured=days*1000/Math.max(12,elapsed)
    const velocity=continuing&&previous.velocity?(previous.velocity+measured)/2:continuing||bigStep?measured:0
    prior={first,last,time,direction,velocity}
    cancel(timer);timer=undefined
    if(continuing||bigStep)request(prior)
    else timer=schedule(()=>{timer=undefined;request(prior)},65)
  }
  return {observe,reset}
}

/** Indexed reads are additive. Keep one in flight and combine overlapping
 * requests waiting behind it without letting a long gesture grow the range. */
export function createSavedCalendarReads(read) {
  let active,pending
  const same=(left,right)=>left.account===right.account&&left.scopeId===right.scopeId&&left.view===right.view&&left.generation===right.generation
  const covers=request=>{
    if(!active||!same(active,request))return false
    // A dense speculative window may return only the required visible days.
    const loaded=active.visibleWindow||active,required=request.visibleWindow||request
    return loaded.from<=required.from&&loaded.to>=required.to&&active.from<=request.from&&active.to>=request.to
  }
  async function run(request) {
    active=request
    try { await read(request) }
    catch { /* An unavailable saved slice can be requested again after the pan. */ }
    finally {
      active=undefined
      const next=pending
      pending=undefined
      if(next)void run(next)
    }
  }
  function offer(request) {
    if(!active){void run(request);return}
    if(covers(request)){pending=undefined;return}
    if(request.visibleWindow&&request.from===request.visibleWindow.from&&request.to===request.visibleWindow.to){
      // Update the required part of a queued lookahead. Do not lose that
      // lookahead behind a slower read, or start a new one for every viewport.
      if(pending&&same(pending,request)&&pending.from<=request.from&&pending.to>=request.to)
        pending={...pending,visibleWindow:request.visibleWindow}
      else pending=request
      return
    }
    if(pending&&same(pending,request)&&pending.from<=request.to&&request.from<=pending.to){
      const from=Math.min(pending.from,request.from),to=Math.max(pending.to,request.to)
      // Combining one neighboring week is enough. On a longer or reversed
      // flick, prioritize the latest visible dates.
      if(to-from<=Math.min(120*86400000,request.to-request.from+8*86400000)){
        pending={...request,from,to};return
      }
    }
    pending=request
  }
  return {offer,covers,clear(){pending=undefined}}
}
