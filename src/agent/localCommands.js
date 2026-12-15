import {referenceTask} from './taskGrammar.js'
export function localReferenceReply({text,records,previous={},english=false}){
 const task=referenceTask(text);if(!task)return null
 const kind=task.operation,index=task.index
 const known=new Set(records.map(r=>r.id)),ids=[...new Set(previous.ids||[])].filter(id=>known.has(id))
 const selected=index==='single'?(ids.length===1?ids[0]:null):ids[index]
 if(!selected)return {reference:true,text:english?(ids.length?'Several records are available or that number is out of range. Specify a valid record number or select a card.':'The explanation is not bound to an actionable catalog record. Select a record before opening or confirming a favorite. Nothing has been saved.'):(ids.length?'上一轮有多条记录，或序号超出范围。请说明打开或收藏第几颗，也可以点击图鉴卡片。':'刚才的知识介绍还没有对应到可操作的图鉴记录。请先搜索或选择一条矿物图鉴，再确认打开或收藏；目前没有保存任何收藏。'),ids,actions:[],pendingFavorite:null,suppressMap:true,needsReferenceChoice:true}
 return {text:kind==='open'?(english?'Opening the selected catalog record.':'正在打开选中的矿物图鉴。'):(english?'Review the favorite change and confirm below. Nothing has been saved yet.':'请核对下方的收藏操作并确认，目前尚未保存。'),
 ids:[selected],actions:kind==='open'?[{name:'open_mineral',args:{id:selected}}]:[],pendingFavorite:kind==='open'?null:{id:selected,value:kind==='add'}}
}
