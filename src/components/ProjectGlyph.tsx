import React from 'react';
import {
  BookOpen,
  Brain,
  Briefcase,
  Building2,
  ChartColumn,
  Clapperboard,
  CodeXml,
  FlaskConical,
  Globe,
  Handshake,
  House,
  Layers,
  Lightbulb,
  Megaphone,
  Microscope,
  Palette,
  Plane,
  Puzzle,
  Rocket,
  ShoppingCart,
  Smartphone,
  Sprout,
  Target,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/**
 * Les icônes historiques sont stockées sous forme d’emoji dans la base.
 * On les affiche avec des pictogrammes vectoriels Lucide, sans migrer les
 * données existantes.
 */
const GLYPHS: Record<string, LucideIcon> = {
  '🚀': Rocket,
  '💼': Briefcase,
  '💻': CodeXml,
  '🎨': Palette,
  '📈': TrendingUp,
  '🧪': FlaskConical,
  '🏗️': Building2,
  '📱': Smartphone,
  '🌐': Globe,
  '📊': ChartColumn,
  '🎯': Target,
  '🧩': Puzzle,
  '📚': BookOpen,
  '🎬': Clapperboard,
  '🛠️': Wrench,
  '🏠': House,
  '💡': Lightbulb,
  '🌱': Sprout,
  '🛒': ShoppingCart,
  '✈️': Plane,
  '🔬': Microscope,
  '🤝': Handshake,
  '📣': Megaphone,
  '🧠': Brain,
};

const normalize = (value: string) => value.replace(/\uFE0F/g, '');

export function glyphForProject(icon?: string | null): LucideIcon {
  if (!icon) return Layers;
  if (GLYPHS[icon]) return GLYPHS[icon];
  const target = normalize(icon);
  for (const [key, glyph] of Object.entries(GLYPHS)) {
    if (normalize(key) === target) return glyph;
  }
  return Layers;
}

export function ProjectGlyph({
  icon,
  size = 19,
  bare = false,
  className,
}: {
  icon?: string | null;
  size?: number;
  bare?: boolean;
  className?: string;
}) {
  const Icon = glyphForProject(icon);
  return (
    <span className={`project-glyph${bare ? ' is-bare' : ''}${className ? ` ${className}` : ''}`} aria-hidden="true">
      <Icon size={size} strokeWidth={1.8} />
    </span>
  );
}
