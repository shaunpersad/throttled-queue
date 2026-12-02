/**
 * Tracks which members use each signal, with one `abort` listener per signal.
 * Many executions often share one signal, and Node warns when one `AbortSignal` has many listeners.
 */
export function createSignalGroup<Member>(onAbort: (member: Member, reason: unknown) => void) {
  const membersBySignal = new Map<AbortSignal, Set<Member>>();

  const handleAbort = (event: Event) => {
    const signal = event.target as AbortSignal;
    const members = [...(membersBySignal.get(signal) ?? [])];
    members.forEach((member) => onAbort(member, signal.reason));
  };

  const addOne = (signal: AbortSignal, member: Member) => {
    const members = membersBySignal.get(signal) ?? new Set<Member>();
    if (!members.size) {
      membersBySignal.set(signal, members);
      signal.addEventListener('abort', handleAbort);
    }
    members.add(member);
  };

  const removeOne = (signal: AbortSignal, member: Member) => {
    const members = membersBySignal.get(signal);
    if (!members?.delete(member) || members.size) {
      return;
    }
    membersBySignal.delete(signal);
    signal.removeEventListener('abort', handleAbort);
  };

  return {
    add(signals: AbortSignal[], member: Member) {
      signals.forEach((signal) => addOne(signal, member));
    },
    remove(signals: AbortSignal[], member: Member) {
      signals.forEach((signal) => removeOne(signal, member));
    },
  };
}
