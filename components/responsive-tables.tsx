"use client";
import {useEffect} from "react";
export function ResponsiveTables(){
 useEffect(()=>{
  function label(){document.querySelectorAll<HTMLTableElement>("table.responsive-table").forEach(table=>{const headers=Array.from(table.querySelectorAll("thead th")).map(h=>h.textContent??"");table.querySelectorAll("tbody tr").forEach(row=>Array.from(row.children).forEach((cell,i)=>{if(cell.getAttribute("data-label")!==headers[i])cell.setAttribute("data-label",headers[i]??"");}));});}
  label();const observer=new MutationObserver(label);observer.observe(document.body,{childList:true,subtree:true});return()=>observer.disconnect();
 },[]);return null;
}
