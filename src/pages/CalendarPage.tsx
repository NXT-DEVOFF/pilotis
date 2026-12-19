import React from 'react';
import { CalendarDays, Plus } from 'lucide-react';
import { useApp } from '../context';
import { CalendarView } from '../components/CalendarView';
import { PageHeader } from '../components/ui';

export function CalendarPage() {
  const { params, openTaskModal } = useApp();
  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Planification"
        title="Calendrier"
        subtitle="Vues journalière, hebdomadaire, mensuelle, annuelle et chronologique de tous vos projets, tâches, jalons et échéances."
        icon={CalendarDays}
        actions={<button type="button" className="btn btn-primary" onClick={() => openTaskModal(null, params.projectId ? { projectId: params.projectId } : undefined)}><Plus size={15} /> Nouvelle tâche</button>}
      />
      <CalendarView initialMode="month" projectId={params.projectId ?? null} />
    </div>
  );
}
