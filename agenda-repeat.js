(function(root){
  "use strict";
  const maximum=500;
  const labels={daily:"Dagelijks",weekly:"Wekelijks",fortnightly:"Elke twee weken",monthly:"Maandelijks",yearly:"Jaarlijks"};
  const fields=["title","date","endDate","startTime","endTime","location","photo","note"];
  function parse(value){
    const date=new Date(value+"T12:00:00Z");
    if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value)throw new Error("Kies een geldige datum.");
    return date;
  }
  const iso=date=>date.toISOString().slice(0,10);
  function next(start,index,frequency){
    const date=parse(start);
    const days={daily:1,weekly:7,fortnightly:14}[frequency];
    if(days){date.setUTCDate(date.getUTCDate()+index*days);return iso(date);}
    const month=date.getUTCMonth()+index*(frequency==="yearly"?12:1);
    const first=new Date(Date.UTC(date.getUTCFullYear(),month,1,12));
    const last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
    first.setUTCDate(Math.min(date.getUTCDate(),last));
    return iso(first);
  }
  function dates(event){
    parse(event.date);
    if(event.endDate){parse(event.endDate);if(event.endDate<event.date)throw new Error("De einddatum moet op of na de begindatum liggen.");}
    if(!event.repeat)return [event.date];
    const {frequency,until}=event.repeat;
    if(!labels[frequency])throw new Error("Kies een geldige herhaling.");
    parse(until);
    if(until<event.date)throw new Error("De einddatum moet op of na de eerste afspraak liggen.");
    const result=[];
    for(let i=0;i<=maximum;i++){
      const date=next(event.date,i,frequency);
      if(date>until)return result;
      if(i===maximum)throw new Error("Kies een kortere periode: maximaal 500 afspraken per reeks.");
      result.push(date);
    }
    return result;
  }
  function expand(events){
    return events.flatMap(event=>{
      if(!event.repeat)return [event];
      const {exceptions,...base}=event;
      return dates(event).flatMap(date=>{
        const change=exceptions?.[date];
        if(change?.deleted)return [];
        const patch={};fields.forEach(field=>{if(change&&Object.hasOwn(change,field))patch[field]=change[field];});
        const start=patch.date||date;
        let endDate='';
        if(event.endDate){const end=parse(start);end.setUTCDate(end.getUTCDate()+Math.round((parse(event.endDate)-parse(event.date))/86400000));endDate=iso(end);}
        if(Object.hasOwn(patch,'endDate'))endDate=patch.endDate;
        return [{...base,...patch,endDate,id:event.id+"~"+date,seriesId:event.id,occurrenceDate:date,date:patch.date||date}];
      });
    });
  }
  function exception(event,date,patch){
    if(!event.repeat||!dates(event).includes(date))throw new Error("De reeks is inmiddels gewijzigd. Vernieuw de agenda.");
    const clean=patch.deleted?{deleted:true}:Object.fromEntries(fields.filter(field=>Object.hasOwn(patch,field)).map(field=>[field,patch[field]]));
    if(clean.date)parse(clean.date);
    if(clean.endDate){parse(clean.endDate);if(clean.endDate<(clean.date||date))throw new Error("De einddatum moet op of na de begindatum liggen.");}
    return {...event,exceptions:{...(event.exceptions||{}),[date]:clean}};
  }
  const api={dates,expand,exception,labels,defaultUntil:start=>next(start,1,"yearly")};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.AgendaRepeat=api;
})(typeof window!=="undefined"?window:globalThis);
