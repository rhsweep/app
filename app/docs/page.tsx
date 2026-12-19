import { DocView } from "@/components/docs/DocView";
import { PAGES } from "@/components/docs/pages";

export const metadata = { title: "RH Sweep Docs", description: PAGES[""].description };

export default function Docs() {
  return <DocView slug="" />;
}
