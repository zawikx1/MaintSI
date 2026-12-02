export const nextStep:Record<string,string>={
 Submitted:"Your request has been received. Staff will review and coordinate the next step.",
 "Awaiting Human Review":"Maintenance staff are reviewing your request.",
 "Awaiting Student Information":"We need more information from you. Open the clarification section to respond.",
 Scheduled:"Your maintenance visit is scheduled. Open Visits to check your confirmed time window.",
 "In Progress":"Maintenance work is underway. Open Progress & resolution to follow the repair.",
 Resolved:"GM marked the work as completed. Please confirm whether the issue is fixed.",
 Reopened:"Your request has been reopened. Staff will review the unresolved issue.",
};
export function studentAction(status:string){return status==="Awaiting Student Information"?"Answer clarification":status==="Resolved"?"Confirm resolution or reopen":status==="Scheduled"?"View visit details":"Track request";}
