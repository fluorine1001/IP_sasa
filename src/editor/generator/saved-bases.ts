import { parseStage } from '../../stages/validation';
import type { Stage } from '../../world/types';

// Authoring-only catalog: keep the creator's plans here, never in the player catalog.
const files = import.meta.glob('../../../data/stages/*.json', { eager: true, import: 'default' });
export const savedBases: Stage[] = Object.values(files)
  .map((value) => parseStage(value))
  .filter((stage) => stage.track !== 'tutorial')
  .sort((a, b) => a.order - b.order);

export const baseChoices = savedBases.map((stage) => ({
  id: stage.id,
  title: stage.title,
  order: stage.order,
  surface: !!stage.launchBodyId && !!stage.rocket,
}));
