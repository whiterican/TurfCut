import Link from "next/link";
import { InspectorSelect } from '@/components/inspector/InspectorSelect';
export default async function Fixture({searchParams}:{searchParams:Promise<{selected?:string}>}) {
 const {selected}=await searchParams;
 return <main className="page space-y-4"><h1>Local inspector navigation fixture</h1><InspectorSelect rowHref="/zz-preview/inspector" minWidth="80rem"/><div data-inspector-source><Link href="/zz-preview/inspector/example">Example row</Link></div>{selected&&<section data-inspector><h2 id="inspector-heading" tabIndex={-1}>Selected {selected}</h2><Link href="/zz-preview/inspector" data-inspector-close>Close inspector</Link><input aria-label="Local note"/></section>}</main>;
}
