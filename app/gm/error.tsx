"use client";
import Link from "next/link";
import {Button} from "@/components/ui";
export default function ErrorPage({reset}:{reset:()=>void}){return <section role="alert" className="task-card"><h1 className="text-xl font-bold">Workspace unavailable</h1><p className="my-4 text-sm">We could not load this page. Try again, or return to the overview. No acknowledgment or maintenance action has been recorded by opening this page.</p><Button onClick={reset}>Try again</Button><Link href="/gm" className="ml-4 font-semibold underline">Overview</Link></section>;}
