// Every component in every state, with made-up data. Only the development server serves this page:
// pnpm dev, then http://localhost:1420/dev/gallery.html?es
import "../src/styles.css";

import { createRoot } from "react-dom/client";

import { Button, EmptyState, ErrorState, Prompt, Section } from "../src/components/console";
import { ProviderGroup, SourceBadge } from "../src/components/quota";
import { initI18n } from "../src/i18n";
import { SAMPLE } from "./sample";

const now = Date.now();
await initI18n(location.search === "?es" ? "es" : "en");
const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <main className="flex flex-col gap-6 p-5">
      <Prompt page="Gallery" />
      {SAMPLE(now).map(({ name, accounts }) => (
        <ProviderGroup key={name} name={name} accounts={accounts} now={now} />
      ))}
      <Section title="Controls">
        <div className="flex gap-2">
          <Button primary>Primary</Button>
          <Button>Default</Button>
          <Button disabled>Disabled</Button>
        </div>
        <div className="flex gap-4">
          <SourceBadge source="official" />
          <SourceBadge source="estimated" />
          <SourceBadge source="manual" />
        </div>
        <EmptyState title="Empty" body="One sentence." action={<Button primary>Act</Button>} />
        <ErrorState title="Error" body="What still works." action={<Button>Act</Button>} />
      </Section>
    </main>,
  );
