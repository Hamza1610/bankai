import React from 'react';
import { ArrowRight, FolderGit2, BookOpen, ShieldCheck, Lock, Shield } from 'lucide-react';
import { BankaiLogo } from '@/components/common/BrandIcons';

interface Step1Props {
  onNext: () => void;
}

export const Step1Welcome: React.FC<Step1Props> = ({ onNext }) => {
  return (
    <div className="h-screen w-full overflow-y-auto overflow-x-hidden bg-app-bg text-text-primary px-6 sm:px-10 md:px-14 lg:px-20 py-5 md:py-7 select-none">
      <div className="min-h-full w-full flex flex-col justify-between">
      {/* Top Header */}
      <div className="w-full flex items-center justify-between pb-6">
        <div className="flex items-center gap-3">
          <span className="text-2xl font-bold tracking-tight text-text-primary">Bankai</span>
          <div className="w-8 h-8 rounded-lg bg-app-surface border border-app-border flex items-center justify-center">
            <BankaiLogo className="w-5 h-5 text-[#598cf2]" />
          </div>
          <span className="text-xs font-semibold tracking-wider uppercase text-text-muted ml-1">
            CONTRIBUTOR WORKSPACE
          </span>
        </div>

        <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-app-surface border border-app-border text-xs font-medium text-text-muted">
          <Lock className="w-3.5 h-3.5 text-text-muted" />
          <span>Local-first by design</span>
        </div>
      </div>

      {/* Main 2-Column Section */}
      <div className="w-full my-auto py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-center">
          {/* Left Column: Heading, Subtitle, Description, CTA */}
          <div className="lg:col-span-7 flex flex-col justify-center">
            <p className="text-xs font-bold tracking-widest text-[#598cf2] uppercase mb-4">
              WELCOME TO BANKAI
            </p>

            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-text-primary leading-[1.12] tracking-tight mb-4">
              Open Source<br />
              Contribution Environment
            </h1>

            <p className="text-lg sm:text-xl font-medium text-text-secondary mb-4">
              Understand deeply. Contribute accountably.
            </p>

            <p className="text-base sm:text-lg text-text-secondary leading-relaxed max-w-xl mb-8">
              Explore a project’s code, policies, and culture in one place.<br />
              Build real understanding. Keep every contribution your own.
            </p>

            <div className="mb-4">
              <button
                onClick={onNext}
                className="inline-flex items-center justify-center gap-2.5 px-8 py-3.5 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white font-semibold text-sm transition-all shadow-md active:scale-95 cursor-pointer"
              >
                <span>Get started</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs sm:text-sm text-text-muted">
              <Shield className="w-4 h-4 text-text-muted" />
              <span>No Bankai account required. Connect services on your terms.</span>
            </div>
          </div>

          {/* Right Column: "BUILT AROUND YOU" Card */}
          <div className="lg:col-span-5 flex justify-center lg:justify-end">
            <div className="w-full max-w-md bg-app-surface border border-app-border rounded-2xl p-7 sm:p-8 shadow-xl">
              <p className="text-xs font-bold tracking-widest text-[#598cf2] uppercase mb-2">
                BUILT AROUND YOU
              </p>

              <h2 className="text-2xl sm:text-[26px] font-bold text-text-primary mb-6 leading-tight">
                A better way to<br />
                become a contributor.
              </h2>

              <div className="space-y-6">
                {/* Item 1 */}
                <div className="flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-lg bg-app-elevated flex items-center justify-center text-[#598cf2] shrink-0 mt-0.5">
                    <FolderGit2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-text-primary">Explore the project</h3>
                    <p className="text-sm text-text-muted mt-0.5 leading-relaxed">
                      Navigate code and uncover relationships.
                    </p>
                  </div>
                </div>

                {/* Item 2 */}
                <div className="flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-lg bg-app-elevated flex items-center justify-center text-[#598cf2] shrink-0 mt-0.5">
                    <BookOpen className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-text-primary">Learn with a partner</h3>
                    <p className="text-sm text-text-muted mt-0.5 leading-relaxed">
                      Ask questions. Develop your own judgment.
                    </p>
                  </div>
                </div>

                {/* Item 3 */}
                <div className="flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-lg bg-app-elevated flex items-center justify-center text-[#598cf2] shrink-0 mt-0.5">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-text-primary">Stay the author</h3>
                    <p className="text-sm text-text-muted mt-0.5 leading-relaxed">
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
      <div className="w-full pt-6">
        <div className="flex items-center gap-10 sm:gap-14 border-t border-app-border pt-6">
          {/* Step 1 */}
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#598cf2] text-white flex items-center justify-center text-xs font-bold shadow-sm">
              1
            </div>
            <span className="text-sm font-semibold text-text-primary">Welcome</span>
          </div>

          {/* Step 2 */}
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-app-elevated text-text-muted flex items-center justify-center text-xs font-medium">
              2
            </div>
            <span className="text-sm font-medium text-text-muted">Git account</span>
          </div>

          {/* Step 3 */}
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-app-elevated text-text-muted flex items-center justify-center text-xs font-medium">
              3
            </div>
            <span className="text-sm font-medium text-text-muted">AI provider</span>
          </div>

          {/* Step 4 */}
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-app-elevated text-text-muted flex items-center justify-center text-xs font-medium">
              4
            </div>
            <span className="text-sm font-medium text-text-muted">Workspace</span>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
};
