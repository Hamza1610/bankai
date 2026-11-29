import React from 'react';
import { ArrowRight, FolderGit2, BookOpen, ShieldCheck, Lock, Shield } from 'lucide-react';

interface Step1Props {
  onNext: () => void;
}

export const Step1Welcome: React.FC<Step1Props> = ({ onNext }) => {
  return (
    <div className="min-h-screen w-full bg-[#171c26] text-white flex flex-col justify-between px-8 sm:px-12 md:px-20 lg:px-28 py-8 md:py-10 select-none">
      {/* Top Header */}
      <div className="w-full flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-[#1f2430] border border-[#2b3245] flex items-center justify-center text-[#598cf2]">
            {/* Hexagonal / bracket icon matching OSCE logo */}
            <svg
              className="w-5 h-5 text-[#598cf2]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M16 3h5v5" />
              <path d="M8 21H3v-5" />
              <path d="M21 3l-7 7" />
              <path d="M3 21l7-7" />
            </svg>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xl font-bold tracking-tight text-white">OSCE</span>
            <span className="text-xs font-semibold tracking-wider uppercase text-[#878fa1] ml-2">
              CONTRIBUTOR WORKSPACE
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#1f2430] border border-[#2b3245] text-xs text-[#878fa1]">
          <Lock className="w-3.5 h-3.5 text-[#878fa1]" />
          <span>Local-first by design</span>
        </div>
      </div>

      {/* Main 2-Column Section */}
      <div className="w-full my-auto py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-center">
          {/* Left Column: Heading, Subtitle, Description, CTA */}
          <div className="lg:col-span-7 flex flex-col justify-center">
            <p className="text-xs font-bold tracking-widest text-[#598cf2] uppercase mb-4">
              WELCOME TO OSCE
            </p>

            <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-bold text-white leading-[1.12] tracking-tight mb-4">
              Open Source<br />
              Contribution Environment
            </h1>

            <p className="text-lg sm:text-xl font-medium text-[#d1d5db] mb-4">
              Understand deeply. Contribute accountably.
            </p>

            <p className="text-base text-[#a0a8b9] leading-relaxed max-w-xl mb-8">
              Explore a project’s code, policies, and culture in one place.<br />
              Build real understanding. Keep every contribution your own.
            </p>

            <div className="mb-4">
              <button
                onClick={onNext}
                className="inline-flex items-center justify-center gap-2.5 px-8 py-3.5 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white font-semibold text-sm transition-all shadow-md active:scale-95"
              >
                <span>Get started</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs text-[#878fa1]">
              <Shield className="w-4 h-4 text-[#878fa1]" />
              <span>No OSCE account required. Connect services on your terms.</span>
            </div>
          </div>

          {/* Right Column: "BUILT AROUND YOU" Card */}
          <div className="lg:col-span-5 flex justify-center lg:justify-end">
            <div className="w-full max-w-md bg-[#1f2430] border border-[#2b3245] rounded-2xl p-7 sm:p-8 shadow-xl">
              <p className="text-xs font-bold tracking-widest text-[#598cf2] uppercase mb-2">
                BUILT AROUND YOU
              </p>

              <h2 className="text-2xl sm:text-[26px] font-bold text-white mb-6 leading-tight">
                A better way to<br />
                become a contributor.
              </h2>

              <div className="space-y-6">
                {/* Item 1 */}
                <div className="flex items-start gap-3.5">
                  <div className="w-8 h-8 rounded-lg bg-[#252b3a] flex items-center justify-center text-[#598cf2] shrink-0 mt-0.5">
                    <FolderGit2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-white">Explore the project</h3>
                    <p className="text-xs text-[#878fa1] mt-0.5 leading-relaxed">
                      Navigate code and uncover relationships.
                    </p>
                  </div>
                </div>

                {/* Item 2 */}
                <div className="flex items-start gap-3.5">
                  <div className="w-8 h-8 rounded-lg bg-[#252b3a] flex items-center justify-center text-[#598cf2] shrink-0 mt-0.5">
                    <BookOpen className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-white">Learn with a partner</h3>
                    <p className="text-xs text-[#878fa1] mt-0.5 leading-relaxed">
                      Ask questions. Develop your own judgment.
                    </p>
                  </div>
                </div>

                {/* Item 3 */}
                <div className="flex items-start gap-3.5">
                  <div className="w-8 h-8 rounded-lg bg-[#252b3a] flex items-center justify-center text-[#598cf2] shrink-0 mt-0.5">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-white">Stay the author</h3>
                    <p className="text-xs text-[#878fa1] mt-0.5 leading-relaxed">
                      Your words, your decisions, your contribution.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Step Indicator Footer */}
      <div className="w-full pt-6 border-t border-[#222938]">
        <div className="flex items-center gap-12 sm:gap-16">
          {/* Step 1 */}
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#598cf2] text-white flex items-center justify-center text-xs font-bold shadow-sm">
              1
            </div>
            <span className="text-sm font-semibold text-white">Welcome</span>
          </div>

          {/* Step 2 */}
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#878fa1] flex items-center justify-center text-xs font-medium">
              2
            </div>
            <span className="text-sm text-[#878fa1]">Git account</span>
          </div>

          {/* Step 3 */}
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#878fa1] flex items-center justify-center text-xs font-medium">
              3
            </div>
            <span className="text-sm text-[#878fa1]">AI provider</span>
          </div>

          {/* Step 4 */}
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#878fa1] flex items-center justify-center text-xs font-medium">
              4
            </div>
            <span className="text-sm text-[#878fa1]">Workspace</span>
          </div>
        </div>
      </div>
    </div>
  );
};
