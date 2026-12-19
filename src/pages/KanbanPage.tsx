import React from 'react';
import { Columns3, Plus } from 'lucide-react';
import { useApp } from '../context';
import { KanbanBoard } from '../components/KanbanBoard';
import { PageHeader } from '../components/ui';

export function KanbanPage() {
  const { params, openTaskModal } = useApp();
  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Flux de travail"
        title="Tableau Kanban"
        subtitle="Déplacez les cartes par glisser-déposer entre les colonnes. Personnalisez les colonnes, filtrez par projet ou priorité et ouvrez une carte pour la modifier."
        icon={Columns3}
        actions={<button type="button" className="btn btn-primary" onClick={() => openTaskModal(null, params.projectId ? { projectId: params.projectId } : undefined)}><Plus size={15} /> Nouvelle tâche</button>}
      />
      <KanbanBoard projectId={params.projectId ?? null} />
    </div>
  );
}
