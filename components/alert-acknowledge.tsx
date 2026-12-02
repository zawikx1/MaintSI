"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";
import {Button} from "./ui";
export function AlertAcknowledge({id}:{id:string}){
 const [state,setState]=useState("idle");const router=useRouter();
 async function acknowledge(){if(state==="busy"||state==="saved")return;setState("busy");try{const r=await fetch(`/api/gm/emergencies/${id}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"acknowledge"})});if(!r.ok)throw Error();setState("saved");router.refresh();}catch{setState("error");}}
 return <div><Button type="button" onClick={acknowledge} disabled={state==="busy"||state==="saved"}>{state==="busy"?"Saving…":state==="saved"?"Acknowledgment recorded":"Acknowledge Alert"}</Button>{state==="error"&&<p role="alert" className="mt-2 text-sm text-red-800">Could not acknowledge. Check access and try again.</p>}</div>;
}
