import React, { useState } from 'react';
import { Step1Welcome } from './Step1Welcome';
import { Step2GitAccount } from './Step2GitAccount';
import { Step3AiProvider } from './Step3AiProvider';
import { Step4WorkspaceReady } from './Step4WorkspaceReady';

interface WelcomeWizardProps {
  onComplete: () => void;
}

export const WelcomeWizard: React.FC<WelcomeWizardProps> = ({ onComplete }) => {
  const [currentStep, setCurrentStep] = useState<number>(1);

  return (
    <div className="w-full h-full min-h-screen bg-[#171c26] text-white overflow-y-auto">
      {currentStep === 1 && (
        <Step1Welcome onNext={() => setCurrentStep(2)} />
      )}

      {currentStep === 2 && (
        <Step2GitAccount
          onNext={() => setCurrentStep(3)}
          onBack={() => setCurrentStep(1)}
        />
      )}

      {currentStep === 3 && (
        <Step3AiProvider
          onNext={() => setCurrentStep(4)}
          onBack={() => setCurrentStep(2)}
        />
      )}

      {currentStep === 4 && (
        <Step4WorkspaceReady
          onComplete={onComplete}
          onBack={() => setCurrentStep(3)}
        />
      )}
    </div>
  );
};
