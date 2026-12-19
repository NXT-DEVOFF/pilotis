import React from 'react';
import { GanttChart, Plus } from 'lucide-react';
import { useApp } from '../context';
import { GanttView } from '../components/GanttView';
import { PageHeader } from '../components/ui';

export function GanttPage() {
  const { params, openTaskModal } = useApp();
  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Planification visuelle"
        title="Diagramme de Gantt"
        subtitle="Durées, phases, sous-tâches, dépendances et chemin critique. Déplacez les barres et redimensionnez-les pour ajuster votre planning."
        icon={GanttChart}
        actions={<button type="button" className="btn btn-primary" onClick={() => openTaskModal(null, params.projectId ? { projectId: params.projectId } : undefined)}><Plus size={15} /> Planifier une tâche</button>}
      />
      <GanttView projectId={params.projectId ?? null} />
    </div>
  );
}
