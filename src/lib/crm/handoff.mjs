// The server also runs this rule when an admin submits only the customer edit.
// Preserve explicit third-party collaborators and completed work.
export function handoffWork(before, next, now = Date.now()) {
  const previous = new Map(before.customers.map((c) => [c.id, c.owner]));
  const moves = new Map(
    next.customers
      .filter((c) => previous.has(c.id) && previous.get(c.id) !== c.owner)
      .map((c) => [c.id, c.owner]),
  );
  if (!moves.size) return next;
  return {
    ...next,
    tasks: next.tasks?.map((t) =>
      !t.done && moves.has(t.customerId) && (!t.owner || t.owner === previous.get(t.customerId))
        ? { ...t, owner: moves.get(t.customerId) }
        : t,
    ),
    meetings: next.meetings.map((m) => {
      // An unedited imported meeting has no duration. Leave it on the original feed.
      if (!moves.has(m.customerId) || m.minutes === 0) return m;
      const old = previous.get(m.customerId);
      if (Date.parse(m.start) < now || !['邀约中', '已确认'].includes(m.status))
        return m.owner || !old ? m : { ...m, owner: old };
      const owner = !m.owner || m.owner === old ? '' : m.owner;
      const attendees = m.attendees?.filter((a) => a !== old && a !== (owner || moves.get(m.customerId)));
      return owner === m.owner && attendees?.length === m.attendees?.length ? m : { ...m, owner, attendees };
    }),
  };
}
