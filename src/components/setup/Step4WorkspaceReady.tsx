import React from 'react';
import { ProjectLauncher } from '@/components/launcher/ProjectLauncher';
import type { ProjectRecord } from '@/features/backend/types';

interface Step4Props {
  onComplete: (project?: ProjectRecord) => void;
  onBack?: () => void;
  onOpenSettings?: () => void;
}

export const Step4WorkspaceReady: React.FC<Step4Props> = ({
  onComplete,
  onBack,
  onOpenSettings,
}) => {
  return (
    <ProjectLauncher
      onLaunchProject={(project) => onComplete(project)}
      onBack={onBack}
      onOpenSettings={onOpenSettings}
    />
  );
};
