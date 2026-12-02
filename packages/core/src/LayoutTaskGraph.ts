import { M2Error } from "./M2Error";
import { LayoutTask } from "./LayoutTask";

/** Stable Kahn ordering with conventional prerequisite -> dependent edges. */
export function orderLayoutTasks(
  tasks: ReadonlyMap<string, LayoutTask>,
): LayoutTask[] {
  const remaining = new Map<string, number>();
  const dependents = new Map<string, Set<string>>();
  for (const [id, task] of tasks) {
    const unique = new Set(
      task.dependencies.map((dependency) => dependency.taskId),
    );
    remaining.set(id, unique.size);
    for (const prerequisite of unique) {
      if (!tasks.has(prerequisite)) {
        throw new M2Error(
          `Layout task ${id}: missing prerequisite ${prerequisite}`,
        );
      }
      const followers = dependents.get(prerequisite) ?? new Set<string>();
      followers.add(id);
      dependents.set(prerequisite, followers);
    }
  }
  const queue = [...tasks.keys()].filter((id) => remaining.get(id) === 0);
  const sorted: LayoutTask[] = [];
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const id = queue[cursor];
    const task = tasks.get(id);
    if (task === undefined) {
      throw new M2Error(`Layout task graph is missing queued task ${id}`);
    }
    sorted.push(task);

    for (const dependent of dependents.get(id) ?? []) {
      const count = remaining.get(dependent);
      if (count === undefined) {
        throw new M2Error(
          `Layout task ${dependent} is missing its remaining prerequisite count`,
        );
      }

      const degree = count - 1;
      remaining.set(dependent, degree);
      if (degree === 0) queue.push(dependent);
    }
  }
  if (sorted.length === tasks.size) return sorted;

  // Find a closed path, excluding blocked tails. Iterative DFS also handles
  // deep scenes without consuming the JavaScript call stack.
  const visited = new Set<string>();
  const active = new Map<string, number>();
  const path: { task: LayoutTask; cursor: number }[] = [];
  for (const [id, task] of tasks) {
    if (remaining.get(id) === 0 || visited.has(id)) continue;
    path.push({ task, cursor: 0 });
    active.set(id, 0);
    visited.add(id);
    while (path.length) {
      const frame = path[path.length - 1];
      const dependency = frame.task.dependencies[frame.cursor++];
      if (!dependency) {
        active.delete(frame.task.id);
        path.pop();
        continue;
      }
      if (remaining.get(dependency.taskId) === 0) continue;
      const index = active.get(dependency.taskId);
      if (index !== undefined) {
        const cycle = path.slice(index).map((entry, i, entries) => {
          const next = entries[(i + 1) % entries.length].task.id;
          const reasons = entry.task.dependencies
            .filter((d) => d.taskId === next)
            .map((d) => d.reason)
            .join("; ");
          return `${entry.task.node.toString()} [${entry.task.id}] --${reasons}-->`;
        });
        const cycleStart = path[index].task;
        throw new M2Error(
          `Layout task dependency cycle: ${cycle.join(" ")} ${cycleStart.node.toString()} [${cycleStart.id}]`,
        );
      }
      if (visited.has(dependency.taskId)) continue;

      const prerequisiteTask = tasks.get(dependency.taskId);
      if (prerequisiteTask === undefined) {
        throw new M2Error(
          `Layout task ${frame.task.id}: missing prerequisite ${dependency.taskId}`,
        );
      }

      visited.add(dependency.taskId);
      active.set(dependency.taskId, path.length);
      path.push({ task: prerequisiteTask, cursor: 0 });
    }
  }
  throw new M2Error("Layout task graph is incomplete");
}
