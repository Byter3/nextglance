export function validDay(value:unknown):boolean
export function calendarDateContext(options:{now:Date|string|number;timeZone?:string;locale?:string}):{
  today:string;day:(value?:string)=>string;display:(value:string)=>string;time:(value?:string)=>string
  instant:string;timeZone:string;locale:string
}
