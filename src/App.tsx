import { useState } from "react";
import { TopMenuBar } from "./components/common/TopMenuBar";
import { ActivityBar, ActivityTab } from "./components/common/ActivityBar";
import { StatusBar } from "./components/common/StatusBar";
import { WelcomeWizard } from "./components/setup/WelcomeWizard";

export function App() {
  const [inWorkspace, setInWorkspace] = useState(false);
  const [activeTab, setActiveTab] = useState<ActivityTab>("explorer");
  const [currentRepo] = useState("bitcoin/bitcoin");

  if (!inWorkspace) {
    return <WelcomeWizard onComplete={() => setInWorkspace(true)} />;
  }

  return (
    <div className="flex flex-col h-screen w-screen bg-app-bg text-text-primary select-none overflow-hidden">
      {/* Top Menu Bar */}
      <TopMenuBar repo={currentRepo} />

      {/* Main Workspace Body */}
      <div className="flex flex-1 overflow-hidden">
        {/* Activity Bar */}
        <ActivityBar
          activeTab={activeTab}
          onTabChange={setActiveTab}
          onOpenSettings={() => setInWorkspace(false)}
        />

        {/* Primary Sidebar Area Placeholder */}
        <div className="w-64 bg-app-surface border-r border-app-border flex flex-col p-4 text-[13px]">
          <div className="font-semibold text-text-muted uppercase tracking-wider mb-2 text-xs">
            {activeTab.toUpperCase()}
          </div>
          <p className="text-text-secondary">
            Active view: <span className="text-accent-blue font-mono">{activeTab}</span>
          </p>
        </div>

        {/* Central Editor & Workspace Area Placeholder */}
        <div className="flex-1 flex flex-col bg-app-editor">
          <div className="h-9 bg-app-surface border-b border-app-border flex items-center px-4 text-[13px] font-mono text-text-secondary">
            <span>src/validation.cpp</span>
          </div>
          <div className="flex-1 p-6 font-mono text-[14px] text-text-secondary leading-relaxed overflow-auto">
            <p className="text-text-muted">// Bankai Open Source Contribution Environment</p>
            <p className="text-accent-cyan">// Synchronized code view with policy verification</p>
            <p className="mt-4">
              CAmount CalculatePackageFee(const Package& package) &#123;
            </p>
            <p className="pl-4">if (package.empty()) return 0;</p>
            <p className="pl-4">CAmount total = 0;</p>
            <p className="pl-4">for (const auto& tx : package) &#123;</p>
            <p className="pl-8">total += GetTransactionFee(tx);</p>
            <p className="pl-4">&#125;</p>
            <p className="pl-4">return total;</p>
            <p>&#125;</p>
          </div>

          {/* Bottom Panel / Terminal Placeholder */}
          <div className="h-44 bg-app-surface border-t border-app-border flex flex-col">
            <div className="h-8 px-4 bg-app-elevated border-b border-app-border flex items-center gap-6 text-[12.5px] text-text-muted">
              <span className="text-text-primary font-medium">TERMINAL (host bash)</span>
              <span>PROBLEMS</span>
              <span>OUTPUT</span>
            </div>
            <div className="flex-1 p-4 font-mono text-[13px] text-text-secondary">
              <span className="text-accent-success">$</span> ninja -C build test_bitcoin
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Status Bar */}
      <StatusBar
        policy="Strict AI policy"
        branch="main"
        model="Claude Sonnet"
        level="New contributor"
        indexStatus="Index ready"
        onOpenProject={() => setInWorkspace(false)}
      />
    </div>
  );
}

export default App;
