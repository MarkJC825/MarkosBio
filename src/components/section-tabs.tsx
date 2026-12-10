"use client";
import Link from "next/link";
import {usePathname} from "next/navigation";

type Tab={label:string;href:string};
export function SectionTabs({tabs,gap="3"}:{tabs:Tab[];gap?:"2"|"3"|"4"}){
 const pathname=usePathname();
 return <nav aria-label="Section navigation" className={"mb-6 flex flex-wrap "+(gap==="2"?"gap-2":gap==="4"?"gap-4":"gap-3")+" border-b border-slate-200 pb-3"}>
  {tabs.map(tab=><Link key={tab.href} href={tab.href} aria-current={pathname===tab.href?"page":undefined} className={"rounded-md px-3 py-2 text-sm transition-colors "+(pathname===tab.href?"bg-slate-900 text-white":"border border-slate-200 text-slate-600 hover:bg-slate-50")}>{tab.label}</Link>)}
 </nav>;
}
