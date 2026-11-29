import React from 'react';
import { ArrowLeft, ArrowDown, Folder, ChevronRight, Activity, Clock, Settings, Sparkles } from 'lucide-react';

interface Step4Props {
  onComplete: () => void;
  onBack?: () => void;
}

export const Step4WorkspaceReady: React.FC<Step4Props> = ({ onComplete, onBack }) => {
  return (
    <div className="min-h-screen w-full bg-[#171c26] text-white flex flex-col justify-between px-8 sm:px-12 md:px-20 lg:px-28 py-8 md:py-10 select-none">
      {/* Top Header */}
      <div className="w-full flex items-center justify-between pb-6 border-b border-[#222938]">
        <div className="flex items-center gap-3">
          <span className="text-xl font-bold tracking-tight text-white">OSCE</span>
          <span className="text-xs font-semibold tracking-wider uppercase text-[#878fa1]">
            Contribution Environment
          </span>
        </div>

        <button
          onClick={onComplete}
          className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#1f2430] border border-[#2b3245] text-xs text-[#878fa1] hover:text-white hover:border-[#3a445d] transition-colors"
        >
          <Settings className="w-3.5 h-3.5" />
          <span>Settings</span>
        </button>
      </div>

      {/* Main Content */}
      <div className="w-full my-auto py-8">
        <div className="mb-8">
          <h1 className="text-3xl sm:text-4xl font-bold text-white tracking-tight mb-2">
            Where do you want to contribute?
          </h1>
          <p className="text-base text-[#a0a8b9] max-w-2xl">
            Open a repository to build its contribution profile, index the code, and start working with policy-aware guidance.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          {/* Left Column: OPEN PROJECT & RECENT */}
          <div className="lg:col-span-7 space-y-8">
            {/* OPEN PROJECT */}
            <div>
              <p className="text-xs font-bold tracking-widest text-[#878fa1] uppercase mb-3">
                OPEN PROJECT
              </p>
              <div className="space-y-3">
                <button
                  onClick={onComplete}
                  className="w-full p-4 rounded-xl bg-[#1f2430] border border-[#2b3245] hover:border-[#598cf2] flex items-center justify-between group transition-all text-left"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="w-8 h-8 rounded-lg bg-[#252b3a] flex items-center justify-center text-[#598cf2] group-hover:scale-105 transition-transform">
                      <ArrowDown className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-white">Clone repository from URL</h3>
                      <p className="text-xs text-[#878fa1]">Clone Bitcoin Core, Lightning, or any remote repo</p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#878fa1] group-hover:text-[#598cf2] transition-colors" />
                </button>

                <button
                  onClick={onComplete}
                  className="w-full p-4 rounded-xl bg-[#1f2430] border border-[#2b3245] hover:border-[#598cf2] flex items-center justify-between group transition-all text-left"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="w-8 h-8 rounded-lg bg-[#252b3a] flex items-center justify-center text-[#598cf2] group-hover:scale-105 transition-transform">
                      <Folder className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-white">Open local folder</h3>
                      <p className="text-xs text-[#878fa1]">Select an existing repository directory on this computer</p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#878fa1] group-hover:text-[#598cf2] transition-colors" />
                </button>
              </div>
            </div>

            {/* RECENT */}
            <div>
              <p className="text-xs font-bold tracking-widest text-[#878fa1] uppercase mb-3 flex items-center gap-2">
                <Clock className="w-3.5 h-3.5" />
                <span>RECENT</span>
              </p>
              <div className="space-y-2.5">
                <div
                  onClick={onComplete}
                  className="p-3.5 rounded-xl bg-[#1f2430]/70 border border-[#2b3245] hover:border-[#3a445d] cursor-pointer flex items-center justify-between group transition-all"
                >
                  <div>
                    <p className="text-sm font-semibold text-white group-hover:text-[#598cf2] transition-colors">
                      bitcoin/bitcoin
                    </p>
                    <p className="text-xs text-[#878fa1] font-mono mt-0.5">
                      ~/src/bitcoin · last opened 2h ago
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#878fa1] group-hover:text-[#598cf2] transition-colors" />
                </div>

                <div
                  onClick={onComplete}
                  className="p-3.5 rounded-xl bg-[#1f2430]/70 border border-[#2b3245] hover:border-[#3a445d] cursor-pointer flex items-center justify-between group transition-all"
                >
                  <div>
                    <p className="text-sm font-semibold text-white group-hover:text-[#598cf2] transition-colors">
                      org/lightning
                    </p>
                    <p className="text-xs text-[#878fa1] font-mono mt-0.5">
                      ~/src/lightning · yesterday
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#878fa1] group-hover:text-[#598cf2] transition-colors" />
                </div>

                <div
                  onClick={onComplete}
                  className="p-3.5 rounded-xl bg-[#1f2430]/70 border border-[#2b3245] hover:border-[#3a445d] cursor-pointer flex items-center justify-between group transition-all"
                >
                  <div>
                    <p className="text-sm font-semibold text-white group-hover:text-[#598cf2] transition-colors">
                      user/contrib-tools
                    </p>
                    <p className="text-xs text-[#878fa1] font-mono mt-0.5">
                      ~/src/contrib-tools · 3 days ago
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#878fa1] group-hover:text-[#598cf2] transition-colors" />
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: ACTIVITY */}
          <div className="lg:col-span-5">
            <p className="text-xs font-bold tracking-widest text-[#878fa1] uppercase mb-3 flex items-center gap-2">
              <Activity className="w-3.5 h-3.5" />
              <span>ACTIVITY</span>
            </p>
            <div className="bg-[#1f2430] border border-[#2b3245] rounded-2xl p-6 shadow-xl space-y-4">
              <div className="flex items-start justify-between pb-3 border-b border-[#222938]">
                <div>
                  <p className="text-xs font-semibold text-white">Indexed bitcoin/bitcoin</p>
                  <p className="text-[11px] text-[#878fa1] mt-0.5">12k files parsed & indexed</p>
                </div>
                <span className="text-[11px] text-[#878fa1]">2 hours ago</span>
              </div>

              <div className="flex items-start justify-between pb-3 border-b border-[#222938]">
                <div>
                  <p className="text-xs font-semibold text-white">Voice session on validation.cpp</p>
                  <p className="text-[11px] text-[#878fa1] mt-0.5">Walkthrough of CalculatePackageFee</p>
                </div>
                <span className="text-[11px] text-[#878fa1]">Yesterday</span>
              </div>

              <div className="flex items-start justify-between pb-3 border-b border-[#222938]">
                <div>
                  <p className="text-xs font-semibold text-white">Profile updated: Strict AI policy</p>
                  <p className="text-[11px] text-[#878fa1] mt-0.5">Human authorship invariant verified</p>
                </div>
                <span className="text-[11px] text-[#878fa1]">2 days ago</span>
              </div>

              <div className="flex items-start justify-between pb-3 border-b border-[#222938]">
                <div>
                  <p className="text-xs font-semibold text-white">Ran test_bitcoin fee_tests</p>
                  <p className="text-[11px] text-emerald-400 mt-0.5">12 test cases passed</p>
                </div>
                <span className="text-[11px] text-[#878fa1]">3 days ago</span>
              </div>

              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-semibold text-white">Connected GitHub account</p>
                  <p className="text-[11px] text-[#878fa1] mt-0.5">OAuth scope verified</p>
                </div>
                <span className="text-[11px] text-[#878fa1]">1 week ago</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Step Indicator Footer */}
      <div className="w-full pt-6 border-t border-[#222938]">
        <div className="flex items-center justify-between mb-6 text-xs text-[#878fa1]">
          <span>Open a project to continue your contribution workflow.</span>
          <div className="flex items-center gap-4">
            {onBack && (
              <button
                onClick={onBack}
                className="flex items-center gap-1.5 hover:text-white transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            )}
            <button
              onClick={onComplete}
              className="px-6 py-2 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white font-semibold text-xs transition-all shadow-md active:scale-95 flex items-center gap-2"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Launch bitcoin/bitcoin</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-12 sm:gap-16">
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#598cf2] flex items-center justify-center text-xs font-bold">
              ✓
            </div>
            <span className="text-sm text-[#878fa1]">Welcome</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#598cf2] flex items-center justify-center text-xs font-bold">
              ✓
            </div>
            <span className="text-sm text-[#878fa1]">Git account</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#598cf2] flex items-center justify-center text-xs font-bold">
              ✓
            </div>
            <span className="text-sm text-[#878fa1]">AI provider</span>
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
