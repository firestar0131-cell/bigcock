import type { ReactNode } from "react";
import { SiteGate } from "./SiteGate";

const WEEK = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

function today() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${WEEK[d.getDay()]} ${p(d.getMonth() + 1)}/${p(d.getDate())}`;
}

export function AppShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <SiteGate>
      <div className="relative min-h-screen overflow-hidden bg-paper text-ink">
        <div
          className={`relative mx-auto flex min-h-screen w-full ${wide ? "max-w-[760px]" : "max-w-[430px]"} flex-col px-4`}
          style={{
            paddingTop: "max(0.875rem, env(safe-area-inset-top))",
            paddingBottom: "max(2rem, env(safe-area-inset-bottom))",
          }}
        >
          <header className="flex items-center justify-between border-b border-line pb-4 pr-20">
            <div className="brand">
              BURN<span>LOG</span>
            </div>
            <span className="font-mono text-xs text-muted">{today()}</span>
          </header>

          {children}
        </div>
      </div>
    </SiteGate>
  );
}
