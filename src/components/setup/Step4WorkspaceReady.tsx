import React from 'react';
import { ArrowLeft, ArrowDown, Folder, ChevronRight, Activity, Clock, Settings, Sparkles } from 'lucide-react';
import { OsceLogo } from '@/components/common/BrandIcons';

interface Step4Props {
  onComplete: () => void;
  onBack?: () => void;
}

export const Step4WorkspaceReady: React.FC<Step4Props> = ({ onComplete, onBack }) => {
  return (
    <div className="min-h-screen w-full bg-[#171c26] text-white flex flex-col justify-between px-8 sm:px-12 md:px-20 lg:px-28 py-8 md:py-10 select-none">
      {/* Top Header */}
      <div className="w-full flex items-center justify-between pb-6">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-[#1f2430] border border-[#2b3245] flex items-center justify-center">
            <OsceLogo className="w-5 h-5 text-[#598cf2]" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xl font-bold tracking-tight text-white">OSCE</span>
            <span className="text-xs font-semibold tracking-wider uppercase text-[#878fa1] ml-2">
              Setup · Step 4 of 4
            </span>
          </div>
        </div>

        <button
          onClick={onComplete}
          className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#1f2430] border border-[#2b3245] text-xs font-medium text-[#878fa1] hover:text-white hover:border-[#3a445d] transition-colors cursor-pointer"
        >
          <Settings className="w-3.5 h-3.5" />
          <span>Settings</span>
        </button>
      </div>

      {/* Main Content */}
      <div className="w-full my-auto py-4">
        <div className="mb-8">
          <h1 className="text-3xl sm:text-4xl lg:text-[40px] font-bold text-white tracking-tight mb-2">
            Where do you want to contribute?
          </h1>
          <p className="text-base sm:text-lg text-[#a0a8b9] max-w-2xl">
            Open a repository to build its contribution profile, index the code, and start working with policy-aware guidance.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          {/* Left Column: OPEN PROJECT & RECENT */}
          <div className="lg:col-span-7 space-y-8">
            {/* OPEN PROJECT */}
            <div>
              <p className="text-xs font-bold tracking-wider text-[#878fa1] uppercase mb-3">
                OPEN PROJECT
              </p>
              <div className="space-y-3">
                <button
                  onClick={onComplete}
                  className="w-full p-4 rounded-xl bg-[#1f2430] border border-[#2b3245] hover:border-[#598cf2] flex items-center justify-between group transition-all text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="w-9 h-9 rounded-lg bg-[#252b3a] flex items-center justify-center text-[#598cf2] group-hover:scale-105 transition-transform">
                      <ArrowDown className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-white">Clone repository from URL</h3>
                      <p className="text-xs text-[#878fa1] mt-0.5">Clone Bitcoin Core, Lightning, or any remote repo</p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#878fa1] group-hover:text-[#598cf2] transition-colors" />
                </button>

                <button
                  onClick={onComplete}
                  className="w-full p-4 rounded-xl bg-[#1f2430] border border-[#2b3245] hover:border-[#598cf2] flex items-center justify-between group transition-all text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="w-9 h-9 rounded-lg bg-[#252b3a] flex items-center justify-center text-[#598cf2] group-hover:scale-105 transition-transform">
                      <Folder className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-white">Open local folder</h3>
                      <p className="text-xs text-[#878fa1] mt-0.5">Select an existing repository directory on this computer</p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#878fa1] group-hover:text-[#598cf2] transition-colors" />
                </button>
              </div>
            </div>

            {/* RECENT */}
            <div>
              <p className="text-xs font-bold tracking-wider text-[#878fa1] uppercase mb-3 flex items-center gap-2">
                <Clock className="w-3.5 h-3.5" />
                <span>RECENT</span>
              </p>
              <div className="space-y-2.5">
                <div
                  onClick={onComplete}
                  className="p-3.5 rounded-xl bg-[#1f2430]/70 border border-[#2b3245] hover:border-[#3a445d] cursor-pointer flex items-center justify-between group transition-all"
                >
                  <div>
                    <p className="text-base font-semibold text-white group-hover:text-[#598cf2] transition-colors">
                      bitcoin/bitcoin
                    </p>
                    <p className="text-xs text-[#878fa1] font-mono mt-0.5">
                      ~/src/bitcoin · last opened 2h ago
                    </p>
                  </div>
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-md bg-[#252b3a] text-[#598cf2] border border-[#2b3245]">
                    Active
                  </span>
                </div>

                <div
                  onClick={onComplete}
                  className="p-3.5 rounded-xl bg-[#1f2430]/70 border border-[#2b3245] hover:border-[#3a445d] cursor-pointer flex items-center justify-between group transition-all"
                >
                  <div>
                    <p className="text-base font-semibold text-white group-hover:text-[#598cf2] transition-colors">
                      lightningdevkit/rust-lightning
                    </p>
                    <p className="text-xs text-[#878fa1] font-mono mt-0.5">
                      ~/src/rust-lightning · last opened yesterday
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: RECENT ACTIVITY */}
          <div className="lg:col-span-5 bg-[#1f2430] border border-[#2b3245] rounded-2xl p-6 shadow-xl">
            <p className="text-xs font-bold tracking-wider text-[#878fa1] uppercase mb-4 flex items-center gap-2">
              <Activity className="w-3.5 h-3.5 text-[#598cf2]" />
              <span>RECENT ACTIVITY</span>
            </p>

            <div className="space-y-4">
              <div className="flex items-start justify-between pb-3 border-b border-[#222938]">
                <div>
                  <p className="text-sm font-semibold text-white">Indexed bitcoin/bitcoin</p>
                  <p className="text-xs text-[#878fa1] mt-0.5">3,420 AST symbols parsed</p>
                </div>
                <span className="text-xs text-[#878fa1]">2h ago</span>
              </div>

              <div className="flex items-start justify-between pb-3 border-b border-[#222938]">
                <div>
                  <p className="text-sm font-semibold text-white">Ran test_bitcoin fee_tests</p>
                  <p className="text-xs text-emerald-400 mt-0.5">12 test cases passed</p>
                </div>
                <span className="text-xs text-[#878fa1]">3 days ago</span>
              </div>

              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm font-semibold text-white">Connected GitHub account</p>
                  <p className="text-xs text-[#878fa1] mt-0.5">OAuth scope verified</p>
                </div>
                <span className="text-xs text-[#878fa1]">1 week ago</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Step Indicator Footer */}
      <div className="w-full pt-6">
        <div className="flex items-center justify-between mb-8 text-sm text-[#878fa1]">
          {onBack && (
            <button
              onClick={onBack}
              className="px-6 py-2.5 rounded-xl bg-[#1c2230] hover:bg-[#232b3d] border border-[#2b3548] text-white text-sm font-medium transition-colors cursor-pointer"
            >
              Back
            </button>
          )}
          <button
            onClick={onComplete}
            className="px-6 py-2.5 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white font-semibold text-sm transition-all shadow-md active:scale-95 flex items-center gap-2 cursor-pointer ml-auto"
          >
            <Sparkles className="w-4 h-4" />
            <span>Launch bitcoin/bitcoin</span>
          </button>
        </div>

        <div className="flex items-center gap-10 sm:gap-14 border-t border-[#222938] pt-6">
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#598cf2] flex items-center justify-center text-xs font-bold">
              ✓
            </div>
            <span className="text-sm font-medium text-[#878fa1]">Welcome</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#598cf2] flex items-center justify-center text-xs font-bold">
              ✓
            </div>
            <span className="text-sm font-medium text-[#878fa1]">Git account</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#598cf2] flex items-center justify-center text-xs font-bold">
              ✓
            </div>
            <span className="text-sm font-medium text-[#878fa1]">AI provider</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#598cf2] text-white flex items-center justify-center text-xs font-bold shadow-sm">
              4
            </div>
            <span className="text-sm font-semibold text-white">Workspace</span>
          </div>
        </div>
      </div>
    </div>
  );
};
