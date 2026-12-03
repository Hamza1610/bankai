import React, { useState } from 'react';
import { Step1Welcome } from './Step1Welcome';
import { Step2GitAccount } from './Step2GitAccount';
import { Step3AiProvider, VerifiedLlmConfig } from './Step3AiProvider';
import { ProjectLauncher } from '@/components/launcher/ProjectLauncher';
import type { GitAccountProfile } from '@/features/git-providers';
import type { ProjectRecord } from '@/features/backend/types';

interface WelcomeWizardProps {
  onComplete: (project?: ProjectRecord) => void;
  onGitAccountConnected?: (account: GitAccountProfile) => void;
  onLlmProviderVerified?: (config: VerifiedLlmConfig) => void;
  onOpenSettings?: () => void;
}

export const WelcomeWizard: React.FC<WelcomeWizardProps> = ({
  onComplete,
  onGitAccountConnected,
  onLlmProviderVerified,
  onOpenSettings,
}) => {
  const [currentStep, setCurrentStep] = useState<number>(1);

  return (
    <div className="w-full h-full min-h-screen bg-app-bg text-text-primary overflow-y-auto">
      {currentStep === 1 && (
        <Step1Welcome onNext={() => setCurrentStep(2)} />
      )}

      {currentStep === 2 && (
        <Step2GitAccount
          onNext={() => setCurrentStep(3)}
          onBack={() => setCurrentStep(1)}
          onAccountConnected={onGitAccountConnected}
        />
      )}

      {currentStep === 3 && (
        <Step3AiProvider
          onNext={() => setCurrentStep(4)}
          onBack={() => setCurrentStep(2)}
          onProviderVerified={onLlmProviderVerified}
        />
      )}

      {currentStep === 4 && (
        <ProjectLauncher
          onLaunchProject={(project) => onComplete(project)}
          onBack={() => setCurrentStep(3)}
          onOpenSettings={onOpenSettings}
        />
      )}
    </div>
  );
};
