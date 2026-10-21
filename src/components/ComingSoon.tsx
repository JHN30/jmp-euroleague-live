import { Empty, Panel, PanelTitle } from "./ui.tsx";

/** A tab whose content is not built yet: its title and what it will show. */
export function ComingSoon({ title, text }: { title: string; text: string }) {
  return (
    <Panel>
      <PanelTitle title={title} />
      <Empty text={text} />
    </Panel>
  );
}
