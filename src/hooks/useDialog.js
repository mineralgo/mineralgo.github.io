import {useEffect,useRef} from 'react'
export function useDialog(open,onClose){
 const root=useRef(null),close=useRef(onClose);close.current=onClose
 useEffect(()=>{if(!open)return;const previous=document.activeElement,frame=requestAnimationFrame(()=>root.current?.querySelector('button')?.focus())
 const key=e=>{if(e.key==='Escape'){e.preventDefault();close.current();return}if(e.key!=='Tab')return;const list=[...(root.current?.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled)')||[])].filter(el=>el.getClientRects().length);if(!list.length)return;const first=list[0],last=list.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}
 document.addEventListener('keydown',key);return()=>{cancelAnimationFrame(frame);document.removeEventListener('keydown',key);if(previous?.isConnected)previous.focus()}
 },[open])
 return root
}
