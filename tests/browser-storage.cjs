// Isolated test pages only. Read committed records plus durable pending actions.
module.exports=async page=>page.addInitScript(()=>{
  window.testReadState=async()=>{
    const raw=await FiveStageDatabase.raw(),state={...raw.meta.values[raw.meta.keys.indexOf('state')],items:{},edits:{},pending:{}};
    for(const name of ['items','edits','pending'])raw[name].keys.forEach((key,n)=>state[name][key]=raw[name].values[n]);
    raw.events.keys.forEach(([id,n],i)=>{if(state.items[id])state.items[id].history[n]=raw.events.values[i];});
    for(const entry of JSON.parse(localStorage.getItem(FiveStageDatabase.JOURNAL)||'[]'))if(entry.nextRevision>state.revision){
      Object.assign(state,entry.patch.meta);for(const [name,changes] of Object.entries(entry.patch.maps))for(const [id,value] of Object.entries(changes))if(value===null)delete state[name][id];else state[name][id]=value;
    }
    return state;
  };
});
