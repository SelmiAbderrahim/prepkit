/**
 * Which roadmap nodes a member can tick (prompt 64 P0-3).
 *
 * A roadmap tree has one root, the roadmap's own introduction ("Coding
 * Interview University", "Cloud Data Engineering", or a PrepKit roadmap's
 * title), and below it sections and steps. Only a node with a parent and no
 * children is a step: it renders a checkbox, and it counts toward
 * progress. The root renders as intro text
 * and a node with children renders as a section heading whose counter is
 * the number of steps under it. The header total, the progress denominator,
 * every section counter and the "Continue" target all come from this one
 * module, so they cannot disagree with the rendered checkboxes. The server
 * applies the same rule in SQL (`stepNodeSql` in `server/prepkit/roadmaps`).
 */

export type StepTreeNode = {
  id: string;
  title: string;
  children: readonly StepTreeNode[];
};

/** True for a node a member can tick: not the root, and no children. */
export function isRoadmapStep(node: StepTreeNode, isRoot = false): boolean {
  return !isRoot && node.children.length === 0;
}

/** Steps under `node` (itself included when it is a step), in page order. */
export function stepsUnder<T extends StepTreeNode>(node: T): T[] {
  if (node.children.length === 0) return [node];
  return node.children.flatMap((child) => stepsUnder(child as T));
}

/** Every step of a roadmap, in page order. The root is never a step. */
export function roadmapSteps<T extends StepTreeNode>(root: T): T[] {
  return root.children.flatMap((child) => stepsUnder(child as T));
}

export function roadmapStepCount(root: StepTreeNode): number {
  return roadmapSteps(root).length;
}

export type RoadmapChecklistModel = {
  /** The root: rendered as the introduction, never with a checkbox. */
  introId: string;
  /** Every checkbox on the page, in order; the progress denominator. */
  stepIds: string[];
  steps: { id: string; title: string }[];
  /** Top-level sections with their own step lists (collapsible groups). */
  sections: { id: string; title: string; stepIds: string[] }[];
};

export function roadmapChecklistModel(
  root: StepTreeNode,
): RoadmapChecklistModel {
  const steps = roadmapSteps(root).map(({ id, title }) => ({ id, title }));
  return {
    introId: root.id,
    stepIds: steps.map((step) => step.id),
    steps,
    sections: root.children
      .filter((child) => child.children.length > 0)
      .map((child) => ({
        id: child.id,
        title: child.title,
        stepIds: stepsUnder(child).map((step) => step.id),
      })),
  };
}

/** The DOM id of a step's checkbox, also the step's link anchor. */
export function nodeInputId(nodeId: string) {
  return `roadmap-node-${nodeId}`;
}
