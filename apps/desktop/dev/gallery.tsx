// Every component in every state, with made-up data. Only the development server serves this page:
// pnpm dev, then http://localhost:1420/dev/gallery.html?es
import "../src/styles.css";

import { createRoot } from "react-dom/client";

import { Button, EmptyState, ErrorState, Section, Switch } from "../src/components/ui";
import { SourceBadge } from "../src/components/quota";
import { AccountList } from "../src/components/AccountList";
import { AccountTable } from "../src/components/AccountTable";
import { initI18n } from "../src/i18n";
import { SAMPLE } from "./sample";

const now = Date.now();
await initI18n(location.search === "?es" ? "es" : "en");
const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <main className="flex flex-col gap-6 p-5">
      <h1 className="font-display text-2xl font-semibold">Gallery</h1>
      <AccountList accounts={SAMPLE(now)} now={now} selected="personal" onOpen={() => undefined} />
      {/* The same list next to an open account. */}
      <div className="w-120 max-w-full px-5">
        <AccountList accounts={SAMPLE(now).slice(0, 3)} now={now} onOpen={() => undefined} />
      </div>
      <AccountTable accounts={SAMPLE(now)} now={now} onOpen={() => undefined} />
      <Section title="Controls">
        <div className="flex gap-2">
          <Button look="primary">Primary</Button>
          <Button>Default</Button>
          <Button look="plain">Plain</Button>
          <Button disabled>Disabled</Button>
        </div>
        <Switch label="On" checked disabled={false} onChange={() => undefined} />
        <Switch label="Off" checked={false} disabled={false} onChange={() => undefined} />
        <div className="flex gap-4">
          <SourceBadge source="official" />
          <SourceBadge source="estimated" />
          <SourceBadge source="manual" />
        </div>
        <EmptyState
          title="Empty"
          body="One sentence."
          action={<Button look="primary">Act</Button>}
        />
        <ErrorState title="Error" body="What still works." action={<Button>Act</Button>} />
      </Section>
    </main>,
  );
