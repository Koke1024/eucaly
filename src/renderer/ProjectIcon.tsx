import { useEffect, useState } from 'react';
import type { Project } from '../shared/types';
import { call } from './api';

export function ProjectIcon({ project }: { project: Project }) {
  const [icon, setIcon] = useState<string | null>(null);
  useEffect(() => {
    void call<string | null>('project.icon', { id: project.id })
      .then(setIcon)
      .catch(() => {});
  }, [project.id, project.icon]);
  return (
    <span className="project-icon">
      {icon ? <img src={icon} alt="" /> : project.icon_initials || project.name.slice(0, 2).toUpperCase()}
    </span>
  );
}
