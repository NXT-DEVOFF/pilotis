import React from 'react';
import { CalendarRange, Plus } from 'lucide-react';
import { useApp } from '../context';
import { CalendarView } from '../components/CalendarView';
import { PageHeader } from '../components/ui';

export function PlanningPage() {
  const { params, openTaskModal } = useApp();
  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Organisation"
        title="Planning"
        subtitle="Votre semaine sous les yeux : échéances, jalons et événements. Glissez-déposez une tâche pour la replanifier instantanément."
        icon={CalendarRange}
        actions={<button type="button" className="btn btn-primary" onClick={() => openTaskModal(null, params.projectId ? { projectId: params.projectId } : undefined)}><Plus size={15} /> Nouvelle tâche</button>}
      />
      <CalendarView initialMode="week" projectId={params.projectId ?? null} />
    </div>
  );
}
