import {computed} from 'vue'

type DateLabel={weekday:string;short:string;full:string;local:string;number:number;month:string}

/** Locale formatting belongs to date changes, never selection/scroll renders. */
export function useDateLabels(days:()=>Date[]) {
  let environment:string|undefined
  let formatters:ReturnType<typeof dateFormatters>|undefined
  return computed<Map<number,DateLabel>>(previous=>{
    const local=new Intl.DateTimeFormat(),options=local.resolvedOptions()
    const key=JSON.stringify([options.locale,options.calendar,options.numberingSystem,options.timeZone])
    if(!formatters||key!==environment){formatters=dateFormatters(local);environment=key;previous=undefined}
    const labels=new Map<number,DateLabel>()
    for(const day of days()){
      const time=+day
      labels.set(time,previous?.get(time)??{
        weekday:formatters.weekday.format(day),short:formatters.short.format(day),full:formatters.full.format(day),
        local:formatters.local.format(day),number:day.getDate(),month:formatters.month.format(day),
      })
    }
    return labels
  })
}

function dateFormatters(local:Intl.DateTimeFormat){
  return {local,weekday:new Intl.DateTimeFormat(undefined,{weekday:'short'}),short:new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'}),
    full:new Intl.DateTimeFormat(undefined,{weekday:'long',year:'numeric',month:'long',day:'numeric'}),month:new Intl.DateTimeFormat(undefined,{month:'short'})}
}
