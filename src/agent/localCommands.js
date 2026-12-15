import {normalize} from './catalog.js'
function targetIndex(target){
 const t=normalize(target).trim()
 if(['它','这颗','那颗','这个','刚才提到的矿物','刚才说的矿物','刚才那颗矿物','刚才的矿物','the mineral you just mentioned','the previous mineral','it','this one','that one'].includes(t))return 'single'
 const zh=t.match(/^第([一二三四五六七八九十]|[1-9][0-9]?)(?:颗|个|条|项|块)(?:矿物|记录)?$/)
 if(zh)return /^[0-9]+$/.test(zh[1])?Number(zh[1])-1:'一二三四五六七八九十'.indexOf(zh[1])
 const en=t.match(/^(?:the )?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)(?: (?:one|mineral|record))?$/)
 if(en)return ['first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth'].indexOf(en[1])
 const digit=t.match(/^(?:the )?([1-9][0-9]?)(?:st|nd|rd|th)(?: (?:one|mineral|record))?$/)
 return digit?Number(digit[1])-1:null
}
export function localReferenceReply({text,records,previous={},english=false}){
 const q=normalize(text).replace(/^(?:(?:请|帮我)\s*|please\s+)/,'').replace(/[。！？.!?]+$/,'').trim()
 let kind=null,target=null
 let m=q.match(/^(打开|查看)(.+?)(?:的详情|详情)?$/)
 if(m){kind='open';target=m[2]}
 if(!kind&&(m=q.match(/^(?:把)?(.+?)(取消收藏|移除收藏|添加收藏|加入收藏|收藏)$/))){kind=/取消|移除/.test(m[2])?'remove':'add';target=m[1]}
 if(!kind&&(m=q.match(/^(取消收藏|移除收藏|添加收藏|加入收藏|收藏)(.+)$/))){kind=/取消|移除/.test(m[1])?'remove':'add';target=m[2]}
 if(!kind&&(m=q.match(/^(open|view|show details (?:for|of)|favorite|favourite|save|unfavorite|unfavourite)\s+(.+)$/))){kind=/^open|^view|^show/.test(m[1])?'open':/^un/.test(m[1])?'remove':'add';target=m[2]}
 if(!kind&&(m=q.match(/^(add|remove)\s+(.+?)\s+(?:to|from)\s+(?:my\s+)?favou?rites$/))){kind=m[1]==='remove'?'remove':'add';target=m[2]}
 if(!kind)return null
 const index=targetIndex(target)
 if(index===null)return null
 const known=new Set(records.map(r=>r.id)),ids=[...new Set(previous.ids||[])].filter(id=>known.has(id))
 const selected=index==='single'?(ids.length===1?ids[0]:null):ids[index]
 if(!selected)return {reference:true,text:english?(ids.length?'Several records are available or that number is out of range. Specify a valid record number or select a card.':'The explanation is not bound to an actionable catalog record. Select a record before opening or confirming a favorite. Nothing has been saved.'):(ids.length?'上一轮有多条记录，或序号超出范围。请说明打开或收藏第几颗，也可以点击图鉴卡片。':'刚才的知识介绍还没有对应到可操作的图鉴记录。请先搜索或选择一条矿物图鉴，再确认打开或收藏；目前没有保存任何收藏。'),ids,actions:[],pendingFavorite:null,suppressMap:true,needsReferenceChoice:true}
 return {text:kind==='open'?(english?'Opening the selected catalog record.':'正在打开选中的矿物图鉴。'):(english?'Review the favorite change and confirm below. Nothing has been saved yet.':'请核对下方的收藏操作并确认，目前尚未保存。'),
 ids:[selected],actions:kind==='open'?[{name:'open_mineral',args:{id:selected}}]:[],pendingFavorite:kind==='open'?null:{id:selected,value:kind==='add'}}
}
